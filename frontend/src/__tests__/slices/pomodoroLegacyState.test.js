/**
 * NCL-42 回归：番茄钟残留状态不得在刷新/统计加载时丢掉历史
 *
 * 产品口径：番茄钟不是产品功能（docs/PRODUCT.md:57），没有入口，只剩内部统计。
 * 但它仍然写 localStorage，所以「写完读不回、下次再覆盖」必须被钉住。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { create } from 'zustand'
import { createAnalyticsSlice } from '../../store/slices/analyticsSlice.js'
import { STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'

const SESSIONS = [
  { id: 'p1', startTime: '2026-10-04T01:00:00.000Z', endTime: '2026-10-04T01:25:00.000Z', durationMinutes: 25, completed: true },
  { id: 'p2', startTime: '2026-10-04T02:00:00.000Z', endTime: '2026-10-04T02:25:00.000Z', durationMinutes: 25, completed: true },
]

function createTestStore() {
  return create((set, get) => ({
    ...createAnalyticsSlice(set, get),
    checkAchievements: () => {},
    _addStudyTime: () => {},
  }))
}

beforeEach(async () => {
  localStorage.clear()
  for (const table of db.tables) await table.clear()
})

describe('番茄钟遗留状态（NCL-42）', () => {
  it('初始化时把 localStorage 里的历史会话读回内存（刷新不再归零）', () => {
    localStorage.setItem(STORAGE_KEYS.POMODORO_LOG, JSON.stringify(SESSIONS))
    const store = createTestStore()
    expect(store.getState().pomodoroSessions.map(s => s.id)).toEqual(['p1', 'p2'])
  })

  it('loadAnalyticsFromDB 不得用空数组覆盖已恢复的历史', async () => {
    localStorage.setItem(STORAGE_KEYS.POMODORO_LOG, JSON.stringify(SESSIONS))
    const store = createTestStore()

    await store.getState().loadAnalyticsFromDB()

    expect(store.getState().pomodoroSessions.map(s => s.id)).toEqual(['p1', 'p2'])
  })

  it('完成一个番茄会写回 localStorage（保持既有持久化契约）', () => {
    const store = createTestStore()
    store.setState({
      activePomodoro: {
        id: 'p3',
        startTime: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
        noteId: null,
        type: 'focus',
        duration: 25,
      },
    })

    store.getState().stopPomodoro(true)

    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.POMODORO_LOG))
    expect(stored).toHaveLength(1)
    expect(stored[0].id).toBe('p3')
    expect(store.getState().pomodoroSessions).toHaveLength(1)
  })
})
