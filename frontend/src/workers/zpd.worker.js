/**
 * ZPD (Zone of Proximal Development) 计算 Web Worker
 * 
 * 消息协议:
 *   主线程 → Worker:
 *     { type: 'generatePath', payload: { nodes, edges, masteredNodeIds, masteryMap, options? } }
 *     { type: 'detectCycle', payload: { nodes, edges } }
 *     { type: 'topologicalSort', payload: { nodes, edges } }
 *   
 *   Worker → 主线程:
 *     { type: 'pathResult', payload: { recommendations: [...], pathGraph: {...} } }
 *     { type: 'cycleResult', payload: { hasCycle, cycles: [...] } }
 *     { type: 'topoResult', payload: { sorted: [...], levels: {...} } }
 *     { type: 'error', payload: { message } }
 */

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
    // 双向兼容: 如果 linkType 不是 prerequisite，也建立反向邻接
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
 * ZPD 过滤: 掌握度在 30%-70% 区间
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
 * 计算 ZPD 得分: 综合掌握度 + 难度 + 依赖深度
 */
function calculateZpdScore(nodeId, nodes, masteryMap, dependencyDepth) {
  const node = nodes.find(n => String(n.id) === String(nodeId))
  const mastery = masteryMap[String(nodeId)] || 0.5
  const difficulty = (node && node.difficultyLevel) ? node.difficultyLevel : 3

  // ZPD 甜点: 掌握度越接近 50% 得分越高
  const zpdSweetSpot = 1 - Math.abs(mastery - 0.5) * 2
  // 难度因子: 适中的难度（2-3）得分高
  const difficultyFactor = 1 - Math.abs(difficulty - 2.5) / 3
  // 依赖深度因子: 距离越近越优先
  const depthFactor = Math.max(0.1, 1 - dependencyDepth * 0.15)

  return Math.round((zpdSweetSpot * 0.4 + difficultyFactor * 0.3 + depthFactor * 0.3) * 100)
}

/**
 * 拓扑排序 (Kahn's Algorithm)
 */
function topologicalSort(nodes, edges) {
  const nodeMap = {}
  nodes.forEach(n => { nodeMap[String(n.id)] = n })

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

    // 计算层级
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
 * 环路检测 (DFS)
 */
function detectCycle(nodes, edges) {
  const adjacency = {}
  nodes.forEach(n => { adjacency[String(n.id)] = [] })

  edges.forEach(e => {
    const src = String(e.source)
    if (adjacency[src]) {
      adjacency[src].push(String(e.target))
    }
  })

  const WHITE = 0, GRAY = 1, BLACK = 2
  const color = {}
  nodes.forEach(n => { color[String(n.id)] = WHITE })

  const cycles = []

  function dfs(node, path) {
    color[node] = GRAY
    path.push(node)

    for (const neighbor of (adjacency[node] || [])) {
      if (color[neighbor] === GRAY) {
        const cycleStart = path.indexOf(neighbor)
        if (cycleStart >= 0) {
          cycles.push([...path.slice(cycleStart), neighbor])
        }
      } else if (color[neighbor] === WHITE) {
        dfs(neighbor, path)
      }
    }

    color[node] = BLACK
    path.pop()
  }

  Object.keys(color).forEach(nodeId => {
    if (color[nodeId] === WHITE) {
      dfs(nodeId, [])
    }
  })

  return { hasCycle: cycles.length > 0, cycles }
}

// ===================== 消息处理 =====================

self.onmessage = function (e) {
  const { type, payload } = e.data

  try {
    switch (type) {
      case 'generatePath': {
        const { nodes, edges, masteredNodeIds, masteryMap, options = {} } = payload
        const limit = options.limit || 5
        const energyLevel = options.energyLevel || 3
        const habitStrength = options.habitStrength || 0.5

        // BFS 找到可达节点
        const reachableIds = bfsFromMastered(nodes, edges, masteredNodeIds)

        // ZPD 区间过滤
        const zpdRange = [0.25, 0.75]
        const zpdIds = filterByZPD(reachableIds, masteryMap, zpdRange)

        // 能量过滤: 调整 ZPD 区间
        let energyFilteredIds = zpdIds
        if (energyLevel >= 4) {
          // 高能量: 允许偏高难度
          energyFilteredIds = filterByZPD(reachableIds, masteryMap, [0.20, 0.80])
        } else if (energyLevel <= 2) {
          // 低能量: 偏好低难度
          energyFilteredIds = filterByZPD(reachableIds, masteryMap, [0.15, 0.55])
        }

        // 计算依赖深度
        const { levels } = topologicalSort(nodes, edges)
        const depthMap = {}
        energyFilteredIds.forEach(id => {
          depthMap[id] = levels[String(id)] || 0
        })

        // 习惯强度影响 horizons
        const horizons = habitStrength >= 0.8 ? 5 : habitStrength >= 0.4 ? 3 : 1
        const depthFilteredIds = energyFilteredIds.filter(id => {
          return (depthMap[id] || 0) <= horizons
        })

        // 计算 ZPD 得分并排序
        const scored = depthFilteredIds.map(id => ({
          nodeId: id,
          zpdScore: calculateZpdScore(id, nodes, masteryMap, depthMap[id] || 0),
          dependencyDepth: depthMap[id] || 0,
        }))
        scored.sort((a, b) => b.zpdScore - a.zpdScore)

        const recommendations = scored.slice(0, limit).map(s => {
          const node = nodes.find(n => String(n.id) === String(s.nodeId))
          // 找到前置依赖
          const prerequisites = edges
            .filter(e => String(e.target) === String(s.nodeId))
            .map(e => String(e.source))

          // 生成推荐理由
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
            difficultyLevel: node && node.difficultyLevel ? node.difficultyLevel : 3,
            prerequisites,
            masteryProbability: masteryMap[String(s.nodeId)] || 0.5,
            estimatedTimeMin: (node && node.difficultyLevel ? node.difficultyLevel : 3) * 10,
          }
        })

        self.postMessage({
          type: 'pathResult',
          payload: {
            recommendations,
            generatedAt: new Date().toISOString(),
          },
        })
        break
      }

      case 'detectCycle': {
        const { nodes, edges } = payload
        const result = detectCycle(nodes, edges)
        self.postMessage({
          type: 'cycleResult',
          payload: result,
        })
        break
      }

      case 'topologicalSort': {
        const { nodes, edges } = payload
        const result = topologicalSort(nodes, edges)
        self.postMessage({
          type: 'topoResult',
          payload: result,
        })
        break
      }

      default:
        self.postMessage({
          type: 'error',
          payload: { message: `未知消息类型: ${type}` },
        })
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      payload: { message: err.message || 'Worker 内部错误' },
    })
  }
}
