/**
 * examPaperPageBoundary — 试卷页面边界集成测试
 *
 * 验证：
 * - loadExamPapersFromDB 设置分页
 * - loadExamPaperById 按 ID 加载 + 合并进 Store
 * - loadExamPaperSummaryFromDB 返回 total/graded
 * - loadMoreExamPapers 追加
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createExamPaperSlice } from '../../store/slices/examPaperSlice.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn(() => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: { EXAM_PAPERS: 'epv1', PENDING_EXAM_REQUESTS: 'perv1' },
}))

vi.mock('../../db/db.js', () => ({
  db: {
    examPapers: {
      put: vi.fn(() => Promise.resolve()),
      update: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
      get: vi.fn(() => Promise.resolve(null)),
      toArray: vi.fn(() => Promise.resolve([])),
      count: vi.fn(() => Promise.resolve(0)),
      where: vi.fn(() => ({ equals: vi.fn(() => ({ count: vi.fn(() => Promise.resolve(0)) })) })),
      orderBy: vi.fn(() => ({ reverse: vi.fn(() => ({ offset: vi.fn(() => ({ limit: vi.fn(() => ({ toArray: vi.fn(() => Promise.resolve([])) })) })) })) })),
    },
    pendingExamRequests: { put: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
  },
}))

function mockRecords(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `ep-${String(i).padStart(3, '0')}`,
    name: `试卷 ${i + 1}`,
    subject: '数学',
    paperType: 'basic',
    status: i === count - 1 ? 'graded' : 'draft',
    questions: [],
    totalScore: 100,
    sourceConfig: { wrongAnswerIds: [], questionCount: 10 },
    generatedAt: new Date(Date.now() - i * 3600000).toISOString(),
  }))
}

describe('examPaperPageBoundary', () => {
  let store

  beforeEach(() => {
    store = create((set, get) => ({
      ...createExamPaperSlice(set, get),
      checkAchievements: () => [],
      ensureTagsExist: () => {},
      triggerDebouncedSync: () => {},
      wrongAnswers: [],
      flashcards: [],
      exams: [],
    }))
  })

  it('loadExamPapersFromDB 设置分页（total=31/hasMore=true）', async () => {
    const { db } = await import('../../db/db.js')
    db.examPapers.count.mockResolvedValueOnce(31)
    db.examPapers.orderBy.mockReturnValueOnce({
      reverse: () => ({
        limit: () => ({ toArray: () => Promise.resolve(mockRecords(30)) }),
      }),
    })
    db.pendingExamRequests.toArray.mockResolvedValueOnce([])

    const result = await store.getState().loadExamPapersFromDB()
    expect(result.success).toBe(true)
    expect(result.source).toBe('indexedDB')

    const pag = store.getState().examPapersPagination
    expect(pag.currentPage).toBe(1)
    expect(pag.totalCount).toBe(31)
    expect(pag.hasMore).toBe(true)
  })

  it('loadExamPaperById 按 ID 加载第 31 张 + 合并进 Store', async () => {
    store.setState({
      examPapers: mockRecords(30),
      examPapersPagination: { currentPage: 1, pageSize: 30, totalCount: 31, hasMore: true },
    })

    const { db } = await import('../../db/db.js')
    const ep31 = { id: 'ep-030', name: '试卷 31', subject: '数学', status: 'graded' }
    db.examPapers.get.mockResolvedValueOnce(ep31)

    const record = await store.getState().loadExamPaperById('ep-030')
    expect(record).toBeTruthy()
    expect(record.name).toBe('试卷 31')

    // Store 应包含第 31 张
    const list = store.getState().examPapers
    expect(list.some(p => p.id === 'ep-030')).toBe(true)
    expect(list.length).toBe(31)
  })

  it('loadExamPaperSummaryFromDB 返回 total=31/graded=1', async () => {
    const { db } = await import('../../db/db.js')
    db.examPapers.toArray.mockResolvedValueOnce(mockRecords(31))

    const result = await store.getState().loadExamPaperSummaryFromDB()
    expect(result.summary.totalCount).toBe(31)
    expect(result.summary.gradedCount).toBe(1)
  })

  it('loadMoreExamPapers 加载第二页', async () => {
    store.setState({
      examPapers: mockRecords(30),
      examPapersPagination: { currentPage: 1, pageSize: 30, totalCount: 31, hasMore: true },
    })

    const { db } = await import('../../db/db.js')
    db.examPapers.orderBy.mockReturnValueOnce({
      reverse: () => ({
        offset: () => ({
          limit: () => ({ toArray: () => Promise.resolve(mockRecords(31).slice(30, 31)) }),
        }),
      }),
    })

    const result = await store.getState().loadMoreExamPapers()
    expect(result.success).toBe(true)
    expect(result.count).toBe(1)

    const list = store.getState().examPapers
    expect(list.length).toBe(31)
    expect(list.some(p => p.id === 'ep-030')).toBe(true)
  })
})
