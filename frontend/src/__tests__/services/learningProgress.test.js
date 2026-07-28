/**
 * learningProgress — 学习效果指标单元测试
 */
import { describe, it, expect } from 'vitest'
import {
  completionRate,
  weeklyReviewCount,
  weeklyTrend,
  retestPassRate,
  knowledgeMasteryRate,
} from '../../services/learningProgress.js'

describe('completionRate', () => {
  it('完成 5 到期 5 返回 50', () => {
    expect(completionRate(5, 5)).toBe(50)
  })

  it('全空返回 null', () => {
    expect(completionRate(0, 0)).toBeNull()
  })

  it('全部完成返回 100', () => {
    expect(completionRate(10, 0)).toBe(100)
  })
})

describe('weeklyReviewCount', () => {
  it('本周的日志计入', () => {
    const logs = [{ reviewedAt: new Date().toISOString() }]
    expect(weeklyReviewCount(logs)).toBe(1)
  })

  it('8 天前的日志不计入', () => {
    const d = new Date(Date.now() - 8 * 86400000)
    const logs = [{ reviewedAt: d.toISOString() }]
    expect(weeklyReviewCount(logs)).toBe(0)
  })

  it('空数组返回 0', () => {
    expect(weeklyReviewCount([])).toBe(0)
  })

  it('无效日期跳过', () => {
    const logs = [{ reviewedAt: 'invalid' }, { reviewedAt: null }]
    expect(weeklyReviewCount(logs)).toBe(0)
  })
})

describe('weeklyTrend', () => {
  it('返回 7 天数据', () => {
    const trend = weeklyTrend([])
    expect(trend).toHaveLength(7)
  })

  it('今天的日志计入今天', () => {
    const logs = [{ reviewedAt: new Date().toISOString() }]
    const trend = weeklyTrend(logs)
    const today = trend[trend.length - 1]
    expect(today.count).toBe(1)
  })

  it('跨周数据正确处理', () => {
    const old = new Date(Date.now() - 14 * 86400000)
    const logs = [{ reviewedAt: old.toISOString() }]
    const trend = weeklyTrend(logs)
    // 14天前的数据不在7天窗口内
    const allZero = trend.every(d => d.count === 0)
    expect(allZero).toBe(true)
  })
})

describe('retestPassRate', () => {
  it('最近 30 天复测返回正确率', () => {
    const wa = [{
      attempts: [
        { attemptedAt: new Date().toISOString(), isCorrect: true },
        { attemptedAt: new Date().toISOString(), isCorrect: false },
        { attemptedAt: new Date().toISOString(), isCorrect: true },
      ],
    }]
    expect(retestPassRate(wa)).toBe(67) // 2/3
  })

  it('缺少正确结果时跳过', () => {
    const wa = [{
      attempts: [
        { attemptedAt: new Date().toISOString(), isCorrect: undefined },
      ],
    }]
    expect(retestPassRate(wa)).toBeNull()
  })

  it('无有效日志返回 null', () => {
    expect(retestPassRate([])).toBeNull()
  })

  it('30 天前的数据排除', () => {
    const wa = [{
      attempts: [
        { attemptedAt: new Date(Date.now() - 31 * 86400000).toISOString(), isCorrect: true },
      ],
    }]
    expect(retestPassRate(wa)).toBeNull()
  })

  it('重复日志不影响统计', () => {
    const ts = new Date().toISOString()
    const wa = [{
      attempts: [
        { attemptedAt: ts, isCorrect: true },
        { attemptedAt: ts, isCorrect: true },
      ],
    }]
    expect(retestPassRate(wa)).toBe(100)
  })
})

describe('knowledgeMasteryRate', () => {
  it('无节点返回 null', () => {
    expect(knowledgeMasteryRate([])).toBeNull()
  })

  it('返回掌握率', () => {
    const nodes = [
      { mastery: 0.9 },
      { mastery: 0.5 },
      { mastery: 0.8 },
      { mastery: 0.3 },
    ]
    expect(knowledgeMasteryRate(nodes)).toBe(50) // 2/4
  })

  it('mastery 缺失视为未掌握', () => {
    const nodes = [{ mastery: undefined }, { mastery: 0.9 }]
    expect(knowledgeMasteryRate(nodes)).toBe(50)
  })
})
