/**
 * CONTRACT-v2 §1 / §4 — 内容确认状态与错误统计资格
 *
 * 覆盖验收场景：
 * - A02：未判定（isCorrect === null）的题不进错误统计；「保存待核对」草稿不进复习队列
 * - SC-01：null 绝不被当成 false
 *
 * 这几个谓词是统计口径的唯一入口（getWrongAnswerStats / getErrorTypeStats /
 * getWrongAnswerReviewStats / getDueWrongAnswerReviews 全部走它），所以必须钉死。
 */
import { describe, it, expect } from 'vitest'
import {
  CONFIRMATION_STATUS,
  WRONG_ANSWER_STATUS,
  isLegacyRecord,
  isUnconfirmedDraft,
  isConfirmedWrongAnswer,
  countsAsError,
  canEnterWrongAnswerReview,
} from '../../domain/wrongAnswerStatus.js'

/** 一道已核对、判定为答错的题（唯一该计入错误统计的形态） */
function confirmedWrong(overrides = {}) {
  return {
    confirmationStatus: CONFIRMATION_STATUS.CONFIRMED,
    captureIntent: 'wrong_answer',
    isCorrect: false,
    status: WRONG_ANSWER_STATUS.CORRECTED,
    questionText: '1+1=?',
    correctAnswer: 'B',
    ...overrides,
  }
}

describe('CONFIRMATION_STATUS 常量', () => {
  it('四个取值与契约一致', () => {
    expect(CONFIRMATION_STATUS).toEqual({
      UNREVIEWED: 'unreviewed',
      CONFIRMED: 'confirmed',
      EDITED: 'edited',
      LEGACY: 'legacy',
    })
  })
})

describe('isLegacyRecord', () => {
  it('空值与非对象一律视为 legacy（调用方不必先判空）', () => {
    expect(isLegacyRecord(null)).toBe(true)
    expect(isLegacyRecord(undefined)).toBe(true)
    expect(isLegacyRecord('draft')).toBe(true)
    expect(isLegacyRecord(42)).toBe(true)
  })

  it('缺字段 / null / 空串都算 legacy', () => {
    expect(isLegacyRecord({})).toBe(true)
    expect(isLegacyRecord({ confirmationStatus: null })).toBe(true)
    expect(isLegacyRecord({ confirmationStatus: '' })).toBe(true)
  })

  it('三个显式取值都不算 legacy', () => {
    expect(isLegacyRecord({ confirmationStatus: 'unreviewed' })).toBe(false)
    expect(isLegacyRecord({ confirmationStatus: 'confirmed' })).toBe(false)
    expect(isLegacyRecord({ confirmationStatus: 'edited' })).toBe(false)
  })
})

describe('isUnconfirmedDraft', () => {
  it('显式 unreviewed 判为草稿', () => {
    expect(isUnconfirmedDraft({ confirmationStatus: 'unreviewed' })).toBe(true)
  })

  it('显式 confirmed / edited 优先于 captureIntent，绝不因为旧字段反弹成草稿', () => {
    expect(isUnconfirmedDraft({ confirmationStatus: 'confirmed', captureIntent: 'draft' })).toBe(false)
    expect(isUnconfirmedDraft({ confirmationStatus: 'edited', captureIntent: 'draft' })).toBe(false)
    expect(isUnconfirmedDraft({ confirmationStatus: 'edited', status: 'draft' })).toBe(false)
  })

  it('legacy 记录只有明确标记为草稿才算草稿', () => {
    expect(isUnconfirmedDraft({ captureIntent: 'draft' })).toBe(true)
    expect(isUnconfirmedDraft({ status: 'draft' })).toBe(true)
    expect(isUnconfirmedDraft({ isCorrect: false })).toBe(false)
    expect(isUnconfirmedDraft({ captureIntent: 'wrong_answer', status: 'corrected' })).toBe(false)
  })

  it('空值返回 false（草稿是「显式声明」而不是「猜不出来」）', () => {
    expect(isUnconfirmedDraft(null)).toBe(false)
    expect(isUnconfirmedDraft(undefined)).toBe(false)
    expect(isUnconfirmedDraft({})).toBe(false)
  })
})

describe('isConfirmedWrongAnswer', () => {
  it('confirmed / edited 都算已确认', () => {
    expect(isConfirmedWrongAnswer({ confirmationStatus: 'confirmed' })).toBe(true)
    expect(isConfirmedWrongAnswer({ confirmationStatus: 'edited' })).toBe(true)
  })

  it('unreviewed 不算已确认', () => {
    expect(isConfirmedWrongAnswer({ confirmationStatus: 'unreviewed' })).toBe(false)
  })

  it('legacy 记录保留既有资格（不凭空降级把老数据锁死）', () => {
    expect(isConfirmedWrongAnswer({ isCorrect: false })).toBe(true)
    expect(isConfirmedWrongAnswer({ captureIntent: 'draft' })).toBe(false)
    expect(isConfirmedWrongAnswer({ status: 'draft' })).toBe(false)
  })

  it('空值不算已确认', () => {
    expect(isConfirmedWrongAnswer(null)).toBe(false)
    expect(isConfirmedWrongAnswer({})).toBe(true)
  })
})

describe('countsAsError — 错误统计资格（A02 核心）', () => {
  it('已核对 + 明确判错 → 计入', () => {
    expect(countsAsError(confirmedWrong())).toBe(true)
  })

  it('未判定（isCorrect 为 null / undefined）绝不进错误统计 ← A02', () => {
    expect(countsAsError(confirmedWrong({ isCorrect: null }))).toBe(false)
    expect(countsAsError(confirmedWrong({ isCorrect: undefined }))).toBe(false)
    expect(countsAsError(confirmedWrong({ isCorrect: 'false' }))).toBe(false)
  })

  it('明确判对的不算错误', () => {
    expect(countsAsError(confirmedWrong({ isCorrect: true }))).toBe(false)
  })

  it('「保存待核对」草稿即使带着 isCorrect:false 也不计入 ← A02', () => {
    expect(countsAsError(confirmedWrong({ confirmationStatus: 'unreviewed' }))).toBe(false)
    expect(countsAsError(confirmedWrong({ captureIntent: 'draft' }))).toBe(false)
  })

  it('练习记录（intent=practice）永远不进错题统计', () => {
    expect(countsAsError(confirmedWrong({ captureIntent: 'practice', isCorrect: false }))).toBe(false)
  })

  it('legacy 老数据只要明确判错仍计入（口径变更不误杀历史数据）', () => {
    expect(countsAsError({ isCorrect: false })).toBe(true)
    expect(countsAsError({ isCorrect: false, status: 'corrected' })).toBe(true)
  })

  it('legacy 老数据里 status=draft 的不计入', () => {
    expect(countsAsError({ isCorrect: false, status: 'draft' })).toBe(false)
  })

  it('空值安全', () => {
    expect(countsAsError(null)).toBe(false)
    expect(countsAsError(undefined)).toBe(false)
    expect(countsAsError({})).toBe(false)
  })

  it('混合一批：草稿 + 未判定 + 练习 + 已核对答错，只有最后一类计入', () => {
    const all = [
      confirmedWrong({ id: 'draft', confirmationStatus: 'unreviewed', isCorrect: null }),
      confirmedWrong({ id: 'pending', isCorrect: null }),
      confirmedWrong({ id: 'practice', captureIntent: 'practice', isCorrect: true }),
      confirmedWrong({ id: 'right', isCorrect: true }),
      confirmedWrong({ id: 'legacy', confirmationStatus: undefined, isCorrect: false }),
      confirmedWrong({ id: 'wrong-a', isCorrect: false }),
      confirmedWrong({ id: 'wrong-b', isCorrect: false }),
    ]

    const errors = all.filter(countsAsError).map(item => item.id)
    expect(errors).toEqual(['legacy', 'wrong-a', 'wrong-b'])
    // 同名字段口径：total 是「错误数」而不是「全部条数」
    expect(errors.length).toBe(3)
    expect(all.length).toBe(7)
  })
})

describe('canEnterWrongAnswerReview — 草稿不进复习队列（A02）', () => {
  const reviewable = {
    status: WRONG_ANSWER_STATUS.CORRECTED,
    questionText: '函数 f(x)=x² 的最小值是多少',
    correctAnswer: '0',
  }

  it('未确认草稿不可进入，即使状态与内容都齐备 ← A02', () => {
    expect(canEnterWrongAnswerReview({
      ...reviewable,
      confirmationStatus: CONFIRMATION_STATUS.UNREVIEWED,
    })).toBe(false)
  })

  it('captureIntent=draft 的 legacy 草稿同样不可进入', () => {
    expect(canEnterWrongAnswerReview({ ...reviewable, captureIntent: 'draft' })).toBe(false)
  })

  it('已核对版本可以进入（证明上一条不是因为别的原因被拒）', () => {
    expect(canEnterWrongAnswerReview({
      ...reviewable,
      confirmationStatus: CONFIRMATION_STATUS.CONFIRMED,
    })).toBe(true)
  })

  it('edited 版本也可以进入，且编辑不会被草稿判定误伤', () => {
    expect(canEnterWrongAnswerReview({
      ...reviewable,
      confirmationStatus: CONFIRMATION_STATUS.EDITED,
    })).toBe(true)
  })

  it('legacy 记录（无确认字段、无草稿标记）保留原有资格', () => {
    expect(canEnterWrongAnswerReview({ ...reviewable })).toBe(true)
  })

  it('空值安全', () => {
    expect(canEnterWrongAnswerReview(null)).toBe(false)
    expect(canEnterWrongAnswerReview(undefined)).toBe(false)
  })

  it('草稿标记优先于到期判断：未到期的草稿也照样被拒', () => {
    const future = new Date(Date.now() + 7 * 24 * 3600 * 1000)
    expect(canEnterWrongAnswerReview({
      ...reviewable,
      confirmationStatus: CONFIRMATION_STATUS.UNREVIEWED,
      nextReviewDate: future.toISOString(),
    }, new Date())).toBe(false)
  })
})
