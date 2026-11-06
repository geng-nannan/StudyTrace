/**
 * Analytics Slice — 统计分析
 * 从原 useStore.js 行 659-870 区域提取
 * 包含：studyHeatmap, streak, dailyGoals, studyTime 及所有相关 actions
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { getMonday, toLocalDateKey } from '../../utils/date.js'

async function updateStudyDay(date, update) {
  return db.transaction('rw', db.studyDays, async () => {
    const previous = await db.studyDays.get(date)
    const next = update(previous || {})
    await db.studyDays.put({ ...previous, ...next, date, updatedAt: new Date().toISOString() })
  })
}

export const createAnalyticsSlice = (set, get) => ({
  // ==================== State ====================
  studyHeatmap: loadDataSync(STORAGE_KEYS.STUDY_HEATMAP) || {},
  // TODO(NCL-44)：streak 目前只存 localStorage（没有对应 Dexie 表）。
  // 迁移需要新增表（schema v13），本轮按计划不动结构；先保留并在此登记。
  streak: (() => {
    const raw = loadDataSync(STORAGE_KEYS.STREAK) || { current: 0, longest: 0, lastDate: null }
    return {
      current: raw.current || 0,
      longest: raw.longest || 0,
      lastDate: raw.lastDate || null,
      protectedDays: raw.protectedDays ?? 1,
      recoveryStatus: raw.recoveryStatus || null,
      recoveryDaysLeft: raw.recoveryDaysLeft || 0,
      brokenDate: raw.brokenDate || null,
      milestones: raw.milestones || [],
    }
  })(),
  dailyGoals: loadDataSync(STORAGE_KEYS.DAILY_GOALS) || {
    reviewTarget: 20,
    pomodoroTarget: 4,
    noteTarget: 1,
    newCardsTarget: 5,
  },
  studyTime: loadDataSync(STORAGE_KEYS.STUDY_TIME) || {},
  // ⚠️ 遗留代码（NCL-42）：番茄钟不是产品功能（docs/PRODUCT.md:57「无独立专注模式页面」），
  // 没有产品入口，路由 /focus 与 /focus-center 已重定向。这里只保留内部统计所需的会话列表，
  // 任何新功能都不应再依赖它。持久化按设计走 localStorage（没有 pomodoroSessions 表），
  // 所以初始化必须真的读回来，否则刷新即归零、下次完成番茄再用内存里的空列表覆盖磁盘副本。
  // TODO(NCL-44)：番茄钟同样只存 localStorage（设计上就没有 pomodoroSessions 表）。
  // 它是遗留功能、无产品入口（docs/PRODUCT.md「无独立专注模式页面」），
  // 迁移收益低，本轮只登记不改。
  pomodoroSessions: (() => {
    const raw = loadDataSync(STORAGE_KEYS.POMODORO_LOG)
    return Array.isArray(raw) ? raw : []
  })(),
  activePomodoro: null,

  // ==================== Actions ====================
  _recordStudyActivity: () => {
    const today = toLocalDateKey()
    const heatmap = { ...get().studyHeatmap }
    const previousCount = Number(heatmap[today]) || 0
    heatmap[today] = (heatmap[today] || 0) + 1
    set({ studyHeatmap: heatmap })
    // 唯一落盘路径是下面的 studyDays.cardCount（Dexie），不再镜像到 localStorage（NCL-44）
    get()._updateStreak()
    setTimeout(() => get().checkAchievements(), 500)
    // 触发云同步
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()
    return updateStudyDay(today, previous => ({
      cardCount: Math.max(Number(previous.cardCount) || 0, previousCount) + 1,
      noteCount: Number(previous.noteCount) || 0,
      totalMinutes: Number(previous.totalMinutes) || 0,
    })).then(() => ({ success: true })).catch(error => {
      console.warn('[DB] studyDays.put 失败:', error)
      return { success: false, error }
    })
  },
  getHeatmapData: () => get().studyHeatmap,

  _updateStreak: () => {
    const streak = { ...get().streak }
    const today = toLocalDateKey()
    const yesterdayDate = new Date()
    yesterdayDate.setDate(yesterdayDate.getDate() - 1)
    const twoDaysAgoDate = new Date()
    twoDaysAgoDate.setDate(twoDaysAgoDate.getDate() - 2)
    const yesterday = toLocalDateKey(yesterdayDate)
    const twoDaysAgo = toLocalDateKey(twoDaysAgoDate)
    if (streak.lastDate === today) return
    if (streak.recoveryStatus === 'recovering') {
      streak.recoveryDaysLeft -= 1
      if (streak.recoveryDaysLeft <= 0) {
        streak.recoveryStatus = null; streak.recoveryDaysLeft = 0; streak.brokenDate = null
        const alreadyHasRecovered = streak.milestones.some(m => m.level === 'recovered')
        if (!alreadyHasRecovered) streak.milestones.push({ level: 'recovered', achievedAt: new Date().toISOString() })
      }
      streak.lastDate = today; set({ streak }); saveDataSync(STORAGE_KEYS.STREAK, streak)
      setTimeout(() => get().checkAchievements(), 300); return
    }
    if (streak.lastDate === yesterday || streak.lastDate === null) {
      streak.current += 1; streak.lastDate = today; streak.recoveryStatus = null; streak.recoveryDaysLeft = 0
    } else if (streak.lastDate === twoDaysAgo) {
      streak.recoveryStatus = 'recovering'; streak.recoveryDaysLeft = 2; streak.brokenDate = streak.lastDate; streak.lastDate = today
    } else {
      streak.current = 1; streak.lastDate = today; streak.recoveryStatus = null; streak.recoveryDaysLeft = 0; streak.brokenDate = null
    }
    if (streak.current > streak.longest) streak.longest = streak.current
    const MILESTONE_LEVELS = [3, 7, 14, 30, 60, 100]
    MILESTONE_LEVELS.forEach(level => {
      if (streak.current >= level && !streak.milestones.some(m => m.level === level)) {
        streak.milestones.push({ level, achievedAt: new Date().toISOString() })
      }
    })
    set({ streak }); saveDataSync(STORAGE_KEYS.STREAK, streak)
    setTimeout(() => get().checkAchievements(), 300)
  },

  getDisplayStreak: () => {
    const streak = get().streak
    if (streak.recoveryStatus === 'recovering') {
      return { displayCurrent: streak.current - 1, isRecovering: true, recoveryDaysLeft: streak.recoveryDaysLeft, message: `streak恢复中，再坚持${streak.recoveryDaysLeft}天回到完整streak！` }
    }
    return { displayCurrent: streak.current, isRecovering: false, recoveryDaysLeft: 0, message: null }
  },

  recoverStreak: () => {
    const streak = { ...get().streak }
    if (streak.recoveryStatus !== 'recovering') return
    streak.recoveryDaysLeft -= 1
    if (streak.recoveryDaysLeft <= 0) {
      streak.recoveryStatus = null; streak.recoveryDaysLeft = 0; streak.brokenDate = null
      const alreadyHasRecovered = streak.milestones.some(m => m.level === 'recovered')
      if (!alreadyHasRecovered) streak.milestones.push({ level: 'recovered', achievedAt: new Date().toISOString() })
    }
    set({ streak }); saveDataSync(STORAGE_KEYS.STREAK, streak)
    setTimeout(() => get().checkAchievements(), 300)
  },

  setDailyGoals: async (goals) => {
    const updated = { ...get().dailyGoals, ...goals }
    set({ dailyGoals: updated })
    saveDataSync(STORAGE_KEYS.DAILY_GOALS, updated)
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()
    try {
      await db.goals.put({ id: 'daily-goals', type: 'daily', ...updated, updatedAt: new Date().toISOString() })
      return { success: true }
    } catch (error) {
      console.warn('[DB] goals.put 失败:', error)
      return { success: false, error }
    }
  },
  getTodayGoalProgress: () => {
    const goals = get().dailyGoals
    const today = new Date().toDateString()
    const todayReviews = get().reviewLog.filter(l => new Date(l.timestamp).toDateString() === today).length
    const todayPomos = get().getTodayPomodoroCount()
    const todayNotes = get().notes.filter(n => new Date(n.createdAt).toDateString() === today).length
    const todayNewCards = get().flashcards.filter(c => new Date(c.createdAt).toDateString() === today).length
    return {
      review: { current: todayReviews, target: goals.reviewTarget, percent: Math.min(100, Math.round((todayReviews / Math.max(goals.reviewTarget, 1)) * 100)) },
      pomodoro: { current: todayPomos, target: goals.pomodoroTarget, percent: Math.min(100, Math.round((todayPomos / Math.max(goals.pomodoroTarget, 1)) * 100)) },
      note: { current: todayNotes, target: goals.noteTarget, percent: Math.min(100, Math.round((todayNotes / Math.max(goals.noteTarget, 1)) * 100)) },
      newCards: { current: todayNewCards, target: goals.newCardsTarget, percent: Math.min(100, Math.round((todayNewCards / Math.max(goals.newCardsTarget, 1)) * 100)) },
    }
  },

  _addStudyTime: (minutes) => {
    const today = toLocalDateKey()
    const studyTime = { ...get().studyTime }
    const previousMinutes = Number(studyTime[today]) || 0
    studyTime[today] = (studyTime[today] || 0) + minutes
    set({ studyTime })
    // 唯一落盘路径是下面的 studyDays.totalMinutes（Dexie）；
    // 不再同时写 localStorage——那会产生第二份副本，且配额满时静默失败（NCL-44）
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()
    updateStudyDay(today, previous => ({
      cardCount: Number(previous.cardCount) || 0,
      noteCount: Number(previous.noteCount) || 0,
      totalMinutes: Math.max(Number(previous.totalMinutes) || 0, previousMinutes) + minutes,
    })).catch(error => console.warn('[DB] studyDays.totalMinutes 保存失败:', error))
  },
  getTodayStudyMinutes: () => {
    const today = toLocalDateKey()
    return get().studyTime[today] || 0
  },
  getWeeklyStudyMinutes: () => {
    const result = Array(7).fill(0)
    const now = new Date()
    for (let i = 0; i < 7; i++) {
      const d = new Date(now); d.setDate(d.getDate() - (6 - i))
      const key = toLocalDateKey(d)
      result[i] = get().studyTime[key] || 0
    }
    return result
  },

  /** @legacy 番茄钟入口（非产品功能，见 docs/PRODUCT.md:57；仅为内部统计保留） */
  startPomodoro: (noteId = null) => {
    const session = { id: Date.now().toString(36) + Math.random().toString(36).slice(2), startTime: new Date().toISOString(), noteId, type: 'focus', duration: 25 }
    set({ activePomodoro: session })
  },
  stopPomodoro: (completed = false) => {
    const active = get().activePomodoro; if (!active) return
    const endTime = new Date().toISOString()
    const start = new Date(active.startTime)
    const end = new Date(endTime)
    const durationMinutes = Math.round((end - start) / 60000)
    if (completed && durationMinutes >= 5) {
      const sessions = [...get().pomodoroSessions, { ...active, endTime, durationMinutes, completed: true }].slice(-200)
      set({ pomodoroSessions: sessions, activePomodoro: null })
      saveDataSync(STORAGE_KEYS.POMODORO_LOG, sessions)
      get()._addStudyTime(durationMinutes)
      get()._recordStudyActivity()
      setTimeout(() => get().checkAchievements(), 200)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pomodoro-cycle-prompt', { detail: { pomodoroId: active.id, noteId: active.noteId, durationMinutes } }))
      }
    } else { set({ activePomodoro: null }) }
  },
  finishPomodoroWithCyclePrompt: () => {
    const activeCycles = get().getActiveCycles(); if (activeCycles.length === 0) return null
    const latestCycle = activeCycles[0]
    return get().getRecommendedNextStep(latestCycle.id)
  },
  getTodayPomodoroCount: () => {
    const today = new Date().toDateString()
    return get().pomodoroSessions.filter(s => new Date(s.startTime).toDateString() === today && s.completed).length
  },
  getTodayFocusMinutes: () => {
    const today = new Date().toDateString()
    return get().pomodoroSessions.filter(s => new Date(s.startTime).toDateString() === today && s.completed)
      .reduce((sum, s) => sum + (s.durationMinutes || 25), 0)
  },

  /** 从 IndexedDB 加载 */
  loadAnalyticsFromDB: async () => {
    try {
      const heatmapFromDB = {}
      const studyTimeFromDB = {}
      await db.studyDays.each(record => {
        heatmapFromDB[record.date] = record.cardCount ?? record.count ?? 0
        studyTimeFromDB[record.date] = record.totalMinutes ?? 0
      })
      const goals = await db.goals.toArray()
      // 番茄钟会话没有 Dexie 表（遗留设计），只存在 localStorage；用空数组回写状态就是数据丢失
      const storedPomodoroSessions = loadDataSync(STORAGE_KEYS.POMODORO_LOG)
      const sessions = Array.isArray(storedPomodoroSessions) ? storedPomodoroSessions : []
      const heatmapFromStorage = loadDataSync(STORAGE_KEYS.STUDY_HEATMAP) || {}
      const mergedHeatmap = { ...heatmapFromDB }
      const mergedStudyTime = { ...studyTimeFromDB }
      for (const [date, count] of Object.entries(heatmapFromStorage)) {
        mergedHeatmap[date] = Math.max(Number(mergedHeatmap[date]) || 0, Number(count) || 0)
      }
      const studyTimeFromStorage = loadDataSync(STORAGE_KEYS.STUDY_TIME) || {}
      for (const [date, minutes] of Object.entries(studyTimeFromStorage)) {
        mergedStudyTime[date] = Math.max(Number(mergedStudyTime[date]) || 0, Number(minutes) || 0)
      }

      // 一次性回填（NCL-44）：这两份数据过去同时写 Dexie 与 localStorage，现在只写 Dexie。
      // 若 localStorage 里存在比 DB 更大（或 DB 没有）的日期，先补进 studyDays 再清掉旧副本，
      // 否则停写之后这些历史天数会在下次加载时消失。
      const datesToBackfill = new Set()
      for (const [date, count] of Object.entries(heatmapFromStorage)) {
        if (Number(count) > (Number(heatmapFromDB[date]) || 0)) datesToBackfill.add(date)
      }
      for (const [date, minutes] of Object.entries(studyTimeFromStorage)) {
        if (Number(minutes) > (Number(studyTimeFromDB[date]) || 0)) datesToBackfill.add(date)
      }
      if (datesToBackfill.size > 0) {
        try {
          await db.transaction('rw', db.studyDays, async () => {
            for (const date of datesToBackfill) {
              const previous = await db.studyDays.get(date)
              await db.studyDays.put({
                ...previous,
                date,
                cardCount: Math.max(Number(previous?.cardCount) || 0, Number(mergedHeatmap[date]) || 0),
                totalMinutes: Math.max(Number(previous?.totalMinutes) || 0, Number(mergedStudyTime[date]) || 0),
                updatedAt: new Date().toISOString(),
              })
            }
          })
          try {
            localStorage.removeItem(STORAGE_KEYS.STUDY_HEATMAP)
            localStorage.removeItem(STORAGE_KEYS.STUDY_TIME)
          } catch { /* 隐私模式禁用 localStorage：忽略 */ }
        } catch (err) {
          // 回填失败就保留旧副本，下次加载再试，绝不让历史天数凭空消失
          console.warn('[DB] 统计历史回填失败，保留 localStorage 副本:', err)
        }
      }
      const savedGoals = loadDataSync(STORAGE_KEYS.DAILY_GOALS)
      const storedDailyGoals = goals.find(goal => goal.id === 'daily-goals') || goals.find(goal => goal.type === 'daily') || goals[0]
      set({
        studyHeatmap: mergedHeatmap,
        studyTime: mergedStudyTime,
        dailyGoals: savedGoals || storedDailyGoals || { reviewTarget: 20, pomodoroTarget: 4, noteTarget: 1, newCardsTarget: 5 },
        pomodoroSessions: sessions.length > 0 ? sessions : get().pomodoroSessions,
      })
      return { success: true, source: Object.keys(heatmapFromDB).length > 0 ? 'indexedDB' : 'fallback' }
    } catch (err) {
      console.warn('[DB] loadAnalyticsFromDB 失败:', err)
      return { success: false, error: err.message || '加载统计失败' }
    }
  },

  // ==================== Phase 2: 周目标 & 自主节点选择 ====================

  weeklyGoals: [],

  selectedDailyNode: null,

  addWeeklyGoal: (goal) => {
    const newGoal = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2),
      weekStart: getMonday(new Date()),
      text: goal.text || '',
      completed: false,
      createdAt: new Date().toISOString(),
      dailyNodes: goal.dailyNodes || [],
    }
    const updated = [...get().weeklyGoals, newGoal]
    set({ weeklyGoals: updated })
    db.weeklyGoals.put(newGoal).catch(err => console.warn('[DB] weeklyGoals.put 失败:', err))
    saveDataSync('studytrace_weekly_goals', updated)
    return newGoal
  },

  updateWeeklyGoal: (id, updates) => {
    const updated = get().weeklyGoals.map(g => g.id === id ? { ...g, ...updates } : g)
    set({ weeklyGoals: updated })
    const target = updated.find(g => g.id === id)
    if (target) db.weeklyGoals.put(target).catch(err => console.warn('[DB] weeklyGoals.put 失败:', err))
    saveDataSync('studytrace_weekly_goals', updated)
  },

  deleteWeeklyGoal: (id) => {
    const updated = get().weeklyGoals.filter(g => g.id !== id)
    set({ weeklyGoals: updated })
    db.weeklyGoals.delete(id).catch(err => console.warn('[DB] weeklyGoals.delete 失败:', err))
    saveDataSync('studytrace_weekly_goals', updated)
  },

  completeWeeklyGoal: (id) => {
    get().updateWeeklyGoal(id, { completed: true })
  },

  setDailyNode: (nodeId) => {
    const entry = { id: 'today', nodeId, date: toLocalDateKey() }
    set({ selectedDailyNode: entry })
    db.selectedDailyNode.put(entry).catch(err => console.warn('[DB] selectedDailyNode.put 失败:', err))
  },

  clearDailyNode: () => {
    set({ selectedDailyNode: null })
    db.selectedDailyNode.delete('today').catch(err => console.warn('[DB] selectedDailyNode.delete 失败:', err))
  },
})
