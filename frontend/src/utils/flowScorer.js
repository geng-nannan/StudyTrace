/**
 * Flow Scorer — 9-dimensional flow score calculation
 * Based on Csikszentmihalyi's flow theory
 */
import { toLocalDateKey } from './date.js'

/** Default weights for 9 flow dimensions */
export const FLOW_DEFAULT_WEIGHTS = [0.15, 0.12, 0.18, 0.12, 0.10, 0.08, 0.05, 0.10, 0.10]

/** Flow dimension labels */
export const FLOW_DIMENSIONS = [
  { key: 'clearGoal', label: '清晰目标', description: '明确知道要学什么' },
  { key: 'immediateFeedback', label: '即时反馈', description: '学习效果即时可知' },
  { key: 'challengeSkillBalance', label: '挑战-技能平衡', description: '难度与能力匹配' },
  { key: 'concentration', label: '专注集中', description: '全神贯注' },
  { key: 'senseOfControl', label: '控制感', description: '掌控学习节奏' },
  { key: 'lossOfSelfConsciousness', label: '自我意识消失', description: '忘记自我，融入学习' },
  { key: 'timeDistortion', label: '时间扭曲感', description: '感觉时间飞逝' },
  { key: 'intrinsicReward', label: '内在奖励', description: '学习本身带来满足' },
  { key: 'absorption', label: '全神贯注', description: '完全沉浸' },
]

/** Flow score thresholds */
export const FLOW_THRESHOLDS = {
  HIGH: 80,
  MEDIUM: 60,
  LOW: 40,
}

/**
 * Calculate flow score from 9-dimensional metrics
 * @param {Object} metrics - { clearGoal, immediateFeedback, challengeSkillBalance, concentration, senseOfControl, lossOfSelfConsciousness, timeDistortion, intrinsicReward, absorption }
 * @param {number[]} [weights] - 9-element weight array
 * @returns {number} flow score 0-100
 */
export function calculateFlowScore(metrics, weights = FLOW_DEFAULT_WEIGHTS) {
  const dims = FLOW_DIMENSIONS.map(d => d.key)
  let score = 0
  let totalWeight = 0

  for (let i = 0; i < dims.length; i++) {
    const value = metrics[dims[i]]
    if (value !== undefined && value !== null) {
      const normalized = Math.max(0, Math.min(10, value))
      score += normalized * 10 * (weights[i] || FLOW_DEFAULT_WEIGHTS[i])
      totalWeight += (weights[i] || FLOW_DEFAULT_WEIGHTS[i])
    }
  }

  if (totalWeight === 0) return 0
  return Math.round(score / totalWeight)
}

/**
 * Get flow level label
 * @param {number} flowScore
 * @returns {'high' | 'medium' | 'low'}
 */
export function getFlowLevel(flowScore) {
  if (flowScore >= FLOW_THRESHOLDS.HIGH) return 'high'
  if (flowScore >= FLOW_THRESHOLDS.MEDIUM) return 'medium'
  return 'low'
}

/**
 * Get flow level in Chinese
 * @param {number} flowScore
 * @returns {string}
 */
export function getFlowLevelLabel(flowScore) {
  const level = getFlowLevel(flowScore)
  switch (level) {
    case 'high': return '深度心流'
    case 'medium': return '中度专注'
    case 'low': return '浅层注意'
  }
}

/**
 * Calculate energy level from time of day and recent sessions
 * @param {Date} [time] - current time (defaults to now)
 * @param {Object[]} [recentSessions] - recent flow sessions
 * @returns {number} energy level 1-5
 */
export function estimateEnergyLevel(time = new Date(), recentSessions = []) {
  const hour = time.getHours()
  let baseEnergy = 3

  // Time-based baseline
  if (hour >= 6 && hour <= 9) baseEnergy = 4
  else if (hour >= 10 && hour <= 12) baseEnergy = 5
  else if (hour >= 13 && hour <= 15) baseEnergy = 2
  else if (hour >= 16 && hour <= 18) baseEnergy = 4
  else if (hour >= 19 && hour <= 21) baseEnergy = 3
  else baseEnergy = 2

  // Adjust based on recent sessions
  const todayStr = toLocalDateKey(time)
  const todaySessions = recentSessions.filter(s => {
    if (!s.startedAt) return false
    return toLocalDateKey(new Date(s.startedAt)) === todayStr
  })

  if (todaySessions.length >= 3) {
    baseEnergy = Math.max(1, baseEnergy - 1)
  }

  return Math.max(1, Math.min(5, baseEnergy))
}

/**
 * Calculate habit strength H
 * H = streakDays / (streakDays + breakDays) × completionRate
 * @param {number} streakDays
 * @param {number} breakDays
 * @param {number} completionRate - 0-1 path completion rate
 * @returns {number} habit strength 0-1
 */
export function calculateHabitStrength(streakDays, breakDays, completionRate = 1.0) {
  if (streakDays + breakDays === 0) return 0
  const raw = (streakDays / (streakDays + breakDays)) * completionRate
  return Math.max(0, Math.min(1, raw))
}

/**
 * Get habit level from strength
 * @param {number} habitStrength - 0-1
 * @returns {'stable' | 'building' | 'recovering' | 'new'}
 */
export function getHabitLevel(habitStrength) {
  if (habitStrength >= 0.8) return 'stable'
  if (habitStrength >= 0.4) return 'building'
  if (habitStrength >= 0.1) return 'recovering'
  return 'new'
}

// ==================== Phase 3: 心流通道匹配 ====================

/**
 * 线性回归（简化版）
 * @returns {{ slope: number }}
 */
export function linearRegression(values) {
  const n = values.length
  if (n < 2) return { slope: 0 }
  const indices = values.map((_, i) => i)
  const meanX = (n - 1) / 2
  const meanY = values.reduce((a, b) => a + b, 0) / n
  let num = 0, den = 0
  for (let i = 0; i < n; i++) {
    num += (indices[i] - meanX) * (values[i] - meanY)
    den += (indices[i] - meanX) ** 2
  }
  return { slope: den === 0 ? 0 : num / den }
}

/**
 * 心流通道匹配
 * 输入：最近 N 次 BKT 更新的 P(L) 变化值、当前 flowScore、能量等级
 * 输出：{ channel, suggestion, difficultyAdjust }
 */
export function calculateFlowChannel(recentPLDeltas, avgFlowScore = 50, energyLevel = 3) {
  const avgDelta = recentPLDeltas.length > 0
    ? recentPLDeltas.reduce((a, b) => a + b, 0) / recentPLDeltas.length
    : 0
  const trend = linearRegression(recentPLDeltas)

  // 心流区：P(L) 稳步上升 + 高心流分
  if (avgDelta > 0.03 && avgFlowScore >= 60) {
    return {
      channel: 'flow',
      label: '心流通道',
      emoji: '🌟',
      suggestion: '你正在心流中！保持当前节奏，继续学习。',
      difficultyAdjust: 0,
    }
  }

  // 无聊区：P(L) 快速上升（太简单）+ 低心流分（缺乏挑战）
  if (avgDelta > 0.08 && avgFlowScore < 50) {
    return {
      channel: 'boredom',
      label: '挑战不足',
      emoji: '🥱',
      suggestion: '当前内容太简单了，试试更有挑战性的知识节点或提升难度。',
      difficultyAdjust: +1.5,
    }
  }

  // 焦虑区：P(L) 停滞或下降（太难）+ 低心流分
  if (avgDelta < 0.01 || trend.slope < -0.005) {
    return {
      channel: 'anxiety',
      label: '难度偏高',
      emoji: '😰',
      suggestion: '当前内容有些难度，建议回顾前置知识或休息 5 分钟后继续。',
      difficultyAdjust: -1.5,
    }
  }

  // 边缘区：正常学习状态
  return {
    channel: 'edge',
    label: '能力边缘',
    emoji: '🎯',
    suggestion: '保持在能力边缘区，这是最佳学习区间。继续努力！',
    difficultyAdjust: 0,
  }
}

export default {
  FLOW_DEFAULT_WEIGHTS,
  FLOW_DIMENSIONS,
  FLOW_THRESHOLDS,
  calculateFlowScore,
  getFlowLevel,
  getFlowLevelLabel,
  estimateEnergyLevel,
  calculateHabitStrength,
  getHabitLevel,
}
