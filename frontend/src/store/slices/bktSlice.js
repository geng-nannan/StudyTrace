/**
 * BKT Slice — Bayesian Knowledge Tracing 参数管理
 * Web Worker 通信 + IndexedDB 持久化
 */
import { db } from '../../db/db.js'
import { BKT_DEFAULTS, sm2ToBktPrio, calcBKTUpdate, calibratePTWithFlow, initBKTParams, getMasteryProbability } from '../../utils/bktFormulas.js'

import { generateId } from '../../utils/id.js'

/** 掌握度历史保留上限（原值，不改） */
const BKT_HISTORY_LIMIT = 500

/** 只接受真正的布尔作答结果；其它一律视为「未知事件」 */
function isBooleanOutcome(isCorrect) {
  return isCorrect === true || isCorrect === false
}

/**
 * 归一化 pL（与公式层一致的 0.01~0.99 夹取）
 */
function clampPL(pL) {
  return Math.max(0.01, Math.min(0.99, pL))
}

/**
 * 构造一条掌握度历史事件
 *
 * ST-P0-04：eventType 必须由**本次作答结果**决定，不能靠「新旧 pL 差值 > 0」反推 ——
 * 差值在写入后计算时恒为 0（旧代码就是用被覆盖后的对象去相减），正确作答会被判成 incorrect。
 * pLBefore / pLDelta 显式记录，供心流通道（getRecentPLDelta）与审计使用。
 */
function buildHistoryEntry({ nodeId, pLBefore, pLAfter, pLDelta, isCorrect, eventType: explicitEventType, eventId }) {
  const delta = Number.isFinite(pLDelta) ? pLDelta : (Number.isFinite(pLAfter) && Number.isFinite(pLBefore) ? pLAfter - pLBefore : 0)
  let eventType
  if (explicitEventType === 'correct' || explicitEventType === 'incorrect') {
    eventType = explicitEventType
  } else if (typeof isCorrect === 'boolean') {
    eventType = isCorrect ? 'correct' : 'incorrect'
  } else {
    eventType = delta > 0 ? 'correct' : 'incorrect'
  }
  return {
    id: eventId || generateId(),
    nodeId: String(nodeId),
    updatedAt: new Date().toISOString(),
    pL: pLAfter,
    pLBefore,
    pLDelta: delta,
    eventType,
  }
}

/** 幂等键：显式 eventId 优先，否则用调用方传的 reviewKey，再次退化为「节点+方向+时间窗」 */
function resolveEventId(nodeId, isCorrect, options = {}) {
  if (options.eventId) return String(options.eventId)
  if (options.reviewKey) return `bkt:${nodeId}:${options.reviewKey}`
  return null
}

export const createBktSlice = (set, get) => ({
  // ==================== State ====================
  bktParams: {},                    // { [nodeId]: BKTParams }
  bktHistory: [],                   // BKT event history
  bktWorker: null,                  // Web Worker reference
  isWorkerReady: false,             // Worker initialization status
  pendingUpdates: [],               // Queue of updates to sync

  // ==================== Worker Management ====================

  /**
   * Initialize BKT Web Worker
   */
  initBKTWorker: () => {
    try {
      const worker = new Worker(
        new URL('../../workers/bkt.worker.js', import.meta.url),
        { type: 'module' }
      )

      worker.onmessage = (e) => {
        const { type, payload } = e.data

        switch (type) {
          case 'updateResult': {
            const { nodeId, updatedParams } = payload
            const state = get()
            const key = String(nodeId)

            // ST-P0-04：先取旧值再写新值。旧代码先覆盖 currentParams[key] 再做差值，
            // 差值恒为 0 → eventType 恒被判成 incorrect。
            const previousParams = state.bktParams[key] || {}
            const pLBefore = Number.isFinite(payload.pLBefore)
              ? payload.pLBefore
              : (previousParams.pL ?? previousParams.pL0 ?? BKT_DEFAULTS.pL0)
            const pLAfter = updatedParams.pL
            const pLDelta = Number.isFinite(payload.pLDelta) ? payload.pLDelta : pLAfter - pLBefore

            const dedupeKey = payload.eventId ? String(payload.eventId) : null
            if (dedupeKey && state.bktHistory.some(h => h.id === dedupeKey)) break

            const currentParams = { ...state.bktParams }
            currentParams[key] = {
              ...previousParams,
              ...updatedParams,
            }

            // Record history
            const historyEntry = buildHistoryEntry({
              nodeId: key,
              pLBefore,
              pLAfter,
              pLDelta,
              isCorrect: payload.eventType === 'correct' ? true
                : payload.eventType === 'incorrect' ? false
                  : updatedParams.totalCorrect > (previousParams.totalCorrect || 0),
              eventType: payload.eventType,
              eventId: dedupeKey || generateId(),
            })

            const bktHistory = [...state.bktHistory, historyEntry].slice(-BKT_HISTORY_LIMIT)

            set({
              bktParams: currentParams,
              bktHistory,
            })

            // Persist to DB
            db.bktParams.put({
              id: generateId(),
              nodeId: String(nodeId),
              ...updatedParams,
              updatedAt: new Date().toISOString(),
            }).catch(err => console.warn('[DB] bktParams.put 失败:', err))

            db.bktHistory.put(historyEntry).catch(err =>
              console.warn('[DB] bktHistory.put 失败:', err)
            )

            break
          }

          case 'initResult': {
            const { nodeId, params } = payload
            const state = get()
            const currentParams = { ...state.bktParams }
            currentParams[String(nodeId)] = { ...params, eventIds: [] }
            set({ bktParams: currentParams })

            db.bktParams.put({
              id: generateId(),
              nodeId: String(nodeId),
              ...params,
            }).catch(err => console.warn('[DB] bktParams.put 失败:', err))

            break
          }

          case 'calibrateResult': {
            const { nodeId, pT } = payload
            const state = get()
            const currentParams = { ...state.bktParams }

            if (currentParams[String(nodeId)]) {
              currentParams[String(nodeId)] = {
                ...currentParams[String(nodeId)],
                pT,
                lastFlowScore: state.currentFlowSession?.flowScore,
              }
              set({ bktParams: currentParams })
            }

            break
          }

          case 'batchResult': {
            const { results } = payload
            const state = get()
            const currentParams = { ...state.bktParams }
            const newHistoryEntries = []

            results.forEach(r => {
              const key = String(r.nodeId)
              // ST-P0-04：旧值必须在覆盖前读取
              const previous = currentParams[key] || {}
              const pLBefore = Number.isFinite(r.pLBefore)
                ? r.pLBefore
                : (previous.pL ?? previous.pL0 ?? BKT_DEFAULTS.pL0)
              const pLAfter = r.updatedParams.pL
              const pLDelta = Number.isFinite(r.pLDelta) ? r.pLDelta : pLAfter - pLBefore

              currentParams[key] = {
                ...previous,
                ...r.updatedParams,
              }

              newHistoryEntries.push(buildHistoryEntry({
                nodeId: key,
                pLBefore,
                pLAfter,
                pLDelta,
                isCorrect: r.eventType === 'correct' ? true
                  : r.eventType === 'incorrect' ? false
                    : r.updatedParams.totalCorrect > (previous.totalCorrect || 0),
                eventType: r.eventType,
              }))
            })

            const bktHistory = [...state.bktHistory, ...newHistoryEntries].slice(-500)

            set({ bktParams: currentParams, bktHistory })

            // Bulk persist params
            const entries = results.map(r => ({
              id: generateId(),
              nodeId: String(r.nodeId),
              ...r.updatedParams,
              updatedAt: new Date().toISOString(),
            }))
            db.bktParams.bulkPut(entries).catch(err =>
              console.warn('[DB] bktParams.bulkPut 失败:', err)
            )

            // Persist history entries
            newHistoryEntries.forEach(entry => {
              db.bktHistory.put(entry).catch(err =>
                console.warn('[DB] bktHistory.put 失败:', err)
              )
            })

            break
          }

          case 'error': {
            console.error('[BKT Worker] Error:', payload.message)
            break
          }
        }
      }

      worker.onerror = (err) => {
        console.error('[BKT Worker] Worker error:', err)
        set({ isWorkerReady: false })
      }

      set({ bktWorker: worker, isWorkerReady: true })
      return worker
    } catch (err) {
      console.error('[BKT Slice] Worker 初始化失败:', err)
      set({ isWorkerReady: false })
      return null
    }
  },

  // ==================== BKT Operations ====================

  /**
   * Update BKT for a node after an answer
   *
   * ST-P0-04：返回值统一为结果对象（{ success, viaWorker, duplicate, params|queued }），
   * 不再对同一次调用有时返回参数对象、有时返回 undefined —— 调用方（复习页 / 错题复测 /
   * 试卷批改）需要靠它判断掌握度到底有没有被写进 store。
   * 同步与 Worker 两条路径都必须写 bktHistory 并落 IndexedDB。
   *
   * @param {string} nodeId
   * @param {boolean} isCorrect - 必须是布尔；其它值按「未知事件」拒绝，不猜
   * @param {Object} [options] - { flowScore, useWorker, eventId, reviewKey }
   */
  updateBKT: (nodeId, isCorrect, options = {}) => {
    const key = nodeId === null || nodeId === undefined ? '' : String(nodeId)
    if (!key) {
      console.warn('[BKT] 忽略缺少 nodeId 的作答结果')
      return { success: false, error: 'INVALID_NODE_ID' }
    }
    if (!isBooleanOutcome(isCorrect)) {
      console.warn('[BKT] 忽略未知事件类型（isCorrect 非布尔）:', typeof isCorrect)
      return { success: false, error: 'INVALID_EVENT' }
    }

    const { bktWorker, isWorkerReady, bktParams } = get()
    const currentParams = bktParams[key] || initBKTParams()
    const eventId = resolveEventId(key, isCorrect, options)

    // 幂等：同一事件重复投递不再推进掌握度
    if (eventId) {
      const applied = Array.isArray(currentParams.eventIds) ? currentParams.eventIds : []
      if (applied.includes(eventId)) {
        return { success: true, duplicate: true, eventId, params: currentParams }
      }
    }

    if (isWorkerReady && bktWorker && options.useWorker !== false) {
      // Use Web Worker
      bktWorker.postMessage({
        type: 'updateBKT',
        payload: {
          nodeId: key,
          isCorrect,
          currentParams,
          flowScore: options.flowScore,
          eventId,
        },
      })
      return { success: true, queued: true, viaWorker: true, eventId }
    }

    // Synchronous fallback
    const params = {
      pL: currentParams.pL ?? currentParams.pL0 ?? BKT_DEFAULTS.pL0,
      pS: currentParams.pS ?? BKT_DEFAULTS.pS,
      pG: currentParams.pG ?? BKT_DEFAULTS.pG,
      pT: currentParams.pT ?? BKT_DEFAULTS.pT,
    }
    const pLBefore = params.pL

    let { pLPosterior, pLNew } = calcBKTUpdate(params, isCorrect)

    // Flow calibration
    let calibratedPT = params.pT
    if (options.flowScore !== undefined && options.flowScore !== null) {
      calibratedPT = calibratePTWithFlow(params.pT, options.flowScore)
      pLNew = pLPosterior + (1 - pLPosterior) * Math.max(0.01, Math.min(0.99, calibratedPT))
    }

    const pLAfter = clampPL(pLNew)
    const appliedEventIds = eventId
      ? [...(Array.isArray(currentParams.eventIds) ? currentParams.eventIds : []), eventId].slice(-100)
      : (currentParams.eventIds || [])

    const updatedParams = {
      ...currentParams,
      pL: pLAfter,
      pT: calibratedPT,
      totalAttempts: (currentParams.totalAttempts || 0) + 1,
      totalCorrect: (currentParams.totalCorrect || 0) + (isCorrect ? 1 : 0),
      eventIds: appliedEventIds,
      updatedAt: new Date().toISOString(),
    }

    const historyEntry = buildHistoryEntry({
      nodeId: key,
      pLBefore,
      pLAfter,
      pLDelta: pLAfter - pLBefore,
      isCorrect,
      eventId: eventId || generateId(),
    })

    // 一次 set 同时写参数与历史（旧代码只写参数，刷新后历史缺口）
    set({
      bktParams: { ...get().bktParams, [key]: updatedParams },
      bktHistory: [...get().bktHistory, historyEntry].slice(-BKT_HISTORY_LIMIT),
    })

    // Persist（参数按主键 nodeId 覆盖；历史按事件 id 追加）
    db.bktParams.put({
      id: generateId(),
      nodeId: key,
      ...updatedParams,
    }).catch(err => console.warn('[DB] bktParams.put 失败:', err))

    db.bktHistory.put(historyEntry).catch(err =>
      console.warn('[DB] bktHistory.put 失败:', err)
    )

    return { success: true, viaWorker: false, duplicate: false, eventId: eventId || historyEntry.id, params: updatedParams, historyEntry }
  },

  /**
   * Batch update BKT for multiple nodes
   */
  batchUpdateBKT: (items) => {
    const list = Array.isArray(items) ? items : []
    const { bktWorker, isWorkerReady, bktParams } = get()

    // ST-P0-04：批量入口同样拒绝未知事件（旧代码把非布尔当作 false 静默记账）
    const validItems = []
    const rejected = []
    list.forEach(item => {
      const key = item && item.nodeId !== null && item.nodeId !== undefined ? String(item.nodeId) : ''
      if (!key || !isBooleanOutcome(item.isCorrect)) {
        rejected.push(item && item.nodeId !== undefined ? String(item.nodeId) : '')
        return
      }
      validItems.push({ ...item, nodeId: key })
    })

    if (validItems.length === 0) {
      return { success: false, error: 'INVALID_EVENT', updated: 0, rejected }
    }

    if (isWorkerReady && bktWorker) {
      bktWorker.postMessage({
        type: 'batchUpdate',
        payload: {
          items: validItems.map(item => ({
            nodeId: item.nodeId,
            isCorrect: item.isCorrect,
            currentParams: bktParams[item.nodeId] || initBKTParams(),
            flowScore: item.flowScore,
          })),
        },
      })
      return { success: true, queued: true, viaWorker: true, updated: validItems.length, rejected }
    }

    // Synchronous fallback
    const paramsCopy = { ...bktParams }
    const newHistoryEntries = []
    validItems.forEach(item => {
      const currentParams = paramsCopy[item.nodeId] || initBKTParams()
      const params = {
        pL: currentParams.pL ?? currentParams.pL0 ?? BKT_DEFAULTS.pL0,
        pS: currentParams.pS ?? BKT_DEFAULTS.pS,
        pG: currentParams.pG ?? BKT_DEFAULTS.pG,
        pT: currentParams.pT ?? BKT_DEFAULTS.pT,
      }
      const pLBefore = params.pL
      const { pLNew } = calcBKTUpdate(params, item.isCorrect)
      const pLAfter = clampPL(pLNew)

      paramsCopy[item.nodeId] = {
        ...currentParams,
        pL: pLAfter,
        totalAttempts: (currentParams.totalAttempts || 0) + 1,
        totalCorrect: (currentParams.totalCorrect || 0) + (item.isCorrect ? 1 : 0),
        updatedAt: new Date().toISOString(),
      }

      newHistoryEntries.push(buildHistoryEntry({
        nodeId: item.nodeId,
        pLBefore,
        pLAfter,
        pLDelta: pLAfter - pLBefore,
        isCorrect: item.isCorrect,
      }))
    })

    const bktHistory = [...get().bktHistory, ...newHistoryEntries].slice(-BKT_HISTORY_LIMIT)
    set({ bktParams: paramsCopy, bktHistory })

    db.bktParams.bulkPut(Object.entries(paramsCopy).map(([nodeId, p]) => ({
      id: generateId(),
      nodeId: String(nodeId),
      ...p,
    }))).catch(err => console.warn('[DB] bktParams.bulkPut 失败:', err))

    newHistoryEntries.forEach(entry => {
      db.bktHistory.put(entry).catch(err => console.warn('[DB] bktHistory.put 失败:', err))
    })

    return { success: true, viaWorker: false, updated: validItems.length, rejected }
  },

  /**
   * Initialize BKT from SM-2 parameters (cold start)
   */
  initFromSM2: (nodeId, easeFactor, interval) => {
    const priors = sm2ToBktPrio(easeFactor, interval)
    const params = {
      ...priors,
      pL: priors.pL0,
      sm2EaseFactor: easeFactor,
      sm2Interval: interval,
      totalAttempts: 0,
      totalCorrect: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }

    const paramsCopy = { ...get().bktParams }
    paramsCopy[String(nodeId)] = params
    set({ bktParams: paramsCopy })

    db.bktParams.put({
      id: generateId(),
      nodeId: String(nodeId),
      ...params,
    }).catch(err => console.warn('[DB] bktParams.put 失败:', err))

    return params
  },

  // ==================== Queries ====================

  /**
   * Get BKT params for a node
   */
  getBKTForNode: (nodeId) => {
    const { bktParams } = get()
    return bktParams[String(nodeId)] || null
  },

  /**
   * Get P(L) mastery probability for a node
   */
  getProbabilityLearned: (nodeId) => {
    const params = get().bktParams[String(nodeId)]
    return getMasteryProbability(params || BKT_DEFAULTS)
  },

  /**
   * Get BKT diagnostic info for debugging
   */
  getBKTDiagnostics: (nodeId) => {
    const params = get().bktParams[String(nodeId)]
    if (!params) return null
    return {
      pL0: params.pL0,
      pT: params.pT,
      pG: params.pG,
      pS: params.pS,
      pL: params.pL,
      totalAttempts: params.totalAttempts || 0,
      totalCorrect: params.totalCorrect || 0,
    }
  },

  // ==================== Collaboration ====================

  /**
   * Calibrate BKT P(T) with flow score
   * Called from flowSlice.endFlowSession()
   */
  calibrateWithFlow: (nodeId, flowScore) => {
    const { bktWorker, isWorkerReady, bktParams } = get()
    const currentParams = bktParams[String(nodeId)]
    if (!currentParams) return

    const pT = currentParams.pT || BKT_DEFAULTS.pT

    if (isWorkerReady && bktWorker) {
      bktWorker.postMessage({
        type: 'calibrateFlow',
        payload: { nodeId: String(nodeId), pT, flowScore },
      })
    } else {
      const calibratedPT = calibratePTWithFlow(pT, flowScore)
      const paramsCopy = { ...bktParams }
      if (paramsCopy[String(nodeId)]) {
        paramsCopy[String(nodeId)] = {
          ...paramsCopy[String(nodeId)],
          pT: calibratedPT,
          lastFlowScore: flowScore,
        }
        set({ bktParams: paramsCopy })
      }
    }
  },

  // ==================== Skill Tree & Flow Channel ====================

  /**
   * 构建技能树数据：聚合 BKT 参数 + 知识图谱节点
   * @returns {Array<{id, label, group, category, difficultyLevel, pL, tier, isMastered, totalAttempts}>}
   */
  getSkillTreeData: () => {
    const { bktParams } = get()
    // 跨 slice 读取知识图谱数据
    const graphNodes = get().graphNodes || []
    const graphLinks = get().graphLinks || []

    // 从 prerequisite 关系中计算层级（拓扑排序）
    const prereqLinks = graphLinks.filter(l => l.linkType === 'prerequisite' || (l.source && l.target && !l.linkType))
    const inDegree = {}
    const adjacency = {}
    graphNodes.forEach(n => { inDegree[n.id] = 0; adjacency[n.id] = [] })
    prereqLinks.forEach(l => {
      const src = String(l.source?.id ?? l.source)
      const tgt = String(l.target?.id ?? l.target)
      if (adjacency[src] && inDegree[tgt] !== undefined) {
        adjacency[src].push(tgt)
        inDegree[tgt] = (inDegree[tgt] || 0) + 1
      }
    })

    // Kahn 拓扑排序 → 计算深度
    const depths = {}
    const queue = []
    Object.entries(inDegree).forEach(([id, deg]) => {
      if (deg === 0) { queue.push(id); depths[id] = 0 }
    })
    let maxDepth = 0
    while (queue.length > 0) {
      const current = queue.shift()
      ;(adjacency[current] || []).forEach(neighbor => {
        inDegree[neighbor]--
        if (inDegree[neighbor] === 0) {
          depths[neighbor] = (depths[current] || 0) + 1
          maxDepth = Math.max(maxDepth, depths[neighbor])
          queue.push(neighbor)
        }
      })
    }
    // 未覆盖的节点（孤立或循环）归到 tier 0
    graphNodes.forEach(n => {
      if (depths[n.id] === undefined) depths[n.id] = 0
    })

    return graphNodes.map(node => {
      const params = bktParams[String(node.id)]
      const pL = params?.pL ?? params?.pL0 ?? 0.15
      return {
        id: node.id,
        label: node.label,
        group: node.group,
        category: node.category,
        difficultyLevel: node.difficultyLevel,
        pL,
        tier: depths[node.id] ?? 0,
        maxTier: maxDepth,
        isMastered: pL >= 0.85,
        totalAttempts: params?.totalAttempts ?? 0,
        totalCorrect: params?.totalCorrect ?? 0,
      }
    }).sort((a, b) => a.tier - b.tier || b.pL - a.pL)
  },

  /**
   * 获取特定节点最近 N 次 P(L) 变化值（用于心流通道检测）
   * @param {string} nodeId
   * @param {number} [n=5]
   * @returns {number[]} P(L) deltas
   */
  getRecentPLDelta: (nodeId, n = 5) => {
    const { bktHistory } = get()
    const nodeHistory = bktHistory
      .filter(h => h.nodeId === String(nodeId))
      .slice(-(n + 1))

    if (nodeHistory.length < 2) return []
    const deltas = []
    for (let i = 1; i < nodeHistory.length; i++) {
      deltas.push(nodeHistory[i].pL - nodeHistory[i - 1].pL)
    }
    return deltas
  },

  // ==================== Persistence ====================

  /**
   * Sync BKT params to IndexedDB
   */
  syncBKTToDB: async () => {
    const { bktParams } = get()
    try {
      const entries = Object.entries(bktParams).map(([nodeId, params]) => ({
        id: generateId(),
        nodeId: String(nodeId),
        ...params,
      }))
      await db.bktParams.bulkPut(entries)
      return true
    } catch (err) {
      console.error('[BKT Slice] syncBKTToDB 失败:', err)
      return false
    }
  },

  /**
   * Load BKT params from IndexedDB
   */
  loadBKTFromDB: async () => {
    try {
      const allParams = await db.bktParams.toArray()
      // 历史按时间排序：dexie 的 toArray 顺序不保证，刷新后 getRecentPLDelta 会读到乱序增量
      const history = (await db.bktHistory.toArray() || [])
        .slice()
        .sort((a, b) => String(a.updatedAt || '').localeCompare(String(b.updatedAt || '')))

      const paramsMap = {}
      allParams.forEach(p => {
        paramsMap[String(p.nodeId)] = p
      })

      set({
        bktParams: paramsMap,
        bktHistory: history || [],
      })
      return { success: true, source: 'indexedDB' }
    } catch (err) {
      console.warn('[DB] loadBKTFromDB 失败:', err)
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },

  /**
   * Clean up worker on unmount
   */
  terminateBKTWorker: () => {
    const { bktWorker } = get()
    if (bktWorker) {
      bktWorker.terminate()
      set({ bktWorker: null, isWorkerReady: false })
    }
  },
})
