/**
 * wrongAnswerStatus — 错题生命周期状态机
 *
 * 统一错题状态表达，兼容旧数据中的 legacy 字段。
 * 所有状态变化必须通过 transitionWrongAnswerStatus 完成。
 */

// ─── 状态常量 ────────────────────────────────────────────────

export const WRONG_ANSWER_STATUS = {
  DRAFT: 'draft',
  CONFIRMED: 'confirmed',
  CORRECTED: 'corrected',
  REVIEWING: 'reviewing',
  MASTERED: 'mastered',
  ARCHIVED: 'archived',
}

/** 所有合法状态集合 */
export const VALID_STATUSES = new Set(Object.values(WRONG_ANSWER_STATUS))

// ─── 内容确认状态（CONTRACT-v2 §1 / §4） ─────────────────────

/**
 * 人工内容确认状态集合。
 * - unreviewed：新契约下「保存待核对」的草稿
 * - confirmed ：已人工核对
 * - edited    ：人工核对并修改过
 * - legacy    ：v2 契约之前的遗留记录（无 confirmationStatus 字段）
 * 说明：只有当记录显式声明 unreviewed 时才算未确认；缺失该字段时按 legacy 处理，
 * 保留既有资格（既不猜成「已人工核对」，也不凭空降级把老数据锁死）。
 */
export const CONFIRMATION_STATUS = {
  UNREVIEWED: 'unreviewed',
  CONFIRMED: 'confirmed',
  EDITED: 'edited',
  LEGACY: 'legacy',
}

// ─── 过渡事件 ────────────────────────────────────────────────

export const TRANSITION_EVENTS = {
  CAPTURE: 'CAPTURE',
  CONFIRM: 'CONFIRM',
  CORRECT: 'CORRECT',
  START_REVIEW: 'START_REVIEW',
  MARK_MASTERED: 'MARK_MASTERED',
  ARCHIVE: 'ARCHIVE',
  RESTORE: 'RESTORE',
}

// ─── 掌握阈值常量 ────────────────────────────────────────────

/** 连续答对次数达到此值视为掌握 */
export const MASTERY_CONSECUTIVE_THRESHOLD = 3

// ─── 条件函数 ────────────────────────────────────────────────

function hasText(str) {
  return typeof str === 'string' && str.trim().length > 0
}

// ─── 状态推导 ────────────────────────────────────────────────

/**
 * 根据 wrongAnswer 对象推导正确的 status。
 * 优先级固定，先检查已有有效状态，再检查旧字段。
 *
 * @param {Object} wrongAnswer
 * @returns {string} 合法 status
 */
export function deriveWrongAnswerStatus(wrongAnswer) {
  if (!wrongAnswer) return WRONG_ANSWER_STATUS.DRAFT

  // a. 已有有效新状态
  if (wrongAnswer.status && VALID_STATUSES.has(wrongAnswer.status)) {
    return wrongAnswer.status
  }

  // b. archived === true
  if (wrongAnswer.archived === true) return WRONG_ANSWER_STATUS.ARCHIVED

  // c. graduated === true 或 mastered === true
  if (wrongAnswer.graduated === true || wrongAnswer.mastered === true) {
    return WRONG_ANSWER_STATUS.MASTERED
  }

  // d. reviewed === true 或存在 nextReviewDate
  if (wrongAnswer.reviewed === true || wrongAnswer.nextReviewDate) {
    return WRONG_ANSWER_STATUS.REVIEWING
  }

  // e. 存在非空 correctAnswer
  if (hasText(wrongAnswer.correctAnswer)) return WRONG_ANSWER_STATUS.CORRECTED

  // f. 存在非空 questionText 且 scanStatus 不是 pending/processing
  if (hasText(wrongAnswer.questionText)) {
    const scan = wrongAnswer.scanStatus
    if (scan !== 'pending' && scan !== 'processing') {
      return WRONG_ANSWER_STATUS.CONFIRMED
    }
  }

  // g. 其他
  return WRONG_ANSWER_STATUS.DRAFT
}

// ─── 到期判定 ────────────────────────────────────────────────

/**
 * 判断错题是否到期可复习（统一到期规则）。
 *
 * 固定规则：
 * - mastered/graduated/archived：false
 * - nextReviewDate 为空：true
 * - 合法日期 ≤ now：true
 * - 未来日期：false
 *
 * @param {Object} wrongAnswer
 * @param {Date}   [now]
 * @returns {boolean}
 */
export function isWrongAnswerDue(wrongAnswer, now = new Date()) {
  if (!wrongAnswer) return false
  if (wrongAnswer.graduated === true || wrongAnswer.mastered === true || wrongAnswer.archived === true) return false
  if (!wrongAnswer.nextReviewDate) return true
  try {
    const date = new Date(wrongAnswer.nextReviewDate)
    if (isNaN(date.getTime())) return true
    return date <= now
  } catch { return true }
}

// ─── 确认状态与统计资格（CONTRACT-v2 §4） ────────────────────

/** captureIntent 取值（CONTRACT-v2 §1）；此处仅内部使用，不扩大导出面 */
const CAPTURE_INTENT_DRAFT = 'draft'
const CAPTURE_INTENT_PRACTICE = 'practice'

/**
 * 是否为 v2 契约之前的遗留记录（没有 confirmationStatus 字段）。
 * 遗留记录既不是「未确认草稿」，也不应被猜成「已人工核对」。
 *
 * @param {Object} wrongAnswer
 * @returns {boolean}
 */
export function isLegacyRecord(wrongAnswer) {
  if (!wrongAnswer || typeof wrongAnswer !== 'object') return true
  const value = wrongAnswer.confirmationStatus
  return value === undefined || value === null || value === ''
}

/**
 * 是否为「未确认草稿」：不可进入复习队列，也不参与错误统计。
 *
 * - confirmationStatus === 'unreviewed' → true（新契约）
 * - confirmationStatus === 'confirmed' | 'edited' → false
 * - 无 confirmationStatus（legacy）：仅当旧字段明确标记为草稿时判为草稿
 *   （captureIntent === 'draft' 或 status === 'draft'），否则由 isConfirmedWrongAnswer 保留资格
 *
 * @param {Object} wrongAnswer
 * @returns {boolean}
 */
export function isUnconfirmedDraft(wrongAnswer) {
  if (!wrongAnswer || typeof wrongAnswer !== 'object') return false
  const value = wrongAnswer.confirmationStatus
  if (value === CONFIRMATION_STATUS.UNREVIEWED) return true
  if (value === CONFIRMATION_STATUS.CONFIRMED || value === CONFIRMATION_STATUS.EDITED) return false
  if (wrongAnswer.captureIntent === CAPTURE_INTENT_DRAFT) return true
  if (wrongAnswer.status === WRONG_ANSWER_STATUS.DRAFT) return true
  return false
}

/**
 * 是否为「已确认的错题」（内容经过人工核对，或 legacy 记录）。
 *
 * @param {Object} wrongAnswer
 * @returns {boolean}
 */
export function isConfirmedWrongAnswer(wrongAnswer) {
  if (!wrongAnswer || typeof wrongAnswer !== 'object') return false
  if (isLegacyRecord(wrongAnswer)) return !isUnconfirmedDraft(wrongAnswer)
  return wrongAnswer.confirmationStatus === CONFIRMATION_STATUS.CONFIRMED
    || wrongAnswer.confirmationStatus === CONFIRMATION_STATUS.EDITED
}

/**
 * 错误统计资格：已确认的 wrong_answer 且 isCorrect === false。
 * 未判定（isCorrect 为 null）或用户选择「保存待核对」的记录一律不计入错误统计。
 *
 * @param {Object} wrongAnswer
 * @returns {boolean}
 */
export function countsAsError(wrongAnswer) {
  if (!wrongAnswer || typeof wrongAnswer !== 'object') return false
  if (wrongAnswer.captureIntent === CAPTURE_INTENT_DRAFT) return false
  if (wrongAnswer.captureIntent === CAPTURE_INTENT_PRACTICE) return false
  if (isUnconfirmedDraft(wrongAnswer)) return false
  if (!isConfirmedWrongAnswer(wrongAnswer)) return false
  return wrongAnswer.isCorrect === false
}

// ─── 能否进入Review ──────────────────────────────────────────

/**
 * 判断错题是否能进入复习队列。
 * draft 和 confirmed 必须返回 false。
 * 未确认草稿（confirmationStatus === 'unreviewed' / captureIntent === 'draft'）同样返回 false。
 *
 * @param {Object} wrongAnswer
 * @param {Date}   [now] 当前时间，默认 Date.now()
 * @returns {boolean}
 */
export function canEnterWrongAnswerReview(wrongAnswer, now = new Date()) {
  if (!wrongAnswer) return false

  // CONTRACT-v2 §4：未确认草稿一律不可进入复习队列
  if (isUnconfirmedDraft(wrongAnswer)) return false

  const status = deriveWrongAnswerStatus(wrongAnswer)

  // 只有 corrected 和 reviewing 可进入
  if (status !== WRONG_ANSWER_STATUS.CORRECTED && status !== WRONG_ANSWER_STATUS.REVIEWING) {
    return false
  }

  // 不可 archived
  if (status === WRONG_ANSWER_STATUS.ARCHIVED) return false
  // 不可 mastered/graduated
  if (wrongAnswer.graduated === true) return false
  if (wrongAnswer.mastered === true) return false

  // questionText 和 correctAnswer 必须非空
  if (!hasText(wrongAnswer.questionText)) return false
  if (!hasText(wrongAnswer.correctAnswer)) return false

  // nextReviewDate 为空或已到期
  if (!wrongAnswer.nextReviewDate) return true
  return new Date(wrongAnswer.nextReviewDate) <= now
}

// ─── 状态转换 ────────────────────────────────────────────────

/**
 * 执行一次状态转换，返回 { success, item, error }。
 * 不会修改原对象——返回新对象。
 *
 * @param {Object} wrongAnswer
 * @param {string} event - TRANSITION_EVENTS 中的事件名
 * @param {Object} [payload]
 * @returns {{ success: boolean, item: Object|null, error?: string }}
 */
// eslint-disable-next-line no-unused-vars -- 第三个参数保留在签名里，供后续状态机扩展使用
export function transitionWrongAnswerStatus(wrongAnswer, event, payload = {}) {
  if (!wrongAnswer) {
    return { success: false, item: null, error: 'wrongAnswer 不能为空' }
  }

  const item = { ...wrongAnswer }
  const now = new Date().toISOString()

  switch (event) {
    case TRANSITION_EVENTS.CAPTURE:
      return { success: true, item: setStatus(item, WRONG_ANSWER_STATUS.DRAFT, now) }

    case TRANSITION_EVENTS.CONFIRM: {
      if (!hasText(item.questionText)) {
        return { success: false, item: null, error: 'questionText 必填' }
      }
      const target = hasText(item.correctAnswer)
        ? WRONG_ANSWER_STATUS.CORRECTED
        : WRONG_ANSWER_STATUS.CONFIRMED
      item.reviewed = true
      return { success: true, item: setStatus(item, target, now) }
    }

    case TRANSITION_EVENTS.CORRECT: {
      if (!hasText(item.correctAnswer)) {
        return { success: false, item: null, error: 'correctAnswer 为空，无法转换为 corrected' }
      }
      item.reviewed = true
      return { success: true, item: setStatus(item, WRONG_ANSWER_STATUS.CORRECTED, now) }
    }

    case TRANSITION_EVENTS.START_REVIEW: {
      const current = deriveWrongAnswerStatus(item)
      if (current !== WRONG_ANSWER_STATUS.CORRECTED && current !== WRONG_ANSWER_STATUS.REVIEWING) {
        return { success: false, item: null, error: `当前状态 ${current} 不允许进入复习` }
      }
      return { success: true, item: setStatus(item, WRONG_ANSWER_STATUS.REVIEWING, now) }
    }

    case TRANSITION_EVENTS.MARK_MASTERED: {
      const consec = item.consecutiveCorrect ?? 0
      if (consec < MASTERY_CONSECUTIVE_THRESHOLD) {
        return { success: false, item: null, error: `连续答对 ${consec} 次，未达到 ${MASTERY_CONSECUTIVE_THRESHOLD} 次掌握阈值` }
      }
      item.graduated = true
      item.masteredAt = now
      item.nextReviewDate = null
      return { success: true, item: setStatus(item, WRONG_ANSWER_STATUS.MASTERED, now) }
    }

    case TRANSITION_EVENTS.ARCHIVE:
      item.archived = true
      return { success: true, item: setStatus(item, WRONG_ANSWER_STATUS.ARCHIVED, now) }

    case TRANSITION_EVENTS.RESTORE: {
      if (deriveWrongAnswerStatus(item) !== WRONG_ANSWER_STATUS.ARCHIVED) {
        return { success: false, item: null, error: '只有 archived 状态的错题可以 restore' }
      }
      item.archived = false
      delete item.status // 清除旧状态后重新推导
      const restored = deriveWrongAnswerStatus(item)
      return { success: true, item: setStatus(item, restored, now) }
    }

    default:
      return { success: false, item: null, error: `未知事件: ${event}` }
  }
}

// ─── 内部工具 ────────────────────────────────────────────────

function setStatus(item, status, now) {
  item.status = status
  item.updatedAt = now
  return item
}
