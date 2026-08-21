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
    correctAnswer: 'Paris',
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

  it('weak knowledge points NOT included in review queue', () => {
    const bktParams = {
      n1: makeBktParam(0.4),
      n2: makeBktParam(0.2),
    }
    const graphNodes = [
      makeGraphNode({ id: 'n1', label: 'Algebra' }),
      makeGraphNode({ id: 'n2', label: 'Calculus' }),
    ]
    const result = buildReviewQueue({ bktParams, graphNodes })
    expect(result.filter(r => r.sourceType === 'weakKnowledge')).toHaveLength(0)
  })

  it('exams NOT included in review queue', () => {
    const result = buildReviewQueue({ exams: [makeExam()] })
    expect(result.filter(r => r.sourceType === 'exam')).toHaveLength(0)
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
    const cards = [
      makeFlashcard({ id: 1, nextReviewDate: '2026-07-25T10:00:00.000Z', front: 'Oldest overdue' }),
      makeFlashcard({ id: 2, nextReviewDate: '2026-07-26T10:00:00.000Z', front: 'Newer overdue' }),
    ]
    // Wrong answer with no next review date (MEDIUM)
    const wa = makeWrongAnswer({ id: 10, consecutiveCorrect: 5, nextReviewDate: null })

    const result = buildReviewQueue({ flashcards: cards, wrongAnswers: [wa] })

    // URGENT items first (overdue flashcards), sorted by dueAt
    expect(result[0].priority).toBe(URGENT)
    expect(result[0].sourceId).toBe(1)
    expect(result[1].priority).toBe(URGENT)
    expect(result[1].sourceId).toBe(2)
    // Then MEDIUM item (wrong answer without urgency)
    expect(result[2].priority).toBe(MEDIUM)
  })

  it('handles missing optional data gracefully', () => {
    const result = buildReviewQueue({
      flashcards: [makeFlashcard({ front: undefined })],
      wrongAnswers: [makeWrongAnswer({ knowledgePointIds: undefined })],
      bktParams: undefined,
      graphNodes: undefined,
      plannerTasks: undefined,
      exams: undefined,
    })

    // Should not throw, and all items should have fallback values.
    expect(result).toHaveLength(2)

    const fc = result.find(r => r.sourceType === 'flashcard')
    expect(fc.title).toBe('闪卡复习')

    const wa = result.find(r => r.sourceType === 'wrongAnswer')
    expect(wa.title).toBeTruthy()
    expect(wa.knowledgePointIds).toEqual([])
  })

  it('handles completely null/undefined inputs without crashing', () => {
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

    expect(buildReviewQueue()).toEqual([])
    expect(buildReviewQueue(undefined)).toEqual([])
  })

  it('does NOT include stale knowledge items in review queue', () => {
    const bktParams = { tracked1: makeBktParam(0.5) }
    const graphNodes = [
      makeGraphNode({ id: 'untracked1', label: 'Unknown Topic' }),
    ]
    const result = buildReviewQueue({ bktParams, graphNodes })
    expect(result.filter(r => r.sourceType === 'staleKnowledge')).toHaveLength(0)
  })

  it('includeKnowledge=true adds weak & stale knowledge items', () => {
    const bktParams = {
      n1: makeBktParam(0.4),
      n2: makeBktParam(0.2),
    }
    const graphNodes = [
      makeGraphNode({ id: 'n1', label: 'Algebra' }),
      makeGraphNode({ id: 'n2', label: 'Calculus' }),
      makeGraphNode({ id: 'untracked1', label: 'Unknown Topic' }),
    ]
    const result = buildReviewQueue({ bktParams, graphNodes, includeKnowledge: true })
    const weak = result.filter(r => r.sourceType === 'weakKnowledge')
    const stale = result.filter(r => r.sourceType === 'staleKnowledge')
    // 两个薄弱 + 一个未学习
    expect(weak).toHaveLength(2)
    expect(stale).toHaveLength(1)
    // 薄弱项带正确路由（不再指向不存在的 /knowledge-graph）
    expect(weak[0].actionRoute).toBe('/adaptive-path')
    expect(stale[0].actionRoute).toBe('/adaptive-path')
    // 薄弱项关联 sourceId 与知识点 id
    expect(weak.map(w => w.sourceId).sort()).toEqual(['n1', 'n2'])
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
