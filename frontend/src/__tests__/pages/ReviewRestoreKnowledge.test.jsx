/**
 * Review 页恢复知识点会话（页面级，真实调用 restoreSession）
 *
 * 与 ReviewKnowledgeReady/Mastery 的区别：这里**不 mock reviewSession 模块**，
 * 也不 mock reviewQueue，只用 sessionStorage 里的真实快照驱动页面，
 * 以便暴露“调用方构造的 validSourceIds 与 restoreSession 过滤口径不一致”的真实缺陷。
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { saveSession } from '../../services/reviewSession.js'

let mockData = {}

vi.mock('../../store/useStore.js', () => {
  const hook = (selector) => (selector ? selector(mockData) : mockData)
  hook.getState = () => mockData
  return { default: hook, useStore: hook }
})

const KEY = 'studytrace-review-snapshot-v1'

function nodeItem(type, id) {
  return {
    id: `${type}-${id}`,
    sourceType: type,
    sourceId: String(id),
    title: `知识点 ${id}`,
    priority: 2,
    reason: '掌握度偏低',
    estimatedMinutes: 15,
  }
}

function seedSnapshot(items, completedIds, currentItemId) {
  const s = {
    sessionId: 'sess-page-restore',
    items,
    currentItemId: currentItemId || items[0]?.id || null,
    completedIds: completedIds || [],
    skippedIds: [],
    startedAt: new Date().toISOString(),
    completed: false,
  }
  saveSession(s)
  return s
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

beforeEach(() => {
  sessionStorage.clear()
  mockData = {
    flashcards: [],
    wrongAnswers: [],
    bktParams: {
      'kp-1': { nodeId: 'kp-1', pL: 0.2 },
      'kp-2': { nodeId: 'kp-2', pL: 0.4 },
      'kp-3': { nodeId: 'kp-3', pL: 0.5 },
    },
    graphNodes: [
      { id: 'kp-1', label: '一元二次方程' },
      { id: 'kp-2', label: '勾股定理' },
      { id: 'kp-3', label: '相似三角形' },
    ],
    studyTasks: [],
    exams: [],
    loadDueWrongAnswersFromDB: vi.fn(async () => ({ success: true })),
    processReview: vi.fn(),
    submitWrongAnswerReview: vi.fn(),
    updateWrongAnswer: vi.fn(),
    recordConfirmedAnswer: vi.fn(),
    shouldShowPageGuide: () => false,
    dismissPageGuide: vi.fn(),
  }
})

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
  sessionStorage.clear()
  mockData = {}
})

async function renderReview(entry) {
  const { default: Review } = await import('../../pages/Review.jsx')
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[entry]}>{React.createElement(Review)}</MemoryRouter>
    )
  })
  await flush()
}

describe('Review 页面：知识点会话恢复', () => {
  it('weakKnowledge：刷新后恢复已完成进度，不从头开始', async () => {
    seedSnapshot(
      [nodeItem('weakKnowledge', 'kp-1'), nodeItem('weakKnowledge', 'kp-2'), nodeItem('weakKnowledge', 'kp-3')],
      ['weakKnowledge-kp-1'],
      'weakKnowledge-kp-2'
    )
    await renderReview('/review?type=weakKnowledge')
    // 1 项已完成 → 进度显示 2/3；未恢复时会是 1/3
    expect(screen.getAllByText('第 2 / 3 项').length).toBeGreaterThan(0)
  })

  it('staleKnowledge：刷新后同样保留进度', async () => {
    mockData.bktParams = {}
    seedSnapshot(
      [nodeItem('staleKnowledge', 'kp-1'), nodeItem('staleKnowledge', 'kp-2')],
      ['staleKnowledge-kp-1'],
      'staleKnowledge-kp-2'
    )
    await renderReview('/review?type=staleKnowledge')
    expect(screen.getAllByText('第 2 / 2 项').length).toBeGreaterThan(0)
  })

  it('节点已删除：只丢该条，其余进度保留', async () => {
    mockData.graphNodes = mockData.graphNodes.filter(n => n.id !== 'kp-3')
    mockData.bktParams = { 'kp-1': { nodeId: 'kp-1', pL: 0.2 }, 'kp-2': { nodeId: 'kp-2', pL: 0.4 } }
    seedSnapshot(
      [nodeItem('weakKnowledge', 'kp-1'), nodeItem('weakKnowledge', 'kp-2'), nodeItem('weakKnowledge', 'kp-3')],
      ['weakKnowledge-kp-1'],
      'weakKnowledge-kp-2'
    )
    await renderReview('/review?type=weakKnowledge')
    // 删除 kp-3 后总数 2，1 项已完成 → 2/2
    expect(screen.getAllByText('第 2 / 2 项').length).toBeGreaterThan(0)
  })

  it('全部失效：不静默覆盖旧快照', async () => {
    mockData.graphNodes = []
    mockData.bktParams = {}
    const seeded = seedSnapshot(
      [nodeItem('weakKnowledge', 'kp-1'), nodeItem('weakKnowledge', 'kp-2')],
      ['weakKnowledge-kp-1'],
      'weakKnowledge-kp-2'
    )
    await renderReview('/review?type=weakKnowledge')
    const raw = sessionStorage.getItem(KEY)
    // 快照必须仍在（不能被空会话覆盖），再断言内容未变；不允许用 if 空过
    expect(raw).toBeTruthy()
    expect(JSON.parse(raw).sessionId).toBe(seeded.sessionId)
  })
})