/**
 * Flow Slice — 心流引擎管理
 * 心流会话、能量档案、习惯强度、九维心流指标
 */
import { saveDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { calculateFlowScore, estimateEnergyLevel, calculateHabitStrength, getHabitLevel, calculateFlowChannel } from '../../utils/flowScorer.js'
import { calibratePTWithFlow } from '../../utils/bktFormulas.js'
import ADAPTIVE_CONFIG from '../../config/env.js'

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2)
}

export const createFlowSlice = (set, get) => ({
  // ==================== State ====================
  currentFlowSession: null,           // Active flow session
  flowSessions: [],                   // Historical sessions
  flowSnapshots: [],                  // 5-min snapshots for current session
  energyProfile: null,                // Today's energy profile
  habitStrength: null,                // Today's habit strength
  flowViewMode: 'pre',                // 'pre' | 'during' | 'post'
  focusUIVisible: true,               // Minimal mode: fade after 5s
  isInFlowMode: false,

  // ==================== Flow Session ====================

  /**
   * Start a new flow session
   * @param {'25min' | '45min' | '90min'} mode
   * @param {string} [nodeId] - recommended node to study
   * @param {number} [energyLevel] - self-assessed energy 1-5
   */
  startFlowSession: (mode = '25min', nodeId = null, energyLevel = 3) => {
    const session = {
      id: generateId(),
      mode,
      startedAt: new Date().toISOString(),
      completed: false,
      totalDurationMin: 0,
      clearGoal: 0,
      immediateFeedback: 0,
      challengeSkillBalance: 0,
      concentration: 0,
      senseOfControl: 0,
      lossOfSelfConsciousness: 0,
      timeDistortion: 0,
      intrinsicReward: 0,
      absorption: 0,
      flowScore: 0,
      flowScoreWeights: [...ADAPTIVE_CONFIG.FLOW_WEIGHTS],
      recommendedNodeId: nodeId,
      learnedNodeIds: nodeId ? [nodeId] : [],
      energyLevelBefore: energyLevel,
      distractions: [],
      aiSuggestion: null,
    }

    set({
      currentFlowSession: session,
      flowViewMode: 'during',
      focusUIVisible: true,
      flowSnapshots: [],
      isInFlowMode: true,
    })

    // Auto-fade timer for minimal mode
    setTimeout(() => {
      const state = get()
      if (state.flowViewMode === 'during' && state.focusUIVisible) {
        set({ focusUIVisible: false })
      }
    }, ADAPTIVE_CONFIG.FOCUS_FADE_DELAY)

    return session
  },

  /**
   * Record a flow snapshot (every 5 minutes)
   */
  recordFlowSnapshot: (metrics = {}) => {
    const { currentFlowSession, flowSnapshots } = get()
    if (!currentFlowSession) return null

    const snapshot = {
      id: generateId(),
      sessionId: currentFlowSession.id,
      timestamp: new Date().toISOString(),
      metrics: {
        clearGoal: metrics.clearGoal ?? 0,
        immediateFeedback: metrics.immediateFeedback ?? 0,
        challengeSkillBalance: metrics.challengeSkillBalance ?? 0,
        concentration: metrics.concentration ?? 0,
        senseOfControl: metrics.senseOfControl ?? 0,
        lossOfSelfConsciousness: metrics.lossOfSelfConsciousness ?? 0,
        timeDistortion: metrics.timeDistortion ?? 0,
        intrinsicReward: metrics.intrinsicReward ?? 0,
        absorption: metrics.absorption ?? 0,
      },
    }

    const updatedSnapshots = [...flowSnapshots, snapshot]
    set({ flowSnapshots: updatedSnapshots })

    return snapshot
  },

  /**
   * Update a single flow metric on current session
   */
  updateFlowMetric: (metric, value) => {
    const { currentFlowSession } = get()
    if (!currentFlowSession) return

    const validMetrics = [
      'clearGoal', 'immediateFeedback', 'challengeSkillBalance',
      'concentration', 'senseOfControl', 'lossOfSelfConsciousness',
      'timeDistortion', 'intrinsicReward', 'absorption',
    ]

    if (!validMetrics.includes(metric)) return

    const updatedSession = { ...currentFlowSession, [metric]: Math.max(0, Math.min(10, value)) }
    set({ currentFlowSession: updatedSession })
  },

  /**
   * Record a distraction during flow session
   */
  recordDistraction: (type = 'other') => {
    const { currentFlowSession } = get()
    if (!currentFlowSession) return

    const distractions = [...(currentFlowSession.distractions || [])]
    const existing = distractions.find(d => d.type === type)

    if (existing) {
      existing.count += 1
    } else {
      distractions.push({ type, count: 1 })
    }

    set({
      currentFlowSession: { ...currentFlowSession, distractions },
      focusUIVisible: true, // Show UI on distraction
    })
  },

  /**
   * End current flow session, calculate score
   */
  endFlowSession: () => {
    const { currentFlowSession, flowSnapshots } = get()
    if (!currentFlowSession) return null

    // Aggregate metrics from snapshots
    const aggregatedMetrics = {
      clearGoal: 0, immediateFeedback: 0, challengeSkillBalance: 0,
      concentration: 0, senseOfControl: 0, lossOfSelfConsciousness: 0,
      timeDistortion: 0, intrinsicReward: 0, absorption: 0,
    }

    if (flowSnapshots.length > 0) {
      const keys = Object.keys(aggregatedMetrics)
      keys.forEach(key => {
        const sum = flowSnapshots.reduce((s, snap) => s + (snap.metrics[key] || 0), 0)
        aggregatedMetrics[key] = Math.round((sum / flowSnapshots.length) * 10) / 10
      })
    } else {
      // Use current session metrics directly
      const keys = Object.keys(aggregatedMetrics)
      keys.forEach(key => {
        aggregatedMetrics[key] = currentFlowSession[key] || 5
      })
    }

    // Calculate flow score
    const flowScore = calculateFlowScore(aggregatedMetrics, currentFlowSession.flowScoreWeights)

    // Calculate actual duration
    const startTime = new Date(currentFlowSession.startedAt).getTime()
    const endTime = Date.now()
    const totalDurationMin = Math.round((endTime - startTime) / 60000)

    const completedSession = {
      ...currentFlowSession,
      ...aggregatedMetrics,
      flowScore,
      endedAt: new Date().toISOString(),
      completed: true,
      totalDurationMin,
    }

    const updatedSessions = [...get().flowSessions, completedSession].slice(-100)

    set({
      currentFlowSession: null,
      flowSessions: updatedSessions,
      flowSnapshots: [],
      flowViewMode: 'post',
      isInFlowMode: false,
      focusUIVisible: true,
    })

    // Persist to DB
    db.flowSessions.put(completedSession).catch(err =>
      console.warn('[DB] flowSessions.put 失败:', err)
    )

    // Persist snapshots
    if (flowSnapshots.length > 0) {
      db.flowSnapshots.bulkPut(flowSnapshots).catch(err =>
        console.warn('[DB] flowSnapshots.bulkPut 失败:', err)
      )
    }

    // Trigger collaboration: calibrate BKT with flow score
    const learnedNodeIds = completedSession.learnedNodeIds || []
    if (learnedNodeIds.length > 0 && get().calibrateWithFlow) {
      learnedNodeIds.forEach(nodeId => {
        get().calibrateWithFlow(nodeId, flowScore)
      })
    }

    // Update habit strength
    get().updateHabitStrength()

    // 触发云同步
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()

    return completedSession
  },

  /**
   * Calculate flow score (pure function, also used standalone)
   */
  calculateFlowScore: (session) => {
    const metrics = {
      clearGoal: session.clearGoal || 0,
      immediateFeedback: session.immediateFeedback || 0,
      challengeSkillBalance: session.challengeSkillBalance || 0,
      concentration: session.concentration || 0,
      senseOfControl: session.senseOfControl || 0,
      lossOfSelfConsciousness: session.lossOfSelfConsciousness || 0,
      timeDistortion: session.timeDistortion || 0,
      intrinsicReward: session.intrinsicReward || 0,
      absorption: session.absorption || 0,
    }
    return calculateFlowScore(metrics, session.flowScoreWeights)
  },

  // ==================== Energy Profile ====================

  /**
   * Set energy level for current time slot
   */
  setEnergyLevel: (level) => {
    const now = new Date()
    const hour = now.getHours()
    const date = now.toISOString().split('T')[0]

    let timeSlot = 'morning'
    if (hour >= 12 && hour < 18) timeSlot = 'afternoon'
    else if (hour >= 18) timeSlot = 'evening'

    const profile = get().energyProfile || {
      id: generateId(),
      date,
      sessionCount: 0,
      avgFlowScore: 0,
      interruptionRate: 0,
    }

    const timeSlotKey = `${timeSlot}Level`
    const updatedProfile = {
      ...profile,
      [timeSlotKey]: Math.max(1, Math.min(5, level)),
      date,
    }

    set({ energyProfile: updatedProfile })

    db.energyProfile.put(updatedProfile).catch(err =>
      console.warn('[DB] energyProfile.put 失败:', err)
    )

    saveDataSync(STORAGE_KEYS.ENERGY_PROFILE, updatedProfile)

    // 触发云同步
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()
  },

  /**
   * Get current energy level based on time of day
   */
  getCurrentEnergyLevel: () => {
    const { energyProfile } = get()
    const now = new Date()
    const hour = now.getHours()

    if (!energyProfile) {
      return estimateEnergyLevel()
    }

    if (hour < 12) return energyProfile.morningLevel || estimateEnergyLevel()
    if (hour < 18) return energyProfile.afternoonLevel || estimateEnergyLevel()
    return energyProfile.eveningLevel || estimateEnergyLevel()
  },

  /**
   * Get energy curve for today
   */
  getEnergyCurve: () => {
    const { energyProfile } = get()
    if (!energyProfile) {
      return {
        morning: estimateEnergyLevel(new Date(new Date().setHours(8, 0, 0))),
        afternoon: estimateEnergyLevel(new Date(new Date().setHours(14, 0, 0))),
        evening: estimateEnergyLevel(new Date(new Date().setHours(20, 0, 0))),
      }
    }

    return {
      morning: energyProfile.morningLevel || 3,
      afternoon: energyProfile.afternoonLevel || 3,
      evening: energyProfile.eveningLevel || 3,
    }
  },

  // ==================== Habit Strength ====================

  /**
   * Update habit strength based on current state
   */
  updateHabitStrength: () => {
    const { flowSessions, habitStrength: currentHabit } = get()

    // Calculate streak from flow sessions
    const uniqueDays = new Set()
    flowSessions.forEach(s => {
      if (s.completed && s.startedAt) {
        uniqueDays.add(s.startedAt.split('T')[0])
      }
    })

    const streakDays = uniqueDays.size
    const breakDays = Math.max(0, 7 - streakDays) // simple heuristic

    // Calculate path completion rate
    const completedPaths = flowSessions.filter(s => s.completed && s.learnedNodeIds?.length > 0).length
    const totalPaths = Math.max(1, flowSessions.length)
    const pathCompletionRate = completedPaths / totalPaths

    const habitScore = calculateHabitStrength(streakDays, breakDays, pathCompletionRate)
    const level = getHabitLevel(habitScore)

    const updatedHabit = {
      id: currentHabit?.id || generateId(),
      date: new Date().toISOString().split('T')[0],
      streakDays,
      breakDays,
      habitScore,
      pathCompletionRate,
      level,
    }

    set({ habitStrength: updatedHabit })

    db.habitStrength.put(updatedHabit).catch(err =>
      console.warn('[DB] habitStrength.put 失败:', err)
    )

    // 触发云同步
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()
  },

  getHabitLevel: () => {
    const { habitStrength } = get()
    if (!habitStrength) return 'new'
    return habitStrength.level || 'new'
  },

  // ==================== Collaboration ====================

  /**
   * Get flow score for BKT calibration
   * Returns latest session's flow score
   */
  getFlowScoreForBKT: () => {
    const { flowSessions } = get()
    if (flowSessions.length === 0) return null
    const latest = flowSessions[flowSessions.length - 1]
    return latest.flowScore || null
  },

  /**
   * Get energy filter for path recommendations
   */
  getEnergyFilterForPath: () => {
    const energyLevel = get().getCurrentEnergyLevel()
    const energyMap = ADAPTIVE_CONFIG.ENERGY_DIFFICULTY_MAP
    return energyMap[energyLevel] || [2, 3, 4]
  },

  // ==================== Phase 3: Flow Channel ====================

  /**
   * 获取心流通道调节建议
   * 综合 BKT 数据 + flowScore + energyLevel
   */
  getFlowChannelAdjustment: (nodeId) => {
    const { flowSessions } = get()
    // 获取最近 P(L) 变化值（跨 slice 调用 bktSlice）
    const deltas = get().getRecentPLDelta ? get().getRecentPLDelta(nodeId, 5) : []

    // 计算最近 flowScore 平均值
    const recentSessions = (flowSessions || []).slice(-5)
    const avgFlowScore = recentSessions.length > 0
      ? recentSessions.reduce((s, sess) => s + (sess.flowScore || 0), 0) / recentSessions.length
      : 50

    // 获取当前能量等级
    const energyLevel = get().getCurrentEnergyLevel ? get().getCurrentEnergyLevel() : 3

    return calculateFlowChannel(deltas, avgFlowScore, energyLevel)
  },

  /**
   * 注册真实用户心流自评（替代 Math.random 模拟数据）
   */
  submitFlowSelfAssessment: (metrics) => {
    const session = get().currentFlowSession
    if (!session) return
    // 更新当前 session 的各维度
    Object.entries(metrics).forEach(([key, value]) => {
      if (typeof value === 'number') {
        get().updateFlowMetric(key, Math.max(0, Math.min(10, value)))
      }
    })
    // 同时记录一个 snapshot
    get().recordFlowSnapshot(metrics)
  },

  // ==================== Phase 4: 习惯仪式 ====================

  rituals: [],

  /** 创建仪式 */
  createRitual: (ritual) => {
    const newRitual = {
      id: generateId(),
      prompt: ritual.prompt || '',
      timeSlot: ritual.timeSlot || '',
      location: ritual.location || '',
      action: ritual.action || '',
      durationMin: ritual.durationMin || 25,
      motivation: ritual.motivation || '',
      active: true,
      streak: 0,
      lastTriggered: null,
      createdAt: new Date().toISOString(),
    }
    const updated = [...get().rituals, newRitual]
    set({ rituals: updated })
    db.rituals.put(newRitual).catch(err => console.warn('[DB] rituals.put 失败:', err))
    return newRitual
  },

  /** 更新仪式 */
  updateRitual: (id, updates) => {
    const updated = get().rituals.map(r => r.id === id ? { ...r, ...updates } : r)
    set({ rituals: updated })
    const target = updated.find(r => r.id === id)
    if (target) db.rituals.put(target).catch(err => console.warn('[DB] rituals.put 失败:', err))
  },

  /** 删除仪式 */
  deleteRitual: (id) => {
    const updated = get().rituals.filter(r => r.id !== id)
    set({ rituals: updated })
    db.rituals.delete(id).catch(err => console.warn('[DB] rituals.delete 失败:', err))
  },

  /** 触发仪式（记录完成） */
  triggerRitual: (id) => {
    const ritual = get().rituals.find(r => r.id === id)
    if (!ritual) return
    const now = new Date().toISOString()
    const today = now.split('T')[0]
    const lastDate = ritual.lastTriggered ? ritual.lastTriggered.split('T')[0] : null
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0]
    const streak = lastDate === today ? ritual.streak : (lastDate === yesterday ? ritual.streak + 1 : 1)

    get().updateRitual(id, {
      lastTriggered: now,
      streak,
    })

    // 记录完成
    db.ritualCompletions.put({
      id: generateId(),
      ritualId: id,
      completedAt: now,
    }).catch(err => console.warn('[DB] ritualCompletions.put 失败:', err))
  },

  /** 获取当前时段应触发的仪式 */
  getDueRituals: () => {
    const now = new Date()
    const hour = now.getHours()
    const currentSlot = `${String(hour).padStart(2, '0')}:00`
    return get().rituals.filter(r => {
      if (!r.active) return false
      const ritualHour = parseInt(r.timeSlot?.split(':')[0])
      if (isNaN(ritualHour)) return false
      return Math.abs(ritualHour - hour) <= 1
    })
  },

  // ==================== Persistence ====================

  loadFlowFromDB: async () => {
    try {
      const sessions = await db.flowSessions.toArray()
      const snapshots = await db.flowSnapshots.toArray()
      const energy = await db.energyProfile.toArray()
      const habit = await db.habitStrength.toArray()
      const ritualsData = await db.rituals?.toArray().catch(() => [])

      set({
        flowSessions: sessions.length > 0 ? sessions : [],
        flowSnapshots: snapshots.length > 0 ? snapshots : [],
        energyProfile: energy.length > 0 ? energy[energy.length - 1] : null,
        habitStrength: habit.length > 0 ? habit[habit.length - 1] : null,
        rituals: ritualsData || [],
      })
    } catch (err) {
      console.warn('[DB] loadFlowFromDB 失败:', err)
    }
  },
})
