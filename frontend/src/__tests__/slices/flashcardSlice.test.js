/**
 * Flashcard Slice 单元测试 — 使用真实 Zustand create()
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createFlashcardSlice } from '../../store/slices/flashcardSlice.js'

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
}))

vi.mock('../../db/db.js', () => ({
  db: {
    flashcards: { put: vi.fn(() => Promise.resolve()), update: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()) },
    reviewLogs: { put: vi.fn(() => Promise.resolve()) },
    difficultyConfig: { put: vi.fn(() => Promise.resolve()) },
  },
}))

function createTestStore() {
  return create((set, get) => ({
    ...createFlashcardSlice(set, get),
    checkAchievements: vi.fn(),
    ensureTagsExist: vi.fn(),
    exams: [],
    dailyGoals: { reviewCapTarget: 30 },
    notes: [],
    contentLinks: [],
    learningCycleLogs: [],
    updateCycleStep: vi.fn(),
    addContentLink: vi.fn(),
    globalTags: [],
  }))
}

describe('createFlashcardSlice', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
  })

  it('should add a flashcard with SM-2 default fields', () => {
    const card = useStore.getState().addFlashcard({ front: 'Q1', back: 'A1', tags: ['math'] })
    expect(card.id).toBeTruthy()
    expect(card.front).toBe('Q1')
    expect(card.easeFactor).toBe(2.5)
    expect(useStore.getState().flashcards.length).toBe(1)
  })

  it('should update a flashcard', () => {
    const card = useStore.getState().addFlashcard({ front: 'Q', back: 'A' })
    useStore.getState().updateFlashcard(card.id, { front: 'Updated Q' })
    const updated = useStore.getState().flashcards.find(c => c.id === card.id)
    expect(updated.front).toBe('Updated Q')
  })

  it('should delete a flashcard', () => {
    const card = useStore.getState().addFlashcard({ front: 'Q', back: 'A' })
    useStore.getState().deleteFlashcard(card.id)
    expect(useStore.getState().flashcards.find(c => c.id === card.id)).toBeUndefined()
  })

  it('should reorder flashcards', () => {
    const c1 = useStore.getState().addFlashcard({ front: 'C1', back: 'A1' })
    const c2 = useStore.getState().addFlashcard({ front: 'C2', back: 'A2' })
    useStore.getState().reorderFlashcards(c2.id, c1.id)
    const order = useStore.getState().flashcards.map(c => c.id)
    expect(order.indexOf(c2.id)).toBeLessThan(order.indexOf(c1.id))
  })

  it('should add review log entries', () => {
    useStore.getState().addReviewLog({ cardId: 'card1', result: 'good' })
    expect(useStore.getState().reviewLog.length).toBe(1)
  })

  it('should process review with "good" result and increase level', () => {
    const card = useStore.getState().addFlashcard({ front: 'Q', back: 'A' })
    useStore.getState().processReview(card.id, 'good')
    const updated = useStore.getState().flashcards.find(c => c.id === card.id)
    expect(updated.intervalLevel).toBeGreaterThan(0)
    expect(updated.correctCount).toBeGreaterThan(0)
  })

  it('should process review with "again" result and reset level', () => {
    const card = useStore.getState().addFlashcard({ front: 'Q', back: 'A' })
    useStore.getState().processReview(card.id, 'good')
    useStore.getState().processReview(card.id, 'again')
    const updated = useStore.getState().flashcards.find(c => c.id === card.id)
    expect(updated.intervalLevel).toBe(0)
  })

  it('should toggle star card', () => {
    const card = useStore.getState().addFlashcard({ front: 'Q', back: 'A' })
    useStore.getState().toggleStarCard(card.id)
    expect(useStore.getState().starredCards.includes(card.id)).toBe(true)
    useStore.getState().toggleStarCard(card.id)
    expect(useStore.getState().starredCards.includes(card.id)).toBe(false)
  })

  it('should delete with undo and restore', () => {
    const card = useStore.getState().addFlashcard({ front: 'Q', back: 'A' })
    useStore.getState().deleteWithUndo('flashcard', card)
    expect(useStore.getState().flashcards.find(c => c.id === card.id)).toBeUndefined()
    expect(useStore.getState().recentlyDeleted.type).toBe('flashcard')
    useStore.getState().undoDelete()
    expect(useStore.getState().flashcards.find(c => c.id === card.id)).toBeTruthy()
  })

  it('getDueFlashcards should return cards with nextReviewDate <= now', () => {
    useStore.getState().addFlashcard({ front: 'Due', back: 'A' })
    const card = useStore.getState().flashcards[0]
    useStore.getState().updateFlashcard(card.id, { nextReviewDate: new Date(Date.now() - 100000).toISOString() })
    const due = useStore.getState().getDueFlashcards()
    expect(due.length).toBeGreaterThanOrEqual(1)
  })
})

describe('adjustSmartDifficulty（后端端点已纳入统一认证）', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
    localStorage.clear()
  })

  it('请求 /api/adaptive-difficulty/adjust 时携带配对令牌', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ code: 0, data: { adjustedDifficulty: 4 } }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    localStorage.setItem('studytrace_pairing_token', 'pair-token-abc')
    useStore.setState({
      reviewLog: [{ cardId: 'c1', result: 'good', timestamp: new Date().toISOString() }],
    })

    const adjusted = await useStore.getState().adjustSmartDifficulty('c1', 3)

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/adaptive-difficulty/adjust')
    expect(options.headers.Authorization).toBe('Bearer pair-token-abc')
    expect(adjusted).toBe(4)
    vi.unstubAllGlobals()
  })
})
