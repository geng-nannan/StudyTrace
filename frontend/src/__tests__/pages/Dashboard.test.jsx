/**
 * Dashboard 页面验收测试 — 四种状态
 *
 * 覆盖：
 * - 空数据 → 首次引导
 * - 有到期复习项 → 主按钮进入 /review
 * - 无队列但有考试 → 展示考试建议
 * - 无队列但有今日计划 → 展示计划建议
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import Dashboard from '../../pages/Dashboard.jsx'
import { toLocalDateKey } from '../../utils/date.js'

// ─── 可变的 mock store ─────────────────────────────────────────
let mockData = {}

vi.mock('../../store/useStore.js', () => ({
  default: (selector) => (selector ? selector(mockData) : mockData),
  useStore: (selector) => (selector ? selector(mockData) : mockData),
}))

vi.mock('../../components/onboarding/FirstRunGuide.jsx', () => ({
  default: () => <div data-testid="first-run-guide">首次引导</div>,
}))

vi.mock('../../components/review/ReviewQueue.jsx', () => ({
  default: () => <div data-testid="review-queue" />,
}))

vi.mock('@phosphor-icons/react', () => ({
  CaretDown: () => <span data-testid="caret-icon" />,
}))

afterEach(() => { cleanup(); mockData = {} })

function baseStore(overrides = {}) {
  return {
    dashboardSummary: {
      noteCount: 0,
      flashcardCount: 0,
      graphNodeCount: 0,
      wrongAnswerCount: 0,
      masteredCount: 0,
      dueFlashcards: [],
      dueWrongAnswers: [],
      todayTasks: [],
      upcomingExams: [],
      weakKnowledgeNodes: [],
      weeklyReviews: 0,
      wrongAnswerWeekly: 0,
    },
    dashboardLoadStatus: 'loaded',
    dashboardLoadError: null,
    loadDashboardSummaryFromDB: vi.fn(),
    ...overrides,
  }
}

function renderDashboard(initialPath = '/dashboard') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/dashboard" element={React.createElement(Dashboard)} />
        <Route path="/review" element={<div data-testid="review-page" />} />
        <Route path="/planner" element={<div data-testid="planner-page" />} />
        <Route path="/notes" element={<div data-testid="notes-page" />} />
        <Route path="/wrong-answers" element={<div data-testid="wrong-answers-page" />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('Dashboard — 空数据', () => {
  beforeEach(() => {
    mockData = baseStore()
  })

  it('完全空数据显示首次引导', () => {
    renderDashboard()
    expect(screen.getByTestId('first-run-guide')).toBeInTheDocument()
  })
})

describe('Dashboard — 有到期复习项', () => {
  beforeEach(() => {
    mockData = baseStore({
      dashboardSummary: {
        noteCount: 1,
        flashcardCount: 2,
        graphNodeCount: 0,
        wrongAnswerCount: 0,
        masteredCount: 0,
        dueFlashcards: [
          { id: 'c1', front: '问题1', back: '答案1', nextReview: new Date(Date.now() - 86400000).toISOString() },
          { id: 'c2', front: '问题2', back: '答案2', nextReview: new Date(Date.now() - 86400000).toISOString() },
        ],
        dueWrongAnswers: [],
        todayTasks: [],
        upcomingExams: [],
        weakKnowledgeNodes: [],
        weeklyReviews: 0,
        wrongAnswerWeekly: 0,
      },
      dashboardLoadStatus: 'loaded',
    })
  })

  it('显示本轮复习数量和预计时间', () => {
    renderDashboard()
    expect(screen.getByText('本轮复习 2 项')).toBeInTheDocument()
    expect(screen.getByText('预计约 6 分钟')).toBeInTheDocument()
    expect(screen.queryByText(/还有 .+ 项待复习/)).not.toBeInTheDocument()
  })

  it('主按钮点击进入 /review', () => {
    renderDashboard()
    const btn = screen.getByText(/开始今天的复习/)
    fireEvent.click(btn)
    expect(screen.getByTestId('review-page')).toBeInTheDocument()
  })
})

describe('Dashboard — 无到期复习项但有考试', () => {
  beforeEach(() => {
    mockData = baseStore({
      dashboardSummary: {
        noteCount: 5,
        flashcardCount: 10,
        graphNodeCount: 3,
        wrongAnswerCount: 2,
        masteredCount: 0,
        dueFlashcards: [],
        dueWrongAnswers: [],
        todayTasks: [],
        upcomingExams: [{ id: 'e1', name: '期中考试', examDate: new Date(Date.now() + 3 * 86400000).toISOString() }],
        weakKnowledgeNodes: [],
        weeklyReviews: 0,
        wrongAnswerWeekly: 0,
      },
      dashboardLoadStatus: 'loaded',
    })
  })

  it('展示考试建议', () => {
    renderDashboard()
    expect(screen.getByText(/期中考试/)).toBeInTheDocument()
  })
})

describe('Dashboard — 无到期复习项但有今日计划', () => {
  beforeEach(() => {
    mockData = baseStore({
      dashboardSummary: {
        noteCount: 5,
        flashcardCount: 10,
        graphNodeCount: 3,
        wrongAnswerCount: 2,
        masteredCount: 0,
        dueFlashcards: [],
        dueWrongAnswers: [],
        todayTasks: [{ id: 't1', title: '完成数学作业', date: toLocalDateKey(), priority: 'high', estimatedMinutes: 30 }],
        upcomingExams: [],
        weakKnowledgeNodes: [],
        weeklyReviews: 0,
        wrongAnswerWeekly: 0,
      },
      dashboardLoadStatus: 'loaded',
    })
  })

  it('展示计划建议按钮跳转 /planner', () => {
    renderDashboard()
    const btn = screen.getByText('查看计划')
    fireEvent.click(btn)
    expect(screen.getByTestId('planner-page')).toBeInTheDocument()
  })
})

describe('Dashboard — 多项到期闪卡（15张×3分钟）', () => {
  beforeEach(() => {
    const manyCards = Array.from({ length: 15 }, (_, i) => ({
      id: `c${i}`,
      front: `问题${i}`,
      back: `答案${i}`,
      nextReview: new Date(Date.now() - 86400000).toISOString(),
    }))
    mockData = baseStore({
      dashboardSummary: {
        noteCount: 1,
        flashcardCount: 15,
        graphNodeCount: 0,
        wrongAnswerCount: 0,
        masteredCount: 0,
        dueFlashcards: manyCards,
        dueWrongAnswers: [],
        todayTasks: [],
        upcomingExams: [],
        weakKnowledgeNodes: [],
        weeklyReviews: 0,
        wrongAnswerWeekly: 0,
      },
      dashboardLoadStatus: 'loaded',
    })
  })

  it('本轮显示 6 项、预计 18 分钟、剩余 9 项', () => {
    renderDashboard()
    expect(screen.getByText('本轮复习 6 项')).toBeInTheDocument()
    expect(screen.getByText('预计约 18 分钟')).toBeInTheDocument()
    expect(screen.getByText('完成本轮后，还有 9 项待复习')).toBeInTheDocument()
  })
})
