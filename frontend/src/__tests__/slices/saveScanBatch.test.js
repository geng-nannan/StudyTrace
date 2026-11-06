/**
 * saveScanBatch — 扫描入库契约测试（CONTRACT-v2 §3 / §4）
 *
 * 覆盖验收场景：
 * - A02：未判定题（isCorrect === null）不进错误统计、草稿不进复习
 * - A03：事务失败 → ok:false、内存无新增、整批不落地
 * - A05：重复保存同一稳定 ID 只留一条，且保留 FSRS / 首次创建时间
 * - A10：判分作废的记录重存时不得把旧分数捞回来
 * - SC-06：题干置信度与作答置信度分开存，绝不互相顶替
 *
 * db 全量 mock：这里验的是「契约语义」，不是 IndexedDB 本身的行为。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'

const storedRows = []

const bulkPut = vi.fn((records) => {
  storedRows.push(...records)
  return Promise.resolve()
})
const tagsToArray = vi.fn(() => Promise.resolve([]))
const tagsBulkPut = vi.fn(() => Promise.resolve())
const transaction = vi.fn((_mode, _a, _b, cb) => cb())

vi.mock('../../db/db.js', () => ({
  db: {
    get wrongAnswers() {
      return { bulkPut, put: bulkPut }
    },
    get tags() {
      return { toArray: tagsToArray, bulkPut: tagsBulkPut }
    },
    get transaction() {
      return transaction
    },
  },
}))

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn(() => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    WRONG_ANSWERS: 'smartstudy_wrong_answers_v1',
    GLOBAL_TAGS: 'smartstudy_global_tags_v1',
  },
}))

import { createWrongAnswerSlice } from '../../store/slices/wrongAnswerSlice.js'

function createTestStore() {
  return create((set, get) => ({
    wrongAnswers: [],
    globalTags: [],
    ensureTagsExist: vi.fn(),
    invalidateDashboardSummary: vi.fn(),
    ...createWrongAnswerSlice(set, get),
  }))
}

/** 一道「还没判定」的题：配对模式的典型形态 */
function pendingItem(overrides = {}) {
  return {
    id: 'batch-1-q-1',
    subject: '数学',
    questionType: 'choice',
    questionText: '1+1=?',
    options: ['A.1', 'B.2'],
    studentAnswer: 'B',
    correctAnswer: 'B',
    isCorrect: null,
    score: null,
    maxScore: 5,
    verdict: null,
    scorePoints: [],
    gradingStatus: 'not_requested',
    ...overrides,
  }
}

function wrongItem(overrides = {}) {
  return pendingItem({ isCorrect: false, score: 0, ...overrides })
}

describe('saveScanBatch 契约 §3 / §4', () => {
  let store

  beforeEach(() => {
    storedRows.length = 0
    bulkPut.mockClear()
    bulkPut.mockImplementation((records) => {
      storedRows.push(...records)
      return Promise.resolve()
    })
    tagsToArray.mockClear()
    tagsBulkPut.mockClear()
    transaction.mockClear()
    transaction.mockImplementation((_mode, _a, _b, cb) => cb())
    store = createTestStore()
  })

  describe('入口校验', () => {
    it('intent 不在枚举内 → INVALID_ITEMS，且不碰数据库', async () => {
      const result = await store.getState().saveScanBatch({ items: [wrongItem()], intent: 'whatever' })

      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_ITEMS')
      expect(result.savedIds).toEqual([])
      expect(transaction).not.toHaveBeenCalled()
    })

    it('items 为空 → INVALID_ITEMS', async () => {
      const result = await store.getState().saveScanBatch({ items: [], intent: 'draft' })

      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_ITEMS')
      expect(transaction).not.toHaveBeenCalled()
    })

    it('缺稳定 ID → 整批拒绝并指出是第几题', async () => {
      const result = await store.getState().saveScanBatch({
        items: [wrongItem(), { ...wrongItem(), id: '  ' }],
        intent: 'draft',
      })

      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_ITEMS')
      expect(result.error).toContain('第 2 题缺少稳定 ID')
      expect(transaction).not.toHaveBeenCalled()
    })

    it('intent wrong_answer 遇到未判定的题 → 拒绝，不让「待核对」混进错题本', async () => {
      const result = await store.getState().saveScanBatch({
        items: [wrongItem({ id: 'a' }), pendingItem({ id: 'b' })],
        intent: 'wrong_answer',
      })

      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_ITEMS')
      expect(result.error).toContain('第 2 题尚未判定为答错')
      expect(transaction).not.toHaveBeenCalled()
    })

    it('intent practice 遇到未判定为答对的题 → 拒绝', async () => {
      const result = await store.getState().saveScanBatch({
        items: [pendingItem({ isCorrect: false })],
        intent: 'practice',
      })

      expect(result.ok).toBe(false)
      expect(result.code).toBe('INVALID_ITEMS')
      expect(result.error).toContain('尚未判定为答对')
    })
  })

  describe('intent → 记录字段映射（§4）', () => {
    it('draft：isCorrect 保持 null、status=draft、reviewed=false、confirmationStatus=unreviewed', async () => {
      const result = await store.getState().saveScanBatch({ items: [pendingItem()], intent: 'draft' })

      expect(result.ok).toBe(true)
      const row = storedRows[0]
      expect(row.isCorrect).toBeNull()
      expect(row.status).toBe('draft')
      expect(row.reviewed).toBe(false)
      expect(row.confirmationStatus).toBe('unreviewed')
      expect(row.captureIntent).toBe('draft')
    })

    it('wrong_answer：判定强制为 false，有正确答案 → corrected，否则 confirmed', async () => {
      await store.getState().saveScanBatch({
        items: [wrongItem({ id: 'a', correctAnswer: 'B' }), wrongItem({ id: 'b', correctAnswer: '' })],
        intent: 'wrong_answer',
      })

      const [a, b] = storedRows
      expect(a.isCorrect).toBe(false)
      expect(a.status).toBe('corrected')
      expect(a.confirmationStatus).toBe('confirmed')
      expect(a.reviewed).toBe(true)
      expect(b.status).toBe('confirmed')
      expect(b.captureIntent).toBe('wrong_answer')
    })

    it('practice：判定强制为 true，status=confirmed', async () => {
      await store.getState().saveScanBatch({
        items: [pendingItem({ isCorrect: true })],
        intent: 'practice',
      })

      expect(storedRows[0].isCorrect).toBe(true)
      expect(storedRows[0].status).toBe('confirmed')
      expect(storedRows[0].captureIntent).toBe('practice')
    })
  })

  describe('A03 事务失败：整批不落地', () => {
    it('bulkPut 抛错 → ok:false / DB_WRITE_FAILED，内存里没有新增', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      bulkPut.mockRejectedValueOnce(new Error('QuotaExceededError'))

      const result = await store.getState().saveScanBatch({
        items: [wrongItem({ id: 'a' }), wrongItem({ id: 'b' })],
        intent: 'wrong_answer',
      })

      expect(result.ok).toBe(false)
      expect(result.code).toBe('DB_WRITE_FAILED')
      expect(result.savedIds).toEqual([])
      expect(result.error).toContain('本次未写入任何数据')
      expect(store.getState().wrongAnswers).toEqual([])
      errorSpy.mockRestore()
    })

    it('标签写入失败同样整批回滚（记录也不算成功）', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      tagsBulkPut.mockRejectedValueOnce(new Error('tags 写入失败'))

      const result = await store.getState().saveScanBatch({
        items: [wrongItem({ id: 'a', tags: ['函数'] })],
        intent: 'wrong_answer',
      })

      expect(result.ok).toBe(false)
      expect(result.code).toBe('DB_WRITE_FAILED')
      expect(store.getState().wrongAnswers).toEqual([])
      errorSpy.mockRestore()
    })
  })

  describe('A05 重复保存：同一稳定 ID 只留一条', () => {
    it('两次保存同一 id → 内存里只有一条，且是后一次的判定', async () => {
      await store.getState().saveScanBatch({ items: [pendingItem({ id: 'same' })], intent: 'draft' })
      expect(store.getState().wrongAnswers).toHaveLength(1)
      expect(store.getState().wrongAnswers[0].isCorrect).toBeNull()

      await store.getState().saveScanBatch({
        items: [pendingItem({ id: 'same', isCorrect: false })],
        intent: 'wrong_answer',
      })

      const rows = store.getState().wrongAnswers
      expect(rows).toHaveLength(1)
      expect(rows[0].id).toBe('same')
      expect(rows[0].isCorrect).toBe(false)
      expect(rows[0].captureIntent).toBe('wrong_answer')
    })

    it('重存保留既有 FSRS / 掌握状态与首次创建时间', async () => {
      await store.getState().saveScanBatch({ items: [wrongItem({ id: 'same' })], intent: 'wrong_answer' })
      const createdAt = store.getState().wrongAnswers[0].createdAt

      // 模拟这道题已经复习过：FSRS 排期与掌握计数落在记录上
      const first = store.getState().wrongAnswers[0]
      store.setState({
        wrongAnswers: [{
          ...first,
          createdAt: '2026-09-01T00:00:00.000Z',
          stability: 12.5,
          masteryStreak: 3,
          attempts: [{ at: '2026-09-10T00:00:00.000Z', correct: true }],
        }],
      })

      await store.getState().saveScanBatch({ items: [wrongItem({ id: 'same' })], intent: 'wrong_answer' })

      const row = store.getState().wrongAnswers[0]
      expect(row.stability).toBe(12.5)
      expect(row.masteryStreak).toBe(3)
      expect(row.attempts).toHaveLength(1)
      expect(row.createdAt).toBe('2026-09-01T00:00:00.000Z')
      expect(createdAt).toBeTruthy()
    })

    it('savedIds 去重', async () => {
      const result = await store.getState().saveScanBatch({
        items: [wrongItem({ id: 'dup' }), wrongItem({ id: 'dup' })],
        intent: 'wrong_answer',
      })

      expect(result.ok).toBe(true)
      expect(result.savedIds).toEqual(['dup'])
    })
  })

  describe('A10 判分作废后重存不得复活旧分数', () => {
    it('旧记录有 0 分与得分点，改动后重存 → 分数与得分点都清空', async () => {
      await store.getState().saveScanBatch({
        items: [wrongItem({
          id: 'essay-1',
          questionType: 'essay',
          score: 2,
          maxScore: 4,
          verdict: 'partial',
          scorePoints: [{ point: '写出定理', weight: 2, hit: 'hit' }],
          scoreRate: 0.5,
          gradingStatus: 'completed',
        })],
        intent: 'wrong_answer',
      })
      expect(store.getState().wrongAnswers[0].score).toBe(2)

      // 用户在复核面板改了作答 → 面板把判分清空并置 invalidated
      await store.getState().saveScanBatch({
        items: [wrongItem({
          id: 'essay-1',
          questionType: 'essay',
          studentAnswer: '改了之后的作答',
          score: null,
          maxScore: 4,
          verdict: null,
          scorePoints: [],
          scoreRate: null,
          gradingStatus: 'invalidated',
        })],
        intent: 'wrong_answer',
      })

      const row = store.getState().wrongAnswers[0]
      expect(row.score).toBeNull()
      expect(row.verdict).toBeNull()
      expect(row.scorePoints).toEqual([])
      expect(row.scoreRate).toBeNull()
      expect(row.gradingStatus).toBe('invalidated')
      expect(row.studentAnswer).toBe('改了之后的作答')
    })
  })

  describe('SC-06 两种置信度分开存', () => {
    it('题干高置信 + 作答低置信并存，互不顶替', async () => {
      await store.getState().saveScanBatch({
        items: [pendingItem({
          originConfidence: 0.95,
          studentConfidence: 0.3,
          studentNote: '第二个字被挡住',
        })],
        intent: 'draft',
      })

      const row = storedRows[0]
      expect(row.confidence).toBe(0.95)
      expect(row.originConfidence).toBe(0.95)
      expect(row.studentConfidence).toBe(0.3)
      expect(row.studentNote).toBe('第二个字被挡住')
    })

    it('作答置信度缺失时是 null，绝不回落到题干置信度', async () => {
      await store.getState().saveScanBatch({
        items: [pendingItem({ originConfidence: 0.9 })],
        intent: 'draft',
      })

      const row = storedRows[0]
      expect(row.studentConfidence).toBeNull()
      expect(row.studentNote).toBe('')
    })

    it('只给 confidence 的老调用方仍能落到 originConfidence', async () => {
      await store.getState().saveScanBatch({
        items: [pendingItem({ confidence: 0.7 })],
        intent: 'draft',
      })

      expect(storedRows[0].originConfidence).toBe(0.7)
      expect(storedRows[0].confidence).toBe(0.7)
    })
  })

  describe('标签：事务内新建，避免同名重复', () => {
    it('已有标签不再新建，新标签按调色板着色并并入 globalTags', async () => {
      tagsToArray.mockResolvedValueOnce([{ name: '函数' }])

      await store.getState().saveScanBatch({
        items: [wrongItem({ id: 'a', tags: ['函数', '导数'] })],
        intent: 'wrong_answer',
      })

      expect(tagsBulkPut).toHaveBeenCalledTimes(1)
      const inserted = tagsBulkPut.mock.calls[0][0]
      expect(inserted.map(t => t.name)).toEqual(['导数'])
      expect(inserted[0].id).toBeTruthy()
      expect(inserted[0].color).toBeTruthy()
      expect(store.getState().globalTags.map(t => t.name)).toEqual(['导数'])
    })

    it('没有标签时不碰标签表', async () => {
      await store.getState().saveScanBatch({ items: [wrongItem({ tags: [] })], intent: 'wrong_answer' })

      expect(tagsBulkPut).not.toHaveBeenCalled()
    })
  })

  describe('落库后通知', () => {
    it('成功保存会调用 ensureTagsExist 与 invalidateDashboardSummary', async () => {
      await store.getState().saveScanBatch({
        items: [wrongItem({ tags: ['函数'] })],
        intent: 'wrong_answer',
      })

      expect(store.getState().ensureTagsExist).toHaveBeenCalledWith(['函数'])
      expect(store.getState().invalidateDashboardSummary).toHaveBeenCalled()
    })

    it('失败时不做任何内存/缓存更新', async () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      bulkPut.mockRejectedValueOnce(new Error('boom'))

      await store.getState().saveScanBatch({ items: [wrongItem({ tags: ['函数'] })], intent: 'wrong_answer' })

      expect(store.getState().ensureTagsExist).not.toHaveBeenCalled()
      expect(store.getState().invalidateDashboardSummary).not.toHaveBeenCalled()
      errorSpy.mockRestore()
    })
  })
})
