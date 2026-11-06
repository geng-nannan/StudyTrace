/**
 * Analytics Slice 单元测试 — 使用真实 Zustand create()
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createAnalyticsSlice } from '../../store/slices/analyticsSlice.js'
import { toLocalDateKey } from '../../utils/date.js'
import { loadDataSync, saveDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn(() => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    NOTES: 'smartstudy_notes_v2', FLASHCARDS: 'smartstudy_flashcards_v3', REVIEW_LOG: 'smartstudy_review_logs',
    STUDY_HEATMAP: 'smartstudy_study_heatmap', STREAK: 'smartstudy_streak_v2', DAILY_GOALS: 'smartstudy_daily_goals',
    STUDY_TIME: 'smartstudy_study_time_v2', POMODORO_LOG: 'smartstudy_pomodoro_log', EXAMS: 'smartstudy_exams',
  },
}))

vi.mock('../../db/db.js', () => ({
  db: {
    transaction: vi.fn(async (...args) => args.at(-1)()),
    studyDays: { toArray: vi.fn(() => Promise.resolve([])), each: vi.fn(() => Promise.resolve()), get: vi.fn(() => Promise.resolve(null)), put: vi.fn(() => Promise.resolve()) },
    goals: { toArray: vi.fn(() => Promise.resolve([])), put: vi.fn(() => Promise.resolve()) },
  },
}))

function createTestStore() {
  return create((set, get) => ({
    ...createAnalyticsSlice(set, get),
    checkAchievements: vi.fn(),
    notes: [],
    flashcards: [],
    reviewLog: [],
  }))
}

describe('createAnalyticsSlice', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
  })

  it('should initialize with default streak and goals', () => {
    const state = useStore.getState()
    expect(state.streak.current).toBe(0)
    expect(state.streak.longest).toBe(0)
    expect(state.dailyGoals.reviewTarget).toBe(20)
    expect(state.activePomodoro).toBeNull()
  })

  it('should record study activity and update heatmap', () => {
    useStore.getState()._recordStudyActivity()
    const today = toLocalDateKey()
    expect(useStore.getState().studyHeatmap[today]).toBeGreaterThanOrEqual(1)
  })

  it('should update streak on first activity', () => {
    useStore.getState()._recordStudyActivity()
    expect(useStore.getState().streak.current).toBe(1)
    expect(useStore.getState().streak.lastDate).toBeTruthy()
  })

  it('should increment streak on consecutive days', () => {
    const yesterdayDate = new Date()
    yesterdayDate.setDate(yesterdayDate.getDate() - 1)
    const yesterday = toLocalDateKey(yesterdayDate)
    useStore.setState({ streak: { ...useStore.getState().streak, lastDate: yesterday, current: 1, longest: 1 } })
    useStore.getState()._recordStudyActivity()
    expect(useStore.getState().streak.current).toBe(2)
    expect(useStore.getState().streak.longest).toBe(2)
  })

  it('getDisplayStreak should return correct info when recovering', () => {
    useStore.setState({ streak: { ...useStore.getState().streak, current: 5, recoveryStatus: 'recovering', recoveryDaysLeft: 1, milestones: [] } })
    const display = useStore.getState().getDisplayStreak()
    expect(display.isRecovering).toBe(true)
    expect(display.recoveryDaysLeft).toBe(1)
  })

  it('should set daily goals', () => {
    useStore.getState().setDailyGoals({ reviewTarget: 30, pomodoroTarget: 6 })
    expect(useStore.getState().dailyGoals.reviewTarget).toBe(30)
    expect(useStore.getState().dailyGoals.pomodoroTarget).toBe(6)
  })

  it('should add study time', () => {
    useStore.getState()._addStudyTime(25)
    const today = toLocalDateKey()
    expect(useStore.getState().studyTime[today]).toBe(25)
  })

  it('should start and stop pomodoro (completed)', () => {
    useStore.getState().startPomodoro('note-123')
    expect(useStore.getState().activePomodoro).toBeTruthy()
    expect(useStore.getState().activePomodoro.noteId).toBe('note-123')
    // Simulate 6 min duration by setting startTime
    const sixMinAgo = new Date(Date.now() - 360000).toISOString()
    useStore.setState({ activePomodoro: { ...useStore.getState().activePomodoro, startTime: sixMinAgo } })
    useStore.getState().stopPomodoro(true)
    expect(useStore.getState().activePomodoro).toBeNull()
    expect(useStore.getState().pomodoroSessions.length).toBe(1)
    expect(useStore.getState().pomodoroSessions[0].completed).toBe(true)
  })

  it('should cancel pomodoro if not completed', () => {
    useStore.getState().startPomodoro()
    useStore.getState().stopPomodoro(false)
    expect(useStore.getState().activePomodoro).toBeNull()
    expect(useStore.getState().pomodoroSessions.length).toBe(0)
  })

  it('getTodayPomodoroCount should count today completed sessions', () => {
    const today = new Date().toISOString()
    useStore.setState({ pomodoroSessions: [
      { startTime: today, completed: true, durationMinutes: 25 },
      { startTime: today, completed: false, durationMinutes: 5 },
    ] })
    expect(useStore.getState().getTodayPomodoroCount()).toBe(1)
  })

  it('getTodayFocusMinutes should sum completed session durations', () => {
    const today = new Date().toISOString()
    useStore.setState({ pomodoroSessions: [
      { startTime: today, completed: true, durationMinutes: 25 },
      { startTime: today, completed: true, durationMinutes: 30 },
    ] })
    expect(useStore.getState().getTodayFocusMinutes()).toBe(55)
  })

  it('should recover streak', () => {
    useStore.setState({ streak: { current: 5, longest: 5, lastDate: toLocalDateKey(), recoveryStatus: 'recovering', recoveryDaysLeft: 1, protectedDays: 1, brokenDate: '2024-01-01', milestones: [] } })
    useStore.getState().recoverStreak()
    expect(useStore.getState().streak.recoveryStatus).toBeNull()
    expect(useStore.getState().streak.milestones.some(m => m.level === 'recovered')).toBe(true)
  })

  // NCL-44：heatmap / studyTime 过去同时写 Dexie 与 localStorage，现在只写 Dexie
  it('记录学习活动只写 Dexie，不再镜像 heatmap 到 localStorage', async () => {
    await useStore.getState()._recordStudyActivity()

    const heatmapWrites = vi.mocked(saveDataSync).mock.calls
      .filter(([key]) => key === STORAGE_KEYS.STUDY_HEATMAP)
    expect(heatmapWrites).toHaveLength(0)
    expect(db.studyDays.put).toHaveBeenCalled()
  })

  it('加载统计时把 localStorage 的历史回填进 studyDays 并清掉旧副本', async () => {
    loadDataSync.mockImplementation((key) => {
      if (key === STORAGE_KEYS.STUDY_HEATMAP) return { '2026-01-01': 5 }
      if (key === STORAGE_KEYS.STUDY_TIME) return { '2026-01-01': 30 }
      return null
    })
    const removeSpy = vi.spyOn(Storage.prototype, 'removeItem')

    await useStore.getState().loadAnalyticsFromDB()

    expect(db.studyDays.put).toHaveBeenCalledWith(expect.objectContaining({
      date: '2026-01-01', cardCount: 5, totalMinutes: 30,
    }))
    expect(removeSpy).toHaveBeenCalledWith(STORAGE_KEYS.STUDY_HEATMAP)
    expect(removeSpy).toHaveBeenCalledWith(STORAGE_KEYS.STUDY_TIME)
    expect(useStore.getState().studyHeatmap['2026-01-01']).toBe(5)
    expect(useStore.getState().studyTime['2026-01-01']).toBe(30)
    removeSpy.mockRestore()
  })
})
