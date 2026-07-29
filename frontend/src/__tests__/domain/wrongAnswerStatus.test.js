/**
 * wrongAnswerStatus — 状态机单元测试
 */
import { describe, it, expect } from 'vitest'
import {
  WRONG_ANSWER_STATUS,
  VALID_STATUSES,
  deriveWrongAnswerStatus,
  canEnterWrongAnswerReview,
  transitionWrongAnswerStatus,
  TRANSITION_EVENTS,
  MASTERY_CONSECUTIVE_THRESHOLD,
} from '../../domain/wrongAnswerStatus.js'

function makeWA(overrides = {}) {
  return {
    id: 'wa-1',
    questionText: '1+1=?',
    correctAnswer: '2',
    subject: '数学',
    ...overrides,
  }
}

describe('deriveWrongAnswerStatus', () => {
  it('null 返回 draft', () => {
    expect(deriveWrongAnswerStatus(null)).toBe(WRONG_ANSWER_STATUS.DRAFT)
  })

  it('undefined 返回 draft', () => {
    expect(deriveWrongAnswerStatus(undefined)).toBe(WRONG_ANSWER_STATUS.DRAFT)
  })

  it('有效 status 直接返回', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.MASTERED })
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.MASTERED)
  })

  it('archived=true 返回 archived', () => {
    const wa = makeWA({ archived: true })
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.ARCHIVED)
  })

  it('graduated=true 返回 mastered', () => {
    const wa = makeWA({ graduated: true })
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.MASTERED)
  })

  it('mastered=true 返回 mastered', () => {
    const wa = makeWA({ mastered: true })
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.MASTERED)
  })

  it('reviewed=true 返回 reviewing', () => {
    const wa = makeWA({ reviewed: true })
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.REVIEWING)
  })

  it('有 nextReviewDate 返回 reviewing', () => {
    const wa = makeWA({ nextReviewDate: new Date().toISOString() })
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.REVIEWING)
  })

  it('有 correctAnswer 无旧状态返回 corrected', () => {
    const wa = makeWA({ reviewed: false, nextReviewDate: null })
    // 去掉 reviewed 影响后，correctAnswer 优先
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.CORRECTED)
  })

  it('有 questionText 无 correctAnswer 返回 confirmed', () => {
    const wa = makeWA({ correctAnswer: '', reviewed: false, nextReviewDate: null })
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.CONFIRMED)
  })

  it('无 questionText 无 correctAnswer 返回 draft', () => {
    const wa = makeWA({ questionText: '', correctAnswer: '' })
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.DRAFT)
  })

  it('无效 status 字符串回退到推导', () => {
    const wa = makeWA({ status: 'invalid', reviewed: true })
    expect(deriveWrongAnswerStatus(wa)).toBe(WRONG_ANSWER_STATUS.REVIEWING)
  })
})

describe('canEnterWrongAnswerReview', () => {
  it('draft 不进 Review', () => {
    expect(canEnterWrongAnswerReview(makeWA({ status: WRONG_ANSWER_STATUS.DRAFT }))).toBe(false)
  })

  it('confirmed 不进 Review', () => {
    expect(canEnterWrongAnswerReview(makeWA({ status: WRONG_ANSWER_STATUS.CONFIRMED }))).toBe(false)
  })

  it('corrected 且到期可进入', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.CORRECTED, nextReviewDate: new Date(Date.now() - 86400000).toISOString() })
    expect(canEnterWrongAnswerReview(wa)).toBe(true)
  })

  it('corrected 无 nextReviewDate 可进入', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.CORRECTED, nextReviewDate: null })
    expect(canEnterWrongAnswerReview(wa)).toBe(true)
  })

  it('corrected 未到期不进 Review', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.CORRECTED, nextReviewDate: new Date(Date.now() + 86400000).toISOString() })
    expect(canEnterWrongAnswerReview(wa)).toBe(false)
  })

  it('reviewing 可进入', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.REVIEWING, nextReviewDate: new Date(Date.now() - 86400000).toISOString() })
    expect(canEnterWrongAnswerReview(wa)).toBe(true)
  })

  it('mastered 不进 Review', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.MASTERED, mastered: true })
    expect(canEnterWrongAnswerReview(wa)).toBe(false)
  })

  it('archived 不进 Review', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.ARCHIVED, archived: true })
    expect(canEnterWrongAnswerReview(wa)).toBe(false)
  })

  it('缺 questionText 不进 Review', () => {
    const wa = makeWA({ questionText: '', status: WRONG_ANSWER_STATUS.CORRECTED })
    expect(canEnterWrongAnswerReview(wa)).toBe(false)
  })

  it('缺 correctAnswer 不进 Review', () => {
    const wa = makeWA({ correctAnswer: '', status: WRONG_ANSWER_STATUS.CORRECTED })
    expect(canEnterWrongAnswerReview(wa)).toBe(false)
  })
})

describe('transitionWrongAnswerStatus', () => {
  it('CAPTURE → draft', () => {
    const r = transitionWrongAnswerStatus(makeWA({ questionText: '' }), TRANSITION_EVENTS.CAPTURE)
    expect(r.success).toBe(true)
    expect(r.item.status).toBe(WRONG_ANSWER_STATUS.DRAFT)
  })

  it('CONFIRM 有 correctAnswer → corrected', () => {
    const r = transitionWrongAnswerStatus(makeWA(), TRANSITION_EVENTS.CONFIRM)
    expect(r.success).toBe(true)
    expect(r.item.status).toBe(WRONG_ANSWER_STATUS.CORRECTED)
  })

  it('CONFIRM 无 correctAnswer → confirmed', () => {
    const r = transitionWrongAnswerStatus(makeWA({ correctAnswer: '' }), TRANSITION_EVENTS.CONFIRM)
    expect(r.success).toBe(true)
    expect(r.item.status).toBe(WRONG_ANSWER_STATUS.CONFIRMED)
  })

  it('CONFIRM 缺 questionText 拒绝', () => {
    const r = transitionWrongAnswerStatus(makeWA({ questionText: '' }), TRANSITION_EVENTS.CONFIRM)
    expect(r.success).toBe(false)
  })

  it('CORRECT 有 correctAnswer → corrected', () => {
    const r = transitionWrongAnswerStatus(makeWA(), TRANSITION_EVENTS.CORRECT)
    expect(r.success).toBe(true)
    expect(r.item.status).toBe(WRONG_ANSWER_STATUS.CORRECTED)
  })

  it('CORRECT 无 correctAnswer 拒绝', () => {
    const r = transitionWrongAnswerStatus(makeWA({ correctAnswer: '' }), TRANSITION_EVENTS.CORRECT)
    expect(r.success).toBe(false)
    expect(r.error).toContain('correctAnswer 为空')
  })

  it('START_REVIEW 仅 allowed 状态', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.CORRECTED })
    const r = transitionWrongAnswerStatus(wa, TRANSITION_EVENTS.START_REVIEW)
    expect(r.success).toBe(true)
    expect(r.item.status).toBe(WRONG_ANSWER_STATUS.REVIEWING)
  })

  it('START_REVIEW draft 拒绝', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.DRAFT })
    const r = transitionWrongAnswerStatus(wa, TRANSITION_EVENTS.START_REVIEW)
    expect(r.success).toBe(false)
  })

  it('MARK_MASTERED 达到阈值 → mastered', () => {
    const wa = makeWA({ consecutiveCorrect: MASTERY_CONSECUTIVE_THRESHOLD })
    const r = transitionWrongAnswerStatus(wa, TRANSITION_EVENTS.MARK_MASTERED)
    expect(r.success).toBe(true)
    expect(r.item.status).toBe(WRONG_ANSWER_STATUS.MASTERED)
    expect(r.item.graduated).toBe(true)
    expect(r.item.nextReviewDate).toBeNull()
  })

  it('MARK_MASTERED 未达阈值拒绝', () => {
    const wa = makeWA({ consecutiveCorrect: 1 })
    const r = transitionWrongAnswerStatus(wa, TRANSITION_EVENTS.MARK_MASTERED)
    expect(r.success).toBe(false)
  })

  it('ARCHIVE → archived', () => {
    const r = transitionWrongAnswerStatus(makeWA(), TRANSITION_EVENTS.ARCHIVE)
    expect(r.success).toBe(true)
    expect(r.item.status).toBe(WRONG_ANSWER_STATUS.ARCHIVED)
    expect(r.item.archived).toBe(true)
  })

  it('RESTORE 从 archived 恢复', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.ARCHIVED, archived: true, correctAnswer: '' })
    // restored: has questionText but no correctAnswer → confirmed
    const r = transitionWrongAnswerStatus(wa, TRANSITION_EVENTS.RESTORE)
    expect(r.success).toBe(true)
    expect(r.item.archived).toBe(false)
    // 根据 derive: has questionText, no correctAnswer → confirmed
    expect(r.item.status).toBe(WRONG_ANSWER_STATUS.CONFIRMED)
  })

  it('RESTORE 非 archived 拒绝', () => {
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.CORRECTED })
    const r = transitionWrongAnswerStatus(wa, TRANSITION_EVENTS.RESTORE)
    expect(r.success).toBe(false)
  })

  it('无效事件拒绝', () => {
    const r = transitionWrongAnswerStatus(makeWA(), 'INVALID')
    expect(r.success).toBe(false)
    expect(r.error).toContain('未知事件')
  })
})

describe('VALID_STATUSES', () => {
  it('包含所有 6 个状态', () => {
    expect(VALID_STATUSES.size).toBe(6)
    for (const s of Object.values(WRONG_ANSWER_STATUS)) {
      expect(VALID_STATUSES.has(s)).toBe(true)
    }
  })
})
