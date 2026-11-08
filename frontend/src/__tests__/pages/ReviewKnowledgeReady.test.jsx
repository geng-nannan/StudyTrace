/**
 * ReviewKnowledgeReady — 显式自评入口 + 挂载就绪信号（ST-P1-07）
 *
 * ## 就绪条件为什么曾经不确定
 * Review 挂载时先跑 `loadDueWrongAnswersFromDB()`，期间渲染「正在加载复习数据…」。
 * 原实现用 `findByRole` 隐式等待按钮出现 —— 这是在赌异步链路的完成速度：
 *   - 慢机器上按钮迟迟不出现 → 撞 5s 默认超时；
 *   - 超时抛错后 `cleanup()` 不执行（afterEach 在 throw 后仍会跑，但同文件里
 *     前一条的 DOM 若因异常未卸载，后续用例的 queryByRole 会看到两份 DOM
 *     → 报「多个已掌握按钮 / 多个索引库不可用」的级联）。
 *
 * ## 现在的做法（构造性确定，与环境速度无关）
 * 1. `loadDueWrongAnswersFromDB` 返回受控 deferred promise，测试完全掌握它何时 resolve。
 * 2. 渲染后先 `await flush()`（冲干净微任务），此时加载态是**稳定可观察的驻留状态**，
 *    不依赖任何等待时长。
 * 3. 断言加载态存在、自评入口不存在。
 * 4. 手动 `resolve`，再 `await flush()`，断言终态。
 * 5. 每个用例开头 `document.body.innerHTML = ''`，结尾 `cleanup()` + 重置 mock，
 *    即使中途抛错也由 afterEach 兜底清理，级联失败不可能发生。
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

let mockData = {}
/** 受控 deferred：什么时候结束加载由测试说了算 */
let deferred = null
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

/**
 * 把当前所有微任务与 React 排队的更新冲干净。
 * 不依赖时间：act(async) 会等内部 promise 链跑完再返回。
 */
async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

function makeDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

beforeEach(() => {
  deferred = makeDeferred()
  mockData = {
    // 必须给一条真实队列：totalCount === 0 时 Review 会先渲染「本轮已完成」空态，
    // 根本走不到加载态分支（这正是最初调试时被误导的地方）。
    flashcards: [],
    wrongAnswers: [],
    bktParams: {},
    graphNodes: [{ id: 'kp-1', label: '一元二次方程' }],
    studyTasks: [],
    exams: [],
    loadDueWrongAnswersFromDB: vi.fn(() => deferred.promise),
    processReview: vi.fn(),
    submitWrongAnswerReview: vi.fn(),
    updateWrongAnswer: vi.fn(),
    updateBKT: vi.fn(),
    recordConfirmedAnswer,
    shouldShowPageGuide: () => false,
    dismissPageGuide: vi.fn(),
  }
})

afterEach(() => {
  // 即使某条用例中途 throw，也在下一条开始前把 DOM 与 mock 清干净：
  // 这是「级联失败必须消失」的结构性保证，而不是靠断言顺序凑巧。
  cleanup()
  document.body.innerHTML = ''
  mockData = {}
  deferred = null
  vi.clearAllMocks()
})

async function renderReview() {
  const { default: Review } = await import('../../pages/Review.jsx')
  let view
  await act(async () => {
    view = render(
      <MemoryRouter initialEntries={['/review?type=weakKnowledge&id=kp-1']}>
        {React.createElement(Review)}
      </MemoryRouter>
    )
  })
  return view
}

describe('Review 页挂载就绪信号', () => {
  it('加载悬停期间显示加载态、不渲染自评入口；resolve 后才出现三入口', async () => {
    await renderReview()
    await flush()

    // 此刻 deferred 仍未 resolve —— 加载态是稳定的驻留状态，不靠等待
    expect(screen.getByText('正在加载复习数据…')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /已掌握/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /未掌握/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /跳过/ })).toBeNull()
    // 反向断言：证明测试确实处在「未就绪」分支，而不是碰巧渲染了空态
    expect(screen.queryByText('本轮复习完成')).toBeNull()

    // 测试自己决定何时结束加载
    deferred.resolve()
    await flush()

    expect(screen.queryByText('正在加载复习数据…')).toBeNull()
    expect(screen.getByRole('button', { name: /已掌握/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /未掌握/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /跳过/ })).toBeInTheDocument()
  })

  it('加载失败时给出可读错误与重试入口，而不是永远转圈', async () => {
    await renderReview()
    await flush()

    // 失败之前同样先确认处在加载态
    expect(screen.getByText('正在加载复习数据…')).toBeInTheDocument()

    deferred.reject(new Error('索引库不可用'))
    await flush()

    expect(screen.getByText('索引库不可用')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '重试加载' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /已掌握/ })).toBeNull()
  })
})
