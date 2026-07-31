/**
 * Path Slice — 自适应学习路径管理
 * ZPD 节点发现、DAG 依赖、路径推荐
 */
import { saveDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { bfsFromMastered, filterByZPD, calculateZpdScore, topologicalSort, detectCycle } from '../../utils/graphAlgorithms.js'
import ADAPTIVE_CONFIG from '../../config/env.js'
import { generateId } from '../../utils/id.js'

export const createPathSlice = (set, get) => ({
  // ==================== State ====================
  pathRecommendations: [],
  pathRecommendationsLoading: false,
  pathRecommendationsError: null,
  dagViewMode: 'hierarchical',         // 'hierarchical' | 'force-directed'
  dagSelectedNodeId: null,
  dagZpdHighlight: true,
  dagMasteryFilter: 0,                 // 0-100 slider
  pathNodeStatusMap: {},               // { nodeId: 'mastered' | 'zpd' | 'unlocked' | 'locked' }
  graphMigrationStatus: 'idle',        // 'idle' | 'pending' | 'migrating' | 'done' | 'error'

  // ==================== ZPD Path ====================

  /**
   * Generate ZPD path recommendations
   * Uses local BFS + ZPD filtering; falls back to API if needed
   */
  generateZpdPath: async (masteredNodeIds, masteryMap, options = {}) => {
    set({ pathRecommendationsLoading: true, pathRecommendationsError: null })

    try {
      const { graphNodes, graphLinks } = get()
      const nodes = graphNodes || []
      const edges = graphLinks || []

      const energyLevel = options.energyLevel || 3
      const habitStrength = options.habitStrength || 0.5
      const limit = options.limit || ADAPTIVE_CONFIG.ZPD_MAX_RECOMMENDATIONS

      // BFS from mastered nodes
      const reachableIds = bfsFromMastered(nodes, edges, masteredNodeIds)

      // ZPD range filtering
      let zpdRange = ADAPTIVE_CONFIG.ZPD_RANGE
      if (energyLevel >= 4) zpdRange = [0.20, 0.80]
      else if (energyLevel <= 2) zpdRange = [0.15, 0.55]

      const zpdIds = filterByZPD(reachableIds, masteryMap, zpdRange)

      // Topological sort for dependency depth
      const { levels } = topologicalSort(nodes, edges)
      const depthMap = {}
      zpdIds.forEach(id => {
        depthMap[id] = levels[String(id)] || 0
      })

      // Habit strength horizon filtering
      const horizonMap = ADAPTIVE_CONFIG.HABIT_HORIZON_MAP
      const horizons = horizonMap[options.habitLevel] || (habitStrength >= 0.8 ? 5 : habitStrength >= 0.4 ? 3 : 1)
      const depthFilteredIds = zpdIds.filter(id => (depthMap[id] || 0) <= horizons)

      // Score and sort
      const scored = depthFilteredIds.map(id => ({
        nodeId: id,
        zpdScore: calculateZpdScore(id, nodes, masteryMap, depthMap[id] || 0),
        dependencyDepth: depthMap[id] || 0,
      }))
      scored.sort((a, b) => b.zpdScore - a.zpdScore)

      // Build recommendations
      const recommendations = scored.slice(0, limit).map(s => {
        const node = nodes.find(n => String(n.id) === String(s.nodeId))
        const prerequisites = edges
          .filter(e => String(e.target) === String(s.nodeId))
          .map(e => String(e.source))

        const prereqLabels = prerequisites
          .map(pid => {
            const n = nodes.find(nn => String(nn.id) === pid)
            return n ? n.label : pid
          })
          .join('、')

        const reason = prereqLabels
          ? `已掌握「${prereqLabels}」，下一步推荐「${node ? node.label : s.nodeId}」`
          : `推荐学习「${node ? node.label : s.nodeId}」`

        return {
          nodeId: s.nodeId,
          label: node ? node.label : s.nodeId,
          zpdScore: s.zpdScore,
          reason,
          dependencyDepth: s.dependencyDepth,
          difficultyLevel: (node && node.difficultyLevel) ? node.difficultyLevel : 3,
          prerequisites,
          masteryProbability: masteryMap[String(s.nodeId)] || 0.5,
          estimatedTimeMin: ((node && node.difficultyLevel) ? node.difficultyLevel : 3) * 10,
        }
      })

      // Update node status map
      const newNodeStatusMap = {}
      nodes.forEach(n => {
        const nid = String(n.id)
        if (masteredNodeIds.includes(nid)) {
          newNodeStatusMap[nid] = 'mastered'
        } else {
          const rec = recommendations.find(r => r.nodeId === nid)
          if (rec) {
            newNodeStatusMap[nid] = 'zpd'
          } else if (reachableIds.includes(nid)) {
            newNodeStatusMap[nid] = 'unlocked'
          } else {
            newNodeStatusMap[nid] = 'locked'
          }
        }
      })

      set({
        pathRecommendations: recommendations,
        pathRecommendationsLoading: false,
        pathNodeStatusMap: newNodeStatusMap,
      })

      // Persist to DB
      const recId = generateId()
      db.pathRecommendations.put({
        id: recId,
        generatedAt: new Date().toISOString(),
        nodes: recommendations.map(r => r.nodeId),
      }).catch(err => console.warn('[DB] pathRecommendations.put 失败:', err))

      return recommendations
    } catch (err) {
      console.error('[PathSlice] generateZpdPath 失败:', err)
      set({
        pathRecommendationsLoading: false,
        pathRecommendationsError: err.message,
      })
      return []
    }
  },

  /**
   * Refresh path recommendations using current state
   */
  refreshPathRecommendations: async () => {
    const state = get()
    const masteredIds = state.graphNodes
      .filter(n => state.pathNodeStatusMap[String(n.id)] === 'mastered')
      .map(n => String(n.id))

    // Build mastery map from BKT params
    const masteryMap = {}
    const bktParams = state.bktParams || {}
    state.graphNodes.forEach(n => {
      const params = bktParams[String(n.id)]
      masteryMap[String(n.id)] = params ? (params.pL ?? params.pL0 ?? 0.5) : 0.5
    })

    const energyLevel = state.getCurrentEnergyLevel ? state.getCurrentEnergyLevel() : 3
    const habitStrength = state.habitStrength?.habitScore || 0.5

    return get().generateZpdPath(masteredIds, masteryMap, { energyLevel, habitStrength })
  },

  // ==================== DAG View ====================

  setDagViewMode: (mode) => {
    set({ dagViewMode: mode })
    saveDataSync('smartstudy_dag_view_mode', mode)
  },

  selectDagNode: (nodeId) => {
    set({ dagSelectedNodeId: nodeId })
  },

  toggleZpdHighlight: () => {
    const v = !get().dagZpdHighlight
    set({ dagZpdHighlight: v })
    saveDataSync('smartstudy_dag_zpd_highlight', v)
  },

  setDagMasteryFilter: (v) => {
    set({ dagMasteryFilter: v })
  },

  // ==================== DAG Migration ====================

  /**
   * Migrate undirected graph links to DAG edges
   * Infers direction from difficulty levels
   */
  migrateToDAG: () => {
    set({ graphMigrationStatus: 'migrating' })
    try {
      const { graphNodes, graphLinks } = get()
      const nodeMap = {}
      graphNodes.forEach(n => { nodeMap[String(n.id)] = n })

      const updatedLinks = graphLinks.map(link => {
        if (link.linkType) return link // already migrated

        const srcNode = nodeMap[String(link.source)]
        const tgtNode = nodeMap[String(link.target)]

        let linkType = 'related'
        let direction = 'bidirectional'

        if (srcNode && tgtNode) {
          const srcDiff = srcNode.difficultyLevel || 3
          const tgtDiff = tgtNode.difficultyLevel || 3

          if (Math.abs(srcDiff - tgtDiff) >= 2) {
            linkType = 'prerequisite'
            direction = 'forward'
          } else if (srcNode.group !== tgtNode.group) {
            linkType = 'hierarchy_parent'
            direction = 'bidirectional'
          }
        }

        return {
          ...link,
          linkType,
          direction,
        }
      })

      set({ graphLinks: updatedLinks, graphMigrationStatus: 'done' })
      saveDataSync('smartstudy_graph_links_v3', updatedLinks)

      // Sync to DB
      db.graphLinks.bulkPut(updatedLinks).catch(err =>
        console.warn('[DB] graphLinks.bulkPut 失败:', err)
      )

      return { success: true, migratedCount: updatedLinks.length }
    } catch (err) {
      console.error('[PathSlice] migrateToDAG 失败:', err)
      set({ graphMigrationStatus: 'error' })
      return { success: false, error: err.message }
    }
  },

  addNodeDependency: (sourceId, targetId) => {
    const { graphLinks } = get()
    const existing = graphLinks.find(
      l => String(l.source) === String(sourceId) && String(l.target) === String(targetId)
    )
    if (existing) return false

    const newLink = {
      source: sourceId,
      target: targetId,
      linkType: 'prerequisite',
      direction: 'forward',
      strength: 1,
      label: '前置依赖',
    }

    const updatedLinks = [...graphLinks, newLink]

    // Check for cycles
    const { graphNodes } = get()
    const { hasCycle } = detectCycle(graphNodes, updatedLinks)
    if (hasCycle) {
      return { success: false, error: '添加此依赖会产生环路' }
    }

    set({ graphLinks: updatedLinks })
    saveDataSync('smartstudy_graph_links_v3', updatedLinks)

    db.graphLinks.put({
      id: generateId(),
      source: sourceId,
      target: targetId,
      linkType: 'prerequisite',
      direction: 'forward',
      strength: 1,
      label: '前置依赖',
    }).catch(err => console.warn('[DB] graphLinks.put 失败:', err))

    return { success: true }
  },

  removeNodeDependency: (sourceId, targetId) => {
    const { graphLinks } = get()
    const updatedLinks = graphLinks.filter(
      l => !(String(l.source) === String(sourceId) && String(l.target) === String(targetId))
    )
    set({ graphLinks: updatedLinks })
    saveDataSync('smartstudy_graph_links_v3', updatedLinks)
  },

  detectCycle: () => {
    const { graphNodes, graphLinks } = get()
    return detectCycle(graphNodes, graphLinks)
  },

  // ==================== Collaboration ====================

  /**
   * Get node difficulty level (for flowSlice difficulty adjustment)
   */
  getNodeDifficultyLevel: (nodeId) => {
    const { graphNodes } = get()
    const node = graphNodes.find(n => String(n.id) === String(nodeId))
    return (node && node.difficultyLevel) ? node.difficultyLevel : 3
  },

  /**
   * Get BKT mastery probability (from bktSlice)
   */
  getNodeMasteryProbability: (nodeId) => {
    const { bktParams } = get()
    const params = bktParams[String(nodeId)]
    return params ? (params.pL ?? params.pL0 ?? 0.5) : 0.5
  },

  // ==================== Persistence ====================

  loadPathFromDB: async () => {
    try {
      const recs = await db.pathRecommendations.toArray()
      if (recs.length > 0) {
        set({ pathRecommendations: recs })
      }
      return { success: true, source: 'indexedDB' }
    } catch (err) {
      console.warn('[DB] loadPathFromDB 失败:', err)
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },
})
