/**
 * wrongAnswerLogMerge — 错题复习日志来源优先级测试
 *
 * 验证 loadWrongAnswerReviewLog 和 loadReviewLogsFromDB 的优先级规则：
 * - DB > canonical LS > legacy LS
 * - 相同 id 的 canonical 不会被 legacy 覆盖
 * - 不同 id 相同 session 不会被覆盖
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'

// 直接测试 internal helpers（通过 mock storage 隔离）
vi.mock('../../utils/storage.js', () => {
  let store = {}
  return {
    loadDataSync: vi.fn((key) => {
      const raw = store[key]
      return raw ? JSON.parse(raw) : null
    }),
    saveDataSync: vi.fn((key, data) => {
      store[key] = JSON.stringify(data)
      return true
    }),
    STORAGE_KEYS: {},
    _set: (k, v) => { store[k] = JSON.stringify(v) },
    _clear: () => { store = {} },
  }
})

beforeEach(async () => {
  const mod = await import('../../utils/storage.js')
  mod._clear()
})

describe('loadWrongAnswerReviewLog', () => {
  it('canonical 优先于 legacy（相同 id）', async () => {
    const storage = await import('../../utils/storage.js')

    // canonical 和 legacy 都有 id='log-1'
    storage._set('smartstudy_wrong_answer_review_log', [
      { id: 'log-1', wrongAnswerId: 'wa-1', reviewedAt: '2026-07-01T10:00:00Z', rating: 'good' },
    ])
    storage._set('studytrace_wa_review_log', [
      { id: 'log-1', wrongAnswerId: 'wa-1', reviewedAt: '2026-07-01T12:00:00Z', rating: 'hard' },
    ])

    const { createWrongAnswerSlice, loadWrongAnswerReviewLog } = await import('../../store/slices/wrongAnswerSlice.js')
    // 直接调用内部函数（通过模块暴露）
    // 由于 loadWrongAnswerReviewLog 不是 export 的，我们通过 createStore 间接测试

    const { create } = await import('zustand')
    const store = create((set, get) => createWrongAnswerSlice(set, get))

    // 加载日志
    await store.getState().loadWrongAnswersFromDB()
    const logs = store.getState().wrongAnswerReviewLog

    const log = logs.find(l => l.id === 'log-1')
    expect(log).toBeTruthy()
    // canonical 的 rating='good' 应优先于 legacy 的 rating='hard'
    expect(log.rating).toBe('good')
  })

  it('canonical 优先于 legacy（不同 id 相同 session）', async () => {
    const storage = await import('../../utils/storage.js')

    // 这需要模拟 IndexedDB 不可用的回退路径
    const db = await import('../../db/db.js')

    // canonical 有 session='sess-1'
    storage._set('smartstudy_wrong_answer_review_log', [
      { wrongAnswerId: 'wa-1', sessionId: 'sess-1', reviewedAt: '2026-07-01T10:00:00Z', rating: 'good' },
    ])
    // legacy 也有 session='sess-1'（不同 id）
    storage._set('studytrace_wa_review_log', [
      { wrongAnswerId: 'wa-1', sessionId: 'sess-1', reviewedAt: '2026-07-01T12:00:00Z', rating: 'again' },
    ])

    const { create } = await import('zustand')
    const { createWrongAnswerSlice } = await import('../../store/slices/wrongAnswerSlice.js')
    const store = create((set, get) => ({
      ...createWrongAnswerSlice(set, get),
      checkAchievements: () => [],
      ensureTagsExist: () => {},
    }))

    await store.getState().loadWrongAnswersFromDB()
    const logs = store.getState().wrongAnswerReviewLog

    // 应该只有一条记录
    const matching = logs.filter(l => l.sessionId === 'sess-1')
    expect(matching.length).toBe(1)
    // canonical 优先
    expect(matching[0].rating).toBe('good')
  })

  it('只有 legacy 无 canonical 时正常使用 legacy', async () => {
    const storage = await import('../../utils/storage.js')

    storage._set('studytrace_wa_review_log', [
      { id: 'legacy-1', wrongAnswerId: 'wa-1', reviewedAt: '2026-07-01T10:00:00Z', rating: 'hard' },
    ])

    const { create } = await import('zustand')
    const { createWrongAnswerSlice } = await import('../../store/slices/wrongAnswerSlice.js')
    const store = create((set, get) => ({
      ...createWrongAnswerSlice(set, get),
      checkAchievements: () => [],
      ensureTagsExist: () => {},
    }))

    await store.getState().loadWrongAnswersFromDB()
    const logs = store.getState().wrongAnswerReviewLog
    const log = logs.find(l => l.id === 'legacy-1')
    expect(log).toBeTruthy()
    expect(log.rating).toBe('hard')
  })

  it('去重在前，排序在后（不会改变来源优先级）', async () => {
    const storage = await import('../../utils/storage.js')

    // 这个测试验证：去重发生在排序之前
    storage._set('smartstudy_wrong_answer_review_log', [
      { wrongAnswerId: 'wa-1', sessionId: 'sess-canon', reviewedAt: '2026-07-30T10:00:00Z', rating: 'good' },
    ])
    storage._set('studytrace_wa_review_log', [
      { wrongAnswerId: 'wa-1', sessionId: 'sess-canon', reviewedAt: '2026-07-30T12:00:00Z', rating: 'again' },
      { wrongAnswerId: 'wa-2', sessionId: 'sess-legacy', reviewedAt: '2026-07-30T08:00:00Z', rating: 'hard' },
    ])

    const { create } = await import('zustand')
    const { createWrongAnswerSlice } = await import('../../store/slices/wrongAnswerSlice.js')
    const store = create((set, get) => ({
      ...createWrongAnswerSlice(set, get),
      checkAchievements: () => [],
      ensureTagsExist: () => {},
    }))

    await store.getState().loadWrongAnswersFromDB()
    const logs = store.getState().wrongAnswerReviewLog

    // wa-1 session='sess-canon' 应该保留 canonical 的 rating='good'
    const wa1 = logs.find(l => l.wrongAnswerId === 'wa-1')
    expect(wa1).toBeTruthy()
    expect(wa1.rating).toBe('good')

    // wa-2 来自 legacy
    const wa2 = logs.find(l => l.wrongAnswerId === 'wa-2')
    expect(wa2).toBeTruthy()
  })
})
