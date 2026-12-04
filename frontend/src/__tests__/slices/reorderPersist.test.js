/**
 * 回归：自定义排序必须落库，刷新后顺序不能丢
 *
 * 复现的缺陷（2026-12-04 查实）：
 *  - reorderNotes / reorderFlashcards 只 set 内存 + saveDataSync，**不写 Dexie**
 *  - 刷新后 loadNotesFromDB / loadFlashcardsFromDB 从 IndexedDB 读回原顺序，
 *    用户刚排好的顺序凭空消失
 *  - 更隐蔽的是：Notes.jsx 每次渲染都按 title/category/updatedAt 重排，
 *    数组顺序本身是瞬时状态——只补落库不改界面，存了也白存
 *
 * 修复后：
 *  - reorder* 返回 Promise<boolean>，整表重编连续 order 并在单事务里落库
 *  - load*FromDB 按 order 恢复（order 缺失的排后面，按 createdAt 兜底）
 *  - Notes.jsx 新增 sortMode='custom' 档，不再重排用户自定义顺序
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'

const dbState = { notes: new Map(), flashcards: new Map() }

const makeTable = (name) => ({
  put: vi.fn(async (row) => { dbState[name].set(String(row.id), { ...row }); return row.id }),
  update: vi.fn(async (id, patch) => {
    const cur = dbState[name].get(String(id))
    if (!cur) return 0
    dbState[name].set(String(id), { ...cur, ...patch })
    return 1
  }),
  delete: vi.fn(async (id) => { dbState[name].delete(String(id)); return 1 }),
  toArray: vi.fn(async () => Array.from(dbState[name].values())),
})

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn(() => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    NOTES: 'smartstudy_notes_v2',
    FOLDERS: 'smartstudy_folders',
    FLASHCARDS: 'smartstudy_flashcards_v3',
    REVIEW_LOG: 'smartstudy_review_logs',
    STARRED_CARDS: 'smartstudy_starred_cards',
    CARD_TAGS: 'smartstudy_card_tags',
    STUDY_HEATMAP: 'smartstudy_study_heatmap',
    STREAK: 'smartstudy_streak_v2',
    DAILY_GOALS: 'smartstudy_daily_goals',
    STUDY_TIME: 'smartstudy_study_time_v2',
    POMODORO_LOG: 'smartstudy_pomodoro_log',
    EXAMS: 'smartstudy_exams',
    CYCLE_LOGS: 'smartstudy_cycle_logs_v2',
    CONTENT_LINKS: 'smartstudy_content_links_v2',
    GLOBAL_TAGS: 'smartstudy_global_tags_v2',
    MIGRATION_V2: 'smartstudy_migration_v2',
    MASTERY_MILESTONES: 'smartstudy_mastery_milestones_v2',
    AI_ASSISTANT_ENABLED: 'smartstudy_ai_assistant_enabled',
    SETTINGS: 'smartstudy_settings',
  },
}))

vi.mock('../../db/db.js', () => ({
  db: {
    notes: makeTable('notes'),
    flashcards: makeTable('flashcards'),
    folders: { put: vi.fn(async () => 1), delete: vi.fn(async () => 1), toArray: vi.fn(async () => []) },
    reviewLogs: { toArray: vi.fn(async () => []) },
    transaction: vi.fn(async (_mode, _tables, fn) => fn()),
  },
}))

const { createNotesSlice } = await import('../../store/slices/notesSlice.js')
const { createFlashcardSlice } = await import('../../store/slices/flashcardSlice.js')
const { db } = await import('../../db/db.js')

const createStore = () => create((set, get) => ({
  ...createNotesSlice(set, get),
  ...createFlashcardSlice(set, get),
  checkAchievements: vi.fn(),
  addGlobalTag: vi.fn(() => true),
  globalTags: [],
  updateTagCounts: vi.fn(),
}))

const seedNotes = (store) => {
  const n1 = store.getState().addNote({ title: 'First', content: '' })
  const n2 = store.getState().addNote({ title: 'Second', content: '' })
  const n3 = store.getState().addNote({ title: 'Third', content: '' })
  return { n1, n2, n3 }
}

describe('自定义排序落库', () => {
  let store

  beforeEach(() => {
    dbState.notes.clear()
    dbState.flashcards.clear()
    vi.clearAllMocks()
    store = createStore()
  })

  it('reorderNotes 把 order 写进 IndexedDB', async () => {
    const { n1, n2 } = seedNotes(store)
    const ok = await store.getState().reorderNotes(n2.id, n1.id)

    expect(ok).toBe(true)
    const persisted = dbState.notes.get(String(n2.id))
    expect(typeof persisted.order).toBe('number')
  })

  it('reorderNotes 后 order 连续无空洞', async () => {
    const { n1, n2, n3 } = seedNotes(store)
    await store.getState().reorderNotes(n3.id, n1.id)

    const orders = Array.from(dbState.notes.values())
      .sort((a, b) => a.order - b.order)
      .map(r => r.order)
    expect(orders).toEqual([0, 1, 2])
  })

  it('刷新后（重新 loadNotesFromDB）顺序保持', async () => {
    const { n1, n2 } = seedNotes(store)
    await store.getState().reorderNotes(n2.id, n1.id)

    const expectedOrder = store.getState().notes.map(n => n.id)

    // 模拟刷新：新建 store，只从 IndexedDB 读
    const fresh = createStore()
    await fresh.getState().loadNotesFromDB()

    expect(fresh.getState().notes.map(n => n.id)).toEqual(expectedOrder)
    expect(fresh.getState().notes[0].id).toBe(n2.id)
  })

  it('reorderNotes 落库失败时返回 false，不抛错', async () => {
    const { n1, n2 } = seedNotes(store)
    db.transaction.mockRejectedValueOnce(new Error('disk full'))

    await expect(store.getState().reorderNotes(n2.id, n1.id)).resolves.toBe(false)
  })

  it('fromId / toId 不存在时返回 false 且不写库', async () => {
    seedNotes(store)
    const before = db.notes.update.mock.calls.length

    await expect(store.getState().reorderNotes('nope', 'nada')).resolves.toBe(false)
    expect(db.notes.update.mock.calls.length).toBe(before)
  })

  it('loadNotesFromDB：order 缺失的记录排在后面并按 createdAt 兜底', async () => {
    dbState.notes.set('a', { id: 'a', title: 'A', order: 1, createdAt: '2026-01-01T00:00:00.000Z' })
    dbState.notes.set('b', { id: 'b', title: 'B', createdAt: '2026-01-02T00:00:00.000Z' })
    dbState.notes.set('c', { id: 'c', title: 'C', order: 0, createdAt: '2026-01-03T00:00:00.000Z' })

    await store.getState().loadNotesFromDB()

    // c(order 0) → a(order 1) → b(无 order，兜底排最后)
    expect(store.getState().notes.map(n => n.id)).toEqual(['c', 'a', 'b'])
  })

  it('reorderFlashcards 同样落库并刷新后保持', async () => {
    const c1 = store.getState().addFlashcard({ front: 'Q1', back: 'A1' })
    const c2 = store.getState().addFlashcard({ front: 'Q2', back: 'A2' })

    const ok = await store.getState().reorderFlashcards(c2.id, c1.id)
    expect(ok).toBe(true)

    const fresh = createStore()
    await fresh.getState().loadFlashcardsFromDB()
    expect(fresh.getState().flashcards[0].id).toBe(c2.id)
  })
})
