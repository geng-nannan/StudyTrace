/**
 * Knowledge Slice 单元测试 — 使用真实 Zustand create()
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createKnowledgeSlice } from '../../store/slices/knowledgeSlice.js'
import { DEMO_GRAPH_NODES, DEMO_GRAPH_LINKS } from '../../data/demoKnowledge.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn((key) => null),
  saveDataSync: vi.fn(() => true),
}))

vi.mock('../../db/db.js', () => ({
  db: {
    transaction: vi.fn(async (...args) => args.at(-1)()),
    graphNodes: { put: vi.fn(() => Promise.resolve()), update: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()), clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()) },
    graphLinks: { put: vi.fn(() => Promise.resolve()), clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()) },
    graphSnapshots: { put: vi.fn(() => Promise.resolve()), clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()) },
    graphTabs: { clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()) },
    nodeComments: { clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()) },
  },
}))

function createTestStore() {
  return create((set, get) => ({
    ...createKnowledgeSlice(set, get),
    checkAchievements: vi.fn(),
  }))
}

describe('createKnowledgeSlice', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
  })

  it('should initialize with empty graph (0 nodes, 0 links)', () => {
    const state = useStore.getState()
    expect(state.graphNodes.length).toBe(0)
    expect(state.graphLinks.length).toBe(0)
    expect(state.graphNodeIdCounter).toBe(1)
  })

  it('should add a graph node', () => {
    const node = useStore.getState().addGraphNode({ label: 'New Concept', content: 'desc', group: 4 })
    expect(node.label).toBe('New Concept')
    expect(useStore.getState().graphNodes.length).toBe(1)
    expect(useStore.getState().undoStack.length).toBe(1)
  })

  it('should update a graph node', () => {
    useStore.getState().addGraphNode({ label: 'First' })
    useStore.getState().updateGraphNode('1', { label: 'Updated' })
    const node = useStore.getState().graphNodes.find(n => n.id === '1')
    expect(node.label).toBe('Updated')
  })

  it('should delete a graph node and related links', () => {
    useStore.getState().addGraphNode({ label: 'Test' })
    const initialCount = useStore.getState().graphNodes.length
    useStore.getState().deleteGraphNode('1')
    expect(useStore.getState().graphNodes.length).toBe(initialCount - 1)
  })

  it('should add a graph link between nodes', () => {
    useStore.getState().addGraphNode({ label: 'A' })
    useStore.getState().addGraphNode({ label: 'B' })
    const result = useStore.getState().addGraphLink('1', '2', 'related', 2)
    expect(result).toBe(true)
    expect(useStore.getState().graphLinks.some(l => l.source === '1' && l.target === '2')).toBe(true)
  })

  it('should not add duplicate graph links', () => {
    useStore.getState().addGraphNode({ label: 'A' })
    useStore.getState().addGraphNode({ label: 'B' })
    useStore.getState().addGraphLink('1', '2', 'related', 2)
    const result = useStore.getState().addGraphLink('1', '2', 'another', 3)
    expect(result).toBe(false)
  })

  it('should undo add node operation', () => {
    useStore.getState().addGraphNode({ label: 'Undo Test' })
    expect(useStore.getState().graphNodes.length).toBe(1)
    useStore.getState().undo()
    expect(useStore.getState().graphNodes.length).toBe(0)
  })

  it('should redo after undo', () => {
    useStore.getState().addGraphNode({ label: 'Redo Test' })
    useStore.getState().undo()
    expect(useStore.getState().graphNodes.length).toBe(0)
    useStore.getState().redo()
    expect(useStore.getState().graphNodes.length).toBe(1)
  })

  it('should save and load snapshots', () => {
    useStore.getState().addGraphNode({ label: 'A' })
    const snapshot = useStore.getState().saveSnapshot('Test Snapshot')
    expect(snapshot.name).toBe('Test Snapshot')
    expect(snapshot.nodes.length).toBe(1)
    expect(useStore.getState().snapshots.length).toBe(1)
  })

  it('should load a snapshot restoring graph state', () => {
    useStore.getState().addGraphNode({ label: 'A' })
    const snapshot = useStore.getState().saveSnapshot('Load Test')
    useStore.getState().addGraphNode({ label: 'Added' })
    expect(useStore.getState().graphNodes.length).toBe(2)
    useStore.getState().loadSnapshot(snapshot.id)
    expect(useStore.getState().graphNodes.length).toBe(1)
  })

  it('should toggle node lock', () => {
    useStore.getState().toggleNodeLock('1')
    expect(useStore.getState().lockedNodes.includes('1')).toBe(true)
    useStore.getState().toggleNodeLock('1')
    expect(useStore.getState().lockedNodes.includes('1')).toBe(false)
  })

  it('should toggle node hidden and unhide all', () => {
    useStore.getState().toggleNodeHidden('2')
    expect(useStore.getState().hiddenNodes.includes('2')).toBe(true)
    useStore.getState().unhideAllNodes()
    expect(useStore.getState().hiddenNodes.length).toBe(0)
  })

  it('should add and delete node comments', () => {
    useStore.getState().addNodeComment('1', 'First comment')
    expect(useStore.getState().nodeComments['1'].length).toBe(1)
    const commentId = useStore.getState().nodeComments['1'][0].id
    useStore.getState().deleteNodeComment('1', commentId)
    expect(useStore.getState().nodeComments['1'].length).toBe(0)
  })

  it('should set connection style', () => {
    useStore.getState().setConnectionStyle('straight')
    expect(useStore.getState().connectionStyle).toBe('straight')
  })

  it('should toggle card mode and grid', () => {
    useStore.getState().toggleCardMode()
    expect(useStore.getState().cardMode).toBe(true)
    useStore.getState().toggleGrid()
    expect(useStore.getState().showGrid).toBe(true)
  })

  it('should add and delete graph tabs', () => {
    useStore.getState().addGraphTab('Extra Tab')
    expect(useStore.getState().graphTabs.length).toBe(2)
    const tabId = useStore.getState().graphTabs[1].id
    useStore.getState().deleteGraphTab(tabId)
    expect(useStore.getState().graphTabs.length).toBe(1)
  })

  it('should reset graph to empty', () => {
    useStore.getState().addGraphNode({ label: 'Extra' })
    expect(useStore.getState().graphNodes.length).toBe(1)
    useStore.getState().resetGraph()
    expect(useStore.getState().graphNodes.length).toBe(0)
    expect(useStore.getState().graphLinks.length).toBe(0)
    expect(useStore.getState().graphNodeIdCounter).toBe(1)
  })

  it('should load demo knowledge when graph is empty', () => {
    const result = useStore.getState().loadDemoKnowledge()
    expect(result).toBe(true)
    expect(useStore.getState().graphNodes.length).toBe(12)
    expect(useStore.getState().graphLinks.length).toBe(12)
    expect(useStore.getState().graphNodeIdCounter).toBe(13)
  })

  it('should NOT load demo knowledge when graph already has data', () => {
    useStore.getState().addGraphNode({ label: 'My Node' })
    const result = useStore.getState().loadDemoKnowledge()
    expect(result).toBe(false)
    expect(useStore.getState().graphNodes.length).toBe(1)
  })

  it('should set UI parameters', () => {
    useStore.getState().setNodeShape('rect')
    expect(useStore.getState().nodeShape).toBe('rect')
    useStore.getState().setLabelPosition('top')
    expect(useStore.getState().labelPosition).toBe('top')
    useStore.getState().setEdgeColorMode('group')
    expect(useStore.getState().edgeColorMode).toBe('group')
    useStore.getState().setEdgeWidthMode('strength')
    expect(useStore.getState().edgeWidthMode).toBe('strength')
    useStore.getState().setForceParams({ charge: -500 })
    expect(useStore.getState().forceParams.charge).toBe(-500)
  })
})
