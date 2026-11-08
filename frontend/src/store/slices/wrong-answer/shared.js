/**
 * 错题模块的常量与纯工具。
 *
 * 从 wrongAnswerSlice.js 抽出：这些符号被 slice 的多个分区共用，
 * 但没有一个依赖 Zustand 的 set/get，属于纯逻辑，单独放便于单测与复用。
 */
import { loadDataSync } from '../../../utils/storage.js'
import { db } from '../../../db/db.js'
import { CONFIRMATION_STATUS } from '../../../domain/wrongAnswerStatus.js'

const TAG_COLOR_PALETTE = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6']

/**
 * intent → 记录字段映射表（CONTRACT-v2 §4，冻结）。
 * isCorrect 三态：'must-false' 强制 false 且入口校验拦 null；'must-true' 强制 true；'as-is' 原样承接（含 null）。
 */
const SCAN_INTENT_RULES = {
  draft: { confirmationStatus: CONFIRMATION_STATUS.UNREVIEWED, captureIntent: 'draft', reviewed: false, isCorrect: 'as-is' },
  wrong_answer: { confirmationStatus: CONFIRMATION_STATUS.CONFIRMED, captureIntent: 'wrong_answer', reviewed: true, isCorrect: 'must-false' },
  practice: { confirmationStatus: CONFIRMATION_STATUS.CONFIRMED, captureIntent: 'practice', reviewed: true, isCorrect: 'must-true' },
}

/** 三态判定归一化：只有显式 true/false 才是判定，其余一律 null（「待核对」永不被写成「答错」） */
function normalizeThreeState(value) {
  if (value === true) return true
  if (value === false) return false
  return null
}

function nonEmptyText(value) {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * 获取当前连续正确序列（只读，纯函数）。
 *
 * 规则：
 * 1. 按 attemptedAt 升序排列。
 * 2. 找到最近一次 isCorrect !== true 的日志。
 * 3. 只保留该错误之后的连续正确日志。
 * 4. sessionId 必须字符串且长度≥4，否则不计入。
 * 5. attemptedAt.slice(0,10) 必须匹配 YYYY-MM-DD，否则不计入。
 *
 * @param {Array} logs - 全部日志（已从DB+localStorage加载）
 * @param {string} wrongAnswerId
 * @param {Object} [currentAttempt] - 本次日志
 * @returns {{ sequence: Array, consecutiveCorrect: number, uniqueSessions: number, uniqueDates: number }}
 */
export function getCurrentCorrectReviewSequence(logs, wrongAnswerId, currentAttempt = null) {
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

  // 收集该错题所有日志
  const all = (logs || []).filter(l => l.wrongAnswerId === wrongAnswerId)

  // 加入本次日志
  const combined = currentAttempt
    ? [...all, { ...currentAttempt, attemptedAt: currentAttempt.attemptedAt || new Date().toISOString() }]
    : [...all]

  // 按 attemptedAt 升序
  combined.sort((a, b) => {
    const ta = a.attemptedAt || a.reviewedAt || ''
    const tb = b.attemptedAt || b.reviewedAt || ''
    return ta.localeCompare(tb)
  })

  // 找到最后一次 isCorrect !== true
  let lastErrorIdx = -1
  for (let i = combined.length - 1; i >= 0; i--) {
    if (combined[i].isCorrect !== true) {
      lastErrorIdx = i
      break
    }
  }

  // 截取错误之后的连续正确日志
  const sequence = combined.slice(lastErrorIdx + 1).filter(l => l.isCorrect === true)

  // 过滤有效 sessionId 和日期
  const validSessions = new Set()
  const validDates = new Set()

  for (const entry of sequence) {
    const sid = entry.sessionId || ''
    const dateStr = (entry.attemptedAt || entry.reviewedAt || '').slice(0, 10)

    if (typeof sid === 'string' && sid.length >= 4) {
      validSessions.add(sid)
    }
    if (DATE_RE.test(dateStr)) {
      validDates.add(dateStr)
    }
  }

  return {
    sequence,
    consecutiveCorrect: sequence.length,
    uniqueSessions: validSessions.size,
    uniqueDates: validDates.size,
  }
}

const WRONG_ANSWER_REVIEW_LOG_KEY = 'smartstudy_wrong_answer_review_log'
const LEGACY_WRONG_ANSWER_REVIEW_LOG_KEY = 'studytrace_wa_review_log'

function loadWrongAnswerReviewLog() {
  // 优先级：canonical LS > legacy LS
  // 禁止 legacy 覆盖 canonical
  const canonical = loadDataSync(WRONG_ANSWER_REVIEW_LOG_KEY)
  const legacy = loadDataSync(LEGACY_WRONG_ANSWER_REVIEW_LOG_KEY)

  // 先按来源排序：canonical 在前，legacy 在后
  const canonicalArr = Array.isArray(canonical) ? canonical : []
  const legacyArr = Array.isArray(legacy) ? legacy : []

  // 为 canonical 和 legacy 设置来源标记
  const withSource = [
    ...canonicalArr.map(e => ({ ...e, _source: 'canonical' })),
    ...legacyArr.map(e => ({ ...e, _source: 'legacy' })),
  ]

  // 去重：相同 id/匹配 key 保留优先级高的（canonical > legacy）
  const unique = new Map()
  for (const entry of withSource) {
    const key = entry.id
      || `${entry.wrongAnswerId || 'unknown'}:${entry.reviewedAt || 'unknown'}:${entry.rating || ''}`
    // 已有 canonical 时，不再覆盖
    const existing = unique.get(key)
    if (existing && existing._source === 'canonical') continue
    unique.set(key, entry)
  }

  // 只在去重后排序
  return [...unique.values()]
    .map(({ _source, ...rest }) => rest)
    .sort((a, b) => String(a.reviewedAt || '').localeCompare(String(b.reviewedAt || '')))
    .slice(-500)
}

async function loadReviewLogsFromDB() {
  try {
    // 优先级：IndexedDB > canonical LS > legacy LS
    const dbLogs = await db.reviewLogs
      .where('source')
      .equals('wrongAnswer')
      .toArray()

    const canonical = loadDataSync(WRONG_ANSWER_REVIEW_LOG_KEY)
    const legacy = loadDataSync(LEGACY_WRONG_ANSWER_REVIEW_LOG_KEY)

    // 按来源标记并按优先级排序
    const withSource = [
      ...(Array.isArray(dbLogs) ? dbLogs.map(e => ({ ...e, _src: 'db' })) : []),
      ...(Array.isArray(canonical) ? canonical.map(e => ({ ...e, _src: 'canonical' })) : []),
      ...(Array.isArray(legacy) ? legacy.map(e => ({ ...e, _src: 'legacy' })) : []),
    ]

    // 来源优先级去重
    const seenId = new Set()
    const seenSession = new Set()
    const seenAttempt = new Set()
    const result = []

    for (const entry of withSource) {
      const idKey = entry.id || ''
      const sessionKey = entry.wrongAnswerId && entry.sessionId
        ? `${entry.wrongAnswerId}:${entry.sessionId}`
        : ''
      const attemptKey = entry.wrongAnswerId && entry.attemptedAt
        ? `${entry.wrongAnswerId}:${entry.attemptedAt}`
        : ''

      if (idKey && seenId.has(idKey)) continue
      if (sessionKey && seenSession.has(sessionKey)) continue
      if (attemptKey && seenAttempt.has(attemptKey)) continue

      if (idKey) seenId.add(idKey)
      if (sessionKey) seenSession.add(sessionKey)
      if (attemptKey) seenAttempt.add(attemptKey)

      const { _src, ...clean } = entry
      result.push(clean)
    }

    // 只在去重后排序
    return result.sort((a, b) =>
      String(a.attemptedAt || a.reviewedAt || '').localeCompare(String(b.attemptedAt || b.reviewedAt || ''))
    ).slice(-1000)
  } catch {
    return loadWrongAnswerReviewLog()
  }
}

export {
  TAG_COLOR_PALETTE,
  SCAN_INTENT_RULES,
  normalizeThreeState,
  nonEmptyText,
  WRONG_ANSWER_REVIEW_LOG_KEY,
  LEGACY_WRONG_ANSWER_REVIEW_LOG_KEY,
  loadWrongAnswerReviewLog,
  loadReviewLogsFromDB,
}
