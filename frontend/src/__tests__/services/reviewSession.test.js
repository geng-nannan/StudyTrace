/**
 * reviewSession — 复习会话纯函数单元测试
 *
 * 覆盖：创建、完成、去重、过期、边界条件。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  createSession,
  completeItem,
  getCurrentItem,
  getNextUncompleted,
  isSessionComplete,
  isSessionExpired,
} from '../../services/reviewSession.js'

const FAKE_NOW = '2026-07-28T10:00:00.000Z'

function makeRawItem(overrides = {}) {
  return {
    id: 'item-1',
    sourceType: 'flashcard',
    sourceId: 'fc-1',
    title: '测试项',
    priority: 1,
    reason: '已逾期',
    estimatedMinutes: 3,
    ...overrides,
  }
}

function makeThreeItems() {
  return [
    makeRawItem({ id: 'item-1', sourceType: 'flashcard', sourceId: 'fc-1', title: '闪卡1', priority: 1 }),
    makeRawItem({ id: 'item-2', sourceType: 'wrongAnswer', sourceId: 'wa-1', title: '错题1', priority: 2 }),
    makeRawItem({ id: 'item-3', sourceType: 'weakKnowledge', sourceId: 'kp-1', title: '知识点1', priority: 3 }),
  ]
}

describe('createSession', () => {
  it('创建固定快照，currentItemId 为第一个', () => {
    const s = createSession(makeThreeItems())
    expect(s.sessionId).toBeTruthy()
    expect(s.items).toHaveLength(3)
    expect(s.currentItemId).toBe(s.items[0].id)
    expect(s.completedIds).toEqual([])
    expect(s.completed).toBe(false)
    expect(s.startedAt).toBeTruthy()
  })

  it('空队列创建空 session', () => {
    const s = createSession([])
    expect(s.items).toHaveLength(0)
    expect(s.currentItemId).toBeNull()
  })
})

describe('completeItem', () => {
  it('完成第一项后 currentItemId 推进到第二项', () => {
    const s = createSession(makeThreeItems())
    const next = completeItem(s, s.items[0].id)
    expect(next.completedIds).toEqual([s.items[0].id])
    expect(next.currentItemId).toBe(s.items[1].id)
    expect(next.completed).toBe(false)
  })

  it('顺序完成三项后 completed=true', () => {
    let s = createSession(makeThreeItems())
    s = completeItem(s, s.items[0].id)
    s = completeItem(s, s.items[1].id)
    s = completeItem(s, s.items[2].id)
    expect(s.completedIds).toHaveLength(3)
    expect(s.completed).toBe(true)
    expect(s.currentItemId).toBeNull()
  })

  it('最后一项为错题时进入完成摘要', () => {
    const items = [
      makeRawItem({ id: 'item-1', sourceType: 'flashcard', title: '闪卡1' }),
      makeRawItem({ id: 'item-2', sourceType: 'wrongAnswer', title: '错题1' }),
    ]
    let s = createSession(items)
    s = completeItem(s, s.items[0].id)
    s = completeItem(s, s.items[1].id)
    expect(s.completed).toBe(true)
  })

  it('重复返回不重复计数', () => {
    let s = createSession(makeThreeItems())
    const id = s.items[0].id
    s = completeItem(s, id)
    s = completeItem(s, id)
    expect(s.completedIds).toHaveLength(1)
    expect(s.completed).toBe(false)
  })

  it('错误 itemId 不改变 session', () => {
    const s = createSession(makeThreeItems())
    const next = completeItem(s, 'nonexistent-id')
    expect(next).toBe(s) // same reference since no change
  })

  it('itemId 必须属于同一 session', () => {
    const s1 = createSession(makeThreeItems())
    // Create a session with items that use auto-generated IDs (no id field)
    const s2 = createSession([
      { sourceType: 'exam', sourceId: 'exam-1', title: '独立项', priority: 1 },
    ])
    const next = completeItem(s1, s2.items[0].id)
    expect(next).toBe(s1) // wrong session - no change
  })
})

describe('getCurrentItem', () => {
  it('返回 currentItemId 对应的项', () => {
    const s = createSession(makeThreeItems())
    const item = getCurrentItem(s)
    expect(item).toBeTruthy()
    expect(item.id).toBe(s.currentItemId)
    expect(item.title).toBe('闪卡1')
  })

  it('null session 返回 null', () => {
    expect(getCurrentItem(null)).toBeNull()
  })
})

describe('getNextUncompleted', () => {
  it('全部完成后返回 null', () => {
    let s = createSession(makeThreeItems())
    s = completeItem(s, s.items[0].id)
    s = completeItem(s, s.items[1].id)
    s = completeItem(s, s.items[2].id)
    expect(getNextUncompleted(s)).toBeNull()
  })
})

describe('isSessionComplete', () => {
  it('刚创建时未完成', () => {
    const s = createSession(makeThreeItems())
    expect(isSessionComplete(s)).toBe(false)
  })

  it('全部完成后返回 true', () => {
    let s = createSession(makeThreeItems())
    s = completeItem(s, s.items[0].id)
    s = completeItem(s, s.items[1].id)
    s = completeItem(s, s.items[2].id)
    expect(isSessionComplete(s)).toBe(true)
  })
})

describe('isSessionExpired', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(FAKE_NOW))
  })

  it('刚创建的未过期', () => {
    const s = createSession(makeThreeItems())
    expect(isSessionExpired(s)).toBe(false)
  })

  it('25 小时后过期', () => {
    const s = createSession(makeThreeItems())
    vi.advanceTimersByTime(25 * 3600 * 1000)
    expect(isSessionExpired(s)).toBe(true)
  })
})
