/**
 * fsrsWrongAnswerRegression — FSRS 标准公式回归测试
 *
 * 使用真实 fsrsSchedule（不 mock），验证标准 FSRS-5 行为：
 * - 首次稳定性 = w[rating-1]
 * - 首次难度 = w[4] - exp(w[5]*(rating-1)) + 1
 * - 连续 good 不产生异常膨胀
 */
import { describe, it, expect } from 'vitest'
import { fsrsSchedule, FSRS_DEFAULT_W, retrievability, DECAY, FACTOR } from '../../utils/fsrs.js'

function newCard(overrides = {}) {
  return {
    fsrsDifficulty: 3.0,
    fsrsStability: 1.0,
    lastReviewedAt: null,
    ...overrides,
  }
}

function reviewedCard(overrides = {}) {
  return {
    fsrsDifficulty: 3.0,
    fsrsStability: 5.0,
    lastReviewedAt: new Date(Date.now() - 86400000).toISOString(),
    ...overrides,
  }
}

describe('FSRS first review (new card)', () => {
  it('again: stability = w[0]', () => {
    const result = fsrsSchedule(newCard(), 'again')
    expect(result.stability).toBeCloseTo(FSRS_DEFAULT_W[0], 1)
  })

  it('hard: stability = w[1]', () => {
    const result = fsrsSchedule(newCard(), 'hard')
    expect(result.stability).toBeCloseTo(FSRS_DEFAULT_W[1], 1)
  })

  it('good: stability = w[2]', () => {
    const result = fsrsSchedule(newCard(), 'good')
    expect(result.stability).toBeCloseTo(FSRS_DEFAULT_W[2], 1)
  })

  it('easy: stability = w[3]', () => {
    const result = fsrsSchedule(newCard(), 'easy')
    expect(result.stability).toBeCloseTo(FSRS_DEFAULT_W[3], 1)
  })

  it('首次业务间隔：again=10min hard=2d good=3d easy=4d', () => {
    const again = fsrsSchedule(newCard(), 'again')
    expect(again.interval).toBe(0)
    const hard = fsrsSchedule(newCard(), 'hard')
    expect(hard.interval).toBe(2)
    const good = fsrsSchedule(newCard(), 'good')
    expect(good.interval).toBe(3)
    const easy = fsrsSchedule(newCard(), 'easy')
    expect(easy.interval).toBe(4)
  })

  it('难度方向：again↑ hard居中 good/easy↓', () => {
    const againD = fsrsSchedule(newCard(), 'again').difficulty
    const hardD = fsrsSchedule(newCard(), 'hard').difficulty
    const goodD = fsrsSchedule(newCard(), 'good').difficulty
    const easyD = fsrsSchedule(newCard(), 'easy').difficulty

    // 标准公式：again 难度最高，good/easy 最低
    expect(againD).toBeGreaterThan(hardD)
    expect(hardD).toBeGreaterThanOrEqual(goodD)
    expect(goodD).toBeGreaterThanOrEqual(easyD)
    expect(againD).toBeGreaterThan(goodD)
  })
})

describe('FSRS two consecutive "good"', () => {
  it('连续两次 good 不会出现 38x 跳变', () => {
    const first = fsrsSchedule(newCard(), 'good')
    const second = fsrsSchedule({
      fsrsDifficulty: first.difficulty,
      fsrsStability: first.stability,
      lastReviewedAt: new Date().toISOString(),
    }, 'good')

    // 标准 FSRS：S' = S * (1 + 小因子)，比值应接近 1（同一天内 elapsed≈0，R≈1）
    const ratio = second.stability / first.stability
    expect(ratio).toBeLessThan(2)
    expect(ratio).toBeGreaterThan(0.5)
  })

  it('连续 two good 再 easy 不会炸', () => {
    const card = { fsrsDifficulty: 2.5, fsrsStability: 5.0, lastReviewedAt: new Date().toISOString() }
    const result = fsrsSchedule(card, 'easy')
    expect(result.stability).toBeLessThan(30)
    expect(result.stability).toBeGreaterThan(0)
  })
})

describe('FSRS decay and recovery', () => {
  it('again 后 stability 不增长', () => {
    const card = reviewedCard({ fsrsStability: 10.0 })
    const result = fsrsSchedule(card, 'again')
    expect(result.stability).toBeLessThanOrEqual(card.fsrsStability)
    expect(result.interval).toBe(0)
  })

  it('延迟复习影响 retrievability（标准衰减公式）', () => {
    const old = new Date(Date.now() - 30 * 86400000).toISOString()
    const card = { fsrsDifficulty: 3.0, fsrsStability: 5.0, lastReviewedAt: old }
    const result = fsrsSchedule(card, 'good')
    // R = (1 + FACTOR*30/5)^DECAY = (1+1.4074)^-0.5 ≈ 0.64
    const expected = Math.pow(1 + FACTOR * 30 / 5, DECAY)
    expect(result.retrievability).toBeCloseTo(expected, 3)
    expect(result.retrievability).toBeLessThan(0.8)
  })

  it('retrievability 公式符合标准', () => {
    const r = retrievability(5, 5)
    const expected = Math.pow(1 + FACTOR * 5 / 5, DECAY)
    expect(r).toBeCloseTo(expected, 4)
  })
})

describe('FSRS nextReviewDate', () => {
  it('返回合法 ISO 日期', () => {
    const result = fsrsSchedule(newCard(), 'good')
    expect(() => new Date(result.nextReviewDate)).not.toThrow()
    expect(new Date(result.nextReviewDate).toString()).not.toBe('Invalid Date')
  })

  it('again 返回未来 10 分钟内', () => {
    const result = fsrsSchedule(newCard(), 'again')
    const now = new Date()
    const next = new Date(result.nextReviewDate)
    const diff = (next.getTime() - now.getTime()) / 60000
    expect(diff).toBeGreaterThan(0)
    expect(diff).toBeLessThan(15)
  })

  it('good 首次返回 3 天', () => {
    const result = fsrsSchedule(newCard(), 'good')
    const now = new Date()
    const next = new Date(result.nextReviewDate)
    const diffDays = (next.getTime() - now.getTime()) / 86400000
    expect(diffDays).toBeGreaterThan(2.5)
    expect(diffDays).toBeLessThan(4)
  })
})
