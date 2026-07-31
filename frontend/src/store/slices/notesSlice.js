/**
 * Notes Slice — 笔记管理
 * 从原 useStore.js 行 1-100 区域提取
 * 包含：notes, folders, activeFolderId, searchQuery, sortBy 及所有相关 actions
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { generateId } from '../../utils/id.js'

export const createNotesSlice = (set, get) => ({
  // ==================== State ====================
  notes: [],
  folders: [],
  activeFolderId: null,
  searchQuery: '',
  sortBy: 'updatedAt',

  // ==================== Actions ====================
  addNote: (noteData) => {
    const newNote = {
      id: generateId(),
      title: noteData.title,
      content: noteData.content,
      folderId: noteData.folderId || null,
      tags: noteData.tags || [],
      knowledgePointIds: noteData.knowledgePointIds || [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    const updatedNotes = [...get().notes, newNote]
    set({ notes: updatedNotes })
    saveDataSync(STORAGE_KEYS.NOTES, updatedNotes)
    db.notes.put(newNote).catch(err => console.warn('[DB] notes.put 失败:', err))
    // 检测成就
    setTimeout(() => get().checkAchievements(), 200)
    // 互联升级钩子：笔记创建后注册新标签
    if (noteData.tags && noteData.tags.length > 0) {
      get().ensureTagsExist(noteData.tags)
    }
    return newNote
  },

  updateNote: (id, updates) => {
    const updatedNotes = get().notes.map(n =>
      n.id === id ? { ...n, ...updates, updatedAt: new Date().toISOString() } : n
    )
    set({ notes: updatedNotes })
    saveDataSync(STORAGE_KEYS.NOTES, updatedNotes)
    db.notes.update(id, updates).catch(err => console.warn('[DB] notes.update 失败:', err))
    // 互联升级钩子：笔记更新后标签同步
    if (updates.tags) {
      get().ensureTagsExist(updates.tags)
      setTimeout(() => get().updateTagCounts(), 200)
    }
  },

  deleteNote: (id) => {
    const updatedNotes = get().notes.filter(n => n.id !== id)
    set({ notes: updatedNotes })
    saveDataSync(STORAGE_KEYS.NOTES, updatedNotes)
    db.notes.delete(id).catch(err => console.warn('[DB] notes.delete 失败:', err))
  },

  reorderNotes: (fromId, toId) => {
    const notes = [...get().notes]
    const fromIdx = notes.findIndex(n => n.id === fromId)
    const toIdx = notes.findIndex(n => n.id === toId)
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return
    const [moved] = notes.splice(fromIdx, 1)
    notes.splice(toIdx, 0, moved)
    set({ notes })
    saveDataSync(STORAGE_KEYS.NOTES, notes)
  },

  addFolder: (name, parentId = null) => {
    const newFolder = {
      id: generateId(),
      name,
      parentId,
      order: get().folders.filter(f => f.parentId === parentId).length,
      createdAt: new Date().toISOString(),
    }
    const updatedFolders = [...get().folders, newFolder]
    set({ folders: updatedFolders })
    saveDataSync(STORAGE_KEYS.FOLDERS, updatedFolders)
    db.folders.put(newFolder).catch(err => console.warn('[DB] folders.put 失败:', err))
    return newFolder
  },

  deleteFolder: (id) => {
    const updatedFolders = get().folders.filter(f => f.id !== id)
    set({ folders: updatedFolders })
    saveDataSync(STORAGE_KEYS.FOLDERS, updatedFolders)
    db.folders.delete(id).catch(err => console.warn('[DB] folders.delete 失败:', err))
  },

  setActiveFolder: (id) => set({ activeFolderId: id }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setSortBy: (field) => set({ sortBy: field }),

  /** 从 IndexedDB 加载 notes + folders */
  loadNotesFromDB: async () => {
    try {
      const notes = await db.notes.toArray()
      const folders = await db.folders.toArray()
      set({
        notes: notes.length > 0 ? notes : (loadDataSync(STORAGE_KEYS.NOTES) || []),
        folders: folders.length > 0 ? folders : (loadDataSync(STORAGE_KEYS.FOLDERS) || []),
      })
      return { success: true, source: notes.length > 0 ? 'indexedDB' : 'fallback' }
    } catch (err) {
      console.warn('[DB] loadNotesFromDB 失败:', err)
      set({
        notes: loadDataSync(STORAGE_KEYS.NOTES) || [],
        folders: loadDataSync(STORAGE_KEYS.FOLDERS) || [],
      })
      return { success: true, source: 'fallback' }
    }
  },

  /** 确保标签存在于全局池中（跨 slice 调用 → tags/globalTags） */
  ensureTagsExist: (tagNames) => {
    tagNames.forEach(name => {
      const trimmed = name.trim()
      if (trimmed && !get().globalTags.some(t => t.name === trimmed)) {
        get().addGlobalTag(trimmed)
      }
    })
  },
})
