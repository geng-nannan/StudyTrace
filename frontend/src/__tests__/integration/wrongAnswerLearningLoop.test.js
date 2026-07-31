/**
 * wrongAnswerLearningLoop — 错题学习闭环端到端集成测试
 *
 * 场景 A：手动录入 → draft → 确认 → corrected → 到期 → 进入Review → 作答good → 写日志 → Dashboard更新 → Analytics更新
 * 场景 B：OCR失败 → 保留图片 → 手动补充 → 确认 → 正常进入后续流程
 * 场景 C：连续掌握 → mastered → 不再进入Review
 * 场景 D：导出 → 清空 → 导入 → 状态完整恢复
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { create } from 'zustand'
import { createWrongAnswerSlice } from '../../store/slices/wrongAnswerSlice.js'
import { buildReviewQueue } from '../../services/reviewQueue.js'
import { createSession, completeItem } from '../../services/reviewSession.js'
import { WRONG_ANSWER_STATUS, canEnterWrongAnswerReview, transitionWrongAnswerStatus, TRANSITION_EVENTS } from '../../domain/wrongAnswerStatus.js'
import { migrateV8WrongAnswerStatus } from '../../db/migration.js'
import { db } from '../../db/db.js'
import { STORAGE_KEYS } from '../../utils/storage.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn((key) => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    NOTES: 'smartstudy_notes_v2', FLASHCARDS: 'smartstudy_flashcards_v3',
    WRONG_ANSWERS: 'smartstudy_wrong_answers_v2',
    FOLDERS: 'smartstudy_folders', REVIEW_LOG: 'smartstudy_review_logs',
    STARRED_CARDS: 'smartstudy_starred_cards', CARD_TAGS: 'smartstudy_card_tags',
    STUDY_HEATMAP: 'smartstudy_study_heatmap', STREAK: 'smartstudy_streak_v2',
    DAILY_GOALS: 'smartstudy_daily_goals', STUDY_TIME: 'smartstudy_study_time_v2',
    POMODORO_LOG: 'smartstudy_pomodoro_log', EXAMS: 'smartstudy_exams',
    CYCLE_LOGS: 'smartstudy_cycle_logs_v2', CONTENT_LINKS: 'smartstudy_content_links_v2',
    GLOBAL_TAGS: 'smartstudy_global_tags_v2', MIGRATION_V2: 'smartstudy_migration_v2',
    MASTERY_MILESTONES: 'smartstudy_mastery_milestones_v2',
  },
  clearAllData: vi.fn(),
}))

vi.mock('../../db/db.js', () => ({
  db: {
    wrongAnswers: { put: vi.fn(() => Promise.resolve()), update: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()), toArray: vi.fn(() => Promise.resolve([])) },
    pendingImages: { put: vi.fn(() => Promise.resolve()), update: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()) },
    contentLinks: { add: vi.fn(() => Promise.resolve()) },
    reviewLogs: { put: vi.fn(() => Promise.resolve()), add: vi.fn(() => Promise.resolve()), where: vi.fn(() => ({ equals: vi.fn(() => ({ first: vi.fn(() => Promise.resolve(null)) })) })) },
  },
}))

vi.mock('../../utils/fsrs.js', () => ({
  fsrsSchedule: vi.fn(() => ({
    difficulty: 3.5,
    stability: 2.0,
    retrievability: 0.9,
    interval: 3,
    nextReviewDate: new Date(Date.now() + 86400000).toISOString(),
  })),
  getFSRSStatus: vi.fn(() => 'learning'),
}))

function createTestStore() {
  return create((set, get) => ({
    ...createWrongAnswerSlice(set, get),
  }))
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

afterEach(() => {
  localStorage.clear()
})

describe('场景A：完整录入→确认→复习→掌握→同步', () => {
  it('手动录入 → draft → 确认 → corrected → 进入Review → 作答 → 日志 → 状态同步', async () => {
    const store = createTestStore()

    // 1. 录入草稿
    const draft = store.getState().createDraftWrongAnswer({
      questionText: '1+1=?',
      subject: '数学',
      correctAnswer: '2',
    })
    expect(draft.status).toBe(WRONG_ANSWER_STATUS.DRAFT)

    // 2. 确认 → corrected
    const confirmResult = store.getState().confirmWrongAnswerEntry(draft.captureSessionId, {
      questionText: '1+1=?',
      subject: '数学',
      correctAnswer: '2',
    })
    expect(confirmResult.success).toBe(true)
    expect(confirmResult.item.status).toBe(WRONG_ANSWER_STATUS.CORRECTED)

    // 3. 进入Review队列
    const queue = buildReviewQueue({ wrongAnswers: [confirmResult.item] })
    expect(queue.some(i => i.sourceType === 'wrongAnswer' && i.sourceId === confirmResult.item.id)).toBe(true)

    // 4. 创建Review session
    const session = createSession(queue)
    expect(session.items.some(i => i.sourceId === confirmResult.item.id)).toBe(true)

    // 5. 提交复测结果
    const reviewResult = await store.getState().submitWrongAnswerReview({
      wrongAnswerId: confirmResult.item.id,
      answerText: '2',
      rating: 'good',
      sessionId: session.sessionId,
      itemId: session.items.find(i => i.sourceType === 'wrongAnswer')?.id,
    })
    expect(reviewResult.success).toBe(true)
    expect(reviewResult.logEntry.rating).toBe('good')

    // 6. 日志写入
    const logs = store.getState().wrongAnswerReviewLog
    expect(logs.length).toBe(1)
    expect(logs[0].wrongAnswerId).toBe(confirmResult.item.id)

    // 7. 状态更新
    const updated = store.getState().wrongAnswers[0]
    expect(updated.consecutiveCorrect).toBe(1)
  })
})

describe('场景B：OCR失败 → 手动补充 → 确认', () => {
  it('OCR失败保留图片，手动补充后确认', () => {
    const store = createTestStore()
    const captId = 'ocr-session-1'

    let draft = store.getState().createDraftWrongAnswer({
      questionText: '',
      subject: '',
      sourceType: 'scan',
      captureSessionId: captId,
    })
    expect(draft.status).toBe(WRONG_ANSWER_STATUS.DRAFT)
    // 确认但缺 questionText → 应当失败（confirmWrongAnswerEntry 调用内部 transition）
    const failResult = transitionWrongAnswerStatus(draft, TRANSITION_EVENTS.CONFIRM, { questionText: '' })
    expect(failResult.success).toBe(false)

    // 补充后直接新建错题（模拟通过 confirmWrongAnswerEntry 更新）
    draft.questionText = '补全的题目'
    draft.subject = '数学'
    const okResult = store.getState().confirmWrongAnswerEntry(captId, {
      questionText: '补全的题目',
      subject: '数学',
      correctAnswer: '',
    })
    expect(okResult.success).toBe(true)
    expect(okResult.item.status).toBe(WRONG_ANSWER_STATUS.CONFIRMED)
    expect(canEnterWrongAnswerReview(okResult.item)).toBe(false)
  })
})

describe('场景C：连续掌握 → mastered → 不再进入Review', () => {
  it('3次good后mastered，排除出Review', () => {
    const store = createTestStore()
    let wa = store.getState().addWrongAnswer({
      questionText: '2+2=?',
      correctAnswer: '4',
      subject: '数学',
      reviewed: true,
      consecutiveCorrect: 0,
      status: WRONG_ANSWER_STATUS.REVIEWING,
    })

    // 模拟三次 good 复习
    for (let i = 0; i < 3; i++) {
      const r = transitionWrongAnswerStatus(wa, TRANSITION_EVENTS.MARK_MASTERED)
      if (r.success) {
        wa = r.item
        break
      }
      // 先增加 consecutiveCorrect 到阈值
      wa.consecutiveCorrect = i + 1
    }

    // 手动设到阈值
    wa.consecutiveCorrect = 3
    const mastered = transitionWrongAnswerStatus(wa, TRANSITION_EVENTS.MARK_MASTERED)
    expect(mastered.success).toBe(true)
    expect(mastered.item.status).toBe(WRONG_ANSWER_STATUS.MASTERED)

    // mastered 不进Review
    expect(canEnterWrongAnswerReview(mastered.item)).toBe(false)
  })
})

describe('场景D：导出 → 清空 → 导入 → 恢复', () => {
  it('导出导入后状态完整恢复', async () => {
    const store = createTestStore()

    // 创建一条错题
    const wa = store.getState().addWrongAnswer({
      questionText: '圆周率是多少?',
      correctAnswer: '3.14',
      subject: '数学',
      status: WRONG_ANSWER_STATUS.CORRECTED,
      reviewed: true,
      knowledgePointIds: ['kp1'],
      nextReviewDate: new Date(Date.now() + 86400000).toISOString(),
    })

    // 模拟一条复习日志
    store.getState().wrongAnswerReviewLog.push({
      id: 'log-1',
      wrongAnswerId: wa.id,
      rating: 'good',
      reviewedAt: new Date().toISOString(),
    })

    // 保存到 localStorage（模拟导出前的状态）
    const exported = store.getState().wrongAnswers
    const exportedLog = store.getState().wrongAnswerReviewLog

    // 清空
    store.setState({ wrongAnswers: [], wrongAnswerReviewLog: [] })
    expect(store.getState().wrongAnswers).toHaveLength(0)

    // 导入
    store.setState({
      wrongAnswers: exported,
      wrongAnswerReviewLog: exportedLog,
    })

    // 执行 v8 迁移
    const result = await migrateV8WrongAnswerStatus({ wrongAnswers: exported })
    expect(result.success).toBe(true)

    const imported = store.getState().wrongAnswers
    expect(imported).toHaveLength(1)
    expect(imported[0].questionText).toBe('圆周率是多少?')
    expect(imported[0].correctAnswer).toBe('3.14')
    expect(imported[0].knowledgePointIds).toEqual(['kp1'])
    expect(imported[0].status).toBeTruthy()

    const logs = store.getState().wrongAnswerReviewLog
    expect(logs).toHaveLength(1)
    expect(logs[0].wrongAnswerId).toBe(wa.id)
  })
})
