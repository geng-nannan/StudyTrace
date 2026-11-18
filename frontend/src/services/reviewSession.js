/**
 * reviewSession — 复习会话纯函数
 *
 * sessionStorage 保存的队列快照，不受 store 实时变化影响。
 * 全部操作为纯函数，便于测试。
 */
const SESSION_KEY = 'studytrace-review-snapshot-v1'
const SESSION_TTL = 24 * 3600 * 1000

// ─── Types ────────────────────────────────────────────────────

/**
 * @typedef {{ id: string, sourceType: string, sourceId: string, title: string, priority: number, reason: string, estimatedMinutes: number }} SessionItem
 * @typedef {{ sessionId: string, items: SessionItem[], currentItemId: string|null, completedIds: string[], skippedIds: string[], startedAt: string, completed: boolean }} ReviewSession
 */

// ─── Load / Save ──────────────────────────────────────────────

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const s = JSON.parse(raw)
    if (isSessionExpired(s)) {
      sessionStorage.removeItem(SESSION_KEY)
      return null
    }
    return s
  } catch {
    return null
  }
}

function saveSession(s) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(s))
  } catch { /* sessionStorage 不可用时退化为内存会话 */ }
}

function clearSession() {
  try { sessionStorage.removeItem(SESSION_KEY) } catch { /* 同上 */ }
}

// ─── Pure functions ───────────────────────────────────────────

/** 单轮会话上限：最多 10 项 */
const SESSION_MAX_ITEMS = 10
/** 单轮会话预计时长上限（分钟） */
const SESSION_MAX_MINUTES = 20

/**
 * 按会话上限裁剪复习项：最多 10 项且预计总时长不超过 20 分钟。
 * @param {Array} items - buildReviewQueue 返回的原始项
 * @returns {Array} 裁剪后的子集
 */
function limitReviewItems(items = []) {
  const capped = []
  let minutes = 0
  for (const item of items) {
    if (capped.length >= SESSION_MAX_ITEMS) break
    const m = item.estimatedMinutes || 0
    if (capped.length > 0 && minutes + m > SESSION_MAX_MINUTES) break
    capped.push(item)
    minutes += m
  }
  return capped
}

function buildSessionId() {
  return `sess-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
}

function buildItemId(item, idx) {
  return item.id || `${item.sourceType}-${item.sourceId || idx}`
}

/**
 * 会话中支持复习作答的项目类型。
 *
 * ST-REL-12 真实浏览器补测发现：这里原先只有 flashcard / wrongAnswer，
 * 于是 `?type=weakKnowledge` / `?type=staleKnowledge` 进来的知识点队列会在
 * createSession() 里被整体过滤掉 —— 队列非空但会话为空，Review 直接渲染
 * 「本轮复习完成」空态，知识点自评三按钮在真实浏览器里**永远到不了**。
 * jsdom 用例把 reviewSession 整模块 mock 掉了，因此这个缺陷在单测里不可见。
 */
const SUPPORTED_SESSION_TYPES = new Set(['flashcard', 'wrongAnswer', 'weakKnowledge', 'staleKnowledge'])

/**
 * 从原始队列创建固定快照（已按会话上限裁剪，仅保留可复习类型）。
 * @param {Array} rawItems - buildReviewQueue 返回的原始项
 * @returns {ReviewSession}
 */
function createSession(rawItems) {
  // 先按类型过滤，再按上限裁剪：反过来的话，10 项配额会被不支持的项占掉，
  // 过滤后可能剩 0 项，用户明明有待复习内容却看到「今天的复习已经完成」
  const items = limitReviewItems(
    (rawItems || []).filter(item => SUPPORTED_SESSION_TYPES.has(item.sourceType))
  )
    .map((item, idx) => ({
    id: buildItemId(item, idx),
    sourceType: item.sourceType,
    sourceId: item.sourceId,
    title: item.title || item.questionText || item.front || '',
    priority: item.priority || 3,
    reason: item.reason || '',
    estimatedMinutes: item.estimatedMinutes || 0,
  }))
  return {
    sessionId: buildSessionId(),
    items,
    currentItemId: items[0]?.id || null,
    completedIds: [],
    skippedIds: [],
    startedAt: new Date().toISOString(),
    completed: false,
  }
}

/**
 * 从 sessionStorage 恢复 session。
 * 过期时返回 null；旧会话中不支持的项目类型会被过滤。
 * 可选参数 validSourceIds 用于排除已删除/已掌握的 source。
 * @param {Set<string>} [validSourceIds] - 格式 "sourceType:sourceId" 的有效源集合
 * @returns {ReviewSession|null}
 */
function restoreSession(validSourceIds) {
  const s = loadSession()
  if (!s) return null
  // 兼容旧会话：过滤不支持的项目类型，保持 items/completedIds/skippedIds 一致
  if (!Array.isArray(s.items)) return null
  let items = s.items.filter(i => SUPPORTED_SESSION_TYPES.has(i.sourceType))
  // 过滤已删除/已掌握的 source
  const supportedCount = items.length
  if (validSourceIds && validSourceIds instanceof Set) {
    items = items.filter(i => validSourceIds.has(`${i.sourceType}:${i.sourceId}`))
    // 原本有可恢复项、过滤后一个不剩：这份快照不可恢复。
    // 返回 null 让调用方走“新会话”分支，而不是拿一个 items 为空的会话去覆盖旧快照。
    if (supportedCount > 0 && items.length === 0) return null
  }
  const validIds = new Set(items.map(i => i.id))
  return {
    ...s,
    items,
    currentItemId: validIds.has(s.currentItemId) ? s.currentItemId : (items[0]?.id || null),
    completedIds: (s.completedIds || []).filter(id => validIds.has(id)),
    skippedIds: (s.skippedIds || []).filter(id => validIds.has(id)),
  }
}

/**
 * 标记指定 itemId 为已完成，推进到下一未完成项。
 * 去重：重复传入同 itemId 不改变数组。
 * @param {ReviewSession} session
 * @param {string} itemId - 要完成的项
 * @returns {ReviewSession} 新的 session 对象（不修改原对象）
 */
function completeItem(session, itemId) {
  if (!session) return session

  // 去重：已完成的 itemId 不再重复计数
  if (session.completedIds.includes(itemId)) {
    return { ...session, currentItemId: getNextUncompleted(session)?.id || session.currentItemId }
  }

  // itemId 必须属于该 session
  const belongs = session.items.some(i => i.id === itemId)
  if (!belongs) return session

  const newSession = {
    ...session,
    completedIds: [...session.completedIds, itemId],
  }

  const next = getNextUncompleted(newSession)
  if (!next) {
    return { ...newSession, currentItemId: null, completed: true }
  }
  return { ...newSession, currentItemId: next.id }
}

/**
 * 获取当前项。
 * @param {ReviewSession} session
 * @returns {SessionItem|null}
 */
function getCurrentItem(session) {
  if (!session) return null
  return session.items.find(i => i.id === session.currentItemId) || null
}

/**
 * 获取下一未完成项。
 * @param {ReviewSession} session
 * @returns {SessionItem|null}
 */
function getNextUncompleted(session) {
  if (!session) return null
  for (const item of session.items) {
    if (!session.completedIds.includes(item.id) && !session.skippedIds.includes(item.id)) {
      return item
    }
  }
  return null
}

/**
 * 检查 session 是否所有项都已完成。
 * @param {ReviewSession} session
 * @returns {boolean}
 */
function isSessionComplete(session) {
  if (!session) return false
  return session.completed || getNextUncompleted(session) === null
}

/**
 * 检查 session 是否已过期（超过 24 小时）。
 * @param {ReviewSession} session
 * @returns {boolean}
 */
function isSessionExpired(session) {
  if (!session || !session.startedAt) return true
  return Date.now() - new Date(session.startedAt).getTime() > SESSION_TTL
}

export {
  createSession,
  completeItem,
  getCurrentItem,
  getNextUncompleted,
  restoreSession,
  saveSession,
  clearSession,
  isSessionComplete,
  isSessionExpired,
  buildSessionId,
  limitReviewItems,
  SESSION_MAX_ITEMS,
  SESSION_MAX_MINUTES,
}
