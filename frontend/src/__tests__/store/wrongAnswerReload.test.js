/**
 * wrongAnswerReload — 错题重新加载逻辑测试
 *
 * 验证 reloadWrongAnswers 正确从 DB 加载而不用先清空 Store。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createWrongAnswerSlice } from '../../store/slices/wrongAnswerSlice.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn(() => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: { WRONG_ANSWERS: 'wav1', PENDING_IMAGES: 'piv1' },
}))

vi.mock('../../db/db.js', () => ({
  db: {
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
  },
}))

describe('wrongAnswerReload', () => {
  let store

  beforeEach(() => {
    store = create((set, get) => ({
      ...createWrongAnswerSlice(set, get),
      checkAchievements: () => [],
      ensureTagsExist: () => {},
    }))
  })

  it('reloadWrongAnswers 从空 Store 加载正常', async () => {
    const { db } = await import('../../db/db.js')
    db.wrongAnswers.count.mockResolvedValueOnce(0)
    db.wrongAnswers.orderBy.mockReturnValueOnce({
      reverse: () => ({
        offset: () => ({
          limit: () => ({ toArray: () => Promise.resolve([]) }),
        }),
      }),
    })

    const result = await store.getState().reloadWrongAnswers()
    expect(result.success).toBe(true)
    expect(result.count).toBe(0)

    const pag = store.getState().wrongAnswersPagination
    expect(pag.totalCount).toBe(0)
    expect(pag.hasMore).toBe(false)
  })

  it('reloadWrongAnswers 已有 50 条后重新加载不丢旧数据', async () => {
    const initialRecords = Array.from({ length: 50 }, (_, i) => ({
      id: `old-${i}`,
      questionText: `旧题 ${i}`,
      correctAnswer: String(i),
      subject: '数学',
    }))
    store.setState({
      wrongAnswers: initialRecords,
      wrongAnswersPagination: { currentPage: 1, pageSize: 50, totalCount: 50, hasMore: false },
    })

    const { db } = await import('../../db/db.js')
    // 模拟 reload 时返回不同数据
    const freshRecords = Array.from({ length: 50 }, (_, i) => ({
      id: `fresh-${i}`,
      questionText: `新题 ${i}`,
      correctAnswer: String(i),
      subject: '数学',
    }))
    db.wrongAnswers.count.mockResolvedValueOnce(50)
    db.wrongAnswers.orderBy.mockReturnValueOnce({
      reverse: () => ({
        offset: () => ({
          limit: () => ({ toArray: () => Promise.resolve(freshRecords) }),
        }),
      }),
    })

    const result = await store.getState().reloadWrongAnswers()
    expect(result.success).toBe(true)
    expect(result.count).toBe(50)

    // reload 后用新数据替换
    const list = store.getState().wrongAnswers
    expect(list.length).toBe(50)
    expect(list[0].questionText).toContain('新题')
  })

  it('reloadWrongAnswers 失败时保留旧数据', async () => {
    const oldRecords = Array.from({ length: 5 }, (_, i) => ({
      id: `keep-${i}`,
      questionText: `保留 ${i}`,
      correctAnswer: String(i),
      subject: '数学',
    }))
    store.setState({
      wrongAnswers: oldRecords,
      wrongAnswersPagination: { currentPage: 1, pageSize: 50, totalCount: 5, hasMore: false },
    })

    const { db } = await import('../../db/db.js')
    db.wrongAnswers.count.mockRejectedValueOnce(new Error('DB unavailable'))

    const result = await store.getState().reloadWrongAnswers()
    expect(result.success).toBe(false)

    // 旧数据仍在
    const list = store.getState().wrongAnswers
    expect(list.length).toBe(5)
    expect(list[0].id).toContain('keep-')
  })
})
