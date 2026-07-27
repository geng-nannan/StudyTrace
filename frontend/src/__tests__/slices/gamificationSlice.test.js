/**
 * Gamification Slice 单元测试 — 使用真实 Zustand create()
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createGamificationSlice } from '../../store/slices/gamificationSlice.js'

vi.mock('../../data/achievements.js', () => ({
  default: [
    { id: 'first_note', title: '知识探索者', icon: '📝', description: '创建第一篇笔记', reward: '解锁基础学习徽章', condition: (state) => state.notes.length >= 1 },
    { id: 'notes_10', title: '知识收集家', icon: '📚', description: '创建 10 篇笔记', reward: '学习动力 +10%', condition: (state) => state.notes.length >= 10 },
    { id: 'first_flashcard', title: '闪卡新手', icon: '🃏', description: '创建第一张闪卡', reward: '解锁复习徽章', condition: (state) => state.flashcards.length >= 1 },
  ],
}))

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn((key) => null),
  saveDataSync: vi.fn(() => true),
}))

vi.mock('../../db/db.js', () => ({
  db: { achievements: { toArray: vi.fn(() => Promise.resolve([])) } },
}))

function createTestStore() {
  return create((set, get) => ({
    ...createGamificationSlice(set, get),
    notes: [],
    flashcards: [],
    learningCycleLogs: [],
  }))
}

describe('createGamificationSlice', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
  })

  it('should initialize with empty achievements', () => {
    const state = useStore.getState()
    expect(state.achievements).toEqual([])
    expect(state.unlockedAchievements).toEqual([])
  })

  it('should unlock first_note achievement when notes exist', () => {
    useStore.setState({ notes: [{ id: 'n1', title: 'Test' }] })
    const unlocked = useStore.getState().checkAchievements()
    expect(unlocked.length).toBe(1)
    expect(unlocked[0].id).toBe('first_note')
    expect(useStore.getState().achievements).toContain('first_note')
  })

  it('should not re-unlock already unlocked achievements', () => {
    useStore.setState({ notes: [{ id: 'n1', title: 'Test' }] })
    useStore.getState().checkAchievements()
    const secondCheck = useStore.getState().checkAchievements()
    expect(secondCheck.length).toBe(0)
  })

  it('should unlock multiple achievements at once', () => {
    useStore.setState({
      notes: Array.from({ length: 10 }, (_, i) => ({ id: `n${i}`, title: `Note ${i}` })),
      flashcards: [{ id: 'f1', front: 'Q', back: 'A' }],
    })
    const unlocked = useStore.getState().checkAchievements()
    expect(unlocked.length).toBe(3)
  })

  it('should increment export count', () => {
    useStore.getState().incrementExportCount()
    expect(useStore.getState()._exportCount).toBe(1)
    useStore.getState().incrementExportCount()
    expect(useStore.getState()._exportCount).toBe(2)
  })

  it('should increment import count', () => {
    useStore.getState().incrementImportCount()
    expect(useStore.getState()._importCount).toBe(1)
  })

  it('getAllAchievements should return full list with unlocked status', () => {
    useStore.setState({ notes: [{ id: 'n1' }] })
    useStore.getState().checkAchievements()
    const all = useStore.getState().getAllAchievements()
    expect(all.length).toBe(3)
    expect(all.find(a => a.id === 'first_note').unlocked).toBe(true)
    expect(all.find(a => a.id === 'notes_10').unlocked).toBe(false)
  })

  it('getRecentAchievements should return last 5 unlocked', () => {
    useStore.setState({ notes: [{ id: 'n1' }] })
    useStore.getState().checkAchievements()
    const recent = useStore.getState().getRecentAchievements()
    expect(recent.length).toBeGreaterThanOrEqual(1)
  })
})
