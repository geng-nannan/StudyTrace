/**
 * reviewQueue — 复习队列聚合与优先级排序
 *
 * Pure function module. No store or side-effect dependencies.
 * Aggregates and prioritises review items from: flashcards, wrong answers,
 * BKT low-mastery knowledge points, planner tasks, upcoming exams, and
 * stale (un-tracked) knowledge graph nodes.
 *
 * @module reviewQueue
 */

// ─── Priority Constants ─────────────────────────────────────

/** 1 — 紧急：已逾期 or 近期错误率高 */
export const URGENT = 1
/** 2 — 高：考试 7 天内 or BKT 掌握度 < 30% */
export const HIGH = 2
/** 3 — 中：今日到期 */
export const MEDIUM = 3
/** 4 — 低：到期较晚或无紧迫性 */
export const LOW = 4
/** 5 — 无：尚未开始学习 */
export const NONE = 5

// ─── Source-type → Route Mapping ────────────────────────────

const ROUTE_MAP = {
  flashcard:      '/review/flashcard',
  wrongAnswer:    '/review/wrong-answer',
  weakKnowledge:  '/knowledge-graph',
  plannerTask:    '/planner',
  exam:           '/exam-paper',
  staleKnowledge: '/knowledge-graph',
}

// ─── Date Helpers ───────────────────────────────────────────

function _dayStart() {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

function _dayEnd() {
  const d = new Date()
  d.setHours(23, 59, 59, 999)
  return d
}

function _isPast(dateStr) {
  if (!dateStr) return false
  return new Date(dateStr) < _dayStart()
}

function _isToday(dateStr) {
  if (!dateStr) return false
  const d = new Date(dateStr)
  return d >= _dayStart() && d <= _dayEnd()
}

function _overdueDays(dateStr) {
  if (!dateStr) return 0
  const diff = _dayStart() - new Date(dateStr)
  return diff > 0 ? Math.ceil(diff / 86400000) : 0
}

function _truncate(str, maxLen = 60) {
  if (!str) return ''
  return str.length > maxLen ? str.slice(0, maxLen) + '…' : str
}

// ─── Internal Item Builders ─────────────────────────────────

/**
 * Due flashcards — nextReviewDate <= now
 */
function _buildFlashcardItems(flashcards) {
  const now = new Date()
  return (flashcards || [])
    .filter(c => c.nextReviewDate && new Date(c.nextReviewDate) <= now)
    .map(c => {
      const overdue = _isPast(c.nextReviewDate)
      const dueDays = _overdueDays(c.nextReviewDate)
      return {
        id: `flashcard-${c.id}`,
        sourceType: 'flashcard',
        sourceId: c.id,
        knowledgePointIds: c.knowledgePointIds || [],
        title: _truncate(c.front) || '闪卡复习',
        priority: overdue ? URGENT : MEDIUM,
        priorityLabel: overdue ? `已逾期 ${dueDays} 天` : '今日到期',
        dueAt: c.nextReviewDate,
        estimatedMinutes: 3,
        reason: overdue
          ? `距上次复习已 ${dueDays} 天，间隔过长`
          : '当日待复习闪卡',
        status: 'pending',
        actionRoute: ROUTE_MAP.flashcard,
      }
    })
}

/**
 * Wrong answers that have been reviewed and are due for re-review.
 * Recent-mistakes detection uses consecutiveCorrect as a proxy
 * (0 = last review was wrong, 1 = only last one was right).
 */
function _buildWrongAnswerItems(wrongAnswers) {
  const now = new Date()
  return (wrongAnswers || [])
    .filter(w => {
      if (w.graduated) return false
      if (!w.reviewed) return false
      if (w.nextReviewDate) return new Date(w.nextReviewDate) <= now
      return true // reviewed but no schedule yet = first re-review
    })
    .map(w => {
      const overdue = w.nextReviewDate ? _isPast(w.nextReviewDate) : false
      const recentMistakes =
        w.consecutiveCorrect !== undefined && w.consecutiveCorrect < 2
      const dueToday = w.nextReviewDate && _isToday(w.nextReviewDate)
      let priority
      if (overdue) {
        priority = URGENT
      } else if (recentMistakes) {
        priority = URGENT
      } else if (dueToday) {
        priority = MEDIUM
      } else {
        priority = MEDIUM
      }
      const dueDays = w.nextReviewDate ? _overdueDays(w.nextReviewDate) : 0
      return {
        id: `wrongAnswer-${w.id}`,
        sourceType: 'wrongAnswer',
        sourceId: w.id,
        knowledgePointIds: w.knowledgePointIds || [],
        title: _truncate(w.questionText) || '错题复习',
        priority,
        priorityLabel: overdue
          ? `已逾期 ${dueDays} 天`
          : recentMistakes
          ? '近期错误率高'
          : '待复习错题',
        dueAt: w.nextReviewDate,
        estimatedMinutes: 5,
        reason: overdue
          ? `错题已逾期 ${dueDays} 天`
          : recentMistakes
          ? '连续答错次数较多'
          : '待巩固错题',
        status: 'pending',
        actionRoute: ROUTE_MAP.wrongAnswer,
      }
    })
}

/**
 * BKT low-mastery knowledge points — pL < 0.6 threshold.
 * pL < 0.30 → HIGH, otherwise MEDIUM.
 */
function _buildWeakKnowledgeItems(bktParams, graphNodes) {
  const items = []
  const nodes = graphNodes || []
  const params = bktParams || {}

  for (const [nodeId, param] of Object.entries(params)) {
    const pL = param.pL ?? 0.5
    if (pL >= 0.6) continue

    const node = nodes.find(
      n => String(n.id) === String(nodeId) || n.id === nodeId
    )
    const priority = pL < 0.3 ? HIGH : MEDIUM

    items.push({
      id: `weakKnowledge-${nodeId}`,
      sourceType: 'weakKnowledge',
      sourceId: String(nodeId),
      knowledgePointIds: [String(nodeId)],
      title: node ? node.label : `知识点 ${nodeId}`,
      priority,
      priorityLabel: `掌握度 ${Math.round(pL * 100)}%`,
      dueAt: null,
      estimatedMinutes: 15,
      reason:
        pL < 0.3
          ? '掌握度低于 30%，急需加强'
          : `掌握度 ${Math.round(pL * 100)}%，有待提升`,
      status: 'pending',
      actionRoute: ROUTE_MAP.weakKnowledge,
    })
  }

  return items
}

/**
 * Today's planner tasks (pending or in-progress).
 */
function _buildPlannerTaskItems(plannerTasks) {
  const today = new Date().toISOString().split('T')[0]
  const priorityMap = { high: HIGH, medium: MEDIUM, low: LOW }

  return (plannerTasks || [])
    .filter(t => t.date === today && t.status !== 'completed' && t.status !== 'skipped')
    .map(t => {
      const priority = priorityMap[t.priority] || MEDIUM
      return {
        id: `plannerTask-${t.id}`,
        sourceType: 'plannerTask',
        sourceId: t.id,
        knowledgePointIds: t.tags || [],
        title: t.title || '学习任务',
        priority,
        priorityLabel:
          priority === HIGH
            ? '高优先级'
            : priority === MEDIUM
            ? '今日任务'
            : '低优先级',
        dueAt: t.date,
        estimatedMinutes: t.estimatedMinutes || 30,
        reason:
          priority === HIGH ? '今日高优先级任务' : '今日计划任务',
        status: 'pending',
        actionRoute: ROUTE_MAP.plannerTask,
      }
    })
}

/**
 * Exams within the next 7 days.
 */
function _buildExamItems(exams) {
  const now = new Date()
  const sevenDaysLater = new Date(now)
  sevenDaysLater.setDate(sevenDaysLater.getDate() + 7)

  return (exams || [])
    .filter(e => {
      if (!e.examDate) return false
      const d = new Date(e.examDate)
      return d >= now && d <= sevenDaysLater
    })
    .map(e => {
      const daysLeft = Math.round(
        (new Date(e.examDate) - now) / 86400000
      )
      return {
        id: `exam-${e.id}`,
        sourceType: 'exam',
        sourceId: e.id,
        knowledgePointIds: [],
        title: `考试：${e.name || e.subject || '未命名'}`,
        priority: HIGH,
        priorityLabel: `还有 ${daysLeft} 天`,
        dueAt: e.examDate,
        estimatedMinutes: 45,
        reason:
          daysLeft <= 3
            ? '考试临近，紧急备考'
            : `距离考试还有 ${daysLeft} 天`,
        status: 'pending',
        actionRoute: ROUTE_MAP.exam,
      }
    })
}

/**
 * Knowledge graph nodes with no BKT tracking at all.
 * Priority 5 (none) — purely informational.
 */
function _buildStaleKnowledgeItems(bktParams, graphNodes) {
  const trackedIds = new Set(
    Object.keys(bktParams || {}).map(k => String(k))
  )
  return (graphNodes || [])
    .filter(n => !trackedIds.has(String(n.id)))
    .map(n => ({
      id: `staleKnowledge-${n.id}`,
      sourceType: 'staleKnowledge',
      sourceId: String(n.id),
      knowledgePointIds: [String(n.id)],
      title: n.label || `知识点 ${n.id}`,
      priority: NONE,
      priorityLabel: '未开始学习',
      dueAt: null,
      estimatedMinutes: 20,
      reason: '该知识点尚未开始学习，建议规划首次学习',
      status: 'pending',
      actionRoute: ROUTE_MAP.staleKnowledge,
    }))
}

// ─── Exported Functions ─────────────────────────────────────

/**
 * Aggregate and prioritise review items from all learning sources.
 *
 * @param {Object}  inputs
 * @param {Array}   inputs.flashcards    - Flashcard array (flashcardSlice.flashcards)
 * @param {Array}   inputs.wrongAnswers  - Wrong answer array (wrongAnswerSlice.wrongAnswers)
 * @param {Object}  inputs.bktParams     - BKT params map { [nodeId]: { pL, … } }
 * @param {Array}   inputs.graphNodes    - Knowledge graph node array (knowledgeSlice.graphNodes)
 * @param {Array}   inputs.plannerTasks  - Study task array (plannerSlice.studyTasks)
 * @param {Array}   inputs.exams         - Exam array with { id, examDate, name?, subject? }
 * @returns {Array} Queue items sorted by priority (1 first) then dueAt.
 */
export function buildReviewQueue({
  flashcards = [],
  wrongAnswers = [],
  bktParams = {},
  graphNodes = [],
  plannerTasks = [],
  exams = [],
} = {}) {
  const allItems = [
    ..._buildFlashcardItems(flashcards),
    ..._buildWrongAnswerItems(wrongAnswers),
    ..._buildWeakKnowledgeItems(bktParams, graphNodes),
    ..._buildPlannerTaskItems(plannerTasks),
    ..._buildExamItems(exams),
    ..._buildStaleKnowledgeItems(bktParams, graphNodes),
  ]

  // Deduplicate: same sourceType + sourceId appears only once
  const seen = new Set()
  const deduped = []
  for (const item of allItems) {
    const key = `${item.sourceType}-${item.sourceId}`
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(item)
  }

  // Sort by priority ascending (1 = urgent first), then by dueAt ascending
  deduped.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority
    if (a.dueAt && b.dueAt) return new Date(a.dueAt) - new Date(b.dueAt)
    if (a.dueAt) return -1
    if (b.dueAt) return 1
    return 0
  })

  return deduped
}

/**
 * Sync a single queue item's status and priority against current store state.
 * Mutates the item in place.  If the source no longer exists or has been
 * completed / graduated, status is set to 'completed'.
 *
 * @param {Object}   item         - A queue item returned by buildReviewQueue
 * @param {Function|Object} storeGetters - Store state accessor,
 *   e.g. () => useStudyStore.getState(), or a plain state object.
 * @returns {void}
 */
export function syncQueueItemStatus(item, storeGetters) {
  if (!item || !storeGetters) return

  const state = typeof storeGetters === 'function' ? storeGetters() : storeGetters

  switch (item.sourceType) {
    case 'flashcard': {
      const card = (state.flashcards || []).find(c => c.id === item.sourceId)
      if (!card) {
        item.status = 'skipped'
        break
      }
      item.dueAt = card.nextReviewDate
      const overdue = card.nextReviewDate ? _isPast(card.nextReviewDate) : false
      if (card.nextReviewDate && new Date(card.nextReviewDate) > new Date()) {
        // Already reviewed — nextReviewDate pushed to the future
        item.status = 'completed'
        item.priority = MEDIUM
        item.priorityLabel = '待复习'
      } else {
        item.status = 'pending'
        item.priority = overdue ? URGENT : MEDIUM
        item.priorityLabel = overdue
          ? `已逾期 ${_overdueDays(card.nextReviewDate)} 天`
          : '今日到期'
      }
      break
    }

    case 'wrongAnswer': {
      const wa = (state.wrongAnswers || []).find(w => w.id === item.sourceId)
      if (!wa || wa.graduated) {
        item.status = 'completed'
        break
      }
      item.dueAt = wa.nextReviewDate
      const overdue = wa.nextReviewDate ? _isPast(wa.nextReviewDate) : false
      const recentMistakes =
        wa.consecutiveCorrect !== undefined && wa.consecutiveCorrect < 2
      if (overdue) {
        item.priority = URGENT
        item.priorityLabel = `已逾期 ${_overdueDays(wa.nextReviewDate)} 天`
      } else if (recentMistakes) {
        item.priority = URGENT
        item.priorityLabel = '近期错误率高'
      } else {
        item.priority = MEDIUM
        item.priorityLabel = '待复习'
      }
      break
    }

    case 'plannerTask': {
      const task = (state.studyTasks || []).find(t => t.id === item.sourceId)
      if (!task || task.status === 'completed' || task.status === 'skipped') {
        item.status = 'completed'
        break
      }
      const pMap = { high: HIGH, medium: MEDIUM, low: LOW }
      item.priority = pMap[task.priority] || MEDIUM
      item.priorityLabel =
        item.priority === HIGH
          ? '高优先级'
          : item.priority === MEDIUM
          ? '今日任务'
          : '低优先级'
      break
    }

    case 'exam': {
      const exam = (state.exams || []).find(e => e.id === item.sourceId)
      if (!exam) {
        item.status = 'skipped'
        break
      }
      const now = new Date()
      const examDate = new Date(exam.examDate)
      if (examDate < now) {
        item.status = 'completed'
        break
      }
      item.dueAt = exam.examDate
      const daysLeft = Math.round((examDate - now) / 86400000)
      item.priorityLabel = `还有 ${daysLeft} 天`
      break
    }

    case 'weakKnowledge':
    case 'staleKnowledge': {
      const params = (state.bktParams || {})[item.sourceId]
      if (params && (params.pL ?? 0.5) >= 0.6) {
        item.status = 'completed'
      }
      // For stale knowledge: if a BKT param now exists it's been activated
      if (item.sourceType === 'staleKnowledge' && params) {
        item.status = 'completed'
      }
      break
    }
  }
}

/**
 * Return a human-readable explanation of why an item has its current priority.
 *
 * @param {Object} item - A queue item returned by buildReviewQueue
 * @returns {string} Natural-language explanation
 */
export function explainPriority(item) {
  if (!item) return ''

  const { sourceType, priority, priorityLabel, reason } = item

  switch (priority) {
    case URGENT:
      if (sourceType === 'flashcard')
        return `${priorityLabel}：此闪卡已超过复习日期，间隔过长容易遗忘，建议立即复习`
      if (sourceType === 'wrongAnswer')
        return `${priorityLabel}：此错题需要优先回顾，避免同类错误反复出现`
      return `${priorityLabel}：非常紧急，建议优先处理`

    case HIGH:
      if (sourceType === 'exam')
        return `${priorityLabel}：距离考试时间有限，建议加大复习投入`
      if (sourceType === 'weakKnowledge')
        return `${priorityLabel}：当前掌握度偏低，建议投入时间集中学习`
      if (sourceType === 'plannerTask')
        return `${priorityLabel}：今日高优先级计划事项`
      return `${priorityLabel}：优先级较高，建议尽快处理`

    case MEDIUM:
      return `今日待处理 · ${reason || ''}`

    case LOW:
      return `可暂缓 · ${reason || '优先级较低'}`

    case NONE:
      return `暂无紧迫性 · ${reason || '建议安排首次学习'}`

    default:
      return reason || ''
  }
}

export default { buildReviewQueue, syncQueueItemStatus, explainPriority }
