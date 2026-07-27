/**
 * FSRS-5 (Free Spaced Repetition Scheduler v5)
 * 替代 SM-2 的新一代间隔重复算法
 *
 * 核心三参数模型：
 *   D (Difficulty):  卡片固有难度 [1, 10]
 *   S (Stability):   记忆稳定度（天）
 *   R (Retrievability): 可提取概率 = exp(-ln(2) * elapsed / S)
 *
 * 参考：https://github.com/open-spaced-repetition/fsrs4anki
 */

// FSRS-5 默认权重（17 个可训练参数）
export const FSRS_DEFAULT_W = [
  0.4021, 0.6047, 2.4048, 5.8012,
  4.9311, 0.9421, 0.8618, 0.0104,
  1.4917, 0.1407, 0.9416, 2.1803,
  0.0502, 0.3419, 1.2612, 0.2914,
  2.6114,
]

// 评分映射：again=1, hard=2, good=3, easy=4
export const RATING_MAP = { again: 1, hard: 2, good: 3, easy: 4 }
export const RATING_REVERSE = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' }

/**
 * 计算可提取概率 R
 * R = exp(-ln(2) * elapsed_days / stability)
 */
export function retrievability(elapsedDays, stability) {
  if (stability <= 0) return 0
  return Math.exp(-Math.LN2 * elapsedDays / stability)
}

/**
 * 从 R 反算已过天数
 */
export function elapsedFromR(r, stability) {
  return -Math.log(Math.max(r, 0.001)) * stability / Math.LN2
}

/**
 * 计算下一个难度 D'
 */
export function nextDifficulty(currentD, rating) {
  // D' = D - w6 * (rating - 3)
  // D ∈ [1, 10]
  const w6 = FSRS_DEFAULT_W[5]
  const meanRating = 2.5 // 默认均分
  const dPrime = currentD - w6 * (rating - meanRating)
  return clamp(dPrime, 1, 10)
}

/**
 * 计算下一个稳定度 S'
 * S' = S * (1 + w15 * exp(w16) * (11 - D) * S^-w8 * (exp(w9 * (rating - w10)) - 1))
 */
export function nextStability(currentD, rating, currentS, w = FSRS_DEFAULT_W) {
  const r = clamp(rating, 1, 4)

  if (r === 1) {
    // Again: S' = w0 * exp(w1) * (11 - D)^w2 * S_min
    const sMin = w[0] * Math.exp(w[1]) * Math.pow(11 - currentD, w[2])
    return Math.min(sMin, currentS)
  }

  // Hard/Good/Easy: S' = S * factor
  const sInc = 1 + w[15] * Math.exp(w[16]) * (11 - currentD) *
    Math.pow(Math.max(currentS, 0.01), -w[7]) *
    (Math.exp(w[8] * (r - 2.5)) - 1)

  return currentS * sInc
}

/**
 * 计算下一个间隔
 * I = S * ln(R_target) / -ln(2)
 */
export function nextInterval(stability, retentionTarget = 0.9) {
  if (stability <= 0) return 0
  return Math.max(1, Math.round(
    stability * Math.log(retentionTarget) / -Math.LN2
  ))
}

/**
 * FSRS 主调度函数
 * @param {Object} card - { fsrsDifficulty, fsrsStability, lastReviewedAt }
 * @param {number|string} rating - 1-4 or 'again'|'hard'|'good'|'easy'
 * @param {Object} [opts]
 * @returns {{ difficulty, stability, retrievability, interval, nextReviewDate }}
 */
export function fsrsSchedule(card, rating, opts = {}) {
  const r = typeof rating === 'string' ? (RATING_MAP[rating] ?? 3) : clamp(Math.round(rating), 1, 4)
  const currentD = card.fsrsDifficulty ?? 3.0
  const currentS = card.fsrsStability ?? 1.0

  // 计算当前 R
  const now = new Date()
  let elapsedDays = 0
  if (card.lastReviewedAt) {
    elapsedDays = (now.getTime() - new Date(card.lastReviewedAt).getTime()) / 86400000
  }
  const currentR = retrievability(Math.max(0, elapsedDays), currentS)

  // 更新 D 和 S
  const D = nextDifficulty(currentD, r)
  const S = Math.max(0.01, nextStability(D, r, currentS, opts.w || FSRS_DEFAULT_W))

  // 计算间隔
  const retentionTarget = opts.retentionTarget ?? 0.9
  let interval = nextInterval(S, retentionTarget)

  // Again 时用最小间隔
  if (r === 1) {
    interval = 0 // 10分钟后重新出现
  }

  // 新卡（首次复习）
  if (!card.lastReviewedAt) {
    if (r === 1) interval = 0
    else if (r === 2) interval = 2
    else if (r === 3) interval = 3
    else interval = 4
  }

  // 计算下次复习日期
  const nextDate = new Date(now)
  if (interval === 0) {
    nextDate.setMinutes(nextDate.getMinutes() + 10)
  } else {
    nextDate.setDate(nextDate.getDate() + interval)
  }

  return {
    difficulty: round(D, 2),
    stability: round(S, 2),
    retrievability: round(currentR, 4),
    interval,
    nextReviewDate: nextDate.toISOString(),
    rating: r,
  }
}

/**
 * 获取 FSRS 卡片的状态描述（用于 UI 展示）
 */
export function getFSRSStatus(card) {
  const D = card.fsrsDifficulty ?? 3.0
  const S = card.fsrsStability ?? 1.0
  const now = new Date()
  let elapsedDays = 0
  if (card.lastReviewedAt || card.nextReviewDate) {
    const ref = card.lastReviewedAt || card.nextReviewDate
    elapsedDays = Math.max(0, (now.getTime() - new Date(ref).getTime()) / 86400000)
  }
  const R = retrievability(elapsedDays, S)

  return {
    difficulty: round(D, 1),
    stability: round(S, 1),
    retrievability: round(R, 3),
    difficultyLabel: D < 2 ? '简单' : D < 4 ? '中等' : D < 6 ? '较难' : '困难',
    memoryState: R > 0.8 ? '稳固' : R > 0.5 ? '活跃' : R > 0.2 ? '衰退' : '遗忘',
  }
}

// 工具函数
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)) }
function round(v, decimals) { const f = 10 ** decimals; return Math.round(v * f) / f }
