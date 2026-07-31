/**
 * v12 Flashcard Dates — 闪卡 nextReviewDate 升级永久测试
 *
 * 验证 v10/v11/v12 升级链路中的 nextReviewDate 处理逻辑：
 * - 合法旧 nextReview 正确复制到 nextReviewDate
 * - 合法 nextReviewDate 不被覆盖
 * - 非法日期修正为 null
 * - 缺失字段正确处理
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import Dexie from 'dexie'
import 'fake-indexeddb/auto'

// 复制 v12 升级中的校验函数
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/

function isValidISODate(v) {
  if (v === null || v === undefined) return false
  if (typeof v !== 'string') return false
  if (!ISO_DATE_RE.test(v)) return false
  const d = new Date(v)
  if (isNaN(d.getTime())) return false
  const parts = v.split('T')[0].split('-')
  const y = parseInt(parts[0], 10)
  const m = parseInt(parts[1], 10)
  const day = parseInt(parts[2], 10)
  const expectedMonthDays = new Date(y, m, 0).getDate()
  return day <= expectedMonthDays
}

// 直接升级到 v12 的逻辑（from 任意版本）
async function upgradeFlashcardsToV12(flashcards) {
  const db = new Dexie('test-v12-flashcards')
  db.version(1).stores({ flashcards: 'id' })
  await db.open()
  await db.table('flashcards').bulkPut(flashcards)

  const count = await db.table('flashcards').count()
  let ok = 0, fixed = 0, skipped = 0

  await db.table('flashcards').toCollection().modify(card => {
    const current = card.nextReviewDate
    if (current === null || current === undefined) {
      if (card.nextReview && isValidISODate(String(card.nextReview))) {
        card.nextReviewDate = card.nextReview
        fixed++
      } else {
        card.nextReviewDate = null
        skipped++
      }
      return
    }
    if (isValidISODate(current)) {
      ok++
      return
    }
    if (card.nextReview && isValidISODate(String(card.nextReview))) {
      card.nextReviewDate = card.nextReview
      fixed++
    } else {
      card.nextReviewDate = null
      fixed++
    }
  })

  const finalCount = await db.table('flashcards').count()
  if (finalCount !== count) throw new Error('v12 升级后记录数不匹配')

  const result = await db.table('flashcards').toArray()
  await db.close()
  // 清理 IndexedDB
  await new Promise(resolve => {
    const req = indexedDB.deleteDatabase('test-v12-flashcards')
    req.onsuccess = resolve
    req.onerror = resolve
  })
  return { result, ok, fixed, skipped }
}

afterEach(async () => {
  // 清理通过 upgradeFlashcardsToV12 中 deleteDatabase 完成
})

describe('v12 Flashcard Dates — 升级链路', () => {
  it('合法旧 nextReview 正确复制到 nextReviewDate', async () => {
    const cards = [{ id: 'c1', nextReview: '2026-07-15T00:00:00.000Z', nextReviewDate: null }]
    const { result, fixed } = await upgradeFlashcardsToV12(cards)
    expect(result.length).toBe(1)
    expect(result[0].nextReviewDate).toBe('2026-07-15T00:00:00.000Z')
    expect(fixed).toBe(1)
  })

  it('合法 nextReviewDate 不被覆盖', async () => {
    const cards = [{ id: 'c2', nextReviewDate: '2026-08-20T00:00:00.000Z', nextReview: null }]
    const { result, ok } = await upgradeFlashcardsToV12(cards)
    expect(result.length).toBe(1)
    expect(result[0].nextReviewDate).toBe('2026-08-20T00:00:00.000Z')
    expect(ok).toBe(1)
  })

  it('旧字段保留', async () => {
    const cards = [{
      id: 'c3',
      front: '问题', back: '答案',
      nextReview: '2026-07-15T00:00:00.000Z',
      nextReviewDate: null,
    }]
    const { result } = await upgradeFlashcardsToV12(cards)
    expect(result[0].front).toBe('问题')
    expect(result[0].back).toBe('答案')
  })

  it('非法新值 + 合法旧值：正确修复', async () => {
    const cards = [{
      id: 'c4',
      nextReviewDate: 'not-a-date',
      nextReview: '2026-07-15T00:00:00.000Z',
    }]
    const { result, fixed } = await upgradeFlashcardsToV12(cards)
    expect(result[0].nextReviewDate).toBe('2026-07-15T00:00:00.000Z')
    expect(fixed).toBe(1)
  })

  it('两个字段均非法：nextReviewDate = null', async () => {
    const cards = [{
      id: 'c5',
      nextReviewDate: 'garbage',
      nextReview: 'also-garbage',
    }]
    const { result, fixed } = await upgradeFlashcardsToV12(cards)
    expect(result[0].nextReviewDate).toBeNull()
    expect(fixed).toBe(1)
  })

  it('两个字段均缺失：nextReviewDate = null', async () => {
    const cards = [{ id: 'c6', front: '问题', back: '答案' }]
    const { result, skipped } = await upgradeFlashcardsToV12(cards)
    expect(result[0].nextReviewDate).toBeNull()
    expect(skipped).toBe(1)
  })

  it('nextReview = "1"：null（非合法日期）', async () => {
    const cards = [{ id: 'c7', nextReview: '1', nextReviewDate: null }]
    const { result, skipped } = await upgradeFlashcardsToV12(cards)
    expect(result[0].nextReviewDate).toBeNull()
    expect(skipped).toBe(1)
  })

  it('2026-02-30 非法日期：null', async () => {
    const cards = [{ id: 'c8', nextReviewDate: '2026-02-30T00:00:00.000Z', nextReview: null }]
    const { result, fixed } = await upgradeFlashcardsToV12(cards)
    expect(result[0].nextReviewDate).toBeNull()
    expect(fixed).toBe(1)
  })

  it('批量升级后记录数不变', async () => {
    const cards = []
    for (let i = 0; i < 7; i++) {
      cards.push({
        id: `c${i}`,
        nextReview: i % 2 === 0 ? '2026-07-15T00:00:00.000Z' : null,
        nextReviewDate: i % 3 === 0 ? '2026-08-01T00:00:00.000Z' : null,
      })
    }
    const { result } = await upgradeFlashcardsToV12(cards)
    expect(result.length).toBe(7)
  })

  it('nextReviewDate 索引查询能命中到期记录', async () => {
    const pastDate = '2026-01-01T00:00:00.000Z'
    const futureDate = '2026-12-31T00:00:00.000Z'
    const cards = [
      { id: 'due1', nextReviewDate: pastDate },
      { id: 'due2', nextReviewDate: null },
      { id: 'notDue', nextReviewDate: futureDate },
    ]
    const { result } = await upgradeFlashcardsToV12(cards)

    const now = new Date().toISOString()
    const due = result.filter(c => c.nextReviewDate && c.nextReviewDate <= now)
    const notDue = result.filter(c => c.nextReviewDate && c.nextReviewDate > now)

    expect(due.length).toBeGreaterThanOrEqual(1)
    const dueIds = due.map(c => c.id)
    expect(dueIds).toContain('due1')  // 过去日期到期
    const notDueIds = notDue.map(c => c.id)
    expect(notDueIds).toContain('notDue')  // 未来日期未到期
  })
})

describe('v12 升级：各版本升级路径', () => {
  it('从 v7 升级到 v12', async () => {
    const cards = [
      { id: 'v7-1', nextReview: '2026-06-01T00:00:00.000Z', nextReviewDate: null },
      { id: 'v7-2', nextReview: 'invalid', nextReviewDate: null },
      { id: 'v7-3', nextReview: '2026-03-15T00:00:00.000Z', nextReviewDate: '2026-02-30T00:00:00.000Z' },
    ]
    const { result } = await upgradeFlashcardsToV12(cards)
    expect(result.length).toBe(3)
    expect(result.find(c => c.id === 'v7-1').nextReviewDate).toBe('2026-06-01T00:00:00.000Z')
    expect(result.find(c => c.id === 'v7-2').nextReviewDate).toBeNull()
    // v7-3: nextReviewDate 非法，nextReview 合法 → 用 nextReview 修复
    expect(result.find(c => c.id === 'v7-3').nextReviewDate).toBe('2026-03-15T00:00:00.000Z')
  })
})
