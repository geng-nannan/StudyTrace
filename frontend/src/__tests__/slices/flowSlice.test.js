/**
 * flowSlice tests — Flow sessions, energy, habit strength
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createFlowSlice } from '../../store/slices/flowSlice.js'

vi.mock('../../utils/storage.js', () => ({
  saveDataSync: vi.fn(),
  loadDataSync: vi.fn(() => null),
  STORAGE_KEYS: { ENERGY_PROFILE: 'smartstudy_energy_profile_v1' },
}))

vi.mock('../../db/db.js', () => ({
  db: {
    flowSessions: { put: vi.fn(() => Promise.resolve()) },
    flowSnapshots: { bulkPut: vi.fn(() => Promise.resolve()) },
    energyProfile: { put: vi.fn(() => Promise.resolve()) },
    habitStrength: { put: vi.fn(() => Promise.resolve()) },
  },
}))

function createTestStore() {
  return create((...a) => ({
    ...createFlowSlice(...a),
    calibrateWithFlow: vi.fn(), // mock bktSlice collaboration
    bktParams: {},
  }))
}

describe('flowSlice — State', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
  })

  it('should initialize with no active session', () => {
    expect(store.getState().currentFlowSession).toBeNull()
  })

  it('should initialize with empty sessions array', () => {
    expect(store.getState().flowSessions).toEqual([])
  })

  it('should initialize flowViewMode as pre', () => {
    expect(store.getState().flowViewMode).toBe('pre')
  })

  it('should have focus UI visible initially', () => {
    expect(store.getState().focusUIVisible).toBe(true)
  })

  it('should not be in flow mode initially', () => {
    expect(store.getState().isInFlowMode).toBe(false)
  })
})

describe('flowSlice — Session Lifecycle', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('should start a flow session', () => {
    const session = store.getState().startFlowSession('25min', '10', 4)
    expect(session).toBeTruthy()
    expect(session.mode).toBe('25min')
    expect(session.recommendedNodeId).toBe('10')
    expect(session.energyLevelBefore).toBe(4)
  })

  it('should transition to during mode on start', () => {
    store.getState().startFlowSession('45min')
    expect(store.getState().flowViewMode).toBe('during')
    expect(store.getState().isInFlowMode).toBe(true)
  })

  it('should record a flow snapshot', () => {
    store.getState().startFlowSession('25min')
    const snapshot = store.getState().recordFlowSnapshot({ concentration: 8 })
    expect(snapshot).toBeTruthy()
    expect(snapshot.sessionId).toBeTruthy()
    expect(snapshot.metrics.concentration).toBe(8)
  })

  it('should update a flow metric', () => {
    store.getState().startFlowSession('25min')
    store.getState().updateFlowMetric('concentration', 7)
    expect(store.getState().currentFlowSession.concentration).toBe(7)
  })

  it('should ignore invalid metric names', () => {
    store.getState().startFlowSession('25min')
    store.getState().updateFlowMetric('invalidMetric', 5)
    // Should not change anything (no error)
  })

  it('should record a distraction', () => {
    store.getState().startFlowSession('25min')
    store.getState().recordDistraction('手机通知')
    const session = store.getState().currentFlowSession
    expect(session.distractions.length).toBe(1)
    expect(session.distractions[0].type).toBe('手机通知')
    expect(session.distractions[0].count).toBe(1)
  })

  it('should increment distraction count for existing type', () => {
    store.getState().startFlowSession('25min')
    store.getState().recordDistraction('手机通知')
    store.getState().recordDistraction('手机通知')
    const session = store.getState().currentFlowSession
    expect(session.distractions[0].count).toBe(2)
  })

  it('should end session and calculate score', () => {
    store.getState().startFlowSession('25min', '10', 4)
    // Simulate some snapshots
    store.getState().recordFlowSnapshot({
      concentration: 8, clearGoal: 7, challengeSkillBalance: 6,
    })
    const session = store.getState().endFlowSession()
    expect(session).toBeTruthy()
    expect(session.completed).toBe(true)
    expect(session.flowScore).toBeGreaterThanOrEqual(0)
    expect(store.getState().flowViewMode).toBe('post')
    expect(store.getState().isInFlowMode).toBe(false)
  })

  it('should add session to history on end', () => {
    store.getState().startFlowSession('25min')
    store.getState().endFlowSession()
    expect(store.getState().flowSessions.length).toBe(1)
  })

  it('should not end if no active session', () => {
    const result = store.getState().endFlowSession()
    expect(result).toBeNull()
  })

  it('should calculate flow score for a session', () => {
    const testSession = {
      clearGoal: 8, immediateFeedback: 7, challengeSkillBalance: 8,
      concentration: 9, senseOfControl: 7, lossOfSelfConsciousness: 6,
      timeDistortion: 7, intrinsicReward: 8, absorption: 9,
    }
    const score = store.getState().calculateFlowScore(testSession)
    expect(score).toBeGreaterThanOrEqual(0)
    expect(score).toBeLessThanOrEqual(100)
  })
})

describe('flowSlice — Energy Profile', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
  })

  it('should set energy level', () => {
    store.getState().setEnergyLevel(4)
    const profile = store.getState().energyProfile
    expect(profile).toBeTruthy()
  })

  it('should get current energy level', () => {
    const level = store.getState().getCurrentEnergyLevel()
    expect(level).toBeGreaterThanOrEqual(1)
    expect(level).toBeLessThanOrEqual(5)
  })

  it('should get energy curve', () => {
    const curve = store.getState().getEnergyCurve()
    expect(curve).toHaveProperty('morning')
    expect(curve).toHaveProperty('afternoon')
    expect(curve).toHaveProperty('evening')
  })
})

describe('flowSlice — Habit Strength', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
  })

  it('should update habit strength', () => {
    store.getState().updateHabitStrength()
    const habit = store.getState().habitStrength
    expect(habit).toBeTruthy()
    expect(habit).toHaveProperty('habitScore')
    expect(habit).toHaveProperty('level')
  })

  it('should return new level for no data', () => {
    expect(store.getState().getHabitLevel()).toBe('new')
  })
})

describe('flowSlice — Collaboration', () => {
  let store

  beforeEach(() => {
    store = createTestStore()
  })

  it('should return null flow score when no sessions', () => {
    expect(store.getState().getFlowScoreForBKT()).toBeNull()
  })

  it('should return energy filter for path', () => {
    const filter = store.getState().getEnergyFilterForPath()
    expect(Array.isArray(filter)).toBe(true)
    expect(filter.length).toBeGreaterThan(0)
  })
})
