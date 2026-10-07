/**
 * learningProgress — 学习效果指标纯函数
 *
 * 只使用现有本地数据，不增加后端数据库。
 * 所有指标在数据不足时返回 null，禁止伪造 0%。
 */
import { toLocalDateKey } from '../utils/date.js'
/**
 * 今日完成率。
 * @param {number} completedToday - 今日已完成数量
 * @param {number} dueToday - 当前到期数量
 * @returns {number|null} 0-100 的百分比，或 null
 */
export function completionRate(completedToday, dueToday) {
  const total = (completedToday || 0) + (dueToday || 0)
  if (total === 0) return null
  return Math.round(((completedToday || 0) / total) * 100)
}

/**
 * 本周复习次数。
 * @param {Array} reviewLogs - 复习日志数组，每项有 reviewedAt 字段
 * @returns {number}
 */
export function weeklyReviewCount(reviewLogs = []) {
  const weekAgo = Date.now() - 7 * 86400000
  return reviewLogs.filter(r => {
    const t = new Date(r.reviewedAt || r.attemptedAt || 0).getTime()
    return t > weekAgo
  }).length
}

/**
 * 最近 7 天按日汇总的复习趋势。
 * @param {Array} reviewLogs
 * @returns {Array<{date: string, count: number}>} 最近 7 天每天的数量
 */
export function weeklyTrend(reviewLogs = []) {
  const days = []
  for (let i = 6; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    const dateStr = toLocalDateKey(d)
    days.push({ date: dateStr, count: 0 })
  }
  reviewLogs.forEach(r => {
    const t = new Date(r.reviewedAt || r.attemptedAt || 0).getTime()
    if (isNaN(t)) return
    const logDate = toLocalDateKey(new Date(t))
    const day = days.find(d => d.date === logDate)
    if (day) day.count++
  })
  return days
}

/**
 * 错题复测通过率。
 * 最近 30 天有明确结果的复测次数。
 * @param {Array} wrongAnswers - 错题数组，含 attempts[]
 * @returns {number|null} 0-100 百分比，无有效日志返回 null
 */
export function retestPassRate(wrongAnswers = []) {
  const monthAgo = Date.now() - 30 * 86400000
  let correct = 0
  let total = 0

  wrongAnswers.forEach(wa => {
    ;(wa.attempts || []).forEach(a => {
      const t = new Date(a.attemptedAt || 0).getTime()
      if (t < monthAgo || isNaN(t)) return
      if (a.isCorrect === true) correct++
      if (a.isCorrect !== undefined) total++
    })
  })

  if (total === 0) return null
  return Math.round((correct / total) * 100)
}

/**
 * 知识掌握率。
 * mastery >= 0.8 的知识点占比。
 * @param {Array} graphNodes
 * @returns {number|null} 0-100 百分比，无节点返回 null
 */
export function knowledgeMasteryRate(graphNodes = []) {
  if (graphNodes.length === 0) return null
  const mastered = graphNodes.filter(n => (n.mastery || 0) >= 0.8).length
  return Math.round((mastered / graphNodes.length) * 100)
}
