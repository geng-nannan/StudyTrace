/**
 * wrongAnswerPageBoundary — 错题页面边界集成测试
 *
 * 验证：
 * - loadWrongAnswersFromDB 返回标准协议并设置分页
 * - loadWrongAnswerSummaryFromDB 返回 total/due/graduated
 * - loadWrongAnswerById 能加载超出首批 50 条的记录
 * - loadMoreWrongAnswers 追加并去重
 * - reloadWrongAnswers 初始加载 50 条 + 设置 hasMore
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { create } from 'zustand'
import { createWrongAnswerSlice } from '../../store/slices/wrongAnswerSlice.js'

// Mock storage and db
vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn(() => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: { WRONG_ANSWERS: 'wav1', PENDING_IMAGES: 'piv1' },
}))

function makeMockDB() {
  return {
    wrongAnswers: {
      put: vi.fn(() => Promise.resolve()),
      update: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
      get: vi.fn(() => Promise.resolve(null)),
      toArray: vi.fn(() => Promise.resolve([])),
      count: vi.fn(() => Promise.resolve(0)),
      where: vi.fn(() => ({ equals: vi.fn(() => ({ first: vi.fn(() => Promise.resolve(null)), toArray: vi.fn(() => Promise.resolve([])) })) })),
      orderBy: vi.fn(() => ({ reverse: vi.fn(() => ({ offset: vi.fn(() => ({ limit: vi.fn(() => ({ toArray: vi.fn(() => Promise.resolve([])) })) })) })) })),
    },
    pendingImages: { put: vi.fn(() => Promise.resolve()), update: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()), each: vi.fn(() => Promise.resolve()) },
    reviewLogs: { where: vi.fn(() => ({ equals: vi.fn(() => ({ toArray: vi.fn(() => Promise.resolve([])) })) })) },
  }
}

vi.mock('../../db/db.js', () => {
  let mock = makeMockDB()
  return { db: mock }
})

const PAGE_SIZE = 50

// 工厂：返回 count 条 mock 记录
function mockRecords(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `wa-${String(i).padStart(3, '0')}`,
    questionText: `题 ${i + 1}`,
    correctAnswer: String(i),
    subject: '数学',
    questionType: 'choice',
    status: 'corrected',
    reviewed: true,
    nextReviewDate: i === count - 1
      ? new Date(Date.now() - 86400000).toISOString()
      : new Date(Date.now() + 30 * 86400000).toISOString(),
    graduated: false,
    mastered: false,
    createdAt: new Date(Date.now() - i * 60000).toISOString(),
  }))
}

describe('wrongAnswerPageBoundary', () => {
  let store

  function initStore(records) {
    // 创建 store 时手动推入错误回答列表
    store.setState({ wrongAnswers: records })
  }

  beforeEach(() => {
    store = create((set, get) => ({
      ...createWrongAnswerSlice(set, get),
      checkAchievements: () => [],
      ensureTagsExist: () => {},
    }))
  })

  it('loadWrongAnswersFromDB 设置分页（totalCount / hasMore）', async () => {
    // 模拟 IndexedDB
    const { db } = await import('../../db/db.js')

    // mock count 返回 51
    db.wrongAnswers.count.mockResolvedValueOnce(51)
    // mock 返回前 50 条
    db.wrongAnswers.orderBy.mockReturnValueOnce({
      reverse: () => ({
        limit: () => ({ toArray: () => Promise.resolve(mockRecords(50)) }),
      }),
    })

    const result = await store.getState().loadWrongAnswersFromDB()
    expect(result.success).toBe(true)
    expect(result.source).toBe('indexedDB')

    const pag = store.getState().wrongAnswersPagination
    expect(pag.currentPage).toBe(1)
    expect(pag.totalCount).toBe(51)
    expect(pag.hasMore).toBe(true)
  })

  it('loadWrongAnswerSummaryFromDB 返回 total/due/graduated（total=51/due=1）', async () => {
    const { db } = await import('../../db/db.js')
    const records = mockRecords(51)
    db.wrongAnswers.toArray.mockResolvedValueOnce(records)

    const result = await store.getState().loadWrongAnswerSummaryFromDB()
    expect(result.summary.totalCount).toBe(51)
    expect(result.summary.dueCount).toBe(1)
    expect(typeof result.summary.graduatedCount).toBe('number')
  })

  it('loadWrongAnswerById 能加载超出首批 50 条的记录', async () => {
    const { db } = await import('../../db/db.js')
    const wa51 = { id: 'wa-051', questionText: '第51题', correctAnswer: '42', subject: '数学' }
    db.wrongAnswers.get.mockResolvedValueOnce(wa51)

    const record = await store.getState().loadWrongAnswerById('wa-051')
    expect(record).toBeTruthy()
    expect(record.questionText).toBe('第51题')

    // Store 中应该被合并
    const inStore = store.getState().wrongAnswers.find(w => w.id === 'wa-051')
    expect(inStore).toBeTruthy()
  })

  it('loadMoreWrongAnswers 追加新项并去重', async () => {
    // 初始 50 条在 store
    const initial = mockRecords(50)
    store.setState({ wrongAnswers: initial, wrongAnswersPagination: { currentPage: 1, pageSize: PAGE_SIZE, totalCount: 51, hasMore: true } })

    const { db } = await import('../../db/db.js')
    // 第 2 页返回第 51 条
    db.wrongAnswers.orderBy.mockReturnValueOnce({
      reverse: () => ({
        offset: () => ({
          limit: () => ({ toArray: () => Promise.resolve(mockRecords(51).slice(50, 51)) }),
        }),
      }),
    })

    const result = await store.getState().loadMoreWrongAnswers()
    expect(result.success).toBe(true)
    expect(result.count).toBe(1)

    const list = store.getState().wrongAnswers
    expect(list.length).toBe(51)
    expect(list.some(w => w.id === 'wa-050')).toBe(true)
  })

  it('reloadWrongAnswers 初始加载 50 条 + 设置 hasMore', async () => {
    const { db } = await import('../../db/db.js')
    db.wrongAnswers.count.mockResolvedValueOnce(100)
    db.wrongAnswers.orderBy.mockReturnValueOnce({
      reverse: () => ({
        offset: () => ({
          limit: () => ({ toArray: () => Promise.resolve(mockRecords(50)) }),
        }),
      }),
    })

    const result = await store.getState().reloadWrongAnswers()
    expect(result.success).toBe(true)
    expect(result.count).toBe(50)

    const pag = store.getState().wrongAnswersPagination
    expect(pag.totalCount).toBe(100)
    expect(pag.hasMore).toBe(true)
  })
})
