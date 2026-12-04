/**
 * BKT Slice — Bayesian Knowledge Tracing 参数管理
 * Web Worker 通信 + IndexedDB 持久化
 */
import { db } from '../../db/db.js'
import { BKT_DEFAULTS, sm2ToBktPrio, calcBKTUpdate, calibratePTWithFlow, initBKTParams, getMasteryProbability } from '../../utils/bktFormulas.js'

import { generateId } from '../../utils/id.js'
import { planMasteryWrites, toSkipDiagnostic } from '../../utils/mastery.js'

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

/** store 里的 BKT 参数 → calcBKTUpdate 需要的完整参数（缺字段时回落默认值） */
function toBktStateParams(params) {
  const base = params || {}
  return {
    pL: base.pL ?? base.pL0 ?? BKT_DEFAULTS.pL0,
    pS: base.pS ?? BKT_DEFAULTS.pS,
    pG: base.pG ?? BKT_DEFAULTS.pG,
    pT: base.pT ?? BKT_DEFAULTS.pT,
    pL0: base.pL0 ?? BKT_DEFAULTS.pL0,
    totalAttempts: base.totalAttempts || 0,
    totalCorrect: base.totalCorrect || 0,
  }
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
  // ST-P0-04b：最近一次「条目 → BKT」记账结果（写入 / 未写入原因），供诊断。不含任何题干预文本。
  masterySyncLog: { writes: [], skips: [], at: null },

  // ==================== Worker Management ====================

  /**
   * Initialize BKT Web Worker
   */
  initBKTWorker: () => {
    // ST-REL-13：幂等。应用启动时调用一次，但 StrictMode 双执行、
    // 热更新、以及多处调用都可能重复进来；不判断就会留下多个 Worker，
    // 每条 updateBKT 被多个 Worker 各算一遍、各回写一次历史。
    const existing = get().bktWorker
    if (existing && get().isWorkerReady) return existing

    // 非浏览器环境（SSR / 纯 Node 测试）没有 Worker 构造器：直接回落同步路径，
    // 不在这里抛错，保持 fallback 语义。
    if (typeof Worker === 'undefined') {
      set({ isWorkerReady: false })
      return null
    }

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
                // ST-P0-04b：批量路径也要带幂等键，否则重复批改会无键追加历史
                eventId: r.eventId ? String(r.eventId) : undefined,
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
    const replaceParams = options.replace === true && options.params && typeof options.params === 'object'
      ? options.params
      : null

    // 幂等：同一事件重复投递不再推进掌握度
    if (eventId) {
      const applied = Array.isArray(currentParams.eventIds) ? currentParams.eventIds : []
      if (applied.includes(eventId)) {
        return { success: true, duplicate: true, eventId, params: currentParams }
      }
    }

    if (isWorkerReady && bktWorker && options.useWorker !== false) {
      // Use Web Worker
      const postedParams = replaceParams ? { ...currentParams, replacedParams: replaceParams } : currentParams
      bktWorker.postMessage({
        type: 'updateBKT',
        payload: {
          nodeId: key,
          isCorrect,
          currentParams: postedParams,
          flowScore: options.flowScore,
          eventId,
          replace: options.replace === true,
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
    // ST-P0-04b：预计算写入模式的「旧值」是调用方算出的 pLBefore，不是当前 pL
    const pLBefore = replaceParams && Number.isFinite(replaceParams.pLBefore)
      ? replaceParams.pLBefore
      : params.pL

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

    const updatedParams = replaceParams
      ? { ...currentParams, ...replaceParams, eventIds: appliedEventIds, updatedAt: new Date().toISOString() }
      : {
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
      pLAfter: updatedParams.pL,
      pLDelta: updatedParams.pL - pLBefore,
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
            // 预计算路径：调用方已算好最终参数，Worker 不再二次推进
            finalParams: item.finalParams,
            eventId: item.eventId ? String(item.eventId) : null,
            currentParams: bktParams[item.nodeId] || initBKTParams(),
            flowScore: item.flowScore,
          })),
        },
      })
      return { success: true, queued: true, viaWorker: true, updated: validItems.length, rejected, duplicates: [] }
    }

    // Synchronous fallback
    const paramsCopy = { ...bktParams }
    const newHistoryEntries = []
    const duplicates = []
    validItems.forEach(item => {
      const currentParams = paramsCopy[item.nodeId] || initBKTParams()

      // ST-P0-04b：预计算写入（finalParams + eventId）。幂等先查 eventId，不重复推进。
      if (item.finalParams) {
        const eventId = item.eventId ? String(item.eventId) : null
        const applied = Array.isArray(currentParams.eventIds) ? currentParams.eventIds : []
        if (eventId && applied.includes(eventId)) {
          duplicates.push(eventId)
          return
        }
        const pLBefore = Number.isFinite(item.finalParams.pLBefore)
          ? item.finalParams.pLBefore
          : (currentParams.pL ?? currentParams.pL0 ?? BKT_DEFAULTS.pL0)
        const merged = {
          ...currentParams,
          ...item.finalParams,
          eventIds: eventId ? [...applied, eventId].slice(-100) : applied,
          updatedAt: new Date().toISOString(),
        }
        paramsCopy[item.nodeId] = merged
        newHistoryEntries.push(buildHistoryEntry({
          nodeId: item.nodeId,
          pLBefore,
          pLAfter: merged.pL,
          pLDelta: merged.pL - pLBefore,
          isCorrect: item.isCorrect,
          eventId: eventId || undefined,
        }))
        return
      }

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

    return { success: true, viaWorker: false, updated: validItems.length - duplicates.length, rejected, duplicates }
  },

  /**
   * ST-P0-04b：把「已确认的作答结果」按来源记账进 BKT。
   *
   * 规则（与 docs/MASTERY.md 一致，改行为前先改文档）：
   *  1. 只有 isCorrect 是显式布尔才算确认结果；null / undefined / 评分失败一律不写。
   *  2. knowledgePointIds 只按明确 id 匹配 state.graphNodes；不做名称/标签模糊匹配，不自动建节点。
   *  3. 只在**唯一**有效节点时写入；零节点 / 全部无效 / 多节点都只记一条跳过诊断。
   *  4. eventId = bkt:<source>:<itemId>:<round>:<nodeId>；同一事件重复提交不二次推进。
   *
   * @param {Array<{ source, itemId, round, isCorrect, knowledgePointIds }>} entries
   * @returns {{ writes: Array, skips: Array<{itemId, source, nodeIds, reason}> }}
   */
  recordConfirmedAnswer: (entries) => {
    const { graphNodes, bktParams, bktHistory } = get()
    const { writes, skips } = planMasteryWrites(entries, graphNodes)

    const nextParams = { ...bktParams }
    const historyEntries = []
    const appliedWrites = []

    writes.forEach(plan => {
      const key = plan.nodeId
      const current = toBktStateParams(nextParams[key])
      const eventIds = Array.isArray(nextParams[key]?.eventIds) ? [...nextParams[key].eventIds] : []
      if (eventIds.includes(plan.eventId)) return // 幂等：同一事件不二次推进

      const pLBefore = current.pL
      const { pLNew } = calcBKTUpdate(current, plan.isCorrect)
      const pLAfter = clampPL(pLNew)

      nextParams[key] = {
        ...(nextParams[key] || {}),
        pL: pLAfter,
        pT: current.pT,
        pG: current.pG,
        pS: current.pS,
        pL0: current.pL0,
        totalAttempts: current.totalAttempts + 1,
        totalCorrect: current.totalCorrect + (plan.isCorrect ? 1 : 0),
        eventIds: [...eventIds, plan.eventId].slice(-100),
        updatedAt: new Date().toISOString(),
      }

      historyEntries.push(buildHistoryEntry({
        nodeId: key,
        pLBefore,
        pLAfter,
        pLDelta: pLAfter - pLBefore,
        isCorrect: plan.isCorrect,
        eventId: plan.eventId,
      }))

      appliedWrites.push({
        source: plan.source,
        itemId: plan.itemId,
        nodeId: key,
        eventId: plan.eventId,
        isCorrect: plan.isCorrect,
        pLBefore,
        pL: pLAfter,
      })
    })

    if (appliedWrites.length > 0) {
      // 掌握度同时投影到 graphNodes.mastery：统计页 / 今日页读的是这个字段，
      // 而权威值存在 bktParams.pL，两者不同步会让「知识掌握率」恒为 0%。
      // 阈值口径与 services/learningProgress.js 的 0.8、appSlice 的 0.7 各自独立使用，
      // 这里只搬运 pL 本身，不做任何判定。
      const nextGraphNodes = Array.isArray(graphNodes)
        ? graphNodes.map(n => (appliedWrites.some(w => w.nodeId === n.id)
          ? { ...n, mastery: nextParams[n.id]?.pL }
          : n))
        : graphNodes

      set({
        bktParams: nextParams,
        bktHistory: [...bktHistory, ...historyEntries].slice(-BKT_HISTORY_LIMIT),
        graphNodes: nextGraphNodes,
      })
      appliedWrites.forEach(w => {
        db.bktParams.put({ id: generateId(), nodeId: w.nodeId, ...nextParams[w.nodeId] })
          .catch(err => console.warn('[DB] bktParams.put 失败:', err))
        db.graphNodes.update(w.nodeId, { mastery: nextParams[w.nodeId]?.pL })
          .catch(err => console.warn('[DB] graphNodes.update 失败:', err))
      })
      historyEntries.forEach(entry => {
        db.bktHistory.put(entry).catch(err => console.warn('[DB] bktHistory.put 失败:', err))
      })
    }

    const skipDiagnostics = skips.map(toSkipDiagnostic)
    if (appliedWrites.length > 0 || skipDiagnostics.length > 0) {
      set({
        masterySyncLog: {
          writes: appliedWrites,
          skips: skipDiagnostics,
          at: new Date().toISOString(),
        },
      })
    }

    return { writes: appliedWrites, skips: skipDiagnostics }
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

      // 一次性回填：把权威的 bktParams.pL 投影到 graphNodes.mastery。
      // 只补缺失/非数值的，不覆盖已有值——避免用旧缓存推翻更新过的掌握度。
      // 整段对「graphNodes 表不存在」完全免疫：loadBKTFromDB 不能因此失败，
      // 也不抢 knowledgeSlice 对 graphNodes 的所有权，只在成功回填时合并 mastery 字段。
      let backfilled = 0
      let projectedNodes = null
      try {
        const nodes = await db.graphNodes.toArray()
        const stale = nodes.filter(n => {
          const pL = paramsMap[String(n.id)]?.pL
          return typeof pL === 'number' && typeof n.mastery !== 'number'
        })
        if (stale.length > 0) {
          await db.transaction('rw', db.graphNodes, async () => {
            for (const n of stale) {
              await db.graphNodes.update(n.id, { mastery: paramsMap[String(n.id)].pL })
            }
          })
          backfilled = stale.length
        }
        projectedNodes = (await db.graphNodes.toArray()).map(n => {
          const pL = paramsMap[String(n.id)]?.pL
          return typeof n.mastery === 'number' || typeof pL !== 'number'
            ? n
            : { ...n, mastery: pL }
        })
      } catch (err) {
        console.warn('[BKT] graphNodes.mastery 回填跳过（不影响 BKT 本身）:', err?.message || err)
      }

      set({
        bktParams: paramsMap,
        bktHistory: history || [],
        ...(projectedNodes ? { graphNodes: projectedNodes } : {}),
      })
      return { success: true, source: 'indexedDB', backfilled }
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
