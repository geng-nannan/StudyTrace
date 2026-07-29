/**
 * Dashboard 页面验收测试 — 四种状态
 *
 * 覆盖：
 * - 空数据 → 首次引导
 * - 有到期复习项 → 主按钮进入 /review
 * - 无队列但有考试 → 展示 resolveNextAction 考试建议
 * - 无队列但有今日计划 → 展示 resolveNextAction 计划建议
 */
import React from 'react'
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import Dashboard from '../../pages/Dashboard.jsx'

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
    notes: [],
    flashcards: [],
    graphNodes: [],
    wrongAnswers: [],
    exams: [],
    studyTasks: [],
    bktParams: {},
    getDueWrongAnswerReviews: () => [],
    wrongAnswerReviewLog: [],
    getDueFlashcards: () => [],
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
      notes: [{ id: 'n1', title: '笔记' }],
      flashcards: [
        { id: 'c1', front: '问题1', back: '答案1', nextReviewDate: new Date(Date.now() - 86400000).toISOString() },
        { id: 'c2', front: '问题2', back: '答案2', nextReviewDate: new Date(Date.now() - 86400000).toISOString() },
      ],
    })
  })

  it('显示本轮复习数量和预计时间', () => {
    renderDashboard()
    expect(screen.getByText('本轮复习 2 项')).toBeInTheDocument()
    // 3分钟 × 2 = 6分钟
    expect(screen.getByText('预计约 6 分钟')).toBeInTheDocument()
    // 没有剩余提示（全部进入本轮）
    expect(screen.queryByText(/还有 .+ 项待复习/)).not.toBeInTheDocument()
  })

  it('主按钮点击进入 /review', () => {
    renderDashboard()
    fireEvent.click(screen.getByText('开始复习'))
    expect(screen.getByTestId('review-page')).toBeInTheDocument()
  })
})

describe('Dashboard — 多项到期闪卡（15张×3分钟）', () => {
  beforeEach(() => {
    const manyCards = Array.from({ length: 15 }, (_, i) => ({
      id: `c${i}`, front: `问题${i}`, back: `答案${i}`,
      nextReviewDate: new Date(Date.now() - 86400000).toISOString(),
    }))
    mockData = baseStore({
      notes: [{ id: 'n1', title: '笔记' }],
      flashcards: manyCards,
    })
  })

  it('本轮显示 6 项、预计 18 分钟、剩余 9 项', () => {
    renderDashboard()
    // 每项 3 分钟，20 分钟上限可容纳 6 项
    expect(screen.getByText('本轮复习 6 项')).toBeInTheDocument()
    expect(screen.getByText('预计约 18 分钟')).toBeInTheDocument()
    expect(screen.getByText('完成本轮后，还有 9 项待复习')).toBeInTheDocument()
  })
})

describe('Dashboard — 无队列但有考试建议', () => {
  beforeEach(() => {
    mockData = baseStore({
      notes: [{ id: 'n1', title: '笔记' }],
      exams: [
        { id: 'e1', name: '数学期中', subject: '数学', examDate: new Date(Date.now() + 3 * 86400000).toISOString() },
      ],
    })
  })

  it('展示 resolveNextAction 考试标题、按钮', () => {
    renderDashboard()
    expect(screen.getByText('准备即将到来的考试')).toBeInTheDocument()
    expect(screen.getByText('查看考试')).toBeInTheDocument()
    expect(screen.queryByText('开始今天的复习')).not.toBeInTheDocument()
  })

  it('考试按钮路由到 planner', () => {
    renderDashboard()
    fireEvent.click(screen.getByText('查看考试'))
    expect(screen.getByTestId('planner-page')).toBeInTheDocument()
  })
})

describe('Dashboard — 无队列但有今日计划', () => {
  beforeEach(() => {
    mockData = baseStore({
      notes: [{ id: 'n1', title: '笔记' }],
      studyTasks: [
        { id: 't1', title: '复习第三章', dueDate: new Date().toISOString(), status: 'pending' },
      ],
    })
  })

  it('展示 resolveNextAction 计划标题、按钮', () => {
    renderDashboard()
    expect(screen.getByText('完成今日计划任务')).toBeInTheDocument()
    expect(screen.getByText('查看任务')).toBeInTheDocument()
  })

  it('计划按钮路由到 planner', () => {
    renderDashboard()
    fireEvent.click(screen.getByText('查看任务'))
    expect(screen.getByTestId('planner-page')).toBeInTheDocument()
  })
})

describe('Dashboard — 无队列无建议', () => {
  beforeEach(() => {
    mockData = baseStore({
      notes: [{ id: 'n1', title: '笔记' }],
    })
  })

  it('回退到整理新知识入口', () => {
    renderDashboard()
    expect(screen.getByText('整理一条新知识')).toBeInTheDocument()
  })
})
