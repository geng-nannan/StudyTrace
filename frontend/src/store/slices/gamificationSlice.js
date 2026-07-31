/**
 * Gamification Slice — 成就/游戏化系统
 * 从原 useStore.js 行 484-558 区域提取
 * 被多个 slice 调用：notesSlice, flashcardSlice, knowledgeSlice, learningSlice
 */
import { saveDataSync, loadDataSync } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import ACHIEVEMENTS from '../../data/achievements.js'

export const createGamificationSlice = (set, get) => ({
  // ==================== State ====================
  achievements: loadDataSync('smartstudy_achievements') || [],
  unlockedAchievements: loadDataSync('smartstudy_unlocked_list') || [],
  _exportCount: loadDataSync('smartstudy_export_count') || 0,
  _importCount: loadDataSync('smartstudy_import_count') || 0,

  // ==================== Actions ====================
  /** 检测并解锁新成就 — 被多个 slice 调用 */
  checkAchievements: () => {
    const state = get()
    const alreadyUnlocked = new Set(state.achievements)
    const newUnlocked = []
    ACHIEVEMENTS.forEach(ach => {
      if (alreadyUnlocked.has(ach.id)) return
      try {
        if (ach.condition(state)) {
          newUnlocked.push({
            id: ach.id, title: ach.title, icon: ach.icon,
            description: ach.description, reward: ach.reward,
            unlockedAt: new Date().toISOString(),
          })
        }
      } catch (e) { console.warn('[Achievement] 检测失败:', ach.id, e) }
    })
    if (newUnlocked.length > 0) {
      const updatedIds = [...state.achievements, ...newUnlocked.map(a => a.id)]
      const updatedList = [...state.unlockedAchievements, ...newUnlocked].slice(-100)
      set({ achievements: updatedIds, unlockedAchievements: updatedList })
      saveDataSync('smartstudy_achievements', updatedIds)
      saveDataSync('smartstudy_unlocked_list', updatedList)
      // 触发云同步
      if (get().triggerDebouncedSync) get().triggerDebouncedSync()
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('achievement-unlocked', { detail: newUnlocked }))
      }
    }
    return newUnlocked
  },

  incrementExportCount: () => {
    const count = get()._exportCount + 1
    set({ _exportCount: count })
    saveDataSync('smartstudy_export_count', count)
    setTimeout(() => get().checkAchievements(), 100)
  },

  incrementImportCount: () => {
    const count = get()._importCount + 1
    set({ _importCount: count })
    saveDataSync('smartstudy_import_count', count)
    setTimeout(() => get().checkAchievements(), 100)
  },

  getAllAchievements: () => {
    const unlocked = new Set(get().achievements)
    return ACHIEVEMENTS.map(ach => ({
      ...ach,
      unlocked: unlocked.has(ach.id),
      unlockedAt: get().unlockedAchievements.find(a => a.id === ach.id)?.unlockedAt || null,
    }))
  },

  getRecentAchievements: () => {
    return get().unlockedAchievements.slice(-5).reverse()
  },

  /** 从 IndexedDB 加载 */
  loadGamificationFromDB: async () => {
    try {
      const achievements = await db.achievements.toArray()
      // achievements 在 Dexie 存为 Achievement 对象数组
      // 原始 localStorage 存为 ID 列表 + 详细解锁记录
      // 如果 IndexedDB 有数据，需要转换
      if (achievements.length > 0) {
        const ids = achievements.filter(a => a.unlocked).map(a => a.id)
        const list = achievements.filter(a => a.unlocked).map(a => ({
          id: a.id, title: a.title || '', icon: a.icon || '',
          description: a.description || '', reward: a.reward || '',
          unlockedAt: a.unlockedAt || new Date().toISOString(),
        }))
        set({
          achievements: ids.length > 0 ? ids : (loadDataSync('smartstudy_achievements') || []),
          unlockedAchievements: list.length > 0 ? list : (loadDataSync('smartstudy_unlocked_list') || []),
        })
      } else {
        // fallback 到 localStorage
        set({
          achievements: loadDataSync('smartstudy_achievements') || [],
          unlockedAchievements: loadDataSync('smartstudy_unlocked_list') || [],
        })
      }
      return { success: true, source: 'indexedDB' }
    } catch (err) {
      console.warn('[DB] loadGamificationFromDB 失败:', err)
      set({
        achievements: loadDataSync('smartstudy_achievements') || [],
        unlockedAchievements: loadDataSync('smartstudy_unlocked_list') || [],
      })
      return { success: true, source: 'fallback' }
    }
  },
})
