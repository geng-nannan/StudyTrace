/**
 * Notes Slice — 笔记管理
 * 从原 useStore.js 行 1-100 区域提取
 * 包含：notes, folders, activeFolderId, searchQuery, sortBy 及所有相关 actions
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'

/** 新建笔记的落库 Promise（id → Promise<boolean>），供 persistNote 等待（ST-AUD-019） */
const pendingNotePuts = new Map()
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
      category: noteData.category || '',
      folderId: noteData.folderId || null,
      tags: noteData.tags || [],
      knowledgePointIds: noteData.knowledgePointIds || [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    const updatedNotes = [...get().notes, newNote]
    set({ notes: updatedNotes })
    saveDataSync(STORAGE_KEYS.NOTES, updatedNotes)
    // 记录落库结果，供调用方 await（ST-AUD-019）：create 仍同步返回 note，保持不变
    pendingNotePuts.set(
      newNote.id,
      db.notes.put(newNote).then(() => true).catch(err => {
        console.warn('[DB] notes.put 失败:', err)
        return false
      })
    )
    // 检测成就
    setTimeout(() => get().checkAchievements(), 200)
    // 互联升级钩子：笔记创建后注册新标签
    if (noteData.tags && noteData.tags.length > 0) {
      get().ensureTagsExist(noteData.tags)
    }
    return newNote
  },

  /**
   * 更新笔记。返回 Promise<boolean>：true 表示已真正写入 IndexedDB。
   * 界面必须 await 后才知道能否显示"已保存"——旧实现 fire-and-forget，
   * 数据库写失败也会显示已保存、刷新后读回旧内容（ST-AUD-019）。
   * 永不 reject，忽略返回值的旧调用方不受影响。
   */
  updateNote: async (id, updates) => {
    // 同一个时间戳同时用于内存、同步备份与 IndexedDB，避免刷新后排序回退
    const updatedAt = new Date().toISOString()
    const updatedNotes = get().notes.map(n =>
      n.id === id ? { ...n, ...updates, updatedAt } : n
    )
    set({ notes: updatedNotes })
    saveDataSync(STORAGE_KEYS.NOTES, updatedNotes)
    // 互联升级钩子：笔记更新后标签同步
    if (updates.tags) {
      get().ensureTagsExist(updates.tags)
      setTimeout(() => get().updateTagCounts(), 200)
    }
    try {
      await db.notes.update(id, { ...updates, updatedAt })
      return true
    } catch (err) {
      console.warn('[DB] notes.update 失败:', err)
      return false
    }
  },

  /** 等待某次新建笔记真正落库（ST-AUD-019）；未找到记录视为已落库 */
  persistNote: async (id) => {
    const pending = pendingNotePuts.get(id)
    if (!pending) return true
    const ok = await pending
    pendingNotePuts.delete(id)
    return ok
  },

  deleteNote: (id) => {
    const updatedNotes = get().notes.filter(n => n.id !== id)
    set({ notes: updatedNotes })
    saveDataSync(STORAGE_KEYS.NOTES, updatedNotes)
    db.notes.delete(id).catch(err => console.warn('[DB] notes.delete 失败:', err))
  },

  /**
   * 自定义排序。返回 Promise<boolean>：true 表示新顺序已真正写入 IndexedDB。
   *
   * 旧实现只 set 内存 + saveDataSync，不落 Dexie——刷新后顺序丢失（数据设计缺口）。
   * 现在把 order 写进 db.notes，loadNotesFromDB 按 order 恢复。
   * 永不 reject，忽略返回值的旧调用方不受影响。
   */
  reorderNotes: async (fromId, toId) => {
    const notes = [...get().notes]
    const fromIdx = notes.findIndex(n => n.id === fromId)
    const toIdx = notes.findIndex(n => n.id === toId)
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return false
    const [moved] = notes.splice(fromIdx, 1)
    notes.splice(toIdx, 0, moved)
    // 整表重排后 order 必须连续重编，否则中间会留下空洞/重复值
    const reordered = notes.map((n, i) => ({ ...n, order: i }))
    set({ notes: reordered })
    saveDataSync(STORAGE_KEYS.NOTES, reordered)
    try {
      await db.transaction('rw', db.notes, async () => {
        for (const n of reordered) {
          await db.notes.update(n.id, { order: n.order })
        }
      })
      return true
    } catch (err) {
      console.warn('[DB] reorderNotes 落库失败:', err)
      return false
    }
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
      // 按自定义顺序恢复；order 缺失的（v13 升级前写入、或 fallback 数据）排在后面，
      // 彼此之间按 createdAt 兜底，保证顺序稳定不随机跳变。
      const byOrder = (a, b) => {
        const ao = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER
        const bo = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER
        if (ao !== bo) return ao - bo
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      }
      set({
        notes: notes.length > 0 ? notes.sort(byOrder) : (loadDataSync(STORAGE_KEYS.NOTES) || []),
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
