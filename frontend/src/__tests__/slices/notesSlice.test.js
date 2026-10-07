/**
 * Notes Slice 单元测试
 * 使用真实 Zustand create() 来正确处理状态突变
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createNotesSlice } from '../../store/slices/notesSlice.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn((key) => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    NOTES: 'smartstudy_notes_v2',
    FOLDERS: 'smartstudy_folders',
    FLASHCARDS: 'smartstudy_flashcards_v3',
    REVIEW_LOG: 'smartstudy_review_logs',
    STARRED_CARDS: 'smartstudy_starred_cards',
    CARD_TAGS: 'smartstudy_card_tags',
    STUDY_HEATMAP: 'smartstudy_study_heatmap',
    STREAK: 'smartstudy_streak_v2',
    DAILY_GOALS: 'smartstudy_daily_goals',
    STUDY_TIME: 'smartstudy_study_time_v2',
    POMODORO_LOG: 'smartstudy_pomodoro_log',
    EXAMS: 'smartstudy_exams',
    CYCLE_LOGS: 'smartstudy_cycle_logs_v2',
    CONTENT_LINKS: 'smartstudy_content_links_v2',
    GLOBAL_TAGS: 'smartstudy_global_tags_v2',
    MIGRATION_V2: 'smartstudy_migration_v2',
    MASTERY_MILESTONES: 'smartstudy_mastery_milestones_v2',
    AI_ASSISTANT_ENABLED: 'smartstudy_ai_assistant_enabled',
    SETTINGS: 'smartstudy_settings',
  },
}))

vi.mock('../../db/db.js', () => ({
  db: {
    notes: { put: vi.fn(() => Promise.resolve()), update: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()) },
    folders: { put: vi.fn(() => Promise.resolve()), delete: vi.fn(() => Promise.resolve()) },
  },
}))

import { db } from '../../db/db.js'

function createTestStore() {
  const useStore = create((set, get) => ({
    ...createNotesSlice(set, get),
    // Cross-slice stubs
    checkAchievements: vi.fn(),
    addGlobalTag: vi.fn((name) => true),
    globalTags: [],
    updateTagCounts: vi.fn(),
  }))
  return useStore
}

describe('createNotesSlice', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
  })

  it('should initialize with empty notes and folders', () => {
    const state = useStore.getState()
    expect(state.notes).toEqual([])
    expect(state.folders).toEqual([])
    expect(state.activeFolderId).toBeNull()
    expect(state.searchQuery).toBe('')
    expect(state.sortBy).toBe('updatedAt')
  })

  it('should add a note with generated id and timestamps', () => {
    const note = useStore.getState().addNote({ title: 'Test Note', content: 'Hello world', tags: ['test'] })
    expect(note.id).toBeTruthy()
    expect(note.title).toBe('Test Note')
    expect(note.content).toBe('Hello world')
    expect(note.createdAt).toBeTruthy()
    expect(note.updatedAt).toBeTruthy()
    expect(useStore.getState().notes.length).toBe(1)
  })

  it('should call ensureTagsExist when adding a note with tags', () => {
    useStore.getState().addNote({ title: 'Tagged Note', content: '', tags: ['math', 'physics'] })
    // ensureTagsExist synchronously calls addGlobalTag for each new tag
    expect(useStore.getState().addGlobalTag).toHaveBeenCalled()
  })

  it('should update a note and refresh updatedAt', () => {
    const note = useStore.getState().addNote({ title: 'Original', content: 'original' })
    useStore.getState().updateNote(note.id, { title: 'Updated' })
    const updated = useStore.getState().notes.find(n => n.id === note.id)
    expect(updated.title).toBe('Updated')
    expect(updated.updatedAt).toBeTruthy()
  })

  it('updateNote 把与内存一致的新 updatedAt 一起写入 IndexedDB', () => {
    const note = useStore.getState().addNote({ title: 'Original', content: 'original' })
    useStore.getState().updateNote(note.id, { title: 'Updated' })

    const inMemory = useStore.getState().notes.find(n => n.id === note.id).updatedAt
    expect(db.notes.update).toHaveBeenCalledWith(
      note.id,
      expect.objectContaining({ title: 'Updated', updatedAt: inMemory })
    )
  })

  it('should delete a note by id', () => {
    const note = useStore.getState().addNote({ title: 'To Delete', content: '' })
    useStore.getState().deleteNote(note.id)
    expect(useStore.getState().notes.find(n => n.id === note.id)).toBeUndefined()
  })

  it('should reorder notes', () => {
    const n1 = useStore.getState().addNote({ title: 'First', content: '' })
    const n2 = useStore.getState().addNote({ title: 'Second', content: '' })
    useStore.getState().reorderNotes(n2.id, n1.id)
    const order = useStore.getState().notes.map(n => n.id)
    expect(order.indexOf(n2.id)).toBeLessThan(order.indexOf(n1.id))
  })

  it('should add a folder', () => {
    const folder = useStore.getState().addFolder('Science')
    expect(folder.id).toBeTruthy()
    expect(folder.name).toBe('Science')
    expect(useStore.getState().folders.length).toBe(1)
  })

  it('should delete a folder', () => {
    const folder = useStore.getState().addFolder('Math')
    useStore.getState().deleteFolder(folder.id)
    expect(useStore.getState().folders.length).toBe(0)
  })

  it('should set active folder', () => {
    useStore.getState().setActiveFolder('folder-123')
    expect(useStore.getState().activeFolderId).toBe('folder-123')
  })

  it('should set search query', () => {
    useStore.getState().setSearchQuery('algebra')
    expect(useStore.getState().searchQuery).toBe('algebra')
  })

  it('should set sort by field', () => {
    useStore.getState().setSortBy('createdAt')
    expect(useStore.getState().sortBy).toBe('createdAt')
  })

  it('ensureTagsExist should add missing tags to globalTags', () => {
    useStore.setState({ globalTags: [{ name: 'existing', id: '1', color: '#000', counts: {} }] })
    useStore.getState().ensureTagsExist(['existing', 'newtag'])
    expect(useStore.getState().addGlobalTag).toHaveBeenCalledWith('newtag')
  })
})
