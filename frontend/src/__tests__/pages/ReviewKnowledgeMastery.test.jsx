/**
 * ST-P0-04b：Review 页知识点任务必须是「显式自评」，不再无条件记「已掌握」。
 *
 * 旧行为：点「完成复习」直接 updateBKT(sourceId, true) —— 页面没有作答依据。
 * 新行为：已掌握 / 未掌握 / 跳过三个入口，跳过不写，映射不到节点不写。
 *
 * ## 就绪条件（确定性改造，2026-11-08）
 * 原实现用 `await screen.findByRole('button', ...)` 等按钮出现，等于把
 * 「Review 挂载 → loadDueWrongAnswersFromDB 完成 → session 初始化」这条异步链路
 * 的完成时机交给 findByRole 的内部轮询（默认 1000ms）。验收机 CPU 紧张时
 * 这条链路会被拖过时限 → 5s 超时 → cleanup 时序被打乱 → 后续用例看到残留 DOM
 * → 报「多个已掌握按钮」级联。
 *
 * 现在：loadDueWrongAnswersFromDB 是同步 resolve 的 mock，渲染后由
 * `await settle()` 主动把微任务与 React 更新冲干净，再用同步 query 断言。
 * 不再有任何对异步完成的等待（无 findBy / 无 waitFor / 无 timeout 参数）。
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// ─── 可变的 mock store ─────────────────────────────────────────
let mockData = {}
const recordConfirmedAnswer = vi.fn(() => ({ writes: [], skips: [] }))
const completeItemSpy = vi.fn((prev) => prev)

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
  completeItem: (...args) => completeItemSpy(...args),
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

/**
 * 把微任务与 React 排队的更新冲干净。
 * act(async) 会等到内部 promise 链跑完才返回，因此不依赖任何等待时长。
 */
async function settle() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

async function renderReview(type = 'weakKnowledge') {
  const { default: Review } = await import('../../pages/Review.jsx')
  let view
  await act(async () => {
    view = render(
      <MemoryRouter initialEntries={[`/review?type=${type}&id=kp-1`]}>
        {React.createElement(Review)}
      </MemoryRouter>
    )
  })
  // 渲染完成后立即冲掉 loadDueWrongAnswersFromDB().then 的微任务，
  // 让「就绪」在这里成为确定状态，而不是一条待观察的异步边沿。
  await settle()
  return view
}

afterEach(() => {
  // 单条用例中途 throw 也要保证下一条看不到上一个 DOM / mock 调用记录。
  cleanup()
  document.body.innerHTML = ''
  mockData = {}
  vi.clearAllMocks()
})

beforeEach(() => {
  mockData = {
    flashcards: [],
    wrongAnswers: [],
    bktParams: {},
    graphNodes: [{ id: 'kp-1', label: '一元二次方程' }],
    studyTasks: [],
    exams: [],
    loadDueWrongAnswersFromDB: () => Promise.resolve(),
    processReview: vi.fn(),
    submitWrongAnswerReview: vi.fn(),
    updateWrongAnswer: vi.fn(),
    updateBKT: vi.fn(),
    recordConfirmedAnswer,
    shouldShowPageGuide: () => false,
    dismissPageGuide: vi.fn(),
  }
})

describe('Review 页知识点任务 — 显式自评入口', () => {
  it('提供已掌握 / 未掌握 / 跳过三个入口，且不再有硬编码「完成复习」写 BKT', async () => {
    await renderReview()
    // 就绪已由 settle() 冲干净：这里直接同步查询，等待与否不影响结果
    expect(screen.queryByText('正在加载复习数据…')).toBeNull()
    expect(screen.getByRole('button', { name: /已掌握/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /未掌握/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /跳过/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /完成复习/ })).toBeNull()
  })

  it('点「已掌握」写入 isCorrect=true，并完成本轮项', async () => {
    await renderReview()
    fireEvent.click(screen.getByRole('button', { name: /已掌握/ }))

    expect(recordConfirmedAnswer).toHaveBeenCalledTimes(1)
    const entries = recordConfirmedAnswer.mock.calls[0][0]
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      source: 'knowledgeReview',
      itemId: 'kp-1',
      isCorrect: true,
      knowledgePointIds: ['kp-1'],
    })
    expect(entries[0].round).toContain('sess-review-1')
    expect(completeItemSpy).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'sess-review-1' }), 'weakKnowledge-kp-1')
  })

  it('点「未掌握」写入 isCorrect=false', async () => {
    await renderReview()
    fireEvent.click(screen.getByRole('button', { name: /未掌握/ }))

    expect(recordConfirmedAnswer).toHaveBeenCalledTimes(1)
    expect(recordConfirmedAnswer.mock.calls[0][0][0]).toMatchObject({ isCorrect: false })
  })

  it('点「跳过」不写 BKT，但仍推进到下一项', async () => {
    await renderReview()
    fireEvent.click(screen.getByRole('button', { name: /跳过/ }))

    expect(recordConfirmedAnswer).not.toHaveBeenCalled()
    expect(completeItemSpy).toHaveBeenCalledTimes(1)
  })
})