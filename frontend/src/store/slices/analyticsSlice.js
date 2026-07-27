/**
 * Analytics Slice — 统计分析
 * 从原 useStore.js 行 659-870 区域提取
 * 包含：studyHeatmap, streak, dailyGoals, studyTime 及所有相关 actions
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'

export const createAnalyticsSlice = (set, get) => ({
  // ==================== State ====================
  studyHeatmap: loadDataSync(STORAGE_KEYS.STUDY_HEATMAP) || {},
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
  pomodoroSessions: loadDataSync(STORAGE_KEYS.POMODORO_LOG) || [],
  activePomodoro: null,

  // ==================== Actions ====================
  _recordStudyActivity: () => {
    const today = new Date().toISOString().split('T')[0]
    const heatmap = { ...get().studyHeatmap }
    heatmap[today] = (heatmap[today] || 0) + 1
    set({ studyHeatmap: heatmap })
    saveDataSync(STORAGE_KEYS.STUDY_HEATMAP, heatmap)
    get()._updateStreak()
    setTimeout(() => get().checkAchievements(), 500)
    // 触发云同步
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()
  },
  getHeatmapData: () => get().studyHeatmap,

  _updateStreak: () => {
    const streak = { ...get().streak }
    const today = new Date().toISOString().split('T')[0]
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0]
    const twoDaysAgo = new Date(Date.now() - 2 * 86400000).toISOString().split('T')[0]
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

  setDailyGoals: (goals) => {
    const updated = { ...get().dailyGoals, ...goals }
    set({ dailyGoals: updated })
    saveDataSync(STORAGE_KEYS.DAILY_GOALS, updated)
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()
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
    const today = new Date().toISOString().split('T')[0]
    const studyTime = { ...get().studyTime }
    studyTime[today] = (studyTime[today] || 0) + minutes
    set({ studyTime })
    saveDataSync(STORAGE_KEYS.STUDY_TIME, studyTime)
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()
  },
  getTodayStudyMinutes: () => {
    const today = new Date().toISOString().split('T')[0]
    return get().studyTime[today] || 0
  },
  getWeeklyStudyMinutes: () => {
    const result = Array(7).fill(0)
    const now = new Date()
    for (let i = 0; i < 7; i++) {
      const d = new Date(now); d.setDate(d.getDate() - (6 - i))
      const key = d.toISOString().split('T')[0]
      result[i] = get().studyTime[key] || 0
    }
    return result
  },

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
      const studyDays = await db.studyDays.toArray()
      const goals = await db.goals.toArray()
      // Phase 2: 加载周目标
      const weeklyGoalsData = await db.weeklyGoals?.toArray().catch(() => [])
      const selectedNodeData = await db.selectedDailyNode?.toArray().catch(() => [])
      // studyHeatmap 格式转换：studyDays 数组 → { date: count } 对象
      let heatmapFromDB = {}
      if (studyDays.length > 0) {
        studyDays.forEach(d => { heatmapFromDB[d.date] = d.cardCount || d.totalMinutes || 0 })
      }
      set({
        studyHeatmap: Object.keys(heatmapFromDB).length > 0 ? heatmapFromDB : (loadDataSync(STORAGE_KEYS.STUDY_HEATMAP) || {}),
        dailyGoals: goals.length > 0 ? goals[0] : (loadDataSync(STORAGE_KEYS.DAILY_GOALS) || { reviewTarget: 20, pomodoroTarget: 4, noteTarget: 1, newCardsTarget: 5 }),
        pomodoroSessions: loadDataSync(STORAGE_KEYS.POMODORO_LOG) || [], // 番茄钟日志暂保留localStorage
        streak: (() => {
          const raw = loadDataSync(STORAGE_KEYS.STREAK) || { current: 0, longest: 0, lastDate: null }
          return { current: raw.current || 0, longest: raw.longest || 0, lastDate: raw.lastDate || null, protectedDays: raw.protectedDays ?? 1, recoveryStatus: raw.recoveryStatus || null, recoveryDaysLeft: raw.recoveryDaysLeft || 0, brokenDate: raw.brokenDate || null, milestones: raw.milestones || [] }
        })(),
        studyTime: loadDataSync(STORAGE_KEYS.STUDY_TIME) || {}, // studyTime暂保留localStorage
        // Phase 2
        weeklyGoals: weeklyGoalsData || [],
        selectedDailyNode: selectedNodeData.length > 0 ? selectedNodeData[0] : null,
      })
    } catch (err) {
      console.warn('[DB] loadAnalyticsFromDB 失败:', err)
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
    const entry = { id: 'today', nodeId, date: new Date().toISOString().split('T')[0] }
    set({ selectedDailyNode: entry })
    db.selectedDailyNode.put(entry).catch(err => console.warn('[DB] selectedDailyNode.put 失败:', err))
  },

  clearDailyNode: () => {
    set({ selectedDailyNode: null })
    db.selectedDailyNode.delete('today').catch(err => console.warn('[DB] selectedDailyNode.delete 失败:', err))
  },
})

/** 获取周一 ISO 日期 */
function getMonday(date) {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  return d.toISOString().split('T')[0]
}
