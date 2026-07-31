/**
 * BKT Slice — Bayesian Knowledge Tracing 参数管理
 * Web Worker 通信 + IndexedDB 持久化
 */
import { db } from '../../db/db.js'
import { BKT_DEFAULTS, sm2ToBktPrio, calcBKTUpdate, calibratePTWithFlow, initBKTParams, getMasteryProbability } from '../../utils/bktFormulas.js'
import ADAPTIVE_CONFIG from '../../config/env.js'

import { generateId } from '../../utils/id.js'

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
            const { nodeId, updatedParams, pLDelta } = payload
            const state = get()
            const currentParams = { ...state.bktParams }

            currentParams[String(nodeId)] = {
              ...(currentParams[String(nodeId)] || {}),
              ...updatedParams,
            }

            // Record history
            const historyEntry = {
              id: generateId(),
              nodeId: String(nodeId),
              updatedAt: new Date().toISOString(),
              pL: updatedParams.pL,
              eventType: updatedParams.pL - (currentParams[String(nodeId)]?.pL || 0.5) > 0 ? 'correct' : 'incorrect',
            }

            const bktHistory = [...state.bktHistory, historyEntry].slice(-500)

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
            currentParams[String(nodeId)] = params
            set({ bktParams: currentParams })

            db.bktParams.put({
              id: generateId(),
              nodeId: String(nodeId),
              ...params,
            }).catch(err => console.warn('[DB] bktParams.put 失败:', err))

            break
          }

          case 'calibrateResult': {
            const { nodeId, pT, calibrationFactor } = payload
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
              const oldPL = currentParams[String(r.nodeId)]?.pL || 0.5
              currentParams[String(r.nodeId)] = {
                ...(currentParams[String(r.nodeId)] || {}),
                ...r.updatedParams,
              }

              newHistoryEntries.push({
                id: generateId(),
                nodeId: String(r.nodeId),
                updatedAt: new Date().toISOString(),
                pL: r.updatedParams.pL,
                eventType: r.updatedParams.pL - oldPL > 0 ? 'correct' : 'incorrect',
              })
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
   * @param {string} nodeId
   * @param {boolean} isCorrect
   * @param {Object} [options] - { flowScore, useWorker }
   */
  updateBKT: (nodeId, isCorrect, options = {}) => {
    const { bktWorker, isWorkerReady, bktParams } = get()
    const currentParams = bktParams[String(nodeId)] || initBKTParams()

    if (isWorkerReady && bktWorker && options.useWorker !== false) {
      // Use Web Worker
      bktWorker.postMessage({
        type: 'updateBKT',
        payload: {
          nodeId: String(nodeId),
          isCorrect,
          currentParams,
          flowScore: options.flowScore,
        },
      })
    } else {
      // Synchronous fallback
      const params = {
        pL: currentParams.pL ?? currentParams.pL0 ?? BKT_DEFAULTS.pL0,
        pS: currentParams.pS ?? BKT_DEFAULTS.pS,
        pG: currentParams.pG ?? BKT_DEFAULTS.pG,
        pT: currentParams.pT ?? BKT_DEFAULTS.pT,
      }

      let { pLPosterior, pLNew } = calcBKTUpdate(params, isCorrect)

      // Flow calibration
      let calibratedPT = params.pT
      if (options.flowScore !== undefined && options.flowScore !== null) {
        calibratedPT = calibratePTWithFlow(params.pT, options.flowScore)
        pLNew = pLPosterior + (1 - pLPosterior) * Math.max(0.01, Math.min(0.99, calibratedPT))
      }

      const updatedParams = {
        ...currentParams,
        pL: Math.max(0.01, Math.min(0.99, pLNew)),
        pT: calibratedPT,
        totalAttempts: (currentParams.totalAttempts || 0) + 1,
        totalCorrect: (currentParams.totalCorrect || 0) + (isCorrect ? 1 : 0),
        updatedAt: new Date().toISOString(),
      }

      const paramsCopy = { ...bktParams }
      paramsCopy[String(nodeId)] = updatedParams
      set({ bktParams: paramsCopy })

      // Persist
      db.bktParams.put({
        id: generateId(),
        nodeId: String(nodeId),
        ...updatedParams,
      }).catch(err => console.warn('[DB] bktParams.put 失败:', err))

      return updatedParams
    }
  },

  /**
   * Batch update BKT for multiple nodes
   */
  batchUpdateBKT: (items) => {
    const { bktWorker, isWorkerReady, bktParams } = get()

    if (isWorkerReady && bktWorker) {
      bktWorker.postMessage({
        type: 'batchUpdate',
        payload: {
          items: items.map(item => ({
            nodeId: String(item.nodeId),
            isCorrect: item.isCorrect,
            currentParams: bktParams[String(item.nodeId)] || initBKTParams(),
            flowScore: item.flowScore,
          })),
        },
      })
    } else {
      // Synchronous fallback
      const paramsCopy = { ...bktParams }
      items.forEach(item => {
        const currentParams = paramsCopy[String(item.nodeId)] || initBKTParams()
        const params = {
          pL: currentParams.pL ?? currentParams.pL0 ?? BKT_DEFAULTS.pL0,
          pS: currentParams.pS ?? BKT_DEFAULTS.pS,
          pG: currentParams.pG ?? BKT_DEFAULTS.pG,
          pT: currentParams.pT ?? BKT_DEFAULTS.pT,
        }
        const { pLNew } = calcBKTUpdate(params, item.isCorrect)
        paramsCopy[String(item.nodeId)] = {
          ...currentParams,
          pL: Math.max(0.01, Math.min(0.99, pLNew)),
          totalAttempts: (currentParams.totalAttempts || 0) + 1,
          totalCorrect: (currentParams.totalCorrect || 0) + (item.isCorrect ? 1 : 0),
          updatedAt: new Date().toISOString(),
        }
      })
      set({ bktParams: paramsCopy })
    }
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
      const history = await db.bktHistory.toArray()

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
