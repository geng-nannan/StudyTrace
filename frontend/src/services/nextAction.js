/**
 * nextAction — 下一步行动决策器
 *
 * 基于用户当前数据，从 9 级优先级中选出最应该做的一件事。
 * 复用 buildReviewQueue 的排序结果，不重复实现复习算法。
 *
 * @module nextAction
 */
import { URGENT, HIGH, MEDIUM, LOW, NONE } from './reviewQueue.js'

// ─── Route Map ────────────────────────────────────────────────

const ROUTE_MAP = {
  wrongAnswer:      (id) => id ? `/wrong-answers/${id}` : '/wrong-answers',
  flashcard:        (id) => id ? `/review?type=flashcard&id=${id}` : '/review',
  exam:             ()   => '/planner?tab=exams',
  plannerTask:      ()   => '/planner',
  weakKnowledge:    (id) => id ? `/adaptive-path?node=${id}` : '/adaptive-path',
  firstCapture:     ()   => '/wrong-answers?capture=scan',
  collectKnowledge: ()   => '/notes?action=new',
}

// ─── Priority Helpers ─────────────────────────────────────────

function _isToday(dateStr) {
  if (!dateStr) return false
  const d = new Date(dateStr)
  const now = new Date()
  return d.toDateString() === now.toDateString()
}

function _isPast(dateStr) {
  if (!dateStr) return false
  return new Date(dateStr) < new Date()
}

function _daysUntil(dateStr) {
  if (!dateStr) return Infinity
  const diff = new Date(dateStr) - new Date()
  return Math.ceil(diff / 86400000)
}

// ─── Next Action Resolver ─────────────────────────────────────

/**
 * 根据当前数据解析用户下一步最应该做的事。
 *
 * @param {Object} options
 * @param {Array}  options.notes - 所有笔记
 * @param {Array}  options.wrongAnswers - 所有错题
 * @param {Array}  options.flashcards - 所有闪卡
 * @param {Array}  options.graphNodes - 知识图谱节点
 * @param {Array}  options.studyTasks - 学习计划任务
 * @param {Array}  options.exams - 考试列表
 * @param {Array}  [options.reviewQueue] - 可选的预计算队列，不传则内部构建
 * @returns {{ type: string, title: string, description: string,
 *            reason: string, buttonLabel: string, route: string, priority: number }}
 */
export function resolveNextAction({
  notes = [],
  wrongAnswers = [],
  flashcards = [],
  graphNodes = [],
  studyTasks = [],
  exams = [],
  reviewQueue: precomputedQueue,
} = {}) {
  const hasAnyContent =
    notes.length > 0 ||
    wrongAnswers.length > 0 ||
    flashcards.length > 0 ||
    graphNodes.length > 0

  // ── 8. 没有学习内容 ──
  if (!hasAnyContent) {
    return { ..._buildAction('firstCapture', 8), remainingItems: [], remainingCount: 0 }
  }

  // ── Collect candidates ──
  const queue = precomputedQueue || []
  const candidates = []

  // 1-4. Queue-based items
  const overdueWrongs = queue.filter(i => i.sourceType === 'wrongAnswer' && i.priority === URGENT)
  if (overdueWrongs.length) _addCandidates(candidates, overdueWrongs, 'wrongAnswer', 1)

  const overdueFcs = queue.filter(i => i.sourceType === 'flashcard' && i.priority === URGENT)
  if (overdueFcs.length) _addCandidates(candidates, overdueFcs, 'flashcard', 2)

  const dueWrongs = queue.filter(i => i.sourceType === 'wrongAnswer' && i.priority >= MEDIUM && i.priority <= LOW)
  if (dueWrongs.length) _addCandidates(candidates, dueWrongs, 'wrongAnswer', 3)

  const dueFcs = queue.filter(i => i.sourceType === 'flashcard' && i.priority >= MEDIUM && i.priority <= LOW)
  if (dueFcs.length) _addCandidates(candidates, dueFcs, 'flashcard', 4)

  // 5. Exams
  const upcomingExams = (exams || []).filter(e => e.examDate && _daysUntil(e.examDate) >= 0 && _daysUntil(e.examDate) <= 7)
  if (upcomingExams.length) candidates.push({ type: 'exam', priority: 5, items: upcomingExams.sort((a, b) => new Date(a.examDate) - new Date(b.examDate)) })

  // 6. Today tasks
  const todayTasks = (studyTasks || []).filter(t => t.dueDate && _daysUntil(t.dueDate) >= 0 && _daysUntil(t.dueDate) <= 1)
  if (todayTasks.length) candidates.push({ type: 'plannerTask', priority: 6, items: todayTasks })

  // 7. Weak knowledge
  const weakItems = queue.filter(i => i.sourceType === 'weakKnowledge' || i.sourceType === 'staleKnowledge')
  if (weakItems.length) candidates.push({ type: 'weakKnowledge', priority: 7, items: weakItems })

  // Pick top candidate
  candidates.sort((a, b) => a.priority - b.priority)

  if (candidates.length > 0) {
    const top = candidates[0]
    const topItem = top.items[0]
    const primary = _buildAction(top.type, top.priority,
      top.type === 'exam' ? { source: topItem } :
      top.type === 'plannerTask' ? { source: topItem, sourceId: topItem.id } :
      topItem
    )

    // Collect remaining items (same priority group siblings + lower priority groups)
    const topKey = top.type === 'wrongAnswer' || top.type === 'flashcard'
      ? `${top.type}-${topItem.sourceId}`
      : `${top.type}-${topItem.id || ''}`
    const allRemaining = []
    // Same group items after the picked one
    top.items.slice(1).forEach(item => {
      allRemaining.push(_toQueueItem(item, top.type))
    })
    // Other groups
    candidates.slice(1).forEach(group => {
      group.items.forEach(item => {
        allRemaining.push(_toQueueItem(item, group.type))
      })
    })

    return {
      ...primary,
      remainingItems: allRemaining.slice(0, 5),
      remainingCount: allRemaining.length,
    }
  }

  // 9. Collect knowledge
  const action = _buildAction('collectKnowledge', 9)
  return { ...action, remainingItems: [], remainingCount: 0 }
}

// ─── Internal helpers ─────────────────────────────────────────

function _addCandidates(list, items, type, priority) {
  list.push({ type, priority, items })
}

function _toQueueItem(item, type) {
  if (item.sourceId && item.sourceType) {
    // Already a queue item
    return item
  }
  return {
    id: `${type}-${item.id || ''}`,
    sourceType: type,
    sourceId: item.id || null,
    title: item.title || item.questionText || item.label || '',
    reason: item.reason || '',
  }
}

// ─── Internal Helpers ─────────────────────────────────────────

function _pickEarliest(items) {
  return items.sort((a, b) => {
    const aDate = a.dueAt ? new Date(a.dueAt) : new Date(0)
    const bDate = b.dueAt ? new Date(b.dueAt) : new Date(0)
    return aDate - bDate
  })[0]
}

function _buildAction(type, priority, item = null) {
  const desc = ACTIONS[type]
  if (!desc) return null

  const sourceId = item?.sourceId || item?.source?.id || null
  const route = typeof desc.route === 'function'
    ? desc.route(sourceId)
    : desc.route

  return {
    type,
    title: desc.title,
    description: item
      ? (item.title || desc.description)
      : desc.description,
    reason: item?.reason || desc.reason,
    buttonLabel: desc.buttonLabel,
    route,
    priority,
    sourceId,
  }
}

const ACTIONS = {
  wrongAnswer: {
    title: '复习逾期错题',
    description: '有一道错题需要重新作答和订正',
    reason: '逾期错题优先级最高，及时纠正才能避免重复犯错',
    buttonLabel: '开始订正',
    route: (id) => ROUTE_MAP.wrongAnswer(id),
  },
  flashcard: {
    title: '复习到期闪卡',
    description: '有闪卡到了复习时间',
    reason: '按时复习能有效巩固记忆，防止遗忘',
    buttonLabel: '开始复习',
    route: (id) => ROUTE_MAP.flashcard(id),
  },
  exam: {
    title: '准备即将到来的考试',
    description: '距离考试不到 7 天',
    reason: '考试临近，建议优先安排复习计划',
    buttonLabel: '查看考试',
    route: ROUTE_MAP.exam(),
  },
  plannerTask: {
    title: '完成今日计划任务',
    description: '有今日的学习计划尚未完成',
    reason: '完成每日计划是保持学习节奏的关键',
    buttonLabel: '查看任务',
    route: ROUTE_MAP.plannerTask(),
  },
  weakKnowledge: {
    title: '巩固薄弱知识点',
    description: '有知识点掌握度偏低或长期未复习',
    reason: '薄弱知识点是提分的最大空间',
    buttonLabel: '查看知识点',
    route: (id) => ROUTE_MAP.weakKnowledge(id),
  },
  firstCapture: {
    title: '开始你的学习之旅',
    description: '还没有任何学习数据，先从录入一道错题开始吧',
    reason: '记录错题是高效学习的起点',
    buttonLabel: '录入错题',
    route: ROUTE_MAP.firstCapture(),
  },
  collectKnowledge: {
    title: '整理新知识',
    description: '当前没有待办事项，可以整理笔记或创建闪卡',
    reason: '空闲时整理知识能让学习体系更完整',
    buttonLabel: '新建笔记',
    route: ROUTE_MAP.collectKnowledge(),
  },
}
