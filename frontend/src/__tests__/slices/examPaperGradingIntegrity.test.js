/**
 * ST-AUD-020 回归测试 — 试卷批分污染
 *
 * 审计缺口：
 *  - AI 批改失败时对非空作答给「半分」，仍把试卷置为 graded；
 *    回写错题 / 更新掌握度 / 触发成就一路照跑，于是未经确认的估分照样推进学习状态。
 *  - 成功分支不校验题目索引、数量与分数上下界，越界或漏题被静默接受。
 *  - 评分重试不幂等，重复批改会产生重复错题与重复掌握度增量。
 *
 * 本文件覆盖：上游超时 / 401 / 返回缺题 / 返回越界分数 四种失败，
 * 以及「完全成功」的正常链路（防止修过头）与重试幂等。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { create } from 'zustand'
import { createExamPaperSlice } from '../../store/slices/examPaperSlice.js'
import { createWrongAnswerSlice } from '../../store/slices/wrongAnswerSlice.js'

// ==================== Mocks ====================

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn(() => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    WRONG_ANSWERS: 'smartstudy_wrong_answers_v1',
    EXAM_PAPERS: 'smartstudy_exam_papers_v1',
    PENDING_EXAM_REQUESTS: 'smartstudy_pending_exam_requests_v1',
  },
}))

vi.mock('../../db/db.js', () => ({
  db: {
    examPapers: {
      put: vi.fn(() => Promise.resolve()),
      update: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
    pendingExamRequests: {
      put: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
    wrongAnswers: {
      put: vi.fn(() => Promise.resolve()),
      update: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
    pendingImages: {
      put: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
  },
}))

vi.mock('../../config/env.js', () => ({
  env: { apiBase: 'http://localhost:3001/api' },
}))

// ==================== Test Store Factory ====================

function createTestStore(overrides = {}) {
  return create((set, get) => ({
    ...createExamPaperSlice(set, get),
    ...createWrongAnswerSlice(set, get),
    // Mock cross-slice dependencies
    checkAchievements: vi.fn(),
    ensureTagsExist: vi.fn(),
    triggerDebouncedSync: vi.fn(),
    updateFlashcard: vi.fn((id, updates) => {
      const cards = get().flashcards
      const idx = cards.findIndex(c => c.id === id)
      if (idx >= 0) {
        cards[idx] = { ...cards[idx], ...updates }
        set({ flashcards: [...cards] })
      }
    }),
    addFlashcard: vi.fn(),
    addContentLink: vi.fn(),
    // State
    exams: [],
    wrongAnswers: [],
    flashcards: [],
    ...overrides,
  }))
}

// ==================== Helpers ====================

function makeChoiceQuestion(index, correctAnswer = 'B', points = 10, tags = ['代数']) {
  return {
    index,
    questionType: 'choice',
    questionText: `第${index}题：选择正确答案`,
    options: ['A. 选项一', 'B. 选项二', 'C. 选项三', 'D. 选项四'],
    correctAnswer,
    explanation: '解析说明',
    tags,
    difficulty: 'easy',
    sourceType: 'new',
    points,
  }
}

function makeEssayQuestion(index, correctAnswer = '参考答案要点', points = 20, tags = ['语文']) {
  return {
    index,
    questionType: 'essay',
    questionText: `第${index}题：解答题`,
    options: [],
    correctAnswer,
    explanation: '解析',
    tags,
    difficulty: 'hard',
    sourceType: 'new',
    points,
  }
}

/** AI 评分成功响应 */
function aiOk(gradedResults) {
  return vi.fn(() => Promise.resolve({
    ok: true,
    headers: { get: () => 'application/json' },
    json: () => Promise.resolve({ success: true, data: { gradedResults } }),
  }))
}

/** 上游超时：fetch 直接拒绝（AbortError / TimeoutError） */
function upstreamTimeout() {
  return vi.fn(() => {
    const err = new Error('timeout of 15000ms exceeded')
    err.name = 'TimeoutError'
    return Promise.reject(err)
  })
}

/** 401 未授权：HTTP 层拒绝，apiClient 抛 ApiError */
function upstream401() {
  return vi.fn(() => Promise.resolve({
    ok: false,
    status: 401,
    headers: { get: () => 'application/json' },
    json: () => Promise.resolve({ error: '未授权', code: 'AUTH_REQUIRED' }),
  }))
}

/**
 * 造一份「客观题 + 解答题」混合试卷
 * 默认：客观题第1题答对（10分），解答题第2题作答待 AI 评分（20分）
 */
function seedMixedPaper(store, opts = {}) {
  const {
    essayPoints = 20,
    objectiveCorrect = true,
    flashcards = [
      { id: 'fc-代数', tags: ['代数'], correctCount: 3, intervalLevel: 3 },
      { id: 'fc-语文', tags: ['语文'], correctCount: 2, intervalLevel: 2 },
    ],
    extraQuestions = [],
    extraAnswers = {},
  } = opts

  store.setState({ flashcards })

  const questions = [
    makeChoiceQuestion(1, 'A', 10, ['代数']),
    makeEssayQuestion(2, '参考答案要点', essayPoints, ['语文']),
    ...extraQuestions,
  ]
  const paper = store.getState().addExamPaper({
    paperType: 'basic',
    subject: '综合',
    questions,
    answers: {
      1: objectiveCorrect ? 'A' : 'D',
      2: '学生写出了解答要点',
      ...extraAnswers,
    },
    totalScore: questions.reduce((sum, q) => sum + (q.points || 10), 0),
    status: 'reviewing',
  })
  return paper
}

function snapshotFlashcards(store) {
  return store.getState().flashcards.map(c => ({ ...c }))
}

/** 等过 checkAchievements 的 setTimeout(200) */
const waitAchievements = () => new Promise(r => setTimeout(r, 300))

/**
 * 失败路径的公共断言：
 *  - 状态是明确的失败/待复核，而不是 graded
 *  - 错题表、掌握度、成就都没有被未经确认的估分改动
 *  - 已经确定的客观题成绩保留
 */
async function expectNoPollution(store, paperId, expectedCode) {
  await waitAchievements()

  const paper = store.getState().getExamPaperById(paperId)
  expect(paper.status).toBe('grading_error')
  expect(paper.status).not.toBe('graded')
  expect(paper.requiresReview).toBe(true)
  expect(paper.gradingError).toBeTruthy()
  expect(paper.gradingError.code).toBe(expectedCode)

  // 派生学习状态未被污染
  expect(store.getState().wrongAnswers).toEqual([])
  expect(store.getState().flashcards).toEqual([
    { id: 'fc-代数', tags: ['代数'], correctCount: 3, intervalLevel: 3 },
    { id: 'fc-语文', tags: ['语文'], correctCount: 2, intervalLevel: 2 },
  ])
  expect(store.getState().checkAchievements).not.toHaveBeenCalled()

  // 客观题成绩保留（10分），估分不计入已确认成绩
  const objective = paper.gradedResults.find(gr => gr.questionIndex === 1)
  expect(objective.isCorrect).toBe(true)
  expect(objective.score).toBe(10)
  expect(paper.score).toBe(10)

  return paper
}

// ==================== Tests ====================

describe('ST-AUD-020 试卷批分污染', () => {
  let store
  const realFetch = global.fetch

  beforeEach(() => {
    store = createTestStore()
    vi.clearAllMocks()
  })

  afterEach(() => {
    global.fetch = realFetch
  })

  // ---------- 四种失败情况 ----------

  describe('AI 批改失败 — 未经确认的估分不得推进学习状态', () => {
    it('上游超时：状态为 grading_error，错题表与掌握度不变', async () => {
      global.fetch = upstreamTimeout()
      const paper = seedMixedPaper(store)

      await store.getState().gradeExamPaper(paper.id)

      const updated = await expectNoPollution(store, paper.id, 'AI_UNAVAILABLE')
      // 解答题只保留「未确认参考分」，来源标记完整
      const essay = updated.gradedResults.find(gr => gr.questionIndex === 2)
      expect(essay.isReferenceScore).toBe(true)
      expect(essay.confirmed).toBe(false)
      expect(essay.source).toBeTruthy()
    })

    it('401 未授权：状态为 grading_error，错题表与掌握度不变', async () => {
      global.fetch = upstream401()
      const paper = seedMixedPaper(store)

      await store.getState().gradeExamPaper(paper.id)

      await expectNoPollution(store, paper.id, 'AI_UNAVAILABLE')
    })

    it('AI 漏评（返回缺题）：按失败处理，不得静默接受', async () => {
      const paper = seedMixedPaper(store, {
        extraQuestions: [makeEssayQuestion(3, '参考答案三', 20, ['语文'])],
        extraAnswers: { 3: '第三题的作答' },
      })
      // 只返回第 2 题，漏掉第 3 题
      global.fetch = aiOk([{ questionIndex: 2, isCorrect: true, score: 18, aiFeedback: '不错' }])

      await store.getState().gradeExamPaper(paper.id)

      await expectNoPollution(store, paper.id, 'INVALID_AI_RESULT')
    })

    it('AI 返回越界分数：按失败处理，不得静默接受', async () => {
      const paper = seedMixedPaper(store)
      // 满分 20 却给了 999
      global.fetch = aiOk([{ questionIndex: 2, isCorrect: true, score: 999, aiFeedback: '很好' }])

      await store.getState().gradeExamPaper(paper.id)

      const updated = await expectNoPollution(store, paper.id, 'INVALID_AI_RESULT')
      // 越界分数不得留在试卷上
      const essay = updated.gradedResults.find(gr => gr.questionIndex === 2)
      expect(essay.score).toBeLessThanOrEqual(20)
      expect(essay.confirmed).toBe(false)
    })

    it('AI 返回负数分数：按失败处理', async () => {
      const paper = seedMixedPaper(store)
      global.fetch = aiOk([{ questionIndex: 2, isCorrect: false, score: -5, aiFeedback: '扣分' }])

      await store.getState().gradeExamPaper(paper.id)

      const updated = await expectNoPollution(store, paper.id, 'INVALID_AI_RESULT')
      expect(updated.gradedResults.find(gr => gr.questionIndex === 2).score).toBeGreaterThanOrEqual(0)
    })

    it('未确认的参考分不得通过 writeBackWrongAnswers / updateMasteryFromExam 进入派生状态', () => {
      const paper = seedMixedPaper(store)
      // 直接构造「已标参考分、未确认」的判分结果，绕过 gradeExamPaper 调用派生写入
      store.getState().updateExamPaper(paper.id, {
        status: 'grading_error',
        gradedResults: [
          { questionIndex: 1, questionType: 'choice', isCorrect: false, score: 0, studentAnswer: 'D', correctAnswer: 'A', confirmed: true, source: 'objective' },
          { questionIndex: 2, questionType: 'essay', isCorrect: false, score: 10, studentAnswer: '学生写出了解答要点', correctAnswer: '参考答案要点', isReferenceScore: true, confirmed: false, needsReview: true, source: 'ai_unavailable_estimate' },
        ],
      })

      store.getState().writeBackWrongAnswers(paper.id)
      store.getState().updateMasteryFromExam(paper.id)

      // 未确认的解答题参考分：既不进错题库，也不参与掌握度统计
      const wrongs = store.getState().wrongAnswers
      expect(wrongs.length).toBe(1)
      expect(wrongs[0].questionType).toBe('choice')
      expect(wrongs.every(w => w.questionType !== 'essay')).toBe(true)
      // 语文（解答题 tag）掌握度不变；代数（客观题 tag）按已确认结果下调
      const chineseCard = store.getState().flashcards.find(c => c.id === 'fc-语文')
      expect(chineseCard).toEqual({ id: 'fc-语文', tags: ['语文'], correctCount: 2, intervalLevel: 2 })
      const algebraCard = store.getState().flashcards.find(c => c.id === 'fc-代数')
      expect(algebraCard.intervalLevel).toBe(2) // 3 - 1
    })
  })

  // ---------- 重试幂等 ----------

  describe('评分重试幂等', () => {
    it('失败重试：同一份数据重复批改不产生任何派生副作用', async () => {
      global.fetch = upstreamTimeout()
      const paper = seedMixedPaper(store)

      await store.getState().gradeExamPaper(paper.id)
      await store.getState().gradeExamPaper(paper.id)

      await expectNoPollution(store, paper.id, 'AI_UNAVAILABLE')
    })

    it('成功重试：重复批改不产生重复错题、不重复叠加掌握度', async () => {
      global.fetch = aiOk([{ questionIndex: 2, isCorrect: false, score: 5, aiFeedback: '部分正确' }])
      // 客观题答错 + 解答题判错 → 两题都应回写
      const paper = seedMixedPaper(store, { objectiveCorrect: false })

      await store.getState().gradeExamPaper(paper.id)
      const afterFirst = {
        wrongAnswers: store.getState().wrongAnswers.length,
        flashcards: snapshotFlashcards(store),
      }
      expect(afterFirst.wrongAnswers).toBe(2)

      await store.getState().gradeExamPaper(paper.id)
      await waitAchievements()

      expect(store.getState().wrongAnswers.length).toBe(2)
      expect(store.getState().flashcards).toEqual(afterFirst.flashcards)
      expect(store.getState().getExamPaperById(paper.id).status).toBe('graded')
    })
  })

  // ---------- 完全成功（防修过头） ----------

  describe('AI 完全成功 — 正常链路保持', () => {
    it('客观题与解答题成绩、错题回写、掌握度、成就均按预期发生', async () => {
      global.fetch = aiOk([{ questionIndex: 2, isCorrect: true, score: 18, aiFeedback: '回答到位' }])
      // 客观题答错（第1题），解答题判对
      const paper = seedMixedPaper(store, { objectiveCorrect: false })

      const result = await store.getState().gradeExamPaper(paper.id)

      expect(result.success).toBe(true)
      const updated = store.getState().getExamPaperById(paper.id)
      expect(updated.status).toBe('graded')
      expect(updated.gradingError).toBeNull()
      expect(updated.requiresReview).toBe(false)
      // 客观题 0 分 + 解答题 18 分
      expect(updated.score).toBe(18)
      expect(updated.gradedResults.length).toBe(2)

      const essay = updated.gradedResults.find(gr => gr.questionIndex === 2)
      expect(essay.score).toBe(18)
      expect(essay.isCorrect).toBe(true)
      expect(essay.aiFeedback).toBe('回答到位')
      expect(essay.confirmed).toBe(true)

      // 错题回写：只有客观题第1题做错
      const wrongs = store.getState().wrongAnswers
      expect(wrongs.length).toBe(1)
      expect(wrongs[0].sourceType).toBe('exam_paper')
      expect(wrongs[0].sourcePaperId).toBe(paper.id)
      expect(wrongs[0].reviewed).toBe(true)
      expect(wrongs[0].confidence).toBe(1.0)

      // 掌握度：代数 tag 正确率 0 → intervalLevel 3-1=2
      const algebraCard = store.getState().flashcards.find(c => c.id === 'fc-代数')
      expect(algebraCard.intervalLevel).toBe(2)
      expect(algebraCard.correctCount).toBe(3)
      // 语文 tag 全对 → intervalLevel 2+1=3, correctCount 2+1=3
      const chineseCard = store.getState().flashcards.find(c => c.id === 'fc-语文')
      expect(chineseCard.intervalLevel).toBe(3)
      expect(chineseCard.correctCount).toBe(3)

      await waitAchievements()
      expect(store.getState().checkAchievements).toHaveBeenCalled()
    })

    it('纯客观题试卷不调用 AI，直接 graded 并回写错题', async () => {
      const fetchSpy = vi.fn()
      global.fetch = fetchSpy
      store.setState({ flashcards: [{ id: 'fc-代数', tags: ['代数'], correctCount: 0, intervalLevel: 0 }] })
      const paper = store.getState().addExamPaper({
        paperType: 'basic',
        subject: '数学',
        questions: [makeChoiceQuestion(1, 'A', 10, ['代数'])],
        answers: { 1: 'C' },
        totalScore: 10,
        status: 'reviewing',
      })

      await store.getState().gradeExamPaper(paper.id)

      expect(fetchSpy).not.toHaveBeenCalled()
      expect(store.getState().getExamPaperById(paper.id).status).toBe('graded')
      expect(store.getState().wrongAnswers.length).toBe(1)
      // 首次答对未学习的卡片规则：全错时 rate=0 → intervalLevel 保持 0
      const card = store.getState().flashcards.find(c => c.id === 'fc-代数')
      expect(card.intervalLevel).toBe(0)
      expect(card.correctCount).toBe(0)
    })
  })
})
