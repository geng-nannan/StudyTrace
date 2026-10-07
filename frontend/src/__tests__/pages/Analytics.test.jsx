/**
 * Analytics 页面验收测试
 *
 * 覆盖：
 * - 学习进展使用 learningProgress 的真实结果
 * - 空数据展示"暂无数据"
 * - 页面不出现雷达、衰退、番茄钟、心流、反思
 * - 不存在旧功能入口
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Analytics from '../../pages/Analytics.jsx'
import { toLocalDateKey } from '../../utils/date.js'

// ─── 可变的 mock store ─────────────────────────────────────────
let mockData = {}

vi.mock('../../store/useStore.js', () => ({
  default: (selector) => (selector ? selector(mockData) : mockData),
  useStore: (selector) => (selector ? selector(mockData) : mockData),
}))

vi.mock('../../components/ToastProvider.jsx', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}))

afterEach(() => { cleanup(); mockData = {} })

const localDateKeyDaysAgo = (days) => {
  const date = new Date()
  date.setDate(date.getDate() - days)
  return toLocalDateKey(date)
}

function renderAnalytics() {
  return render(<MemoryRouter initialEntries={['/analytics']}>{React.createElement(Analytics)}</MemoryRouter>)
}

describe('Analytics 页面 — 有数据', () => {
  beforeEach(() => {
    mockData = {
      notes: [
        { id: 'n1', title: '笔记1', content: '内容', createdAt: new Date().toISOString() },
        { id: 'n2', title: '笔记2', content: '内容2', createdAt: new Date(Date.now() - 3 * 86400000).toISOString() },
      ],
      flashcards: [
        { id: 'c1', front: '问题1', back: '答案1', createdAt: new Date().toISOString(), lastReviewedAt: new Date().toISOString(), fsrsStability: 30 },
        { id: 'c2', front: '问题2', back: '答案2', createdAt: new Date(Date.now() - 5 * 86400000).toISOString(), lastReviewedAt: new Date(Date.now() - 5 * 86400000).toISOString(), fsrsStability: 10 },
      ],
      graphNodes: [
        { id: 'g1', label: '节点1', mastery: 0.9 },
        { id: 'g2', label: '节点2', mastery: 0.5 },
      ],
      getDueFlashcards: () => [{ id: 'c1', front: '问题1', back: '答案1' }],
      streak: { current: 5, longest: 10 },
      wrongAnswers: [
        { id: 'w1', questionText: '错题1', attempts: [{ attemptedAt: new Date().toISOString(), isCorrect: true }] },
      ],
      wrongAnswerReviewLog: [
        { reviewedAt: new Date().toISOString() },
        { reviewedAt: new Date(Date.now() - 1 * 86400000).toISOString() },
      ],
      flashcardReviewLog: [
        { reviewedAt: new Date().toISOString() },
        { reviewedAt: new Date(Date.now() - 2 * 86400000).toISOString() },
      ],
      getTodayGoalProgress: () => ({ review: { current: 3, target: 10 } }),
      studyTime: {
        [toLocalDateKey()]: 45,
        [localDateKeyDaysAgo(1)]: 30,
      },
    }
  })

  it('学习进展使用 learningProgress 的真实结果', () => {
    renderAnalytics()
    // completionRate(3, 1) → 3/(3+1) = 75%
    expect(screen.getByText('75%')).toBeInTheDocument()
    // weeklyReviewCount: 2 flashcard + 2 wrong = 4
    expect(screen.getByText('4')).toBeInTheDocument()
    // retestPassRate: 1 correct / 1 total = 100%
    expect(screen.getByText('100%')).toBeInTheDocument()
    // knowledgeMasteryRate: 1/2 = 50%
    expect(screen.getByText('50%')).toBeInTheDocument()
  })

  it('页面不出现雷达、衰退、番茄钟、心流、反思', () => {
    renderAnalytics()
    const unwanted = [/雷达/i, /衰退/i, /番茄钟/i, /心流/i, /反思/i, /记忆保持/i, /理解深度/i, /应用能力/i]
    for (const pattern of unwanted) {
      expect(screen.queryAllByText(pattern).length).toBe(0)
    }
  })

  it('不存在旧功能入口', () => {
    renderAnalytics()
    const html = document.body.textContent || ''
    expect(html).not.toMatch(/费曼/)
    expect(html).not.toMatch(/反思/)
    expect(html).not.toMatch(/专注中心|focus/i)
  })

  it('本周总结标签可用', async () => {
    renderAnalytics()
    await act(async () => {
      screen.getByText(/本周总结/).click()
    })
    const el = await screen.findByText(/^学习时长$/)
    expect(el).toBeInTheDocument()
  })
})

describe('Analytics 页面 — 空数据', () => {
  beforeEach(() => {
    mockData = {
      notes: [],
      flashcards: [],
      graphNodes: [],
      wrongAnswers: [],
      streak: { current: 0, longest: 0 },
      wrongAnswerReviewLog: [],
      flashcardReviewLog: [],
      studyTime: {},
      getTodayGoalProgress: () => ({ review: { current: 0, target: 0 } }),
      getDueFlashcards: () => [],
    }
  })

  it('空数据展示暂无数据', () => {
    renderAnalytics()
    expect(screen.getByText(/还没有学习数据/i)).toBeInTheDocument()
  })
})
