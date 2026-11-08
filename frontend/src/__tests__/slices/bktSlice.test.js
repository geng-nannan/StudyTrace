/**
 * bktSlice tests — BKT parameter management, worker communication, persistence
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createBktSlice } from '../../store/slices/bktSlice.js'

// Mock DB
vi.mock('../../db/db.js', () => ({
  db: {
    bktParams: { put: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    bktHistory: { put: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
  },
}))

// Mock Worker
class MockWorker {
  constructor() {}
  postMessage() {}
  terminate() {}
}

function createTestStore() {
  return create((...a) => ({
    ...createBktSlice(...a),
    currentFlowSession: null,
  }))
}

describe('bktSlice — State', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
  })

  it('should initialize with empty bktParams', () => {
    expect(store.getState().bktParams).toEqual({})
  })

  it('should initialize with empty bktHistory', () => {
    expect(store.getState().bktHistory).toEqual([])
  })

  it('should have null worker initially', () => {
    expect(store.getState().bktWorker).toBeNull()
  })

  it('should not be worker ready initially', () => {
    expect(store.getState().isWorkerReady).toBe(false)
  })

  it('should have empty pending updates', () => {
    expect(store.getState().pendingUpdates).toEqual([])
  })
})

describe('bktSlice — Synchronous Operations', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
  })

  it('should update BKT for a correct answer (sync)', () => {
    const result = store.getState().updateBKT('1', true, { useWorker: false })
    expect(result).toBeTruthy()
    expect(result.success).toBe(true)
    expect(result.params.pL).toBeGreaterThan(0.5) // should increase
    expect(result.params.totalAttempts).toBe(1)
    expect(result.params.totalCorrect).toBe(1)
  })

  it('should update BKT for an incorrect answer (sync)', () => {
    const result = store.getState().updateBKT('1', false, { useWorker: false })
    expect(result).toBeTruthy()
    expect(result.success).toBe(true)
    expect(result.params.pL).toBeLessThan(0.5) // should decrease
    expect(result.params.totalAttempts).toBe(1)
    expect(result.params.totalCorrect).toBe(0)
  })

  it('should persist params in state', () => {
    store.getState().updateBKT('1', true, { useWorker: false })
    const params = store.getState().bktParams['1']
    expect(params).toBeTruthy()
    expect(params.pL).toBeDefined()
  })

  it('should batch update BKT', () => {
    store.getState().batchUpdateBKT([
      { nodeId: '1', isCorrect: true },
      { nodeId: '2', isCorrect: false },
    ])
    const params = store.getState().bktParams
    expect(params['1']).toBeTruthy()
    expect(params['2']).toBeTruthy()
  })

  it('should initialize from SM-2', () => {
    const params = store.getState().initFromSM2('3', 2.5, 10)
    expect(params.pL0).toBe(0.70)
    expect(params.pL).toBe(0.70)
    expect(params.sm2EaseFactor).toBe(2.5)
  })

  it('should initialize from SM-2 with low ease', () => {
    const params = store.getState().initFromSM2('4', 1.2, 1)
    expect(params.pL0).toBe(0.15)
  })
})

describe('bktSlice — Queries', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
    store.getState().initFromSM2('1', 2.5, 10)
  })

  it('should get BKT for a node', () => {
    const params = store.getState().getBKTForNode('1')
    expect(params).toBeTruthy()
    expect(params.pL0).toBe(0.70)
  })

  it('should return null for unknown node', () => {
    expect(store.getState().getBKTForNode('unknown')).toBeNull()
  })

  it('should get mastery probability', () => {
    const p = store.getState().getProbabilityLearned('1')
    expect(p).toBe(0.70)
  })

  it('should default for unknown node mastery', () => {
    const p = store.getState().getProbabilityLearned('unknown')
    expect(p).toBe(0.50) // default
  })

  it('should get diagnostics', () => {
    const diag = store.getState().getBKTDiagnostics('1')
    expect(diag).toBeTruthy()
    expect(diag.pL0).toBeDefined()
    expect(diag.pT).toBeDefined()
    expect(diag.pG).toBeDefined()
    expect(diag.pS).toBeDefined()
    expect(diag.pL).toBeDefined()
  })

  it('should return null diagnostics for unknown', () => {
    expect(store.getState().getBKTDiagnostics('unknown')).toBeNull()
  })
})

describe('bktSlice — Collaboration', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
    store.getState().initFromSM2('1', 2.0, 5)
  })

  it('should calibrate with flow score (sync)', () => {
    store.getState().calibrateWithFlow('1', 85)
    const params = store.getState().bktParams['1']
    expect(params.pT).toBeGreaterThan(0.15) // should increase P(T)
  })

  it('should not calibrate unknown node', () => {
    // Should not throw
    store.getState().calibrateWithFlow('unknown', 85)
  })
})

describe('bktSlice — Worker', () => {
  let store

  beforeEach(() => {
    globalThis.Worker = MockWorker
    store = createTestStore()
  })

  afterEach(() => {
    delete globalThis.Worker
  })

  it('should initialize worker', () => {
    const worker = store.getState().initBKTWorker()
    expect(worker).toBeTruthy()
    expect(store.getState().isWorkerReady).toBe(true)
  })

  it('should terminate worker', () => {
    store.getState().initBKTWorker()
    store.getState().terminateBKTWorker()
    expect(store.getState().bktWorker).toBeNull()
    expect(store.getState().isWorkerReady).toBe(false)
  })

  it('should update BKT via worker', () => {
    store.getState().initBKTWorker()
    // Should not throw - posts to worker
    store.getState().updateBKT('1', true, { useWorker: true })
  })
})
