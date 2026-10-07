/**
 * 笔记更新时间持久化（E-02 / G-02）
 *
 * 用真实 Dexie + fake-indexeddb 走完整链路：
 *   addNote/updateNote → IndexedDB → loadNotesFromDB（模拟刷新）
 * 断言刷新后 updatedAt 不回退，且按 Notes.jsx:331 的降序规则仍排在首位。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createNotesSlice } from '../../store/slices/notesSlice.js'
import { db } from '../../db/db.js'

function createTestStore() {
  return create((set, get) => ({
    ...createNotesSlice(set, get),
    // 跨 slice 依赖打桩，聚焦笔记持久化
    checkAchievements: vi.fn(),
    addGlobalTag: vi.fn(() => true),
    globalTags: [],
    updateTagCounts: vi.fn(),
  }))
}

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))

describe('笔记更新时间持久化', () => {
  beforeEach(async () => {
    await db.notes.clear()
    await db.folders.clear()
  })

  it('重新加载后 updatedAt 与内存一致，不退回创建时间', async () => {
    const store = createTestStore()
    const note = store.getState().addNote({ title: 'A', content: 'x' })
    await db.notes.get(note.id) // 等 addNote 的 put 落地

    await sleep(5)
    store.getState().updateNote(note.id, { title: 'A2' })
    const expected = store.getState().notes.find(n => n.id === note.id).updatedAt

    store.setState({ notes: [] })
    await store.getState().loadNotesFromDB()

    const reloaded = store.getState().notes.find(n => n.id === note.id)
    expect(reloaded.title).toBe('A2')
    expect(reloaded.updatedAt).toBe(expected)
  })

  it('重新加载后按 updatedAt 降序，刚编辑过的笔记仍在最前', async () => {
    const store = createTestStore()
    const first = store.getState().addNote({ title: 'first', content: '' })
    await sleep(2) // 保证两条创建时间可区分
    const second = store.getState().addNote({ title: 'second', content: '' })
    await db.notes.get(first.id)
    await db.notes.get(second.id)

    await sleep(5)
    store.getState().updateNote(first.id, { title: 'first-updated' })

    store.setState({ notes: [] })
    await store.getState().loadNotesFromDB()

    const sorted = [...store.getState().notes]
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)) // 同 Notes.jsx:331
    expect(sorted[0].id).toBe(first.id)
    expect(sorted[1].id).toBe(second.id)
  })
})
