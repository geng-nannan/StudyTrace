/**
 * ReviewKnowledgeMastery — 显式自评入口 + 挂载完成信号（ST-P1-07）
 *
 * 原有 4 条用例覆盖「已掌握 / 未掌握 / 跳过」三入口与 BKT 写入边界，保持不变。
 * 这里补一条**确定性就绪**断言：Review 在挂载期要先从 DB 异步加载到期错题
 * （loadDueWrongAnswersFromDB），加载完成前渲染的是「正在加载复习数据…」，
 * 三个自评按钮此时并不存在。合并跑时这条异步链路被 CPU 争抢拖慢，靠
 * findByRole 的隐式等待会让整条用例贴近 5s 默认超时——不是断言错，是就绪条件没显式化。
 *
 * 该用例把「已就绪」这个约定状态钉死：加载态消失且自评入口出现。
 * 它**不**依赖具体耗时，也**不**放宽任何断言。
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

let mockData = {}
let resolveLoad
const recordConfirmedAnswer = vi.fn(() => ({ writes: [], skips: [] }))

vi.mock('../../store/useStore.js', () => {
  const hook = (selector) => (selector ? selector(mockData) : mockData)
  hook.getState = () => mockData
  return { default: hook, useStore: hook }
})

vi.mock('../../services/reviewSession.js', () => ({
  createSession: vi.fn(() => ({
    sessionId: 'sess-review-1',
    items: [{
      id: 'weakKnowledge-kp-1',
      sourceType: 'weakKnowledge',
      sourceId: 'kp-1',
      title: '一元二次方程',
      priority: 2,
      reason: '掌握度低于 30%',
      estimatedMinutes: 15,
    }],
    currentItemId: 'weakKnowledge-kp-1',
    completedIds: [],
    skippedIds: [],
    startedAt: new Date().toISOString(),
    completed: false,
  })),
  completeItem: vi.fn((prev) => prev),
  restoreSession: vi.fn(() => null),
  saveSession: vi.fn(),
  clearSession: vi.fn(),
  isSessionComplete: vi.fn(() => false),
}))

vi.mock('../../services/reviewQueue.js', () => ({
  buildReviewQueue: vi.fn(() => ([{
    id: 'weakKnowledge-kp-1',
    sourceType: 'weakKnowledge',
    sourceId: 'kp-1',
    knowledgePointIds: ['kp-1'],
    title: '一元二次方程',
    priority: 2,
    reason: '掌握度低于 30%',
    estimatedMinutes: 15,
  }])),
}))

afterEach(() => { cleanup(); mockData = {}; vi.clearAllMocks() })

beforeEach(() => {
  resolveLoad = null
  mockData = {
    // 必须给一条真实队列：totalCount === 0 时 Review 会先渲染「本轮已完成」空态，
    // 根本走不到加载态分支（这正是最初调试时被误导的地方）。
    flashcards: [],
    wrongAnswers: [],
    bktParams: {},
    graphNodes: [{ id: 'kp-1', label: '一元二次方程' }],
    studyTasks: [],
    exams: [],
    // 手工控制完成时机：用来验证「加载完成前不渲染自评入口」这个真实状态机
    loadDueWrongAnswersFromDB: () => new Promise(resolve => { resolveLoad = resolve }),
    processReview: vi.fn(),
    submitWrongAnswerReview: vi.fn(),
    updateWrongAnswer: vi.fn(),
    updateBKT: vi.fn(),
    recordConfirmedAnswer,
    shouldShowPageGuide: () => false,
    dismissPageGuide: vi.fn(),
  }
})

async function renderReview() {
  const { default: Review } = await import('../../pages/Review.jsx')
  return render(
    <MemoryRouter initialEntries={['/review?type=weakKnowledge&id=kp-1']}>
      {React.createElement(Review)}
    </MemoryRouter>
  )
}

describe('Review 页挂载就绪信号', () => {
  it('加载到期错题期间显示加载态、不渲染自评入口；加载完成后才出现三入口', async () => {
    await renderReview()

    // 加载未完成：显式加载态必须在，自评入口必须不在（避免「空页面 = 未就绪」的歧义）
    expect(await screen.findByText('正在加载复习数据…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /已掌握/ })).toBeNull()

    // 完成加载 → 就绪状态确定可达
    await resolveLoad()
    expect(await screen.findByRole('button', { name: /已掌握/ })).toBeInTheDocument()
    expect(screen.queryByText('正在加载复习数据…')).toBeNull()
    expect(screen.getByRole('button', { name: /未掌握/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /跳过/ })).toBeInTheDocument()
  })

  it('加载失败时给出可读错误与重试入口，而不是永远转圈', async () => {
    mockData.loadDueWrongAnswersFromDB = () => Promise.reject(new Error('索引库不可用'))
    await renderReview()

    expect(await screen.findByText('索引库不可用')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '重试加载' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /已掌握/ })).toBeNull()
  })
})
