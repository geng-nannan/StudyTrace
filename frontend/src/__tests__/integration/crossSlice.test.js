/**
 * Cross-slice Integration 测试 — 使用真实 Zustand create()
 * 验证 8 slice 组合后跨 slice 调用正常工作
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createNotesSlice } from '../../store/slices/notesSlice.js'
import { createFlashcardSlice } from '../../store/slices/flashcardSlice.js'
import { createKnowledgeSlice } from '../../store/slices/knowledgeSlice.js'
import { createAiSlice } from '../../store/slices/aiSlice.js'
import { createAnalyticsSlice } from '../../store/slices/analyticsSlice.js'
import { createLearningSlice } from '../../store/slices/learningSlice.js'
import { createGamificationSlice } from '../../store/slices/gamificationSlice.js'
import { createAppSlice } from '../../store/slices/appSlice.js'
import { db } from '../../db/db.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn((key) => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    NOTES: 'smartstudy_notes_v2', FLASHCARDS: 'smartstudy_flashcards_v3', FOLDERS: 'smartstudy_folders',
    REVIEW_LOG: 'smartstudy_review_logs', STARRED_CARDS: 'smartstudy_starred_cards', CARD_TAGS: 'smartstudy_card_tags',
    STUDY_HEATMAP: 'smartstudy_study_heatmap', STREAK: 'smartstudy_streak_v2', DAILY_GOALS: 'smartstudy_daily_goals',
    STUDY_TIME: 'smartstudy_study_time_v2', POMODORO_LOG: 'smartstudy_pomodoro_log', EXAMS: 'smartstudy_exams',
    CYCLE_LOGS: 'smartstudy_cycle_logs_v2', CONTENT_LINKS: 'smartstudy_content_links_v2',
    GLOBAL_TAGS: 'smartstudy_global_tags_v2', MIGRATION_V2: 'smartstudy_migration_v2',
    MASTERY_MILESTONES: 'smartstudy_mastery_milestones_v2', AI_ASSISTANT_ENABLED: 'smartstudy_ai_assistant_enabled',
    SETTINGS: 'smartstudy_settings',
  },
  clearAllData: vi.fn(() => Promise.resolve(true)),
}))

vi.mock('../../db/db.js', () => ({
  db: {
    transaction: vi.fn(async (...args) => args.at(-1)()),
    notes: { put: vi.fn(() => Promise.resolve()), update: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    folders: { put: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    flashcards: { put: vi.fn(() => Promise.resolve()), update: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    reviewLogs: { put: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    graphNodes: { put: vi.fn(() => Promise.resolve()), update: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()), clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    graphLinks: { put: vi.fn(() => Promise.resolve()), clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    graphSnapshots: { put: vi.fn(() => Promise.resolve()), clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    graphTabs: { clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    nodeComments: { clear: vi.fn(() => Promise.resolve()), bulkPut: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    reflections: { put: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    feynmanSessions: { put: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    cycleLogs: { put: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    contentLinks: { put: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    tags: { put: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    exams: { put: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    masteryMilestones: { put: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    achievements: { toArray: vi.fn(() => Promise.resolve([])) },
    studyDays: { toArray: vi.fn(() => Promise.resolve([])) },
    goals: { toArray: vi.fn(() => Promise.resolve([])) },
  },
}))

vi.mock('../../config/env.js', () => ({
  env: { apiBase: '/api', appTitle: '智学笔记', isDev: true, isProd: false },
}))

vi.mock('../../data/achievements.js', () => ({
  default: [
    { id: 'first_note', title: '知识探索者', icon: '📝', description: '创建第一篇笔记', reward: '徽章', condition: (state) => state.notes.length >= 1 },
    { id: 'first_flashcard', title: '闪卡新手', icon: '🃏', description: '创建第一张闪卡', reward: '复习徽章', condition: (state) => state.flashcards.length >= 1 },
  ],
}))

vi.mock('../../data/reflectionPrompts.js', () => ({
  getDailyPrompts: vi.fn(() => ['今天学了什么？']),
}))

vi.mock('../../data/feynmanTemplates.js', () => ({
  default: [{ name: '通用', steps: ['描述', '举例'] }],
}))

vi.mock('../../db/migration.js', () => ({
  checkMigrationFlag: vi.fn(() => true),
  migrateAllData: vi.fn(() => Promise.resolve({ success: true })),
  migrateV8WrongAnswerStatus: vi.fn(() => Promise.resolve({ success: true })),
}))

function createFullStore() {
  return create((...a) => ({
    ...createNotesSlice(...a),
    ...createFlashcardSlice(...a),
    ...createKnowledgeSlice(...a),
    ...createAiSlice(...a),
    ...createAnalyticsSlice(...a),
    ...createLearningSlice(...a),
    ...createGamificationSlice(...a),
    ...createAppSlice(...a),
  }))
}

describe('Cross-slice Integration', () => {
  let useStore

  beforeEach(() => {
    useStore = createFullStore()
    vi.clearAllMocks()
    // 本文件把 db 整体 mock 成表对象；补一个 tables 数组，让"按 schema 逐表导出/清空"可被驱动
    // （真实实现在 db/db.js 里由 Dexie 提供，见 dataRecovery/dataDurability 两个集成测试）
    db.tables = Object.keys(db)
      .filter((name) => db[name] && typeof db[name].toArray === 'function')
      .map((name) => ({ name, toArray: db[name].toArray, clear: db[name].clear || vi.fn(async () => {}) }))
  })

  it('addNote should trigger checkAchievements across slices', () => {
    let unlocked = useStore.getState().checkAchievements()
    expect(unlocked.length).toBe(0)
    useStore.getState().addNote({ title: 'First Note', content: 'Hello' })
    unlocked = useStore.getState().checkAchievements()
    expect(unlocked.length).toBe(1)
    expect(unlocked[0].id).toBe('first_note')
  })

  it('addFlashcard should trigger checkAchievements', () => {
    useStore.getState().addFlashcard({ front: 'Q', back: 'A' })
    const unlocked = useStore.getState().checkAchievements()
    expect(unlocked.some(a => a.id === 'first_flashcard')).toBe(true)
  })

  it('ensureTagsExist should add tags to globalTags pool', () => {
    expect(useStore.getState().globalTags.length).toBe(0)
    useStore.getState().addNote({ title: 'Tagged Note', content: '', tags: ['physics', 'math'] })
    expect(useStore.getState().globalTags.length).toBeGreaterThan(0)
    expect(useStore.getState().globalTags.some(t => t.name === 'physics')).toBe(true)
    expect(useStore.getState().globalTags.some(t => t.name === 'math')).toBe(true)
  })

  it('adding note and flashcard should both update respective state arrays', () => {
    useStore.getState().addNote({ title: 'Test', content: '' })
    useStore.getState().addFlashcard({ front: 'Q1', back: 'A1' })
    expect(useStore.getState().notes.length).toBe(1)
    expect(useStore.getState().flashcards.length).toBe(1)
  })

  it('fine-grained subscription should work: useStore(s => s.notes) remains array', () => {
    const notesSelector = (s) => s.notes
    expect(notesSelector(useStore.getState()).length).toBe(0)
    useStore.getState().addNote({ title: 'Selector Test', content: '' })
    expect(notesSelector(useStore.getState()).length).toBe(1)
  })

  it('clearAllCache should reset all slices to defaults', async () => {
    useStore.getState().addNote({ title: 'To Clear', content: '' })
    useStore.getState().addFlashcard({ front: 'Q', back: 'A' })
    expect(useStore.getState().notes.length).toBe(1)
    expect(useStore.getState().flashcards.length).toBe(1)
    // clearAllCache 现在会等待数据库清理完成（ST-AUD-005）
    await useStore.getState().clearAllCache()
    expect(useStore.getState().notes).toEqual([])
    expect(useStore.getState().flashcards).toEqual([])
    expect(useStore.getState().theme).toBe('light')
    expect(useStore.getState().fontSize).toBe('md')
  })

  it('exportAllData should include data from all slices', async () => {
    // 导出已改为从 IndexedDB 逐表读取（ST-AUD-003）：断言 schema 与"每张表都被读到"
    const jsonStr = await useStore.getState().exportAllData()
    const data = JSON.parse(jsonStr)

    expect(data.version).toBe('2.0')
    expect(data.tables).toHaveProperty('notes')
    expect(data.tables).toHaveProperty('flashcards')
    expect(db.notes.toArray).toHaveBeenCalled()
    expect(db.flashcards.toArray).toHaveBeenCalled()
  })

  it('loadAllDataFromDB should call all slice load functions', async () => {
    await useStore.getState().loadAllDataFromDB()
    expect(useStore.getState().dataLoaded).toBe(true)
  })
})
