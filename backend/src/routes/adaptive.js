/**
 * 自适应路径 API 路由
 * PathFlow: ZPD 路径生成 + BKT 更新 + 难度调节 + 心流会话 + 能量配置
 *
 * 当前前端仅调用 /adaptive-difficulty/adjust（闪卡难度调节）；
 * ZPD 路径由前端 pathSlice 本地计算。其余端点暂无前端调用者，
 * 保留以兼容潜在外部消费者，清理前需另行确认。
 */
const express = require('express')
const router = express.Router()
const { clientSafeMessage } = require('../utils/errorResponse.js')

// ==================== 内联引擎 ====================

/**
 * BFS 从已掌握节点出发，找到所有可到达的未掌握节点
 */
function bfsFromMastered(nodes, edges, masteredNodeIds) {
  const masteredSet = new Set(masteredNodeIds.map(String))
  const adjacencyList = {}
  const nodeMap = {}

  nodes.forEach(n => {
    nodeMap[String(n.id)] = n
    adjacencyList[String(n.id)] = []
  })

  edges.forEach(e => {
    const src = String(e.source)
    const tgt = String(e.target)
    if (adjacencyList[src]) {
      adjacencyList[src].push(tgt)
    }
    if (e.linkType && e.linkType !== 'prerequisite' && adjacencyList[tgt]) {
      adjacencyList[tgt].push(src)
    }
  })

  const visited = new Set()
  const queue = [...masteredSet].filter(id => nodeMap[id])
  const reachableNodes = []

  while (queue.length > 0) {
    const current = queue.shift()
    if (visited.has(current)) continue
    visited.add(current)

    const neighbors = adjacencyList[current] || []
    for (const neighbor of neighbors) {
      if (!visited.has(neighbor) && !queue.includes(neighbor)) {
        queue.push(neighbor)
      }
    }

    if (!masteredSet.has(current)) {
      reachableNodes.push(current)
    }
  }

  return reachableNodes
}

/**
 * ZPD 过滤: 掌握度在区间内
 */
function filterByZPD(nodeIds, masteryMap, zpdRange = [0.30, 0.70]) {
  const [low, high] = zpdRange
  return nodeIds.filter(id => {
    const mastery = masteryMap[String(id)]
    if (mastery === undefined || mastery === null) return false
    return mastery >= low && mastery <= high
  })
}

/**
 * 计算 ZPD 得分
 */
function calculateZpdScore(nodeId, nodes, masteryMap, dependencyDepth) {
  const node = nodes.find(n => String(n.id) === String(nodeId))
  const mastery = masteryMap[String(nodeId)] || 0.5
  const difficulty = (node && node.difficultyLevel) ? node.difficultyLevel : 3

  const zpdSweetSpot = 1 - Math.abs(mastery - 0.5) * 2
  const difficultyFactor = 1 - Math.abs(difficulty - 2.5) / 3
  const depthFactor = Math.max(0.1, 1 - dependencyDepth * 0.15)

  return Math.round((zpdSweetSpot * 0.4 + difficultyFactor * 0.3 + depthFactor * 0.3) * 100)
}

/**
 * 拓扑排序 (Kahn's Algorithm)
 */
function topologicalSort(nodes, edges) {
  const inDegree = {}
  const adjacency = {}
  nodes.forEach(n => {
    inDegree[String(n.id)] = 0
    adjacency[String(n.id)] = []
  })

  edges.forEach(e => {
    const src = String(e.source)
    const tgt = String(e.target)
    if (adjacency[src]) {
      adjacency[src].push(tgt)
      if (inDegree[tgt] !== undefined) {
        inDegree[tgt]++
      }
    }
  })

  const queue = []
  Object.keys(inDegree).forEach(id => {
    if (inDegree[id] === 0) queue.push(id)
  })

  const sorted = []
  const levels = {}

  while (queue.length > 0) {
    const current = queue.shift()
    sorted.push(current)

    if (!(current in levels)) {
      let maxPredLevel = -1
      edges.forEach(e => {
        if (String(e.target) === current) {
          const predLevel = levels[String(e.source)]
          if (predLevel !== undefined && predLevel > maxPredLevel) {
            maxPredLevel = predLevel
          }
        }
      })
      levels[current] = maxPredLevel + 1
    }

    for (const neighbor of (adjacency[current] || [])) {
      inDegree[neighbor]--
      if (inDegree[neighbor] === 0) {
        queue.push(neighbor)
      }
    }
  }

  return { sorted, levels, hasCycle: sorted.length < nodes.length }
}

/**
 * 难度调节引擎
 */
function adjustDifficulty(currentDifficulty, recentAccuracy, targetBand) {
  const [low, high] = targetBand || [0.70, 0.85]
  const avgAccuracy = recentAccuracy.length > 0
    ? recentAccuracy.reduce((s, v) => s + v, 0) / recentAccuracy.length
    : 0.5

  let adjustedDifficulty = currentDifficulty
  let reason = ''

  if (avgAccuracy > high) {
    // 正确率太高，提高难度
    adjustedDifficulty = Math.min(5, currentDifficulty + 1)
    reason = `最近正确率均值为${Math.round(avgAccuracy * 100)}%，高于甜点区间上限，建议提高一档难度`
  } else if (avgAccuracy < low) {
    // 正确率太低，降低难度
    adjustedDifficulty = Math.max(1, currentDifficulty - 1)
    reason = `最近正确率均值为${Math.round(avgAccuracy * 100)}%，低于甜点区间下限，建议降低一档难度`
  } else {
    // 在甜点区间内
    adjustedDifficulty = currentDifficulty
    reason = `最近正确率均值为${Math.round(avgAccuracy * 100)}%，处于甜点区间，建议维持当前难度`
  }

  const confidence = 0.7 + Math.min(0.3, recentAccuracy.length / 10)
  const recommendedCardCount = Math.max(5, Math.min(30, Math.round(currentDifficulty * 3)))

  return {
    adjustedDifficulty,
    adjustmentReason: reason,
    confidence,
    recommendedCardCount,
    targetAccuracy: (low + high) / 2,
  }
}

/**
 * BKT 参数更新
 */
function updateBKT(isCorrect, currentParams, flowScore) {
  const pL = currentParams.pL ?? currentParams.pL0 ?? 0.5
  const pS = currentParams.pS ?? 0.08
  const pG = currentParams.pG ?? 0.10
  let pT = currentParams.pT ?? 0.15

  // 后验更新
  let pLPosterior
  if (isCorrect) {
    const numerator = pL * (1 - pS)
    const denominator = numerator + (1 - pL) * pG
    pLPosterior = denominator === 0 ? pL : numerator / denominator
  } else {
    const numerator = pL * pS
    const denominator = numerator + (1 - pL) * (1 - pG)
    pLPosterior = denominator === 0 ? pL : numerator / denominator
  }

  // 心流校准 P(T)
  if (flowScore !== undefined && flowScore !== null) {
    if (flowScore >= 80) {
      pT = Math.min(0.30, pT * 1.15)
    } else if (flowScore >= 60) {
      // unchanged
    } else if (flowScore >= 40) {
      pT = Math.max(0.05, pT * 0.90)
    } else {
      pT = Math.max(0.03, pT * 0.85)
    }
  }

  // 学习转移
  const pLNew = Math.max(0.01, Math.min(0.99, pLPosterior + (1 - pLPosterior) * pT))

  return {
    pL0: currentParams.pL0 ?? 0.5,
    pT: pT,
    pG: currentParams.pG ?? 0.10,
    pS: currentParams.pS ?? 0.08,
    pL: pLNew,
  }
}

// ==================== 路由 ====================

/**
 * POST /api/adaptive-path/zpd
 * 输入 nodeIds + masteryMap → BFS + ZPD → 3-5 推荐节点
 */
router.post('/adaptive-path/zpd', (req, res) => {
  try {
    const { nodes, edges, masteredNodeIds, masteryMap, options = {} } = req.body

    if (!nodes || !edges || !masteredNodeIds || !masteryMap) {
      return res.status(400).json({ code: -1, error: '缺少必要参数: nodes, edges, masteredNodeIds, masteryMap' })
    }

    const limit = options.limit || 5
    const energyLevel = options.energyLevel || 3
    const habitStrength = options.habitStrength || 0.5

    // BFS
    const reachableIds = bfsFromMastered(nodes, edges, masteredNodeIds)

    // ZPD 区间
    let zpdRange = [0.25, 0.75]
    if (energyLevel >= 4) zpdRange = [0.20, 0.80]
    else if (energyLevel <= 2) zpdRange = [0.15, 0.55]

    const zpdIds = filterByZPD(reachableIds, masteryMap, zpdRange)

    // 拓扑排序获取依赖深度
    const { levels } = topologicalSort(nodes, edges)
    const depthMap = {}
    zpdIds.forEach(id => {
      depthMap[id] = levels[String(id)] || 0
    })

    // 习惯强度过滤跨度
    const horizons = habitStrength >= 0.8 ? 5 : habitStrength >= 0.4 ? 3 : 1
    const depthFilteredIds = zpdIds.filter(id => (depthMap[id] || 0) <= horizons)

    // 评分排序
    const scored = depthFilteredIds.map(id => ({
      nodeId: id,
      zpdScore: calculateZpdScore(id, nodes, masteryMap, depthMap[id] || 0),
      dependencyDepth: depthMap[id] || 0,
    }))
    scored.sort((a, b) => b.zpdScore - a.zpdScore)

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

    res.json({
      code: 0,
      data: {
        recommendations,
        generatedAt: new Date().toISOString(),
      },
    })
  } catch (err) {
    console.error('[AdaptivePath] ZPD 计算失败:', err)
    res.status(500).json({ code: -1, error: clientSafeMessage(err, '服务器内部错误') })
  }
})

/**
 * POST /api/adaptive-difficulty/adjust
 * 输入 nodeId + currentDifficulty + recentAccuracy → adjustedDifficulty
 */
router.post('/adaptive-difficulty/adjust', (req, res) => {
  try {
    const { nodeId, currentDifficulty, recentAccuracy, targetBand } = req.body

    if (nodeId === undefined || currentDifficulty === undefined || !recentAccuracy) {
      return res.status(400).json({
        code: -1,
        error: '缺少必要参数: nodeId, currentDifficulty, recentAccuracy',
      })
    }

    const result = adjustDifficulty(
      currentDifficulty,
      recentAccuracy,
      targetBand || [0.70, 0.85]
    )

    res.json({
      code: 0,
      data: {
        nodeId,
        currentDifficulty,
        ...result,
      },
    })
  } catch (err) {
    console.error('[AdaptivePath] 难度调节失败:', err)
    res.status(500).json({ code: -1, error: clientSafeMessage(err, '服务器内部错误') })
  }
})

/**
 * POST /api/bkt/update
 * 输入 nodeId + isCorrect + flowScore → 更新 BKT 参数 → 返回新 P(L)
 */
router.post('/bkt/update', (req, res) => {
  try {
    const { nodeId, isCorrect, currentParams, flowScore } = req.body

    if (nodeId === undefined || isCorrect === undefined || !currentParams) {
      return res.status(400).json({
        code: -1,
        error: '缺少必要参数: nodeId, isCorrect, currentParams',
      })
    }

    const pLBefore = currentParams.pL ?? currentParams.pL0 ?? 0.5
    const updatedParams = updateBKT(isCorrect, currentParams, flowScore)
    const pLDelta = updatedParams.pL - pLBefore

    res.json({
      code: 0,
      data: {
        nodeId,
        updatedParams,
        pLDelta,
        flowCalibrated: flowScore !== undefined && flowScore !== null,
        calibrationFactor: flowScore !== undefined && flowScore !== null
          ? (updatedParams.pT / (currentParams.pT || 0.15))
          : 1.0,
      },
    })
  } catch (err) {
    console.error('[AdaptivePath] BKT 更新失败:', err)
    res.status(500).json({ code: -1, error: clientSafeMessage(err, '服务器内部错误') })
  }
})

/**
 * POST /api/flow-sessions — 创建心流会话
 * GET  /api/flow-sessions — 获取历史会话列表
 */
router.post('/flow-sessions', (req, res) => {
  try {
    const sessionData = req.body
    // 前端也会存 IndexedDB，后端做备份
    res.json({
      code: 0,
      data: {
        id: sessionData.id || `sess_${Date.now()}`,
        ...sessionData,
        savedAt: new Date().toISOString(),
      },
    })
  } catch (err) {
    console.error('[AdaptivePath] 心流会话存储失败:', err)
    res.status(500).json({ code: -1, error: clientSafeMessage(err, '服务器内部错误') })
  }
})

router.get('/flow-sessions', (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 20
    // 心流会话主要存储在前端 IndexedDB，后端仅做轻量缓存
    res.json({
      code: 0,
      data: {
        sessions: [],
        total: 0,
        message: '心流会话主要存储在前端 IndexedDB，请使用前端 API',
      },
    })
  } catch (err) {
    console.error('[AdaptivePath] 获取心流会话失败:', err)
    res.status(500).json({ code: -1, error: clientSafeMessage(err, '服务器内部错误') })
  }
})

/**
 * GET /api/energy-profile — 返回用户能量曲线
 */
router.get('/energy-profile', (req, res) => {
  try {
    const date = req.query.date || new Date().toISOString().split('T')[0]
    // 能量数据主要存储在前端 IndexedDB，后端提供拟合计算
    res.json({
      code: 0,
      data: {
        date,
        message: '能量曲线数据主要存储在前端，请使用前端 local-fit 算法',
        peakHour: null,
        troughHour: null,
        curve: null,
      },
    })
  } catch (err) {
    console.error('[AdaptivePath] 获取能量曲线失败:', err)
    res.status(500).json({ code: -1, error: clientSafeMessage(err, '服务器内部错误') })
  }
})

module.exports = router
