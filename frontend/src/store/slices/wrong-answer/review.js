/**
 * 错题复习闭环（FSRS-5 排期 + 毕业机制）。
 *
 * 从 wrongAnswerSlice.js 拆出：这一组只读 wrongAnswers / wrongAnswerReviewLog，
 * 并通过 get().updateWrongAnswer 回写，和录入、统计两条链没有写冲突。
 */
import { getFSRSStatus } from '../../../utils/fsrs.js'
import { toLocalDateKey } from '../../../utils/date.js'
import { isUnconfirmedDraft, countsAsError } from '../../../domain/wrongAnswerStatus.js'

export function createWrongAnswerReviewActions(set, get) {
  return {
    getDueWrongAnswerReviews: () => {
      const now = new Date()
      return get().wrongAnswers.filter(w => {
        // CONTRACT-v2 §4：未确认草稿不进复习队列
        if (isUnconfirmedDraft(w)) return false
        // 已毕业的不再复习
        if (w.graduated) return false
        // 有 nextReviewDate 且未过期
        if (w.nextReviewDate) {
          return new Date(w.nextReviewDate) <= now
        }
        // 没有 nextReviewDate：如果 reviewed 为假（待确认），返回 false
        if (!w.reviewed) return false
        // 首次复习：未设置排期但已确认的错题，默认到期
        return true
      }).sort((a, b) => {
        // 按 nextReviewDate 排序
        if (a.nextReviewDate && b.nextReviewDate) {
          return new Date(a.nextReviewDate) - new Date(b.nextReviewDate)
        }
        if (a.nextReviewDate) return -1
        if (b.nextReviewDate) return 1
        return new Date(b.createdAt) - new Date(a.createdAt)
      })
    },

    /** 获取错题复习统计（错误统计口径：只统计已确认的错题，未判定/草稿不计入） */
    getWrongAnswerReviewStats: () => {
      const all = get().wrongAnswers
      // CONTRACT-v2 §4 / A02：未确认草稿不计入错误统计
      const errors = all.filter(countsAsError)
      const now = new Date()
      const due = get().getDueWrongAnswerReviews()
      const reviewLog = get().wrongAnswerReviewLog || []
      const today = toLocalDateKey(now)

      // 已毕业的
      const graduated = errors.filter(w => w.graduated)
      // 近 7 天复习过的
      const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString()
      const reviewedThisWeek = reviewLog.filter(r => r.reviewedAt >= weekAgo).length

      // 各错误类型分布
      const typeStats = { concept: 0, calculation: 0, reading: 0, forgetting: 0, unclassified: 0 }
      errors.forEach(w => {
        if (w.errorType && typeStats[w.errorType] !== undefined) typeStats[w.errorType]++
        else typeStats.unclassified++
      })

      // 各科目待复习
      const dueBySubject = {}
      due.forEach(w => {
        const subj = w.subject || '未分类'
        dueBySubject[subj] = (dueBySubject[subj] || 0) + 1
      })

      // 样本量：graduateRate 的分母；为 0 时比率返回 null（上层不得把「无样本」读成 0%）
      const sampleSize = errors.length
      // 可提取度均值只在有到期题时有意义，样本量为 0 时返回 null
      const retrievabilitySampleSize = due.length

      return {
        // total 为既有字段名（口径 = 计入错误的错题数）；全部记录数见 allCount
        total: sampleSize,
        allCount: all.length,
        sampleSize,
        due: due.length,
        graduated: graduated.length,
        graduationRate: sampleSize > 0 ? Math.round((graduated.length / sampleSize) * 100) : null,
        reviewedThisWeek,
        todayReviews: reviewLog.filter(r => r.reviewedAt && toLocalDateKey(new Date(r.reviewedAt)) === today).length,
        dueBySubject,
        typeStats,
        retrievabilitySampleSize,
        averageRetrievability: retrievabilitySampleSize > 0
          ? Math.round(due.reduce((sum, w) => {
              const s = getFSRSStatus(w)
              return sum + s.retrievability
            }, 0) / retrievabilitySampleSize * 100) / 100
          : null,
      }
    },

    /** 获取某个错题的复习历史 */
    getWrongAnswerReviewHistory: (wrongAnswerId) => {
      return (get().wrongAnswerReviewLog || [])
        .filter(r => r.wrongAnswerId === wrongAnswerId)
        .sort((a, b) => new Date(b.reviewedAt) - new Date(a.reviewedAt))
    },

    /** 获取错题趋势数据（近 N 天每日复习数 + 正确率） */
    getWrongAnswerTrend: (days = 30) => {
      const reviewLog = get().wrongAnswerReviewLog || []
      const result = []
      const now = new Date()

      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(now)
        d.setDate(d.getDate() - i)
        const dateStr = toLocalDateKey(d)
        const dayReviews = reviewLog.filter(r => r.reviewedAt && toLocalDateKey(new Date(r.reviewedAt)) === dateStr)
        const correct = dayReviews.filter(r => r.isCorrect).length
        result.push({
          date: dateStr,
          total: dayReviews.length,
          correct,
          /** 当天样本量；为 0 时 accuracy 为 null（不得把「无样本」读成 0% 正确率） */
          sampleSize: dayReviews.length,
          accuracy: dayReviews.length > 0
            ? Math.round((correct / dayReviews.length) * 100)
            : null,
        })
      }
      return result
    },

    /** 重置错题复习状态（取消毕业） */
    resetWrongAnswerReview: (wrongAnswerId) => {
      get().updateWrongAnswer(wrongAnswerId, {
        fsrsDifficulty: 3.0,
        fsrsStability: 1.0,
        lastReviewedAt: null,
        nextReviewDate: null,
        consecutiveCorrect: 0,
        graduated: false,
        graduatedAt: null,
      })
    },

    /** 毕业检查 — 基于 attempts + FSRS 状态 */
    shouldGraduate: (item) => {
      if (!item) return false
      // FSRS 条件：已确认
      if (item.reviewed !== true) return false
      const attempts = item.attempts || []
      if (attempts.length === 0) return false
      // 条件 1: 至少 1 次延迟复试（正确 && !usedHint && timeTaken > 30）
      const hasDelayedRetest = attempts.some(a =>
        a.isCorrect === true && !a.usedHint && (a.timeTaken || 0) > 30
      )
      if (!hasDelayedRetest) return false
      // 条件 2: 最近 2 次连续尝试必须正确
      const lastTwo = attempts.slice(-2)
      if (lastTwo.length < 2 || !lastTwo.every(a => a.isCorrect === true)) return false
      // 条件 3: 最近一次没有使用提示
      if (lastTwo[lastTwo.length - 1].usedHint) return false
      return true
    },
  }
}
