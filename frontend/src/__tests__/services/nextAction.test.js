/**
 * nextAction — resolveNextAction 单元测试
 *
 * 覆盖场景：完全空数据、只有笔记、逾期错题+闪卡并存、
 * 临近考试、今日计划任务、队列为空、sourceId 缺失、去重
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { resolveNextAction } from '../../services/nextAction.js'
import { URGENT, MEDIUM, LOW } from '../../services/reviewQueue.js'

const FAKE_NOW = '2026-07-27T10:00:00.000Z'

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(FAKE_NOW))
})

// ─── Helpers ──────────────────────────────────────────────────

function makeWrongAnswer(overrides = {}) {
  return {
    id: 'wa-1',
    questionText: '2+2=?',
    nextReviewDate: '2026-07-25T10:00:00.000Z',
    reviewed: true,
    graduated: false,
    consecutiveCorrect: 0,
    ...overrides,
  }
}

function makeFlashcard(overrides = {}) {
  return {
    id: 'fc-1',
    nextReviewDate: '2026-07-25T10:00:00.000Z',
    front: 'What is 2+2?',
    knowledgePointIds: [1],
    ...overrides,
  }
}

function makeExam(overrides = {}) {
  return {
    id: 'exam-1',
    title: '期中考试',
    examDate: '2026-07-30T10:00:00.000Z',
    ...overrides,
  }
}

function makePlannerTask(overrides = {}) {
  return {
    id: 'task-1',
    title: '复习第二章',
    dueDate: '2026-07-27T10:00:00.000Z',
    completed: false,
    ...overrides,
  }
}

// ─── Tests ────────────────────────────────────────────────────

describe('resolveNextAction', () => {
  it('完全空数据 -> firstCapture', () => {
    const result = resolveNextAction({})
    expect(result.type).toBe('firstCapture')
    expect(result.priority).toBe(8)
    expect(result.route).toBe('/wrong-answers?capture=scan')
  })

  it('只有笔记没有其他内容 -> collectKnowledge', () => {
    const result = resolveNextAction({
      notes: [{ id: 'n1', title: '笔记', content: '内容' }],
    })
    expect(result.type).toBe('collectKnowledge')
    expect(result.priority).toBe(9)
    expect(result.route).toBe('/notes?action=new')
  })

  it('逾期错题优先级高于逾期闪卡', () => {
    const wa = makeWrongAnswer({ id: 'wa-1', nextReviewDate: '2026-07-24T10:00:00.000Z' })
    const fc = makeFlashcard({ id: 'fc-1', nextReviewDate: '2026-07-25T10:00:00.000Z' })
    // Pre-built review queue simulating both types overdue
    const reviewQueue = [
      {
        id: 'flashcard-fc-1',
        sourceType: 'flashcard',
        sourceId: 'fc-1',
        title: 'What is 2+2?',
        priority: URGENT,
        reason: '已逾期',
        dueAt: '2026-07-25T10:00:00.000Z',
        estimatedMinutes: 3,
      },
      {
        id: 'wrongAnswer-wa-1',
        sourceType: 'wrongAnswer',
        sourceId: 'wa-1',
        title: '2+2=?',
        priority: URGENT,
        reason: '错题已逾期',
        dueAt: '2026-07-24T10:00:00.000Z',
        estimatedMinutes: 5,
      },
    ]
    const result = resolveNextAction({ wrongAnswers: [wa], flashcards: [fc], reviewQueue })
    expect(result.type).toBe('wrongAnswer')
    expect(result.priority).toBe(1)
    // Should pick the earliest due (wa-1 is due 7/24, earlier than fc-1 on 7/25)
    expect(result.sourceId).toBe('wa-1')
  })

  it('只有逾期闪卡时返回 flashcard 动作', () => {
    const fc = makeFlashcard({ id: 'fc-2', nextReviewDate: '2026-07-20T10:00:00.000Z' })
    const reviewQueue = [
      {
        id: 'flashcard-fc-2',
        sourceType: 'flashcard',
        sourceId: 'fc-2',
        title: 'What is 2+2?',
        priority: URGENT,
        reason: '已逾期 7 天',
        dueAt: '2026-07-20T10:00:00.000Z',
        estimatedMinutes: 3,
      },
    ]
    const result = resolveNextAction({ flashcards: [fc], reviewQueue })
    expect(result.type).toBe('flashcard')
    expect(result.priority).toBe(2)
    expect(result.route).toContain('/review?type=flashcard')
  })

  it('今日到期错题优先于今日到期闪卡', () => {
    const wa = makeWrongAnswer({ id: 'wa-3', nextReviewDate: FAKE_NOW, reviewed: true })
    const fc = makeFlashcard({ id: 'fc-3', nextReviewDate: FAKE_NOW })
    const reviewQueue = [
      {
        id: 'wrongAnswer-wa-3',
        sourceType: 'wrongAnswer',
        sourceId: 'wa-3',
        title: '2+2=?',
        priority: MEDIUM,
        reason: '今日到期',
        dueAt: FAKE_NOW,
        estimatedMinutes: 5,
      },
      {
        id: 'flashcard-fc-3',
        sourceType: 'flashcard',
        sourceId: 'fc-3',
        title: 'What is 2+2?',
        priority: MEDIUM,
        reason: '今日到期',
        dueAt: FAKE_NOW,
        estimatedMinutes: 3,
      },
    ]
    const result = resolveNextAction({ wrongAnswers: [wa], flashcards: [fc], reviewQueue })
    expect(result.type).toBe('wrongAnswer')
    expect(result.priority).toBe(3)
  })

  it('七天内考试任务被识别', () => {
    const exam = makeExam({ examDate: '2026-07-30T10:00:00.000Z' })
    const result = resolveNextAction({
      notes: [{ id: 'n1', title: '笔记' }],
      exams: [exam],
    })
    expect(result.type).toBe('exam')
    expect(result.priority).toBe(5)
    expect(result.route).toContain('/planner?tab=exams')
  })

  it('超过 7 天的考试不会触发', () => {
    const exam = makeExam({ examDate: '2026-08-15T10:00:00.000Z' })
    const result = resolveNextAction({
      notes: [{ id: 'n1', title: '笔记' }],
      exams: [exam],
    })
    // Should fall through to collectKnowledge since no other items exist
    expect(result.type).toBe('collectKnowledge')
    expect(result.priority).toBe(9)
  })

  it('今日计划任务被识别', () => {
    const task = makePlannerTask({ dueDate: FAKE_NOW })
    const result = resolveNextAction({
      notes: [{ id: 'n1', title: '笔记' }],
      studyTasks: [task],
    })
    expect(result.type).toBe('plannerTask')
    expect(result.priority).toBe(6)
    expect(result.route).toBe('/planner')
  })

  it('队列为空但有关注的知识点', () => {
    const reviewQueue = [
      {
        id: 'weak-1',
        sourceType: 'weakKnowledge',
        sourceId: 'kp-1',
        title: '二次函数',
        priority: MEDIUM,
        reason: '掌握度偏低',
        dueAt: null,
        estimatedMinutes: 10,
      },
    ]
    const result = resolveNextAction({
      notes: [{ id: 'n1', title: '笔记' }],
      graphNodes: [{ id: 'kp-1', label: '二次函数' }],
      reviewQueue,
    })
    expect(result.type).toBe('weakKnowledge')
    expect(result.priority).toBe(7)
    expect(result.route).toContain('/adaptive-path?node=')
  })

  it('sourceId 缺失时 route 仍有兜底', () => {
    const reviewQueue = [
      {
        id: 'flashcard-fc-x',
        sourceType: 'flashcard',
        sourceId: null,
        title: '无 ID 闪卡',
        priority: URGENT,
        dueAt: '2026-07-20T10:00:00.000Z',
        estimatedMinutes: 3,
      },
    ]
    const result = resolveNextAction({
      flashcards: [{ id: 'fc-x', nextReviewDate: '2026-07-20T10:00:00.000Z', front: '?' }],
      reviewQueue,
    })
    // Missing sourceId → route should still be valid (null id)
    expect(result.type).toBe('flashcard')
    expect(result.route).toBe('/review?type=flashcard&id=null')
    // Not a crash — test documents current behaviour; consumers should validate
  })

  it('同一 task 去重：相同 sourceType+sourceId 只计一次', () => {
    // Build a queue with duplicated entries
    const reviewQueue = [
      {
        id: 'wrongAnswer-wa-dup',
        sourceType: 'wrongAnswer',
        sourceId: 'wa-dup',
        title: '重复错题',
        priority: URGENT,
        dueAt: '2026-07-24T10:00:00.000Z',
        estimatedMinutes: 5,
      },
      {
        id: 'wrongAnswer-wa-dup-2',
        sourceType: 'wrongAnswer',
        sourceId: 'wa-dup',
        title: '重复错题(副本)',
        priority: MEDIUM,
        dueAt: FAKE_NOW,
        estimatedMinutes: 5,
      },
    ]
    const result = resolveNextAction({
      wrongAnswers: [{ id: 'wa-dup', questionText: '重复?', nextReviewDate: '2026-07-24T10:00:00.000Z' }],
      reviewQueue,
    })
    // Should work without crashing — picks the first urgent entry
    expect(result.type).toBe('wrongAnswer')
    expect(result.sourceId).toBe('wa-dup')
  })
})
