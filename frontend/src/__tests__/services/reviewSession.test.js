/**
 * reviewSession — 复习会话纯函数单元测试
 *
 * 覆盖：创建、完成、去重、过期、边界条件、单轮上限、旧会话兼容。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  createSession,
  completeItem,
  getCurrentItem,
  getNextUncompleted,
  isSessionComplete,
  isSessionExpired,
  restoreSession,
  saveSession,
  clearSession,
  limitReviewItems,
  SESSION_MAX_ITEMS,
  SESSION_MAX_MINUTES,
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
    makeRawItem({ id: 'item-3', sourceType: 'flashcard', sourceId: 'fc-2', title: '闪卡2', priority: 3 }),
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

  it('不支持的项目类型不会进入会话', () => {
    // ST-REL-12：weakKnowledge / staleKnowledge 自 ST-P0-04b（d9fb8fd 起的知识点自评）
    // 起是**支持**的类型 —— Review.jsx 有专门的分支与三个自评按钮。
    // 原用例把它们当作不支持类型，是白名单漏改留下的过时断言；
    // 真实浏览器验收（e2e/tests/a11y-deep.spec.js）证明不加这两类，
    // 知识点复习在浏览器里永远渲染成「本轮复习完成」空态。
    const s = createSession([
      makeRawItem({ id: 'item-1', sourceType: 'flashcard', title: '闪卡1' }),
      makeRawItem({ id: 'item-2', sourceType: 'weakKnowledge', title: '知识点' }),
      makeRawItem({ id: 'item-3', sourceType: 'exam', title: '考试' }),
      makeRawItem({ id: 'item-4', sourceType: 'plannerTask', title: '任务' }),
      makeRawItem({ id: 'item-5', sourceType: 'staleKnowledge', title: '陈旧知识点' }),
      makeRawItem({ id: 'item-6', sourceType: 'wrongAnswer', title: '错题1' }),
    ])
    // exam / plannerTask 仍不支持（它们不是复习作答项），知识点两类支持
    expect(s.items).toHaveLength(4)
    expect(s.items.map(i => i.sourceType)).toEqual(['flashcard', 'weakKnowledge', 'staleKnowledge', 'wrongAnswer'])
  })
})

describe('limitReviewItems', () => {
  it('15 张闪卡裁剪到最多 10 项', () => {
    const items = Array.from({ length: 15 }, (_, i) =>
      makeRawItem({ id: `fc-${i}`, sourceId: `fc-${i}`, estimatedMinutes: 1 }))
    const capped = limitReviewItems(items)
    expect(capped).toHaveLength(SESSION_MAX_ITEMS)
    expect(capped.length).toBe(10)
  })

  it('预计时长不超过 20 分钟', () => {
    const items = Array.from({ length: 10 }, (_, i) =>
      makeRawItem({ id: `fc-${i}`, sourceId: `fc-${i}`, estimatedMinutes: 3 }))
    // 10 × 3 = 30 分钟 → 只能容纳 6 项（18 分钟）
    const capped = limitReviewItems(items)
    const total = capped.reduce((s, i) => s + i.estimatedMinutes, 0)
    expect(total).toBeLessThanOrEqual(SESSION_MAX_MINUTES)
    expect(capped).toHaveLength(6)
  })

  it('单项超过 20 分钟时仍保留第一项', () => {
    const items = [makeRawItem({ estimatedMinutes: 25 })]
    const capped = limitReviewItems(items)
    expect(capped).toHaveLength(1)
  })

  it('空输入返回空数组', () => {
    expect(limitReviewItems([])).toEqual([])
    expect(limitReviewItems()).toEqual([])
  })

  it('createSession 与 limitReviewItems 结果一致', () => {
    const items = Array.from({ length: 15 }, (_, i) =>
      makeRawItem({ id: `fc-${i}`, sourceId: `fc-${i}`, estimatedMinutes: 2 }))
    const capped = limitReviewItems(items)
    const s = createSession(items)
    expect(s.items).toHaveLength(capped.length)
    expect(s.items.length).toBeLessThanOrEqual(10)
    const total = s.items.reduce((sum, i) => sum + i.estimatedMinutes, 0)
    expect(total).toBeLessThanOrEqual(20)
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
      { sourceType: 'flashcard', sourceId: 'fc-9', title: '独立项', priority: 1 },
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

  afterEach(() => {
    vi.useRealTimers()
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

describe('restoreSession — 旧会话兼容', () => {
  beforeEach(() => {
    clearSession()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(FAKE_NOW))
  })

  afterEach(() => {
    clearSession()
    vi.useRealTimers()
  })

  it('恢复时过滤不支持的项目类型', () => {
    // 构造一个包含旧类型（weakKnowledge/exam）的持久化会话
    const legacy = {
      sessionId: 'sess-legacy',
      items: [
        { id: 'item-1', sourceType: 'flashcard', sourceId: 'fc-1', title: '闪卡1', priority: 1, reason: '', estimatedMinutes: 3 },
        { id: 'item-2', sourceType: 'weakKnowledge', sourceId: 'kp-1', title: '知识点', priority: 2, reason: '', estimatedMinutes: 15 },
        { id: 'item-3', sourceType: 'exam', sourceId: 'ex-1', title: '考试', priority: 2, reason: '', estimatedMinutes: 45 },
        { id: 'item-4', sourceType: 'wrongAnswer', sourceId: 'wa-1', title: '错题1', priority: 3, reason: '', estimatedMinutes: 5 },
      ],
      currentItemId: 'item-2',
      completedIds: ['item-2'],
      skippedIds: [],
      startedAt: new Date(FAKE_NOW).toISOString(),
      completed: false,
    }
    saveSession(legacy)

    const restored = restoreSession()
    expect(restored).toBeTruthy()
    // flashcard / weakKnowledge / wrongAnswer 保留；exam 仍被过滤（不是复习作答项）
    expect(restored.items).toHaveLength(3)
    expect(restored.items.map(i => i.sourceType)).toEqual(['flashcard', 'weakKnowledge', 'wrongAnswer'])
    // currentItemId 指向的 weakKnowledge 项现在合法，保持不变
    expect(restored.currentItemId).toBe('item-2')
    // completedIds 只清除不存在的项
    expect(restored.completedIds).toEqual(['item-2'])
  })

  it('合法会话原样恢复', () => {
    const s = createSession(makeThreeItems())
    saveSession(s)
    const restored = restoreSession()
    expect(restored.items).toHaveLength(3)
    expect(restored.currentItemId).toBe(s.currentItemId)
  })

  it('无持久化会话返回 null', () => {
    expect(restoreSession()).toBeNull()
  })

  it('items 非数组的损坏会话返回 null', () => {
    saveSession({ sessionId: 'bad', items: null, startedAt: new Date().toISOString() })
    expect(restoreSession()).toBeNull()
  })
})
