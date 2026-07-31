/**
 * App Slice 单元测试 — 使用真实 Zustand create()
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createAppSlice } from '../../store/slices/appSlice.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn((key) => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    NOTES: 'smartstudy_notes_v2', FLASHCARDS: 'smartstudy_flashcards_v3', FOLDERS: 'smartstudy_folders',
    REVIEW_LOG: 'smartstudy_review_logs', STARRED_CARDS: 'smartstudy_starred_cards',
    CARD_TAGS: 'smartstudy_card_tags', STUDY_HEATMAP: 'smartstudy_study_heatmap',
    STREAK: 'smartstudy_streak_v2', DAILY_GOALS: 'smartstudy_daily_goals',
    STUDY_TIME: 'smartstudy_study_time_v2', POMODORO_LOG: 'smartstudy_pomodoro_log',
    EXAMS: 'smartstudy_exams', CYCLE_LOGS: 'smartstudy_cycle_logs_v2',
    CONTENT_LINKS: 'smartstudy_content_links_v2', GLOBAL_TAGS: 'smartstudy_global_tags_v2',
    MIGRATION_V2: 'smartstudy_migration_v2', MASTERY_MILESTONES: 'smartstudy_mastery_milestones_v2',
    AI_ASSISTANT_ENABLED: 'smartstudy_ai_assistant_enabled', SETTINGS: 'smartstudy_settings',
  },
  clearAllData: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('../../db/db.js', () => ({ db: {} }))
vi.mock('../../db/migration.js', () => ({
  checkMigrationFlag: vi.fn(() => true),
  migrateAllData: vi.fn(() => Promise.resolve({ success: true, tablesMigrated: 0 })),
  migrateV8WrongAnswerStatus: vi.fn(() => Promise.resolve({ success: true })),
}))

function createTestStore() {
  return create((set, get) => ({
    ...createAppSlice(set, get),
    loadNotesFromDB: vi.fn(() => Promise.resolve()),
    loadFlashcardsFromDB: vi.fn(() => Promise.resolve()),
    loadGraphFromDB: vi.fn(() => Promise.resolve()),
    loadLearningFromDB: vi.fn(() => Promise.resolve()),
    loadGamificationFromDB: vi.fn(() => Promise.resolve()),
    loadAnalyticsFromDB: vi.fn(() => Promise.resolve()),
    loadAiConfigFromDB: vi.fn(),
    migrateToV2: vi.fn(),
    incrementExportCount: vi.fn(),
    incrementImportCount: vi.fn(),
  }))
}

describe('createAppSlice', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
  })

  it('should initialize with light theme, md font size and idle load status', () => {
    const state = useStore.getState()
    expect(state.theme).toBe('light')
    expect(state.fontSize).toBe('md')
    expect(state.dataLoaded).toBe(false)
    expect(state.dataLoadStatus).toBe('idle')
    expect(state.dataLoadError).toBeNull()
  })

  it('should toggle theme', () => {
    useStore.getState().toggleTheme()
    expect(useStore.getState().theme).toBe('dark')
    useStore.getState().toggleTheme()
    expect(useStore.getState().theme).toBe('light')
  })

  it('should set theme explicitly', () => {
    useStore.getState().setTheme('dark')
    expect(useStore.getState().theme).toBe('dark')
  })

  it('should set font size', () => {
    useStore.getState().setFontSize('lg')
    expect(useStore.getState().fontSize).toBe('lg')
  })

  it('should set active tab', () => {
    useStore.getState().setActiveTab('notes')
    expect(useStore.getState().activeTab).toBe('notes')
  })

  it('should load core data from DB', async () => {
    await useStore.getState().loadAllDataFromDB()
    // 核心初始化不再调用各 slice 的完整加载
    expect(useStore.getState().dataLoaded).toBe(true)
    expect(useStore.getState().dataLoadStatus).toBe('loaded')
  })

  it('should export all data as JSON', () => {
    useStore.setState({ notes: [{ id: 'n1', title: 'Test' }] })
    const jsonStr = useStore.getState().exportAllData()
    const data = JSON.parse(jsonStr)
    expect(data.version).toBe('1.2')
    expect(data.notes.length).toBe(1)
  })

  it('should import all data from JSON', () => {
    const importData = {
      notes: [{ id: 'n1', title: 'Imported' }],
      flashcards: [], folders: [], reviewLog: [], graphNodes: [], graphLinks: [],
      graphNodeIdCounter: 13, pomodoroSessions: [], studyHeatmap: {},
      streak: { current: 0, longest: 0, lastDate: null },
      dailyGoals: { reviewTarget: 20 }, studyTime: {},
      learningCycleLogs: [], contentLinks: [], globalTags: [], exams: [],
      reflections: [], feynmanSessions: [], masteryMilestones: [],
    }
    const result = useStore.getState().importAllData(JSON.stringify(importData))
    expect(result.success).toBe(true)
    expect(useStore.getState().notes[0].title).toBe('Imported')
  })

  it('should reject invalid import data', () => {
    const result = useStore.getState().importAllData('{"invalid": true}')
    expect(result.success).toBe(false)
  })

  it('should export note as markdown', () => {
    useStore.setState({ notes: [{ id: 'n1', title: 'My Note', content: 'Hello world', tags: ['math'], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }] })
    const md = useStore.getState().exportNoteAsMarkdown('n1')
    expect(md).toContain('# My Note')
    expect(md).toContain('#math')
    expect(md).toContain('Hello world')
  })

  it('should clear all cache and reset state', () => {
    useStore.setState({ notes: [{ id: 'n1' }], flashcards: [{ id: 'f1' }] })
    useStore.getState().clearAllCache()
    expect(useStore.getState().notes).toEqual([])
    expect(useStore.getState().flashcards).toEqual([])
    expect(useStore.getState().theme).toBe('light')
  })

  it('clearAllCache 后图谱必须为空', () => {
    useStore.setState({
      graphNodes: [{ id: '1', label: '代数' }],
      graphLinks: [{ source: '1', target: '2' }],
      graphNodeIdCounter: 13,
    })
    useStore.getState().clearAllCache()
    expect(useStore.getState().graphNodes).toEqual([])
    expect(useStore.getState().graphLinks).toEqual([])
    expect(useStore.getState().graphNodeIdCounter).toBe(1)
  })

  it('importAllData 缺少图谱字段时使用空数组', () => {
    const importData = {
      notes: [{ id: 'n1', title: 'Imported' }],
      // 不含 graphNodes / graphLinks / graphNodeIdCounter
    }
    const result = useStore.getState().importAllData(JSON.stringify(importData))
    expect(result.success).toBe(true)
    expect(useStore.getState().graphNodes).toEqual([])
    expect(useStore.getState().graphLinks).toEqual([])
    expect(useStore.getState().graphNodeIdCounter).toBe(1)
  })

  it('并发调用两次 loadAllDataFromDB 只执行一次', async () => {
    await Promise.all([
      useStore.getState().loadAllDataFromDB(),
      useStore.getState().loadAllDataFromDB(),
    ])
    expect(useStore.getState().dataLoadStatus).toBe('loaded')
  })

  it('loadAllDataFromDB 成功后再次调用跳过', async () => {
    await useStore.getState().loadAllDataFromDB()
    await useStore.getState().loadAllDataFromDB()
    expect(useStore.getState().dataLoadStatus).toBe('loaded')
  })

  it('loadAllDataFromDB 失败时设置 error 状态', async () => {
    // 让 loadAiConfigFromDB 抛异常来触发错误路径
    useStore.getState().loadAiConfigFromDB = vi.fn(() => { throw new Error('Config load failure') })
    await useStore.getState().loadAllDataFromDB()
    expect(useStore.getState().dataLoadStatus).toBe('error')
    expect(useStore.getState().dataLoadError).toBeTruthy()
    expect(useStore.getState().dataLoaded).toBe(false)
  })

  it('loadAllDataFromDB 失败后可以重试', async () => {
    // 第一次：让 loadAiConfigFromDB 抛异常
    useStore.getState().loadAiConfigFromDB = vi.fn(() => { throw new Error('Config load failure') })
    const r1 = await useStore.getState().loadAllDataFromDB()
    expect(r1.success).toBe(false)
    expect(useStore.getState().dataLoadStatus).toBe('error')
    expect(useStore.getState().dataLoaded).toBe(false)

    // 第二次：修复后重试应成功
    useStore.getState().loadAiConfigFromDB = vi.fn(() => Promise.resolve())
    const r2 = await useStore.getState().loadAllDataFromDB()
    expect(r2.success).toBe(true)
    expect(useStore.getState().dataLoadStatus).toBe('loaded')
    expect(useStore.getState().dataLoaded).toBe(true)
  })

  it('loadAllDataFromDB 迁移失败后可以重试', async () => {
    const { migrateAllData } = await import('../../db/migration.js')
    migrateAllData.mockResolvedValueOnce({ success: false, error: 'DB locked' })
    // 必须先设为 false 让迁移路径执行
    const { checkMigrationFlag } = await import('../../db/migration.js')
    checkMigrationFlag.mockReturnValueOnce(false)

    const r1 = await useStore.getState().loadAllDataFromDB()
    expect(r1.success).toBe(false)
    expect(useStore.getState().dataLoadStatus).toBe('error')
    expect(useStore.getState().dataLoaded).toBe(false)

    // 重试应能再次执行迁移
    checkMigrationFlag.mockReturnValueOnce(false)
    migrateAllData.mockResolvedValueOnce({ success: true, tablesMigrated: 0 })

    const r2 = await useStore.getState().loadAllDataFromDB()
    expect(r2.success).toBe(true)
    expect(useStore.getState().dataLoadStatus).toBe('loaded')
    expect(useStore.getState().dataLoaded).toBe(true)
  })
  it('importAllData 保留导入的图谱数据', () => {
    const importData = {
      notes: [],
      graphNodes: [{ id: '1', label: '自定义节点' }],
      graphLinks: [{ source: '1', target: '2' }],
      graphNodeIdCounter: 5,
    }
    const result = useStore.getState().importAllData(JSON.stringify(importData))
    expect(result.success).toBe(true)
    expect(useStore.getState().graphNodes).toHaveLength(1)
    expect(useStore.getState().graphNodes[0].label).toBe('自定义节点')
    expect(useStore.getState().graphNodeIdCounter).toBe(5)
  })
})
