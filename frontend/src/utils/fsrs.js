/**
 * FSRS-5 (Free Spaced Repetition Scheduler v5) — 标准 17 参数实现
 *
 * 核心三参数模型：
 *   D (Difficulty):  卡片固有难度 [1, 10]
 *   S (Stability):   记忆稳定度（天）
 *   R (Retrievability): 可提取概率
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

// FSRS 常数
export const DECAY = -0.5
export const FACTOR = 19 / 81

/**
 * 计算可提取概率 R
 * R = (1 + FACTOR * elapsedDays / stability) ^ DECAY
 */
export function retrievability(elapsedDays, stability) {
  if (stability <= 0) return 0
  return Math.pow(1 + FACTOR * Math.max(0, elapsedDays) / stability, DECAY)
}

/**
 * 从 R 反算已过天数
 */
export function elapsedFromR(r, stability) {
  if (stability <= 0) return 0
  const clamped = clamp(r, 0.001, 0.999)
  return (Math.pow(clamped, 1 / DECAY) - 1) * stability / FACTOR
}

/**
 * 计算下一个难度 D'（首次）
 * D' = w[4] - exp(w[5] * (rating - 1)) + 1
 */
export function initialDifficulty(rating, w = FSRS_DEFAULT_W) {
  return clamp(w[4] - Math.exp(w[5] * (rating - 1)) + 1, 1, 10)
}

/**
 * 计算下一个难度 D'（后续）
 * rawD = currentD - w[6] * (rating - 3)
 * D' = clamp(w[7] * initialDifficulty(4) + (1 - w[7]) * rawD, 1, 10)
 */
export function nextDifficulty(currentD, rating, w = FSRS_DEFAULT_W) {
  const rawD = currentD - w[6] * (rating - 3)
  return clamp(w[7] * initialDifficulty(4, w) + (1 - w[7]) * rawD, 1, 10)
}

/**
 * 计算下一个稳定度 S'（首次）
 * S' = w[rating - 1]
 */
export function initialStability(rating, w = FSRS_DEFAULT_W) {
  return Math.max(0.01, w[rating - 1])
}

/**
 * 计算下一个稳定度 S'（后续）
 * again:   w[11] * D^-w[12] * ((S+1)^w[13] - 1) * exp((1-R) * w[14])
 * 其余:    S * (1 + exp(w[8]) * (11-D) * S^-w[9] * (exp((1-R) * w[10]) - 1) * hardPenalty * easyBonus)
 */
export function nextStability(currentD, rating, currentS, currentR, w = FSRS_DEFAULT_W) {
  const r = clamp(rating, 1, 4)

  if (r === 1) {
    const s = w[11] *
      Math.pow(currentD, -w[12]) *
      (Math.pow(currentS + 1, w[13]) - 1) *
      Math.exp((1 - currentR) * w[14])
    return Math.max(0.01, s)
  }

  const hardPenalty = r === 2 ? w[15] : 1
  const easyBonus = r === 4 ? w[16] : 1

  const s = currentS * (
    1 +
    Math.exp(w[8]) *
    (11 - currentD) *
    Math.pow(currentS, -w[9]) *
    (Math.exp((1 - currentR) * w[10]) - 1) *
    hardPenalty *
    easyBonus
  )
  return Math.max(0.01, s)
}

/**
 * 计算下一个间隔
 * I = max(1, round(S / FACTOR * (R_target^(1/DECAY) - 1)))
 */
export function nextInterval(stability, retentionTarget = 0.9) {
  if (stability <= 0) return 1
  return Math.max(1, Math.round(
    stability / FACTOR *
    (Math.pow(retentionTarget, 1 / DECAY) - 1)
  ))
}

/**
 * FSRS 主调度函数
 * @param {Object} card - { fsrsDifficulty, fsrsStability, lastReviewedAt }
 * @param {number|string} rating - 1-4 or 'again'|'hard'|'good'|'easy'
 * @param {Object} [opts] - { now, retentionTarget, w }
 * @returns {{ difficulty: number, stability: number, retrievability: number,
 *             interval: number, nextReviewDate: string, rating: number }}
 */
export function fsrsSchedule(card, rating, opts = {}) {
  const r = typeof rating === 'string' ? (RATING_MAP[rating] ?? 3) : clamp(Math.round(rating), 1, 4)
  const currentD = card.fsrsDifficulty ?? 3.0
  const currentS = card.fsrsStability ?? 1.0
  const w = opts.w || FSRS_DEFAULT_W

  // 计算当前可提取概率
  const now = opts.now || new Date()
  let elapsedDays = 0
  if (card.lastReviewedAt) {
    elapsedDays = (now.getTime() - new Date(card.lastReviewedAt).getTime()) / 86400000
  }
  const currentR = retrievability(Math.max(0, elapsedDays), currentS)

  const isFirstReview = !card.lastReviewedAt

  let D
  let S
  if (isFirstReview) {
    D = initialDifficulty(r, w)
    S = initialStability(r, w)
  } else {
    D = nextDifficulty(currentD, r, w)
    S = nextStability(D, r, currentS, currentR, w)
  }

  // 计算间隔
  let interval
  if (r === 1) {
    interval = 0 // 10分钟后重新出现
  } else if (isFirstReview) {
    // 首次业务间隔：again=10分钟、hard=2天、good=3天、easy=4天
    interval = r === 2 ? 2 : r === 3 ? 3 : 4
  } else {
    interval = nextInterval(S, opts.retentionTarget ?? 0.9)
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
