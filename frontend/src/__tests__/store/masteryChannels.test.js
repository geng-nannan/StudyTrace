/**
 * ST-P0-04b：三条链路把「已确认的作答结果」真正接到 BKT（用真实 store 组合，不打桩）。
 *
 * 覆盖：
 *  - 错题复测：答对 / 答错 / 未评分不写
 *  - 试卷批改：已确认结果写入；未确认（grading_error）不写
 *  - 知识点复习：掌握 / 未掌握 / 跳过
 *  - 多知识点、零知识点、无效 id：不写并记录原因
 *  - 重复事件幂等
 *  - 刷新恢复（IndexedDB 重载后 pL 与历史一致）
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { create } from 'zustand'

// ── 内存版 IndexedDB（用 fake-indexeddb 支持 Dexie 真表）──
import 'fake-indexeddb/auto'

const { db } = await import('../../db/db.js')
const { createBktSlice } = await import('../../store/slices/bktSlice.js')
const { createWrongAnswerSlice } = await import('../../store/slices/wrongAnswerSlice.js')
const { createExamPaperSlice } = await import('../../store/slices/examPaperSlice.js')
const { MASTERY_SKIP_REASONS } = await import('../../utils/mastery.js')

const GRAPH = [
  { id: 'kp-1', label: '一元二次方程' },
  { id: 'kp-2', label: '二次函数' },
  { id: 'kp-3', label: '勾股定理' },
]

function createStore(extra = {}) {
  return create((...a) => ({
    ...createBktSlice(...a),
    ...createWrongAnswerSlice(...a),
    ...createExamPaperSlice(...a),
    graphNodes: GRAPH,
    flashcards: [],
    globalTags: [],
    exams: [],
    currentFlowSession: null,
    ...extra,
  }))
}

/** 造一条可进入复习的错题 */
function makeWrongAnswer(overrides = {}) {
  const now = new Date().toISOString()
  return {
    id: 'wa-1',
    subject: '数学',
    questionType: 'choice',
    questionText: '题干不应出现在诊断里',
    options: ['A. 1', 'B. 2'],
    studentAnswer: 'A',
    correctAnswer: 'B',
    isCorrect: false,
    status: 'corrected',
    tags: [],
    knowledgePointIds: ['kp-1'],
    attempts: [],
    recurrenceCount: 1,
    nextReviewDate: now,
    consecutiveCorrect: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

beforeEach(async () => {
  delete globalThis.Worker
  await db.bktParams.clear()
  await db.bktHistory.clear()
  await db.wrongAnswers.clear()
  await db.reviewLogs.clear()
  await db.examPapers.clear()
})

// ===================== 错题复测 =====================
describe('错题复测 → BKT', () => {
  async function submit(store, payload) {
    const wa = store.getState().wrongAnswers[0]
    return store.getState().submitWrongAnswerReview({
      wrongAnswerId: wa.id,
      answerText: 'B',
      rating: 'good',
      reviewedAt: new Date().toISOString(),
      sessionId: 'sess-abcdef',
      ...payload,
    })
  }

  it('客观题答对：pL 上升，事件类型 correct', async () => {
    const store = createStore({ wrongAnswers: [makeWrongAnswer()] })
    const before = store.getState().bktParams['kp-1']?.pL ?? 0.5

    const result = await submit(store, { isCorrect: true })

    expect(result.success).toBe(true)
    expect(result.mastery.writes).toHaveLength(1)
    expect(result.mastery.writes[0]).toMatchObject({
      source: 'wrongAnswer', itemId: 'wa-1', nodeId: 'kp-1', isCorrect: true,
    })
    expect(result.mastery.writes[0].eventId).toBe('bkt:wrongAnswer:wa-1:sess-abcdef:kp-1')
    expect(store.getState().bktParams['kp-1'].pL).toBeGreaterThan(before)
    expect(store.getState().bktHistory.at(-1).eventType).toBe('correct')
  })

  it('客观题答错：pL 下降，事件类型 incorrect', async () => {
    const store = createStore({ wrongAnswers: [makeWrongAnswer()] })
    const before = store.getState().bktParams['kp-1']?.pL ?? 0.5

    const result = await submit(store, { isCorrect: false })

    expect(result.mastery.writes).toHaveLength(1)
    expect(store.getState().bktParams['kp-1'].pL).toBeLessThan(before)
    expect(store.getState().bktHistory.at(-1).eventType).toBe('incorrect')
  })

  it('未评分（isCorrect 未知）：不写 BKT，只记录跳过原因', async () => {
    const store = createStore({ wrongAnswers: [makeWrongAnswer()] })
    const bktBefore = JSON.parse(JSON.stringify(store.getState().bktParams))
    const historyBefore = store.getState().bktHistory.length

    const result = await submit(store, { isCorrect: undefined })

    expect(result.success).toBe(true)
    expect(result.mastery.writes).toHaveLength(0)
    // 唯一有效节点照样解析出来，只是结果未知，所以不入账节点
    expect(result.mastery.skips[0]).toEqual({
      itemId: 'wa-1',
      source: 'wrongAnswer',
      nodeIds: ['kp-1'],
      reason: MASTERY_SKIP_REASONS.UNKNOWN_OUTCOME,
    })
    expect(store.getState().bktParams).toEqual(bktBefore)
    expect(store.getState().bktHistory).toHaveLength(historyBefore)
  })

  it('自评（selfAssessed）即使带 rating 也不写 BKT', async () => {
    const store = createStore({ wrongAnswers: [makeWrongAnswer({ questionType: 'essay' })] })
    const bktBefore = JSON.parse(JSON.stringify(store.getState().bktParams))

    const result = await submit(store, { selfAssessed: true, rating: 'easy' })

    expect(result.mastery.writes).toHaveLength(0)
    expect(store.getState().bktParams).toEqual(bktBefore)
  })

  it('同一轮重复提交不会二次推进掌握度', async () => {
    const store = createStore({ wrongAnswers: [makeWrongAnswer()] })
    await submit(store, { isCorrect: true })
    const pLAfterFirst = store.getState().bktParams['kp-1'].pL
    const historyAfterFirst = store.getState().bktHistory.length

    // 复测接口本身会拦重复（DUPLICATE），这里直接验幂等键不重复推进
    const replay = store.getState().recordConfirmedAnswer([{
      source: 'wrongAnswer',
      itemId: 'wa-1',
      round: 'sess-abcdef',
      isCorrect: true,
      knowledgePointIds: ['kp-1'],
    }])

    expect(replay.writes).toHaveLength(0)
    expect(store.getState().bktParams['kp-1'].pL).toBeCloseTo(pLAfterFirst, 12)
    expect(store.getState().bktHistory).toHaveLength(historyAfterFirst)
  })
})

// ===================== 试卷批改 =====================
describe('试卷批改 → BKT', () => {
  function seedPaper(store, overrides = {}) {
    const paper = {
      id: 'paper-1',
      name: '基础卷',
      paperType: 'basic',
      subject: '数学',
      questions: [
        { index: 1, questionType: 'choice', questionText: '题1', correctAnswer: 'A', points: 5, knowledgePointIds: ['kp-1'], tags: [] },
        { index: 2, questionType: 'choice', questionText: '题2', correctAnswer: 'B', points: 5, knowledgePointIds: ['kp-2'], tags: [] },
        { index: 3, questionType: 'choice', questionText: '题3', correctAnswer: 'C', points: 5, knowledgePointIds: ['kp-1', 'kp-2'], tags: [] },
      ],
      answers: { 1: 'A', 2: 'D', 3: 'A' },
      gradedResults: [
        { questionIndex: 1, questionType: 'choice', isCorrect: true, score: 5, maxScore: 5, confirmed: true, source: 'objective' },
        { questionIndex: 2, questionType: 'choice', isCorrect: false, score: 0, maxScore: 5, confirmed: true, source: 'objective' },
        { questionIndex: 3, questionType: 'choice', isCorrect: false, score: 0, maxScore: 5, confirmed: true, source: 'objective' },
      ],
      status: 'graded',
      totalScore: 15,
      generatedAt: new Date().toISOString(),
      ...overrides,
    }
    store.setState({ examPapers: [paper] })
    return paper
  }

  it('按每题已确认的 isCorrect 写 BKT（对的升、错的降）', () => {
    const store = createStore()
    seedPaper(store)

    store.getState().updateMasteryFromExam('paper-1')

    const log = store.getState().masterySyncLog
    expect(log.writes.map(w => [w.nodeId, w.isCorrect])).toEqual([
      ['kp-1', true],
      ['kp-2', false],
    ])
    expect(store.getState().bktParams['kp-1'].pL).toBeGreaterThan(0.5)
    expect(store.getState().bktParams['kp-2'].pL).toBeLessThan(0.5)
    // 多知识点题（第 3 题）不猜主知识点
    expect(log.skips).toContainEqual({
      itemId: 'paper-1:q3',
      source: 'examPaper',
      nodeIds: ['kp-1', 'kp-2'],
      reason: MASTERY_SKIP_REASONS.MULTIPLE_NODES,
    })
  })

  it('题号缺失 / 节点无效：不写并入账 INVALID_NODE_IDS', () => {
    const store = createStore()
    seedPaper(store, {
      questions: [
        { index: 1, questionType: 'choice', questionText: '题1', correctAnswer: 'A', points: 5, knowledgePointIds: ['ghost'], tags: [] },
      ],
      gradedResults: [
        { questionIndex: 1, questionType: 'choice', isCorrect: true, score: 5, maxScore: 5, confirmed: true, source: 'objective' },
      ],
    })

    store.getState().updateMasteryFromExam('paper-1')

    expect(store.getState().masterySyncLog.writes).toHaveLength(0)
    expect(store.getState().masterySyncLog.skips[0].reason).toBe(MASTERY_SKIP_REASONS.INVALID_NODE_IDS)
    expect(store.getState().bktParams['ghost']).toBeUndefined()
  })

  it('未确认结果（needsReview / confirmed:false）不写 BKT', () => {
    const store = createStore()
    seedPaper(store, {
      gradedResults: [
        { questionIndex: 1, questionType: 'essay', isCorrect: false, score: 3, maxScore: 5, confirmed: false, needsReview: true, source: 'ai_unavailable_estimate' },
        { questionIndex: 2, questionType: 'choice', isCorrect: false, score: 0, maxScore: 5, confirmed: true, source: 'objective' },
      ],
    })
    const before = JSON.parse(JSON.stringify(store.getState().bktParams))

    store.getState().updateMasteryFromExam('paper-1')

    // 第 1 题未确认 → 不写；第 2 题已确认 → 写
    expect(store.getState().masterySyncLog.writes.map(w => w.itemId)).toEqual(['paper-1:q2'])
    expect(store.getState().bktParams['kp-1']).toBeUndefined()
    expect(store.getState().bktParams['kp-2'].pL).toBeLessThan(before['kp-2']?.pL ?? 1)
  })

  it('评分失败（无 gradedResults）整份不写', () => {
    const store = createStore()
    seedPaper(store, { gradedResults: [], status: 'grading_error' })

    store.getState().updateMasteryFromExam('paper-1')

    expect(store.getState().masterySyncLog.at).toBeNull()
    expect(store.getState().bktHistory).toHaveLength(0)
  })

  it('重复批改同一份判分结果不二次推进', () => {
    const store = createStore()
    seedPaper(store)
    store.getState().updateMasteryFromExam('paper-1')
    const pL = store.getState().bktParams['kp-1'].pL
    const historyLen = store.getState().bktHistory.length

    // masterySyncKey 命中后直接返回
    store.getState().updateMasteryFromExam('paper-1')
    expect(store.getState().bktParams['kp-1'].pL).toBeCloseTo(pL, 12)
    expect(store.getState().bktHistory).toHaveLength(historyLen)

    // 即使 syncKey 被清掉，eventId 幂等仍然兜底
    store.getState().updateExamPaper('paper-1', { masterySyncKey: null })
    store.getState().updateMasteryFromExam('paper-1')
    expect(store.getState().bktParams['kp-1'].pL).toBeCloseTo(pL, 12)
  })
})

// ===================== 知识点复习 =====================
describe('知识点复习 → BKT（显式自评）', () => {
  function assess(store, assessment, itemOverrides = {}) {
    // 与 Review.jsx handleKnowledgeSelfAssess 等价的调用
    const item = { sourceId: 'kp-1', id: 'weakKnowledge-kp-1', sourceType: 'weakKnowledge', knowledgePointIds: ['kp-1'], ...itemOverrides }
    if (assessment === 'skipped') return null
    return store.getState().recordConfirmedAnswer([{
      source: 'knowledgeReview',
      itemId: item.sourceId,
      round: `sess-test:${item.id}`,
      isCorrect: assessment === 'mastered' ? true : false,
      knowledgePointIds: item.knowledgePointIds,
    }])
  }

  it('已掌握 → isCorrect true → pL 上升', () => {
    const store = createStore()
    const result = assess(store, 'mastered')
    expect(result.writes).toHaveLength(1)
    expect(result.writes[0]).toMatchObject({ source: 'knowledgeReview', nodeId: 'kp-1', isCorrect: true })
    expect(result.writes[0].eventId).toBe('bkt:knowledgeReview:kp-1:sess-test:weakKnowledge-kp-1:kp-1')
    expect(store.getState().bktParams['kp-1'].pL).toBeGreaterThan(0.5)
  })

  it('未掌握 → isCorrect false → pL 下降', () => {
    const store = createStore()
    const result = assess(store, 'notMastered')
    expect(result.writes[0]).toMatchObject({ nodeId: 'kp-1', isCorrect: false })
    expect(store.getState().bktParams['kp-1'].pL).toBeLessThan(0.5)
  })

  it('跳过 → 不写 BKT', () => {
    const store = createStore()
    assess(store, 'skipped')
    expect(store.getState().bktParams['kp-1']).toBeUndefined()
    expect(store.getState().bktHistory).toHaveLength(0)
  })

  it('Review 页不再硬编码 updateBKT(sourceId, true)', async () => {
    const fs = await import('node:fs/promises')
    const path = await import('node:path')
    // cwd 会随调用方式变化（仓库根 / frontend 目录），两种根都试一遍；
    // 都不存在时明确失败，不静默跳过这条静态断言。
    const candidates = ['src/pages/Review.jsx', 'frontend/src/pages/Review.jsx']
    let source = null
    for (const rel of candidates) {
      try {
        source = await fs.readFile(path.resolve(process.cwd(), rel), 'utf8')
        break
      } catch (err) {
        if (err.code !== 'ENOENT') throw err
      }
    }
    expect(source, '未找到 Review.jsx：cwd=' + process.cwd()).toBeTruthy()
    expect(source).not.toMatch(/updateBKT\?\.\(\s*currentItem\.sourceId\s*,\s*true\s*\)/)
    expect(source).toContain("handleKnowledgeSelfAssess('mastered')")
    expect(source).toContain("handleKnowledgeSelfAssess('notMastered')")
    expect(source).toContain("handleKnowledgeSelfAssess('skipped')")
  })
})

// ===================== 刷新恢复 =====================
describe('刷新恢复：IndexedDB 重载后 pL 与历史一致', () => {
  it('三条链路写过的事件重载后 pL、历史、幂等键都在', async () => {
    const store = createStore({ wrongAnswers: [makeWrongAnswer()] })
    await store.getState().submitWrongAnswerReview({
      wrongAnswerId: 'wa-1',
      answerText: 'B',
      rating: 'good',
      reviewedAt: new Date().toISOString(),
      sessionId: 'sess-abcdef',
      isCorrect: true,
    })
    store.getState().recordConfirmedAnswer([{
      source: 'knowledgeReview', itemId: 'kp-2', round: 'sess-x:item-2',
      isCorrect: false, knowledgePointIds: ['kp-2'],
    }])

    const pL1 = store.getState().bktParams['kp-1'].pL
    const pL2 = store.getState().bktParams['kp-2'].pL
    const history = store.getState().bktHistory.length

    const fresh = createStore()
    const loaded = await fresh.getState().loadBKTFromDB()
    expect(loaded.success).toBe(true)
    expect(fresh.getState().bktParams['kp-1'].pL).toBeCloseTo(pL1, 12)
    expect(fresh.getState().bktParams['kp-2'].pL).toBeCloseTo(pL2, 12)
    expect(fresh.getState().bktHistory).toHaveLength(history)

    // 重载后同一事件仍幂等
    const replay = fresh.getState().recordConfirmedAnswer([{
      source: 'knowledgeReview', itemId: 'kp-2', round: 'sess-x:item-2',
      isCorrect: false, knowledgePointIds: ['kp-2'],
    }])
    expect(replay.writes).toHaveLength(0)
    expect(fresh.getState().bktParams['kp-2'].pL).toBeCloseTo(pL2, 12)
  })
})
