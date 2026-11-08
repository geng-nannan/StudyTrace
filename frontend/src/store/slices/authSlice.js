/**
 * Auth Slice — 云账号认证与同步管理
 * 管理 Supabase 用户登录/注册/登出 及 云端数据同步
 */
import { supabase, isSupabaseReady, isOnline } from '../../lib/supabase.js'
import { saveDataSync, loadDataSync } from '../../utils/storage.js'
import {
  evaluatePassword,
  recoveryReducer,
  RECOVERY_INITIAL_STATE,
  classifyRecoveryError,
} from '../../utils/passwordRecovery.js'

/** 同步去抖定时器 */
let syncTimer = null
const SYNC_DEBOUNCE_MS = 2000

/** 同步时间戳存储 key */

export const createAuthSlice = (set, get) => ({
  // ==================== State ====================
  supabaseUser: null,            // { id, email } | null
  authLoading: true,             // 初始化时检查 session
  authInitStatus: 'idle',        // idle | loading | ready
  authError: null,               // 错误信息
  syncStatus: 'idle',            // 'idle' | 'syncing' | 'error' | 'offline'
  lastSyncAt: loadDataSync('smartstudy_last_sync_at') || null,

  // ST-P0-05 密码重置闭环：idle|requesting|sent|ready|submitting|updated|expired|error
  authRecovery: { ...RECOVERY_INITIAL_STATE },

  // ==================== Auth Actions ====================

  /**
   * 应用启动时初始化认证状态
   * 检查 Supabase 是否有现存 session
   */
  initAuth: async () => {
    if (get().authInitStatus === 'loading' || get().authInitStatus === 'ready') {
      return
    }
    set({ authInitStatus: 'loading' })

    if (!isSupabaseReady()) {
      set({ authLoading: false, authInitStatus: 'ready', syncStatus: 'offline' })
      return
    }

    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (session?.user) {
        set({
          supabaseUser: { id: session.user.id, email: session.user.email },
          authLoading: false,
        })
        // 有 session → 拉取云端数据
        await get().pullFromCloud()
      } else {
        set({ authLoading: false })
      }
    } catch (err) {
      console.error('[Auth] initAuth 失败:', err)
      set({ authLoading: false, syncStatus: 'error' })
    }

    // 监听认证状态变更
    supabase.auth.onAuthStateChange(async (event, session) => {
      console.log('[Auth] 状态变更:', event)
      if (event === 'PASSWORD_RECOVERY') {
        // ST-P0-05：邮件回跳兑换出 recovery 会话。此时用户「已登录但只能改密码」，
        // 不拉取云端数据（那会把未改密状态当成正常登录）。
        get().beginPasswordRecovery(session?.user?.email ?? null)
        return
      }
      if (event === 'USER_UPDATED') {
        // 改密成功：Supabase 不会同时发 SIGNED_IN，这里同步本地会话主体
        if (session?.user) {
          set({ supabaseUser: { id: session.user.id, email: session.user.email } })
        }
        return
      }
      if (event === 'SIGNED_IN' && session?.user) {
        if (get().authRecovery?.status !== 'idle') {
          // 恢复会话期间不当作正常登录，避免把用户带进主应用
          return
        }
        set({
          supabaseUser: { id: session.user.id, email: session.user.email },
          authError: null,
        })
        await get().pullFromCloud()
      } else if (event === 'SIGNED_OUT') {
        set({ supabaseUser: null })
      } else if (event === 'TOKEN_REFRESHED' && session?.user) {
        set({
          supabaseUser: { id: session.user.id, email: session.user.email },
        })
      }
    })

    // 监听网络状态
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        if (get().supabaseUser) {
          set({ syncStatus: 'idle' })
          get().pullFromCloud()
        }
      })
      window.addEventListener('offline', () => {
        set({ syncStatus: 'offline' })
      })
    }

    set({ authInitStatus: 'ready' })
  },

  /** 注册新用户 */
  signUp: async (email, password) => {
    if (!isSupabaseReady()) {
      set({ authError: '云服务未配置，请联系管理员' })
      return { success: false, error: '云服务未配置' }
    }

    set({ authLoading: true, authError: null })
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password: password.trim(),
      })

      if (error) throw error

      // 如果开启了邮箱验证，用户需要验证后才能登录
      if (data.user && data.session) {
        // 邮箱验证关闭时直接登录
        set({
          supabaseUser: { id: data.user.id, email: data.user.email },
          authLoading: false,
        })
        // 本地数据首次关联到云端
        await get().linkLocalToCloud()
        return { success: true }
      } else {
        set({ authLoading: false })
        return {
          success: true,
          needsConfirmation: true,
          message: '注册成功！请检查邮箱并点击确认链接。',
        }
      }
    } catch (err) {
      console.error('[Auth] signUp 失败:', err)
      set({ authLoading: false, authError: translateAuthError(err) })
      return { success: false, error: translateAuthError(err) }
    }
  },

  /** 登录 */
  signIn: async (email, password) => {
    if (!isSupabaseReady()) {
      set({ authError: '云服务未配置，请联系管理员' })
      return { success: false, error: '云服务未配置' }
    }

    set({ authLoading: true, authError: null })
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: password.trim(),
      })

      if (error) throw error

      set({
        supabaseUser: { id: data.user.id, email: data.user.email },
        authLoading: false,
      })
      return { success: true }
    } catch (err) {
      console.error('[Auth] signIn 失败:', err)
      set({ authLoading: false, authError: translateAuthError(err) })
      return { success: false, error: translateAuthError(err) }
    }
  },

  /** 登出 */
  signOut: async () => {
    if (!isSupabaseReady()) return

    try {
      await supabase.auth.signOut()
      set({ supabaseUser: null, syncStatus: 'idle', authError: null })
    } catch (err) {
      console.error('[Auth] signOut 失败:', err)
    }
  },

  /**
   * 发送密码重置邮件
   *
   * ST-P0-05：redirectTo 指向 /auth?type=recovery；Supabase 会把 recovery token 放在 URL hash 里，
   * 由客户端（detectSessionInUrl: true）兑换成会话并发出 PASSWORD_RECOVERY。
   * 这里只记录状态与邮箱，不记录 token。
   */
  resetPassword: async (email) => {
    if (!isSupabaseReady()) {
      set({ authRecovery: recoveryReducer(get().authRecovery, { type: 'REQUEST_FAIL', error: '云服务未配置' }) })
      return { success: false, error: '云服务未配置' }
    }

    const normalizedEmail = String(email || '').trim()
    if (!normalizedEmail) {
      return { success: false, error: '请输入邮箱地址' }
    }

    set({ authRecovery: recoveryReducer(get().authRecovery, { type: 'REQUEST' }) })
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: window.location.origin + '/auth?reset=true',
      })
      if (error) throw error

      set({ authRecovery: recoveryReducer(get().authRecovery, { type: 'REQUEST_OK', email: normalizedEmail }) })
      return { success: true }
    } catch (err) {
      console.warn('[Auth] resetPassword 失败')
      const { message } = classifyRecoveryError(err)
      set({ authRecovery: recoveryReducer(get().authRecovery, { type: 'REQUEST_FAIL', error: message }) })
      return { success: false, error: message }
    }
  },

  /** 进入恢复模式（PASSWORD_RECOVERY 事件 / 页面判定到 recovery 回跳时调用） */
  beginPasswordRecovery: (email = null) => {
    set({
      authRecovery: { ...recoveryReducer(get().authRecovery, { type: 'RECOVERY_READY' }), email: email || get().authRecovery?.email || null },
    })
  },

  /** 标记恢复链接无效或过期 */
  markPasswordRecoveryExpired: (error = null) => {
    set({ authRecovery: recoveryReducer(get().authRecovery, { type: 'LINK_EXPIRED', error }) })
  },

  /** 结束恢复模式（回到普通登录态语义） */
  endPasswordRecovery: () => {
    set({ authRecovery: recoveryReducer(get().authRecovery, { type: 'RESET' }) })
  },

  /**
   * 用当前恢复会话设置新密码
   *
   * 前置：PASSWORD_RECOVERY 已兑换出会话（否则 Supabase 返回 Auth session missing）。
   * 约束：密码只作为 updateUser 参数传递，不写 localStorage / 不进 console / 不进 URL。
   * @returns {Promise<{success: boolean, error?: string, expired?: boolean}>}
   */
  updatePassword: async (newPassword, confirmPassword) => {
    const state = get()
    // 重复提交：已在进行中直接拒绝，不产生第二个请求
    if (state.authRecovery?.status === 'submitting') {
      return { success: false, error: '正在保存，请稍候' }
    }

    if (!isSupabaseReady()) {
      return { success: false, error: '云服务未配置' }
    }

    const password = typeof newPassword === 'string' ? newPassword : ''
    if (typeof confirmPassword === 'string' && password !== confirmPassword) {
      set({ authRecovery: recoveryReducer(state.authRecovery, { type: 'UPDATE_FAIL', error: '两次输入的密码不一致' }) })
      return { success: false, error: '两次输入的密码不一致' }
    }

    const strength = evaluatePassword(password)
    if (!strength.ok) {
      const message = `密码强度不足：${strength.reasons.join('，')}`
      set({ authRecovery: recoveryReducer(state.authRecovery, { type: 'UPDATE_FAIL', error: message }) })
      return { success: false, error: message }
    }

    set({ authRecovery: recoveryReducer(state.authRecovery, { type: 'UPDATE_START' }) })
    try {
      const { data, error } = await supabase.auth.updateUser({ password })
      if (error) {
        const classified = classifyRecoveryError(error)
        set({
          authRecovery: recoveryReducer(get().authRecovery, classified.expired
            ? { type: 'LINK_EXPIRED', error: classified.message }
            : { type: 'UPDATE_FAIL', error: classified.message }),
        })
        return { success: false, error: classified.message, expired: classified.expired }
      }

      set({ authRecovery: recoveryReducer(get().authRecovery, { type: 'UPDATE_OK' }) })
      if (data?.user) {
        set({ supabaseUser: { id: data.user.id, email: data.user.email } })
      }
      return { success: true }
    } catch (err) {
      console.warn('[Auth] updatePassword 失败')
      const { message, expired } = classifyRecoveryError(err)
      set({
        authRecovery: recoveryReducer(get().authRecovery, expired
          ? { type: 'LINK_EXPIRED', error: message }
          : { type: 'UPDATE_FAIL', error: message }),
      })
      return { success: false, error: message, expired }
    }
  },

  // ==================== Sync Actions ====================

  /**
   * 从云端拉取数据并合并到本地
   * 策略：云端优先（pull 时以云端数据覆盖本地对应字段）
   */
  pullFromCloud: async () => {
    const { supabaseUser } = get()
    if (!supabaseUser || !isSupabaseReady() || !isOnline()) return

    set({ syncStatus: 'syncing' })
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', supabaseUser.id)
        .single()

      if (error) throw error
      if (!data) {
        set({ syncStatus: 'idle' })
        return
      }

      // 合并云端数据到本地
      applyCloudData(set, get, data)

      const now = new Date().toISOString()
      set({ lastSyncAt: now, syncStatus: 'idle' })
    } catch (err) {
      console.error('[Auth] pullFromCloud 失败:', err)
      set({ syncStatus: 'error' })
    }
  },

  /**
   * 将本地数据推送到云端
   * 异步执行，不阻塞用户操作
   */
  pushToCloud: async () => {
    const { supabaseUser } = get()
    if (!supabaseUser || !isSupabaseReady() || !isOnline()) return

    try {
      const payload = buildCloudPayload(get)
      payload.id = supabaseUser.id
      payload.updated_at = new Date().toISOString()

      const { error } = await supabase
        .from('profiles')
        .upsert(payload, { onConflict: 'id' })

      if (error) throw error

      const now = new Date().toISOString()
      set({ lastSyncAt: now, syncStatus: 'idle' })
    } catch (err) {
      console.error('[Auth] pushToCloud 失败:', err)
      set({ syncStatus: 'error' })
    }
  },

  /**
   * 首次关联：将本地数据推送到新创建的云账号
   */
  linkLocalToCloud: async () => {
    const { supabaseUser } = get()
    if (!supabaseUser || !isSupabaseReady()) return

    try {
      const payload = buildCloudPayload(get)
      payload.id = supabaseUser.id
      payload.updated_at = new Date().toISOString()

      await supabase.from('profiles').upsert(payload, { onConflict: 'id' })

      set({ lastSyncAt: new Date().toISOString() })
      console.log('[Auth] 本地数据已关联到云账号')
    } catch (err) {
      console.error('[Auth] linkLocalToCloud 失败:', err)
    }
  },

  /**
   * 手动触发同步
   */
  manualSync: async () => {
    await get().pushToCloud()
    await get().pullFromCloud()
  },

  /**
   * 去抖同步触发器
   * 在数据变更后调用，2秒内多次调用只触发一次同步
   */
  triggerDebouncedSync: () => {
    if (syncTimer) clearTimeout(syncTimer)
    syncTimer = setTimeout(() => {
      get().pushToCloud()
    }, SYNC_DEBOUNCE_MS)
  },
})

// ==================== 辅助函数 ====================

/**
 * 从 Zustand state 构建云端 payload
 */
function buildCloudPayload(get) {
  const state = get()
  return {
    // 用户画像
    name: state.userProfile?.name || '',
    grade: state.userProfile?.grade || '',
    subject: state.userProfile?.subject || '',
    motto: state.userProfile?.motto || '',

    // 学习统计
    streak_current: state.streak?.current || 0,
    streak_longest: state.streak?.longest || 0,
    streak_last_date: state.streak?.lastDate || null,
    streak_milestones: state.streak?.milestones || [],
    study_time: state.studyTime || {},
    study_heatmap: state.studyHeatmap || {},

    // 每日目标
    review_target: state.dailyGoals?.reviewTarget ?? 20,
    pomodoro_target: state.dailyGoals?.pomodoroTarget ?? 4,
    note_target: state.dailyGoals?.noteTarget ?? 1,
    new_cards_target: state.dailyGoals?.newCardsTarget ?? 5,

    // 成就
    unlocked_achievement_ids: state.achievements || [],
    unlocked_achievements_list: (state.unlockedAchievements || []).slice(-50),

    // 能量档案
    energy_profile: state.energyProfile || {},

    // 习惯强度
    habit_strength: state.habitStrength || {},
    // 注意：云同步仅上传 pullFromCloud 能完整回填的字段（画像/统计/目标/成就/能量/习惯）。
    // 番茄钟、心流、考试等派生统计可由本地数据随时重算，不再上传，避免 push/pull 不对称。
  }
}

/**
 * 从云端数据应用到本地 Zustand state
 */
function applyCloudData(set, get, data) {
  const state = get()

  // 用户画像
  if (data.name || data.grade || data.subject || data.motto) {
    const localProfile = state.userProfile || {}
    set({
      userProfile: {
        name: data.name || localProfile.name || '',
        grade: data.grade || localProfile.grade || '',
        subject: data.subject || localProfile.subject || '',
        motto: data.motto || localProfile.motto || '',
      },
    })
    saveDataSync('smartstudy_user_profile', get().userProfile)
  }

  // Streak
  if (data.streak_current !== undefined || data.streak_longest !== undefined) {
    const currentStreak = {
      current: data.streak_current ?? state.streak?.current ?? 0,
      longest: data.streak_longest ?? state.streak?.longest ?? 0,
      lastDate: data.streak_last_date || state.streak?.lastDate || null,
      milestones: data.streak_milestones || state.streak?.milestones || [],
      protectedDays: state.streak?.protectedDays ?? 1,
      recoveryStatus: state.streak?.recoveryStatus || null,
      recoveryDaysLeft: state.streak?.recoveryDaysLeft || 0,
      brokenDate: state.streak?.brokenDate || null,
    }
    set({ streak: currentStreak })
    saveDataSync('smartstudy_streak_v2', currentStreak)
  }

  // Study time / heatmap
  if (data.study_time && Object.keys(data.study_time).length > 0) {
    set({ studyTime: data.study_time })
    saveDataSync('smartstudy_study_time_v2', data.study_time)
  }
  if (data.study_heatmap && Object.keys(data.study_heatmap).length > 0) {
    set({ studyHeatmap: data.study_heatmap })
    saveDataSync('smartstudy_study_heatmap', data.study_heatmap)
  }

  // 每日目标
  if (data.review_target !== undefined) {
    const goals = {
      reviewTarget: data.review_target ?? 20,
      pomodoroTarget: data.pomodoro_target ?? 4,
      noteTarget: data.note_target ?? 1,
      newCardsTarget: data.new_cards_target ?? 5,
    }
    set({ dailyGoals: goals })
    saveDataSync('smartstudy_daily_goals', goals)
  }

  // 成就
  if (data.unlocked_achievement_ids?.length) {
    set({ achievements: data.unlocked_achievement_ids })
    saveDataSync('smartstudy_achievements', data.unlocked_achievement_ids)
  }
  if (data.unlocked_achievements_list?.length) {
    set({ unlockedAchievements: data.unlocked_achievements_list })
    saveDataSync('smartstudy_unlocked_list', data.unlocked_achievements_list)
  }

  // 能量档案
  if (data.energy_profile && Object.keys(data.energy_profile).length > 0) {
    set({ energyProfile: data.energy_profile })
    saveDataSync('smartstudy_energy_profile_v1', data.energy_profile)
  }

  // 习惯强度
  if (data.habit_strength && Object.keys(data.habit_strength).length > 0) {
    set({ habitStrength: data.habit_strength })
    saveDataSync('smartstudy_habit_strength_v1', data.habit_strength)
  }

  console.log('[Auth] 云端数据已合并到本地')
}

/** 翻译 Supabase 错误为中文 */
function translateAuthError(err) {
  const msg = err?.message || err?.error_description || '登录失败，请稍后重试'
  if (msg.includes('Invalid login credentials') || msg.includes('invalid')) return '邮箱或密码错误'
  if (msg.includes('already registered') || msg.includes('already exists') || msg.includes('unique')) return '该邮箱已注册'
  if (msg.includes('Email not confirmed') || msg.includes('not confirmed')) return '请先验证邮箱'
  if (msg.includes('password') && msg.includes('at least')) return '密码长度至少为 6 位'
  if (msg.includes('email')) return '请输入有效的邮箱地址'
  if (msg.includes('rate limit') || msg.includes('too many')) return '请求过于频繁，请稍后再试'
  if (msg.includes('network') || msg.includes('fetch')) return '网络连接失败，请检查网络'
  return msg
}
