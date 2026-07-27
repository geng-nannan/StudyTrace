/**
 * Graph Algorithms 深度验证 — ZPD 过滤正确性、拓扑排序、BFS 边界条件
 */
import { describe, it, expect } from 'vitest'
import {
  bfsFromMastered,
  filterByZPD,
  calculateZpdScore,
  topologicalSort,
  detectCycle,
  getPrerequisites,
  getDependencyCount,
  inferLinkDirection,
} from '../../utils/graphAlgorithms.js'

// ==================== ZPD 过滤正确性 ====================

describe('ZPD Filtering — Correctness', () => {
  const testNodes = [
    { id: '1', label: 'A', difficultyLevel: 1 },
    { id: '2', label: 'B', difficultyLevel: 2 },
    { id: '3', label: 'C', difficultyLevel: 3 },
    { id: '4', label: 'D', difficultyLevel: 4 },
    { id: '5', label: 'E', difficultyLevel: 5 },
  ]

  it('30-70% ZPD range should filter exactly at boundaries', () => {
    const masteryMap = {
      '1': 0.29, // below range
      '2': 0.30, // at lower boundary
      '3': 0.50, // in range
      '4': 0.70, // at upper boundary
      '5': 0.71, // above range
    }
    const result = filterByZPD(['1', '2', '3', '4', '5'], masteryMap, [0.30, 0.70])
    expect(result).toContain('2')
    expect(result).toContain('3')
    expect(result).toContain('4')
    expect(result).not.toContain('1')
    expect(result).not.toContain('5')
  })

  it('20-80% ZPD range (high energy) should include more nodes', () => {
    const masteryMap = {
      '1': 0.22, '2': 0.35, '3': 0.50, '4': 0.75, '5': 0.79,
    }
    const narrow = filterByZPD(['1', '2', '3', '4', '5'], masteryMap, [0.30, 0.70])
    const wide = filterByZPD(['1', '2', '3', '4', '5'], masteryMap, [0.20, 0.80])
    expect(wide.length).toBeGreaterThan(narrow.length)
  })

  it('15-55% ZPD range (low energy) should include fewer nodes', () => {
    const masteryMap = {
      '1': 0.14, '2': 0.20, '3': 0.35, '4': 0.50, '5': 0.56,
    }
    const result = filterByZPD(['1', '2', '3', '4', '5'], masteryMap, [0.15, 0.55])
    expect(result).not.toContain('1')
    expect(result).toContain('2')
    expect(result).toContain('3')
    expect(result).toContain('4')
    expect(result).not.toContain('5')
  })

  it('should handle null/undefined mastery values by excluding them', () => {
    const masteryMap = { '2': null, '3': undefined, '4': 0.5 }
    const result = filterByZPD(['2', '3', '4'], masteryMap, [0.30, 0.70])
    expect(result).toEqual(['4'])
  })

  it('should return empty for empty input', () => {
    expect(filterByZPD([], {}, [0.30, 0.70])).toEqual([])
  })
})

// ==================== ZPD Score Calculation ====================

describe('ZPD Score Calculation', () => {
  const testNodes = [
    { id: '1', label: 'Easy', difficultyLevel: 1 },
    { id: '2', label: 'Moderate', difficultyLevel: 3 },
    { id: '3', label: 'Hard', difficultyLevel: 5 },
  ]

  it('mastery at exactly 50% should give highest zpdSweetSpot', () => {
    const score50 = calculateZpdScore('1', testNodes, { '1': 0.50 }, 0)
    const score30 = calculateZpdScore('1', testNodes, { '1': 0.30 }, 0)
    const score70 = calculateZpdScore('1', testNodes, { '1': 0.70 }, 0)
    // 50% should be highest sweet spot
    expect(score50).toBeGreaterThanOrEqual(score30)
    expect(score50).toBeGreaterThanOrEqual(score70)
  })

  it('moderate difficulty (2-3) should score higher than extreme', () => {
    // Same mastery, different difficulty
    const scoreEasy = calculateZpdScore('1', testNodes, { '1': 0.50 }, 0) // difficulty 1
    const scoreMod = calculateZpdScore('2', testNodes, { '2': 0.50 }, 0)  // difficulty 3
    const scoreHard = calculateZpdScore('3', testNodes, { '3': 0.50 }, 0) // difficulty 5

    // Moderate (2-3 range) scores better than extreme
    // difficulty factor: 1 - |difficulty - 2.5| / 3
    // easy: 1 - |1-2.5|/3 = 1 - 1.5/3 = 0.5
    // mod: 1 - |3-2.5|/3 = 1 - 0.5/3 ≈ 0.833
    // hard: 1 - |5-2.5|/3 = 1 - 2.5/3 ≈ 0.167
    expect(scoreMod).toBeGreaterThan(scoreEasy)
    expect(scoreMod).toBeGreaterThan(scoreHard)
  })

  it('deeper dependency depth should reduce score', () => {
    const score0 = calculateZpdScore('1', testNodes, { '1': 0.50 }, 0)
    const score3 = calculateZpdScore('1', testNodes, { '1': 0.50 }, 3)
    expect(score0).toBeGreaterThanOrEqual(score3)
  })

  it('score should always be in [0, 100]', () => {
    // Test extreme cases
    const extremes = [
      { nodeId: '1', mastery: 0.01, depth: 0 },
      { nodeId: '1', mastery: 0.99, depth: 10 },
      { nodeId: '3', mastery: 0.50, depth: 0 },
      { nodeId: '3', mastery: 0.50, depth: 20 },
    ]
    for (const tc of extremes) {
      const score = calculateZpdScore(tc.nodeId, testNodes, { [tc.nodeId]: tc.mastery }, tc.depth)
      expect(score).toBeGreaterThanOrEqual(0)
      expect(score).toBeLessThanOrEqual(100)
    }
  })
})

// ==================== Topological Sort ====================

describe('Topological Sort — Advanced', () => {
  const nodes = [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
    { id: 'c', label: 'C' },
    { id: 'd', label: 'D' },
    { id: 'e', label: 'E' },
  ]

  it('should sort linear chain correctly', () => {
    const edges = [
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
      { source: 'c', target: 'd' },
      { source: 'd', target: 'e' },
    ]
    const { sorted, hasCycle, levels } = topologicalSort(nodes, edges)
    expect(hasCycle).toBe(false)
    expect(sorted).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(levels['a']).toBe(0)
    expect(levels['b']).toBe(1)
    expect(levels['e']).toBe(4)
  })

  it('should handle disconnected nodes', () => {
    const edges = [
      { source: 'a', target: 'b' },
      // c, d, e are isolated
    ]
    const { sorted, hasCycle } = topologicalSort(nodes, edges)
    expect(hasCycle).toBe(false)
    expect(sorted.length).toBe(5)
    expect(sorted.indexOf('a')).toBeLessThan(sorted.indexOf('b'))
  })

  it('should detect cycle in diamond shape with back edge', () => {
    const edges = [
      { source: 'a', target: 'b' },
      { source: 'a', target: 'c' },
      { source: 'b', target: 'd' },
      { source: 'c', target: 'd' },
      { source: 'd', target: 'a' }, // creates cycle
    ]
    const { hasCycle } = topologicalSort(nodes, edges)
    expect(hasCycle).toBe(true)
  })

  it('should handle empty graph', () => {
    const { sorted, hasCycle } = topologicalSort([], [])
    expect(sorted).toEqual([])
    expect(hasCycle).toBe(false)
  })

  it('should handle edges with unknown targets gracefully', () => {
    const edges = [
      { source: 'a', target: 'unknown' },
    ]
    const { sorted } = topologicalSort(nodes, edges)
    // Should not crash, should sort known nodes
    expect(sorted).toContain('a')
  })
})

// ==================== Cycle Detection ====================

describe('Cycle Detection — Advanced', () => {
  const nodes = [
    { id: '1', label: 'N1' },
    { id: '2', label: 'N2' },
    { id: '3', label: 'N3' },
  ]

  it('should detect self-loop', () => {
    const edges = [{ source: '1', target: '1' }]
    const { hasCycle } = detectCycle(nodes, edges)
    expect(hasCycle).toBe(true)
  })

  it('should detect 3-node cycle', () => {
    const edges = [
      { source: '1', target: '2' },
      { source: '2', target: '3' },
      { source: '3', target: '1' },
    ]
    const { hasCycle, cycles } = detectCycle(nodes, edges)
    expect(hasCycle).toBe(true)
    expect(cycles.length).toBeGreaterThanOrEqual(1)
  })

  it('should return empty cycles for acyclic graph', () => {
    const edges = [
      { source: '1', target: '2' },
      { source: '2', target: '3' },
    ]
    const { hasCycle, cycles } = detectCycle(nodes, edges)
    expect(hasCycle).toBe(false)
    expect(cycles).toEqual([])
  })

  it('should handle disconnected graph with cycle in one component', () => {
    const moreNodes = [
      ...nodes,
      { id: '4', label: 'N4' },
      { id: '5', label: 'N5' },
    ]
    const edges = [
      { source: '1', target: '2' }, // acyclic component
      { source: '4', target: '5' },
      { source: '5', target: '4' }, // cyclic component
    ]
    const { hasCycle } = detectCycle(moreNodes, edges)
    expect(hasCycle).toBe(true)
  })
})

// ==================== BFS from Mastered ====================

describe('BFS from Mastered — Advanced', () => {
  const nodes = [
    { id: '1', label: 'Master' },
    { id: '2', label: 'Child1' },
    { id: '3', label: 'Child2' },
    { id: '4', label: 'Grandchild' },
  ]

  const edges = [
    { source: '1', target: '2', linkType: 'prerequisite' },
    { source: '1', target: '3', linkType: 'prerequisite' },
    { source: '2', target: '4', linkType: 'prerequisite' },
  ]

  it('should not include mastered nodes in result', () => {
    const result = bfsFromMastered(nodes, edges, ['1'])
    expect(result).not.toContain('1')
  })

  it('should include all reachable nodes', () => {
    const result = bfsFromMastered(nodes, edges, ['1'])
    expect(result).toContain('2')
    expect(result).toContain('3')
    expect(result).toContain('4')
  })

  it('should handle multiple mastered nodes', () => {
    const result = bfsFromMastered(nodes, edges, ['1', '2'])
    expect(result).not.toContain('1')
    expect(result).not.toContain('2')
    expect(result).toContain('3')
    expect(result).toContain('4')
  })

  it('should not traverse backward through prerequisite edges', () => {
    // Starting from '2' (child), we should NOT reach '1' (parent) via prerequisite edge
    const result = bfsFromMastered(nodes, edges, ['2'])
    expect(result).toContain('4')
    expect(result).not.toContain('1') // prerequisite edges are one-way
  })

  it('should traverse backward through non-prerequisite edges', () => {
    const bidirNodes = [
      { id: '1', label: 'A' },
      { id: '2', label: 'B' },
    ]
    const bidirEdges = [
      { source: '1', target: '2', linkType: 'parallel' },
    ]
    // Starting from '2', parallel edge allows reverse traversal
    const result = bfsFromMastered(bidirNodes, bidirEdges, ['2'])
    expect(result).toContain('1')
  })
})

// ==================== Prerequisites ====================

describe('Prerequisites — Advanced', () => {
  const edges = [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'c' },
    { source: 'a', target: 'c' },
    { source: 'x', target: 'c' },
  ]

  it('should return all transitive prerequisites', () => {
    const prereqs = getPrerequisites('c', edges)
    expect(prereqs).toContain('a')
    expect(prereqs).toContain('b')
    expect(prereqs).toContain('x')
    expect(prereqs.length).toBe(3)
  })

  it('should handle node with no prereqs', () => {
    expect(getPrerequisites('a', edges)).toEqual([])
  })
})
