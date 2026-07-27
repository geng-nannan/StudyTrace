/**
 * Graph Algorithms tests — BFS, topological sort, cycle detection, ZPD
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

const sampleNodes = [
  { id: '1', label: 'A', difficultyLevel: 1 },
  { id: '2', label: 'B', difficultyLevel: 2 },
  { id: '3', label: 'C', difficultyLevel: 3 },
  { id: '4', label: 'D', difficultyLevel: 4 },
  { id: '5', label: 'E', difficultyLevel: 2 },
  { id: '6', label: 'F', difficultyLevel: 5 },
]

const sampleEdges = [
  { source: '1', target: '2', linkType: 'prerequisite' },
  { source: '2', target: '3', linkType: 'prerequisite' },
  { source: '3', target: '4', linkType: 'prerequisite' },
  { source: '1', target: '5', linkType: 'related' },
  { source: '5', target: '6', linkType: 'prerequisite' },
]

describe('bfsFromMastered', () => {
  it('should return reachable non-mastered nodes', () => {
    const result = bfsFromMastered(sampleNodes, sampleEdges, ['1'])
    expect(result).toContain('2')
    expect(result).toContain('3')
    expect(result).toContain('4')
    expect(result).toContain('5')
    expect(result).toContain('6')
  })

  it('should exclude mastered nodes from result', () => {
    const result = bfsFromMastered(sampleNodes, sampleEdges, ['1'])
    expect(result).not.toContain('1')
  })

  it('should return empty if only mastered nodes exist', () => {
    const result = bfsFromMastered(sampleNodes, sampleEdges, ['1', '2', '3', '4', '5', '6'])
    expect(result).toEqual([])
  })

  it('should return empty if no edges from mastered nodes', () => {
    const isolatedNodes = [{ id: '10', label: 'Isolated' }]
    const result = bfsFromMastered(isolatedNodes, sampleEdges, ['10'])
    expect(result).toEqual([])
  })

  it('should handle empty edges', () => {
    const result = bfsFromMastered(sampleNodes, [], ['1'])
    expect(result).toEqual([])
  })

  it('should handle bidirectional edges', () => {
    const bidirEdges = [
      { source: '1', target: '2', linkType: 'parallel' },
    ]
    const result = bfsFromMastered(sampleNodes, bidirEdges, ['2'])
    expect(result).toContain('1')
  })

  it('should handle string IDs consistently', () => {
    const result = bfsFromMastered(sampleNodes, sampleEdges, [1])
    expect(result).toContain('2')
  })
})

describe('filterByZPD', () => {
  it('should filter nodes within ZPD range', () => {
    const masteryMap = { '2': 0.4, '3': 0.6, '4': 0.8, '5': 0.2 }
    const result = filterByZPD(['2', '3', '4', '5'], masteryMap, [0.30, 0.70])
    expect(result).toContain('2')
    expect(result).toContain('3')
    expect(result).not.toContain('4')
    expect(result).not.toContain('5')
  })

  it('should return empty if no nodes in range', () => {
    const masteryMap = { '2': 0.9, '3': 0.95 }
    const result = filterByZPD(['2', '3'], masteryMap, [0.30, 0.70])
    expect(result).toEqual([])
  })

  it('should handle missing mastery values', () => {
    const masteryMap = { '2': 0.5 }
    const result = filterByZPD(['2', '9'], masteryMap)
    expect(result).toEqual(['2'])
  })

  it('should use default range [0.30, 0.70]', () => {
    const masteryMap = { '1': 0.5 }
    const result = filterByZPD(['1'], masteryMap)
    expect(result).toEqual(['1'])
  })
})

describe('calculateZpdScore', () => {
  it('should return a score between 0 and 100', () => {
    const masteryMap = { '2': 0.5 }
    const score = calculateZpdScore('2', sampleNodes, masteryMap, 1)
    expect(score).toBeGreaterThanOrEqual(0)
    expect(score).toBeLessThanOrEqual(100)
  })

  it('should give higher score for mastery near 50%', () => {
    const score50 = calculateZpdScore('2', sampleNodes, { '2': 0.5 }, 1)
    const score90 = calculateZpdScore('2', sampleNodes, { '2': 0.9 }, 1)
    expect(score50).toBeGreaterThan(score90)
  })
})

describe('topologicalSort', () => {
  it('should correctly sort a DAG', () => {
    const { sorted, hasCycle } = topologicalSort(sampleNodes, sampleEdges)
    expect(hasCycle).toBeFalsy()
    expect(sorted.indexOf('1')).toBeLessThan(sorted.indexOf('2'))
    expect(sorted.indexOf('2')).toBeLessThan(sorted.indexOf('3'))
    expect(sorted.indexOf('3')).toBeLessThan(sorted.indexOf('4'))
    expect(sorted.indexOf('1')).toBeLessThan(sorted.indexOf('5'))
  })

  it('should assign correct levels', () => {
    const { levels } = topologicalSort(sampleNodes, sampleEdges)
    expect(levels['1']).toBe(0)
    expect(levels['2']).toBe(1)
    expect(levels['3']).toBe(2)
  })

  it('should detect cycle', () => {
    const cyclicEdges = [
      { source: '1', target: '2', linkType: 'prerequisite' },
      { source: '2', target: '1', linkType: 'prerequisite' },
    ]
    const { hasCycle } = topologicalSort(sampleNodes, cyclicEdges)
    expect(hasCycle).toBeTruthy()
  })
})

describe('detectCycle', () => {
  it('should detect a simple cycle', () => {
    const cyclicEdges = [
      { source: '1', target: '2' },
      { source: '2', target: '1' },
    ]
    const { hasCycle, cycles } = detectCycle(sampleNodes, cyclicEdges)
    expect(hasCycle).toBeTruthy()
    expect(cycles.length).toBeGreaterThan(0)
  })

  it('should return false for acyclic graph', () => {
    const { hasCycle, cycles } = detectCycle(sampleNodes, sampleEdges)
    expect(hasCycle).toBeFalsy()
    expect(cycles).toEqual([])
  })

  it('should handle empty edges', () => {
    const { hasCycle } = detectCycle(sampleNodes, [])
    expect(hasCycle).toBeFalsy()
  })
})

describe('getPrerequisites', () => {
  it('should return all transitive prerequisites', () => {
    const prereqs = getPrerequisites('4', sampleEdges)
    expect(prereqs).toContain('3')
    expect(prereqs).toContain('2')
    expect(prereqs).toContain('1')
  })

  it('should return empty for root node', () => {
    const prereqs = getPrerequisites('1', sampleEdges)
    expect(prereqs).toEqual([])
  })
})

describe('getDependencyCount', () => {
  it('should count direct dependencies', () => {
    expect(getDependencyCount('2', sampleEdges)).toBe(1)
    expect(getDependencyCount('1', sampleEdges)).toBe(0)
  })
})

describe('inferLinkDirection', () => {
  it('should return forward for difficulty increase', () => {
    expect(inferLinkDirection({ difficultyLevel: 1 }, { difficultyLevel: 3 })).toBe('forward')
  })

  it('should return bidirectional for same difficulty', () => {
    expect(inferLinkDirection({ difficultyLevel: 2 }, { difficultyLevel: 2 })).toBe('bidirectional')
  })
})
