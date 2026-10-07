/**
 * Flashcard Slice 单元测试 — 使用真实 Zustand create()
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createFlashcardSlice } from '../../store/slices/flashcardSlice.js'

const { flashcardsMock } = vi.hoisted(() => ({ flashcardsMock: vi.fn() }))
vi.mock('../../services/aiClient.js', () => ({
  default: { flashcards: (...args) => flashcardsMock(...args) },
}))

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

  it('should delete with undo and restore', async () => {
    const card = useStore.getState().addFlashcard({ front: 'Q', back: 'A' })
    // deleteWithUndo / undoDelete 现在是 async：要等 IndexedDB 真正落地（ST-AUD-018）
    await useStore.getState().deleteWithUndo('flashcard', card)
    expect(useStore.getState().flashcards.find(c => c.id === card.id)).toBeUndefined()
    expect(useStore.getState().recentlyDeleted.type).toBe('flashcard')
    await useStore.getState().undoDelete()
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

  // ─── E-04 / G-04：笔记正文的字节预算与降级来源标识 ───────────────

  describe('previewFlashcardsFromContent（vault 笔记路径）', () => {
    it('按传入标题/正文请求 AI，并标注来源与 noteId', async () => {
      flashcardsMock.mockResolvedValue({ cards: [{ front: 'Q1', back: 'A1' }, { front: 'Q2', back: 'A2' }] })

      const cards = await useStore.getState().previewFlashcardsFromContent({
        noteId: 'L1',
        title: '本地笔记',
        content: '正文内容',
      })

      expect(flashcardsMock).toHaveBeenCalledWith({ noteContent: '正文内容', noteTitle: '本地笔记' })
      expect(cards).toHaveLength(2)
      expect(cards[0].noteId).toBe('L1')
      expect(cards[0]._source).toBe('ai')
      expect(cards[0]._noteTruncated).toBe(false)
    })

    it('超长正文按 UTF-8 字节截断后才发送，并标记已截断', async () => {
      flashcardsMock.mockResolvedValue({ cards: [{ front: 'Q', back: 'A' }] })

      const cards = await useStore.getState().previewFlashcardsFromContent({
        noteId: 'L1',
        title: '本地笔记',
        content: '中'.repeat(100000), // 300,000 字节，超过 256KB 预算
      })

      const bytes = new TextEncoder().encode(flashcardsMock.mock.calls[0][0].noteContent).length
      expect(bytes).toBeLessThanOrEqual(256 * 1024)
      expect(bytes).toBeGreaterThan(200 * 1024)
      expect(cards[0]._noteTruncated).toBe(true)
    })

    it('AI 失败时退回本地草稿并标注来源，不伪装成 AI 结果', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      flashcardsMock.mockRejectedValue(new Error('上游不可用'))

      const cards = await useStore.getState().previewFlashcardsFromContent({
        noteId: 'L1',
        title: '本地笔记',
        content: '第一行足够长的内容\n第二行足够长的内容\n第三行足够长的内容',
      })

      expect(cards.length).toBeGreaterThan(0)
      expect(cards[0]._source).toBe('local-fallback')
      expect(cards[0].noteId).toBe('L1')
      errorSpy.mockRestore()
    })

    it('空正文不发请求也不产生草稿', async () => {
      flashcardsMock.mockClear()

      const cards = await useStore.getState().previewFlashcardsFromContent({ noteId: 'L1', title: 't', content: '' })

      expect(cards).toEqual([])
      expect(flashcardsMock).not.toHaveBeenCalled()
    })
  })

  describe('previewFlashcardsFromNote', () => {
    const NOTE_MAX_BYTES = 256 * 1024

    function seedNote(content) {
      useStore.setState({ notes: [{ id: 'n1', title: '长笔记', content }] })
    }

    function sentNoteContent() {
      return flashcardsMock.mock.calls[0][0].noteContent
    }

    it('超长中文笔记按 UTF-8 字节截断后才发送（不超过 256KB）', async () => {
      flashcardsMock.mockResolvedValue({ cards: [{ front: 'Q', back: 'A' }] })
      seedNote('中'.repeat(100000)) // 300,000 字节，超过专属预算

      const cards = await useStore.getState().previewFlashcardsFromNote('n1')

      const bytes = new TextEncoder().encode(sentNoteContent()).length
      expect(bytes).toBeLessThanOrEqual(NOTE_MAX_BYTES)
      expect(bytes).toBeGreaterThan(200 * 1024) // 截断而不是丢弃
      expect(cards[0]._noteTruncated).toBe(true)
    })

    it('未超限的笔记原样发送，且不标记截断', async () => {
      flashcardsMock.mockResolvedValue({ cards: [{ front: 'Q', back: 'A' }] })
      const content = '中'.repeat(1000)
      seedNote(content)

      const cards = await useStore.getState().previewFlashcardsFromNote('n1')

      expect(sentNoteContent()).toBe(content)
      expect(cards[0]._noteTruncated).toBe(false)
    })

    it('AI 返回失败时，草稿标记为本地回退而不是 AI 结果', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      flashcardsMock.mockResolvedValue({ error: '请求体超过上限' })
      seedNote('第一行足够长的内容\n第二行足够长的内容\n第三行足够长的内容')

      const cards = await useStore.getState().previewFlashcardsFromNote('n1')

      expect(cards.length).toBeGreaterThan(0)
      expect(cards.every(c => c._source === 'local-fallback')).toBe(true)
      errorSpy.mockRestore()
    })

    it('AI 成功时草稿标记为 ai 来源', async () => {
      flashcardsMock.mockResolvedValue({ cards: [{ front: 'Q', back: 'A' }] })
      seedNote('普通笔记')

      const cards = await useStore.getState().previewFlashcardsFromNote('n1')

      expect(cards.every(c => c._source === 'ai')).toBe(true)
    })
  })
})
