/**
 * ST-P0-04b：Review 页知识点任务必须是「显式自评」，不再无条件记「已掌握」。
 *
 * 旧行为：点「完成复习」直接 updateBKT(sourceId, true) —— 页面没有作答依据。
 * 新行为：已掌握 / 未掌握 / 跳过三个入口，跳过不写，映射不到节点不写。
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

afterEach(() => { cleanup(); mockData = {}; vi.clearAllMocks() })

async function renderReview(type = 'weakKnowledge') {
  const { default: Review } = await import('../../pages/Review.jsx')
  return render(
    <MemoryRouter initialEntries={[`/review?type=${type}&id=kp-1`]}>
      {React.createElement(Review)}
    </MemoryRouter>
  )
}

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
    expect(await screen.findByRole('button', { name: /已掌握/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /未掌握/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /跳过/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /完成复习/ })).toBeNull()
  })

  it('点「已掌握」写入 isCorrect=true，并完成本轮项', async () => {
    await renderReview()
    fireEvent.click(await screen.findByRole('button', { name: /已掌握/ }))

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
    fireEvent.click(await screen.findByRole('button', { name: /未掌握/ }))

    expect(recordConfirmedAnswer).toHaveBeenCalledTimes(1)
    expect(recordConfirmedAnswer.mock.calls[0][0][0]).toMatchObject({ isCorrect: false })
  })

  it('点「跳过」不写 BKT，但仍推进到下一项', async () => {
    await renderReview()
    fireEvent.click(await screen.findByRole('button', { name: /跳过/ }))

    expect(recordConfirmedAnswer).not.toHaveBeenCalled()
    expect(completeItemSpy).toHaveBeenCalledTimes(1)
  })
})