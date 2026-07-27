/**
 * Graph Algorithms — BFS, topological sort, cycle detection, ZPD filtering
 * Pure functions used by both main thread and Web Workers
 */

/**
 * BFS from mastered nodes to find all reachable non-mastered nodes
 * @param {Array} nodes - graph nodes with at least `id` field
 * @param {Array} edges - graph edges with `source` and `target`
 * @param {string[]} masteredNodeIds - IDs of nodes that are mastered
 * @returns {string[]} reachable node IDs (excluding mastered ones)
 */
export function bfsFromMastered(nodes, edges, masteredNodeIds) {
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
    // Bidirectional compatibility: non-prerequisite links also allow reverse traversal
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
 * ZPD filtering: keep nodes with mastery in [low, high] range
 * @param {string[]} nodeIds - candidate node IDs
 * @param {Object} masteryMap - { [nodeId]: masteryProbability }
 * @param {[number, number]} zpdRange - [low, high] mastery range
 * @returns {string[]} filtered node IDs
 */
export function filterByZPD(nodeIds, masteryMap, zpdRange = [0.30, 0.70]) {
  const [low, high] = zpdRange
  return nodeIds.filter(id => {
    const mastery = masteryMap[String(id)]
    if (mastery === undefined || mastery === null) return false
    return mastery >= low && mastery <= high
  })
}

/**
 * Calculate ZPD score for a node
 * @param {string} nodeId - node ID
 * @param {Array} nodes - all graph nodes
 * @param {Object} masteryMap - { [nodeId]: masteryProbability }
 * @param {number} dependencyDepth - depth from nearest mastered node
 * @returns {number} score 0-100
 */
export function calculateZpdScore(nodeId, nodes, masteryMap, dependencyDepth) {
  const node = nodes.find(n => String(n.id) === String(nodeId))
  const mastery = masteryMap[String(nodeId)] || 0.5
  const difficulty = (node && node.difficultyLevel) ? node.difficultyLevel : 3

  // ZPD sweet spot: closer to 50% mastery = higher score
  const zpdSweetSpot = 1 - Math.abs(mastery - 0.5) * 2
  // Difficulty factor: moderate difficulty (2-3) scores highest
  const difficultyFactor = 1 - Math.abs(difficulty - 2.5) / 3
  // Depth factor: closer to mastered nodes = higher priority
  const depthFactor = Math.max(0.1, 1 - dependencyDepth * 0.15)

  return Math.round((zpdSweetSpot * 0.4 + difficultyFactor * 0.3 + depthFactor * 0.3) * 100)
}

/**
 * Topological sort using Kahn's Algorithm
 * @param {Array} nodes - graph nodes
 * @param {Array} edges - graph edges with `source` and `target`
 * @returns {{ sorted: string[], levels: Object<string, number>, hasCycle: boolean }}
 */
export function topologicalSort(nodes, edges) {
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

    // Calculate level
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
 * Detect cycles in a directed graph using DFS
 * @param {Array} nodes - graph nodes
 * @param {Array} edges - graph edges with `source` and `target`
 * @returns {{ hasCycle: boolean, cycles: string[][] }}
 */
export function detectCycle(nodes, edges) {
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

/**
 * Get prerequisite chain for a node
 * @param {string} nodeId - target node ID
 * @param {Array} edges - graph edges
 * @returns {string[]} all prerequisite node IDs (transitive closure)
 */
export function getPrerequisites(nodeId, edges) {
  const prereqSet = new Set()
  const prereqMap = {}

  edges.forEach(e => {
    const tgt = String(e.target)
    if (!prereqMap[tgt]) prereqMap[tgt] = []
    prereqMap[tgt].push(String(e.source))
  })

  function collect(id) {
    const parents = prereqMap[id] || []
    for (const parent of parents) {
      if (!prereqSet.has(parent)) {
        prereqSet.add(parent)
        collect(parent)
      }
    }
  }

  collect(String(nodeId))
  return [...prereqSet]
}

/**
 * Get direct dependency count for a node
 * @param {string} nodeId
 * @param {Array} edges
 * @returns {number}
 */
export function getDependencyCount(nodeId, edges) {
  return edges.filter(e => String(e.target) === String(nodeId)).length
}

/**
 * Infer edge direction for undirected graphs
 * Uses node difficulty: higher difficulty → likely target
 * @param {Object} sourceNode
 * @param {Object} targetNode
 * @returns {'forward' | 'bidirectional'}
 */
export function inferLinkDirection(sourceNode, targetNode) {
  const srcDiff = sourceNode.difficultyLevel || 3
  const tgtDiff = targetNode.difficultyLevel || 3
  if (tgtDiff > srcDiff) return 'forward'
  return 'bidirectional'
}

export default {
  bfsFromMastered,
  filterByZPD,
  calculateZpdScore,
  topologicalSort,
  detectCycle,
  getPrerequisites,
  getDependencyCount,
  inferLinkDirection,
}
