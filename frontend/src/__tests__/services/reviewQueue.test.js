import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  buildReviewQueue,
  explainPriority,
  URGENT,
  HIGH,
  MEDIUM,
  LOW,
  NONE,
} from '../../services/reviewQueue'

const FAKE_NOW = '2026-07-27T10:00:00.000Z'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FAKE_NOW))
})

afterEach(() => {
  vi.useRealTimers()
})

// ─── Helpers ──────────────────────────────────────────────────

function makeFlashcard(overrides = {}) {
  return {
    id: 1,
    nextReviewDate: '2026-07-25T10:00:00.000Z',
    front: 'What is 2+2?',
    knowledgePointIds: [1],
    ...overrides,
  }
}

function makeWrongAnswer(overrides = {}) {
  return {
    id: 1,
    reviewed: true,
    consecutiveCorrect: 0,
    questionText: 'What is the capital of France?',
    knowledgePointIds: [10],
    ...overrides,
  }
}

function makeBktParam(pL) {
  return { pL }
}

function makeGraphNode(overrides = {}) {
  return { id: 100, label: 'Algebra', ...overrides }
}

function makePlannerTask(overrides = {}) {
  return {
    id: 1,
    title: 'Review chapter 3',
    date: '2026-07-27',
    status: 'pending',
    priority: 'medium',
    estimatedMinutes: 25,
    ...overrides,
  }
}

function makeExam(overrides = {}) {
  return {
    id: 1,
    name: 'Midterm',
    examDate: '2026-07-30T00:00:00.000Z',
    ...overrides,
  }
}

// ─── Tests ────────────────────────────────────────────────────

describe('buildReviewQueue', () => {
  it('empty inputs return empty array', () => {
    expect(buildReviewQueue()).toEqual([])
    expect(buildReviewQueue({})).toEqual([])
    expect(
      buildReviewQueue({
        flashcards: [],
        wrongAnswers: [],
        bktParams: {},
        graphNodes: [],
        plannerTasks: [],
        exams: [],
      })
    ).toEqual([])
  })

  it('overdue flashcard gets priority 1', () => {
    const result = buildReviewQueue({ flashcards: [makeFlashcard()] })

    expect(result).toHaveLength(1)
    expect(result[0].priority).toBe(URGENT)
    expect(result[0].sourceType).toBe('flashcard')
    expect(result[0].sourceId).toBe(1)
    expect(result[0].priorityLabel).toContain('逾期')
    expect(result[0].actionRoute).toBe('/review/flashcard')
    expect(result[0].status).toBe('pending')
  })

  it('wrong answer with recent struggles gets priority 1', () => {
    const result = buildReviewQueue({ wrongAnswers: [makeWrongAnswer()] })

    expect(result).toHaveLength(1)
    expect(result[0].priority).toBe(URGENT)
    expect(result[0].sourceType).toBe('wrongAnswer')
    expect(result[0].sourceId).toBe(1)
    expect(result[0].priorityLabel).toContain('近期错误率高')
  })

  it('wrong answer without recent struggles gets priority 3', () => {
    const wa = makeWrongAnswer({ consecutiveCorrect: 5, nextReviewDate: null })
    const result = buildReviewQueue({ wrongAnswers: [wa] })

    expect(result).toHaveLength(1)
    expect(result[0].priority).toBe(MEDIUM)
  })

  it('weak knowledge points included when pL < 0.6', () => {
    const bktParams = {
      n1: makeBktParam(0.4),
      n2: makeBktParam(0.2),
      n3: makeBktParam(0.8),
    }
    const graphNodes = [
      makeGraphNode({ id: 'n1', label: 'Algebra' }),
      makeGraphNode({ id: 'n2', label: 'Calculus' }),
      makeGraphNode({ id: 'n3', label: 'Geometry' }),
    ]
    const result = buildReviewQueue({ bktParams, graphNodes })

    // n1 and n2 have pL < 0.6; n3 is excluded
    expect(result).toHaveLength(2)

    const n1 = result.find(r => r.sourceId === 'n1')
    const n2 = result.find(r => r.sourceId === 'n2')

    expect(n1).toBeDefined()
    expect(n1.priority).toBe(MEDIUM) // pL 0.4 >= 0.3
    expect(n1.priorityLabel).toBe('掌握度 40%')
    expect(n1.sourceType).toBe('weakKnowledge')
    expect(n1.knowledgePointIds).toEqual(['n1'])

    expect(n2).toBeDefined()
    expect(n2.priority).toBe(HIGH) // pL 0.2 < 0.3
    expect(n2.priorityLabel).toBe('掌握度 20%')
  })

  it('upcoming exams within 7 days get priority 2', () => {
    const result = buildReviewQueue({ exams: [makeExam()] })

    expect(result).toHaveLength(1)
    expect(result[0].priority).toBe(HIGH)
    expect(result[0].sourceType).toBe('exam')
    expect(result[0].title).toContain('Midterm')
    expect(result[0].priorityLabel).toContain('天')
  })

  it('exams outside 7-day window are excluded', () => {
    const farExam = makeExam({ examDate: '2026-09-01T00:00:00.000Z' })
    const pastExam = makeExam({ examDate: '2026-07-20T00:00:00.000Z' })
    const result = buildReviewQueue({ exams: [farExam, pastExam] })
    expect(result).toHaveLength(0)
  })

  it('deduplicates same sourceType+sourceId', () => {
    const dupedCards = [
      makeFlashcard({ id: 1 }),
      makeFlashcard({ id: 1 }), // exact duplicate
    ]
    const result = buildReviewQueue({ flashcards: dupedCards })

    expect(result).toHaveLength(1)
  })

  it('deduplicates across source types independently', () => {
    const card = makeFlashcard({ id: 1 })
    const wa = makeWrongAnswer({ id: 1 })
    // flashcard id 1 and wrongAnswer id 1 share sourceId but differ by sourceType
    const result = buildReviewQueue({ flashcards: [card], wrongAnswers: [wa] })

    expect(result).toHaveLength(2)
  })

  it('sorts by priority ascending then dueAt ascending', () => {
    // Items with different priorities and due dates
    const cards = [
      // Overdue flashcard → URGENT (1), due earlier
      makeFlashcard({
        id: 1,
        nextReviewDate: '2026-07-25T10:00:00.000Z',
        front: 'Oldest overdue',
      }),
      // Overdue flashcard → URGENT (1), due later
      makeFlashcard({
        id: 2,
        nextReviewDate: '2026-07-26T10:00:00.000Z',
        front: 'Newer overdue',
      }),
    ]

    // Exam → HIGH (2)
    const exams = [makeExam({ id: 10, examDate: '2026-07-30T00:00:00.000Z' })]

    // Planner task with high priority → HIGH (2)
    const tasks = [
      makePlannerTask({
        id: 20,
        priority: 'high',
        date: '2026-07-27',
      }),
    ]

    const result = buildReviewQueue({
      flashcards: cards,
      exams,
      plannerTasks: tasks,
    })

    // All URGENT items come first, sorted by dueAt
    expect(result[0].priority).toBe(URGENT)
    expect(result[0].sourceId).toBe(1)
    expect(result[1].priority).toBe(URGENT)
    expect(result[1].sourceId).toBe(2)

    // Then HIGH items, sorted by dueAt
    // plannerTask has dueAt '2026-07-27', exam has '2026-07-30'
    expect(result[2].priority).toBe(HIGH)
    expect(result[3].priority).toBe(HIGH)
  })

  it('handles missing optional data gracefully', () => {
    const result = buildReviewQueue({
      flashcards: [makeFlashcard({ front: undefined })],
      wrongAnswers: [makeWrongAnswer({ questionText: undefined, knowledgePointIds: undefined })],
      bktParams: undefined,
      graphNodes: undefined,
      plannerTasks: [makePlannerTask({ title: undefined, tags: undefined })],
      exams: [makeExam({ name: undefined, subject: undefined })],
    })

    // Should not throw, and all items should have fallback values.
    // bktParams and graphNodes are both undefined → no weakKnowledge or staleKnowledge items.
    expect(result).toHaveLength(4)

    const fc = result.find(r => r.sourceType === 'flashcard')
    expect(fc.title).toBe('闪卡复习')

    const wa = result.find(r => r.sourceType === 'wrongAnswer')
    expect(wa.title).toBe('错题复习')
    expect(wa.knowledgePointIds).toEqual([])

    const pt = result.find(r => r.sourceType === 'plannerTask')
    expect(pt.title).toBe('学习任务')
    expect(pt.knowledgePointIds).toEqual([])

    const exam = result.find(r => r.sourceType === 'exam')
    expect(exam.title).toContain('未命名')
  })

  it('handles completely null/undefined inputs without crashing', () => {
    // Passing explicit nulls for each field — internal builders use `|| []`
    // so they survive null values inside the input object.
    expect(() =>
      buildReviewQueue({
        flashcards: null,
        wrongAnswers: null,
        bktParams: null,
        graphNodes: null,
        plannerTasks: null,
        exams: null,
      })
    ).not.toThrow()

    // Omitting every argument (undefined) — the function's default param `= {}`
    // handles this through the destructuring defaults.
    expect(buildReviewQueue()).toEqual([])
    expect(buildReviewQueue(undefined)).toEqual([])
  })

  it('adds stale knowledge items for nodes without BKT params', () => {
    const bktParams = { tracked1: makeBktParam(0.5) }
    const graphNodes = [
      makeGraphNode({ id: 'tracked1', label: 'Tracked Node' }),
      makeGraphNode({ id: 'untracked1', label: 'Unknown Topic' }),
      makeGraphNode({ id: 'untracked2', label: 'Another Topic' }),
    ]
    const result = buildReviewQueue({ bktParams, graphNodes })

    const staleItems = result.filter(r => r.sourceType === 'staleKnowledge')
    expect(staleItems).toHaveLength(2)

    staleItems.forEach(item => {
      expect(item.priority).toBe(NONE)
      expect(item.priorityLabel).toBe('未开始学习')
      expect(item.status).toBe('pending')
      expect(item.actionRoute).toBe('/knowledge-graph')
      expect(item.estimatedMinutes).toBe(20)
    })

    expect(staleItems.map(i => i.sourceId)).toEqual(
      expect.arrayContaining(['untracked1', 'untracked2'])
    )
    // tracked1 should NOT appear as stale
    expect(staleItems.find(i => i.sourceId === 'tracked1')).toBeUndefined()
  })
})

describe('explainPriority', () => {
  it('returns Chinese strings for flashcard URGENT', () => {
    const item = {
      sourceType: 'flashcard',
      priority: URGENT,
      priorityLabel: '已逾期 3 天',
      reason: '距上次复习已 3 天，间隔过长',
    }
    const text = explainPriority(item)
    expect(text).toContain('逾期')
    expect(text).toContain('间隔过长')
    expect(text).toContain('立即复习')
  })

  it('returns Chinese strings for wrongAnswer URGENT', () => {
    const item = {
      sourceType: 'wrongAnswer',
      priority: URGENT,
      priorityLabel: '近期错误率高',
      reason: '连续答错次数较多',
    }
    const text = explainPriority(item)
    expect(text).toContain('优先回顾')
    expect(text).toContain('反复出现')
  })

  it('returns Chinese strings for exam HIGH', () => {
    const item = {
      sourceType: 'exam',
      priority: HIGH,
      priorityLabel: '还有 3 天',
      reason: '考试临近，紧急备考',
    }
    const text = explainPriority(item)
    expect(text).toContain('还有 3 天')
    expect(text).toContain('考试')
    expect(text).toContain('加大复习投入')
  })

  it('returns Chinese strings for weakKnowledge HIGH', () => {
    const item = {
      sourceType: 'weakKnowledge',
      priority: HIGH,
      priorityLabel: '掌握度 20%',
      reason: '掌握度低于 30%，急需加强',
    }
    const text = explainPriority(item)
    expect(text).toContain('掌握度')
    expect(text).toContain('偏低')
    expect(text).toContain('集中学习')
  })

  it('returns Chinese strings for plannerTask HIGH', () => {
    const item = {
      sourceType: 'plannerTask',
      priority: HIGH,
      priorityLabel: '高优先级',
      reason: '今日高优先级任务',
    }
    const text = explainPriority(item)
    expect(text).toContain('高优先级')
    expect(text).toContain('计划事项')
  })

  it('returns Chinese strings for MEDIUM', () => {
    const item = {
      sourceType: 'flashcard',
      priority: MEDIUM,
      priorityLabel: '今日到期',
      reason: '当日待复习闪卡',
    }
    const text = explainPriority(item)
    expect(text).toContain('今日待处理')
    expect(text).toContain('闪卡')
  })

  it('returns Chinese strings for LOW', () => {
    const item = {
      sourceType: 'plannerTask',
      priority: LOW,
      priorityLabel: '可暂缓',
      reason: '优先级较低',
    }
    const text = explainPriority(item)
    expect(text).toContain('可暂缓')
  })

  it('returns Chinese strings for NONE (staleKnowledge)', () => {
    const item = {
      sourceType: 'staleKnowledge',
      priority: NONE,
      priorityLabel: '未开始学习',
      reason: '该知识点尚未开始学习，建议规划首次学习',
    }
    const text = explainPriority(item)
    expect(text).toContain('暂无紧迫性')
    expect(text).toContain('首次学习')
  })

  it('returns empty string for null/undefined input', () => {
    expect(explainPriority(null)).toBe('')
    expect(explainPriority(undefined)).toBe('')
  })
})
