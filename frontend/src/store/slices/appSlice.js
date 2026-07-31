/**
 * App Slice — 应用全局管理
 * 从原 useStore.js 行 475-483, 560-573, 1987-2203 区域提取
 * 包含：theme, fontSize, userProfile, dataLoaded, activeTab, 数据导入导出, 全局重置
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { clearAllData } from '../../utils/storage.js'
import { migrateAllData, checkMigrationFlag, migrateV8WrongAnswerStatus } from '../../db/migration.js'
import { isWrongAnswerDue } from '../../domain/wrongAnswerStatus.js'

export const createAppSlice = (set, get) => {
  let dataLoadPromise = null

  return ({
  // ==================== State ====================
  theme: loadDataSync('smartstudy_theme') || 'light',
  themeFollowSystem: loadDataSync('smartstudy_theme_follow') || false,
  fontSize: loadDataSync('smartstudy_font_size') || 'md',
  autoSaveInterval: loadDataSync('smartstudy_auto_save') || 5,
  showNotifications: loadDataSync('smartstudy_notifications') ?? true,
  userProfile: loadDataSync('smartstudy_user_profile') || { name: '', grade: '', subject: '', motto: '' },
  dataLoaded: false,
  dataLoadStatus: 'idle',   // idle | loading | loaded | error
  dataLoadError: null,
  // 各模块独立加载状态
  notesLoadStatus: 'idle',
  flashcardsLoadStatus: 'idle',
  wrongAnswersLoadStatus: 'idle',
  examPapersLoadStatus: 'idle',
  graphLoadStatus: 'idle',
  analyticsLoadStatus: 'idle',
  learningLoadStatus: 'idle',
  gamificationLoadStatus: 'idle',
  plannerLoadStatus: 'idle',
  pathLoadStatus: 'idle',
  bktLoadStatus: 'idle',
  // Dashboard 轻量状态（Phase 1：按需加载）
  dashboardLoadStatus: 'idle',
  dashboardLoadError: null,
  dashboardSummary: null,
  dashboardQueueItems: [],
  activeTab: 'dashboard',

  // ==================== Actions ====================
  toggleTheme: () => {
    const newTheme = get().theme === 'light' ? 'dark' : 'light'
    set({ theme: newTheme }); saveDataSync('smartstudy_theme', newTheme)
  },
  setTheme: (theme) => { set({ theme }); saveDataSync('smartstudy_theme', theme) },
  setThemeFollowSystem: (val) => { set({ themeFollowSystem: val }); saveDataSync('smartstudy_theme_follow', val) },
  setFontSize: (size) => { set({ fontSize: size }); saveDataSync('smartstudy_font_size', size) },
  setAutoSaveInterval: (sec) => { set({ autoSaveInterval: sec }); saveDataSync('smartstudy_auto_save', sec) },
  setShowNotifications: (val) => { set({ showNotifications: val }); saveDataSync('smartstudy_notifications', val) },
  setUserProfile: (updates) => {
    const updated = { ...get().userProfile, ...updates }
    set({ userProfile: updated }); saveDataSync('smartstudy_user_profile', updated)
    // 触发云同步
    if (get().triggerDebouncedSync) get().triggerDebouncedSync()
  },
  setAppActiveTab: (tab) => set({ activeTab: tab }),
  setActiveTab: (tab) => set({ activeTab: tab }),  // 别名，保持兼容

  /**
   * 核心初始化函数 — 仅加载小型配置和迁移状态。
   * 各模块数据由对应页面按需加载。
   */
  loadAllDataFromDB: () => {
    const currentStatus = get().dataLoadStatus
    if (currentStatus === 'loaded') return Promise.resolve({ success: true, source: 'cache' })
    if (dataLoadPromise) return dataLoadPromise

    set({ dataLoadStatus: 'loading', dataLoadError: null })

    dataLoadPromise = (async () => {
      try {
        // 执行迁移 — 失败必须中断
        if (!checkMigrationFlag()) {
          const result = await migrateAllData()
          if (!result.success) {
            const errMsg = '数据迁移失败: ' + (result.error || '未知错误')
            set({ dataLoadStatus: 'error', dataLoadError: errMsg, dataLoaded: false })
            dataLoadPromise = null // 允许重试
            return { success: false, error: errMsg }
          }
        }
        // 执行标签迁移 — undefined/无返回值视为成功，明确检查 success===false
        const tagResult = await get().migrateToV2?.()
        if (tagResult !== undefined && tagResult.success === false) {
          const errMsg = '标签迁移失败: ' + (tagResult.error || '未知错误')
          set({ dataLoadStatus: 'error', dataLoadError: errMsg, dataLoaded: false })
          dataLoadPromise = null // 允许重试
          return { success: false, error: errMsg }
        }

        await get().loadAiConfigFromDB?.()

        set({ dataLoaded: true, dataLoadStatus: 'loaded', dataLoadError: null })
        console.log('[App] 核心初始化完成')
        return { success: true, source: 'indexedDB' }
      } catch (err) {
        console.error('[App] loadAllDataFromDB 失败:', err)
        set({
          dataLoaded: false, // 异常时不标记已加载，允许重试
          dataLoadStatus: 'error',
          dataLoadError: err instanceof Error ? err.message : String(err),
        })
        dataLoadPromise = null // 允许重试
        return { success: false, error: err instanceof Error ? err.message : String(err) }
      }
    })()

    return dataLoadPromise
  },

  /** Dashboard 轻量加载 — 仅查询计数和有限条目，不加载完整业务数组。 */
  loadDashboardSummaryFromDB: async () => {
    const curr = get().dashboardLoadStatus
    // 已加载完成则直接返回缓存，不重复查询
    if (curr === 'loaded') return { success: true, source: 'cache' }

    set({ dashboardLoadStatus: 'loading', dashboardLoadError: null })
    try {
      const now = new Date()
      const isoNow = now.toISOString()
      const today = isoNow.split('T')[0]
      const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString()
      const nextWeek = new Date(now.getTime() + 7 * 86400000).toISOString()

      // 1. 计数查询（count 高效，不传输整表）
      const noteCount = await db.notes.count()
      const flashcardCount = await db.flashcards.count()
      const graphNodeCount = await db.graphNodes.count()
      const wrongAnswerCount = await db.wrongAnswers.count()
      // 已掌握知识点计数的近似值（graphNodes 带 mastery 字段）
      let masteredCount = 0
      try {
        const recentNodes = await db.graphNodes.orderBy('id').reverse().limit(100).toArray()
        masteredCount = recentNodes.filter(n => n.mastery && n.mastery > 0.7).length
      } catch {
        masteredCount = 0
      }

      // 2. 到期闪卡（最多 10 条）
      const dueFlashcards = await db.flashcards
        .where('nextReviewDate')
        .belowOrEqual(isoNow)
        .limit(10)
        .toArray()

      // 3. 到期错题 — 使用统一到期判定 isWrongAnswerDue，查询全量再过滤
      const allWrongAnswers = await db.wrongAnswers.toArray()
      const dueWrongAnswers = allWrongAnswers
        .filter(w => isWrongAnswerDue(w, now))
        .sort((a, b) => new Date(a.nextReviewDate || 0) - new Date(b.nextReviewDate || 0))
        .slice(0, 10)

      // 4. 今日计划（最多 5 条）
      const todayTasks = await db.studyTasks
        .where('date').equals(today).limit(5).toArray()

      // 5. 临近考试（最多 3 条）
      const upcomingExams = await db.exams
        .where('examDate').between(isoNow, nextWeek).limit(3).toArray()

      // 6. 薄弱知识点（BKT pL<0.6，最多 10 条）
      const allBkt = await db.bktParams.limit(50).toArray()
      const weakKnowledgeNodes = allBkt
        .filter(p => (p.pL ?? 0.5) < 0.6)
        .slice(0, 10)

      // 7. 本周复习数量（reviewLogs 按 reviewTime 范围）
      let weeklyReviews = 0
      try {
        weeklyReviews = await db.reviewLogs
          .where('reviewTime').above(weekAgo).count()
      } catch {
        // reviewLogs 可能无 reviewTime 索引降级
        weeklyReviews = 0
      }

      // 8. 错题本周复习数（wrongAnswerReviewLog 存 localStorage）
      let wrongAnswerWeekly = 0
      try {
        const ls = localStorage.getItem('smartstudy_wrong_answer_review_log')
        if (ls) {
          const logs = JSON.parse(ls)
          wrongAnswerWeekly = Array.isArray(logs)
            ? logs.filter(r => (r.reviewedAt || '') >= weekAgo).length
            : 0
        }
      } catch {}

      set({
        dashboardSummary: {
          noteCount,
          flashcardCount,
          graphNodeCount,
          wrongAnswerCount,
          masteredCount,
          dueFlashcards,
          dueWrongAnswers,
          todayTasks,
          upcomingExams,
          weakKnowledgeNodes,
          weeklyReviews,
          wrongAnswerWeekly,
        },
        dashboardLoadStatus: 'loaded',
        dashboardLoadError: null,
      })
      return { success: true, source: 'indexedDB' }
    } catch (error) {
      console.warn('[Dashboard] loadDashboardSummaryFromDB 失败:', error)
      set({
        dashboardLoadStatus: 'error',
        dashboardLoadError: error instanceof Error ? error.message : String(error),
      })
      return { success: false, error: error instanceof Error ? error.message : String(error) }
    }
  },

  /** 导出前补齐所有会进入备份的数据，避免未访问页面的数据被导出为空。 */
  prepareDataExport: async () => {
    const loaderNames = [
      'loadNotesFromDB',
      'loadFlashcardsFromDB',
      'loadGraphFromDB',
      'loadLearningFromDB',
      'loadGamificationFromDB',
      'loadAnalyticsFromDB',
      'loadWrongAnswersFromDB',
    ]

    for (const loaderName of loaderNames) {
      await get()[loaderName]?.()
    }
    get().migrateToV2?.()
  },

  /** 导出全部数据为 JSON */
  exportAllData: () => {
    get().incrementExportCount()
    return JSON.stringify({
      version: '1.2',
      exportDate: new Date().toISOString(),
      notes: get().notes,
      flashcards: get().flashcards,
      folders: get().folders,
      reviewLog: get().reviewLog,
      graphNodes: get().graphNodes,
      graphLinks: get().graphLinks,
      graphNodeIdCounter: get().graphNodeIdCounter,
      lockedNodes: get().lockedNodes,
      hiddenNodes: get().hiddenNodes,
      nodeComments: get().nodeComments,
      graphTabs: get().graphTabs,
      activeTabId: get().activeTabId,
      snapshots: get().snapshots,
      annotations: get().annotations,
      undoStack: get().undoStack,
      redoStack: get().redoStack,
      pomodoroSessions: get().pomodoroSessions,
      studyHeatmap: get().studyHeatmap,
      streak: get().streak,
      dailyGoals: get().dailyGoals,
      studyTime: get().studyTime,
      cardTags: get().cardTags,
      starredCards: get().starredCards,
      reflections: get().reflections || [],
      reflectionPrompts: get().reflectionPrompts || null,
      feynmanSessions: get().feynmanSessions || [],
      exams: get().exams || [],
      learningCycleLogs: get().learningCycleLogs,
      contentLinks: get().contentLinks,
      globalTags: get().globalTags,
      _migrationV2Done: get()._migrationV2Done,
      masteryMilestones: get().masteryMilestones,
      wrongAnswers: get().wrongAnswers,
      wrongAnswerReviewLog: get().wrongAnswerReviewLog || [],
    }, null, 2)
  },

  /** 导入 JSON 数据 */
  importAllData: (jsonStr) => {
    try {
      const data = JSON.parse(jsonStr)
      if (!data.notes || !Array.isArray(data.notes)) throw new Error('无效的数据格式')
      get().incrementImportCount()
      set({
        notes: data.notes || [],
        flashcards: data.flashcards || [],
        folders: data.folders || [],
        reviewLog: data.reviewLog || [],
        graphNodes: data.graphNodes || [],
        graphLinks: data.graphLinks || [],
        graphNodeIdCounter: data.graphNodeIdCounter || 1,
        lockedNodes: data.lockedNodes || [],
        hiddenNodes: data.hiddenNodes || [],
        nodeComments: data.nodeComments || {},
        graphTabs: data.graphTabs || [{ id: 'main', name: '主图谱', nodes: null, links: null }],
        activeTabId: data.activeTabId || 'main',
        snapshots: data.snapshots || [],
        annotations: data.annotations || [],
        undoStack: data.undoStack || [],
        redoStack: data.redoStack || [],
        pomodoroSessions: data.pomodoroSessions || [],
        studyHeatmap: data.studyHeatmap || {},
        streak: (() => {
          const raw = data.streak || { current: 0, longest: 0, lastDate: null }
          return { current: raw.current || 0, longest: raw.longest || 0, lastDate: raw.lastDate || null, protectedDays: raw.protectedDays ?? 1, recoveryStatus: raw.recoveryStatus || null, recoveryDaysLeft: raw.recoveryDaysLeft || 0, brokenDate: raw.brokenDate || null, milestones: raw.milestones || [] }
        })(),
        dailyGoals: data.dailyGoals || { reviewTarget: 20, pomodoroTarget: 4, noteTarget: 1, newCardsTarget: 5 },
        studyTime: data.studyTime || {},
        cardTags: data.cardTags || [],
        starredCards: data.starredCards || [],
        reflections: data.reflections || [],
        reflectionPrompts: data.reflectionPrompts || null,
        feynmanSessions: data.feynmanSessions || [],
        exams: data.exams || [],
        wrongAnswers: data.wrongAnswers || [],
        wrongAnswerReviewLog: data.wrongAnswerReviewLog || [],
        learningCycleLogs: (data.learningCycleLogs || []).map(c => ({ ...c, microCycleCompleted: c.microCycleCompleted ?? false, microCycleCompletedAt: c.microCycleCompletedAt ?? null, microCycleSteps: c.microCycleSteps ?? [], fullCycleCompleted: c.fullCycleCompleted ?? false, fullCycleCompletedAt: c.fullCycleCompletedAt ?? null })),
        contentLinks: data.contentLinks || [],
        globalTags: data.globalTags || [],
        _migrationV2Done: data._migrationV2Done || false,
        masteryMilestones: data.masteryMilestones || [],
      })
      // 持久化到 localStorage + IndexedDB
      saveDataSync(STORAGE_KEYS.NOTES, data.notes || [])
      saveDataSync(STORAGE_KEYS.FLASHCARDS, data.flashcards || [])
      saveDataSync(STORAGE_KEYS.FOLDERS, data.folders || [])
      saveDataSync(STORAGE_KEYS.REVIEW_LOG, data.reviewLog || [])
      saveDataSync('smartstudy_graph_nodes_v3', data.graphNodes || [])
      saveDataSync('smartstudy_graph_links_v3', data.graphLinks || [])
      saveDataSync('smartstudy_graph_counter_v3', data.graphNodeIdCounter || 1)
      saveDataSync('smartstudy_locked_nodes', data.lockedNodes || [])
      saveDataSync('smartstudy_hidden_nodes', data.hiddenNodes || [])
      saveDataSync('smartstudy_node_comments', data.nodeComments || {})
      saveDataSync('smartstudy_graph_tabs', data.graphTabs || [{ id: 'main', name: '主图谱', nodes: null, links: null }])
      saveDataSync('smartstudy_active_tab', data.activeTabId || 'main')
      saveDataSync('smartstudy_snapshots', data.snapshots || [])
      saveDataSync('smartstudy_annotations', data.annotations || [])
      saveDataSync('smartstudy_undo_stack', data.undoStack || [])
      saveDataSync('smartstudy_redo_stack', data.redoStack || [])
      saveDataSync(STORAGE_KEYS.POMODORO_LOG, data.pomodoroSessions || [])
      saveDataSync(STORAGE_KEYS.STUDY_HEATMAP, data.studyHeatmap || {})
      saveDataSync(STORAGE_KEYS.STREAK, (() => { const raw = data.streak || { current: 0, longest: 0, lastDate: null }; return { current: raw.current || 0, longest: raw.longest || 0, lastDate: raw.lastDate || null, protectedDays: raw.protectedDays ?? 1, recoveryStatus: raw.recoveryStatus || null, recoveryDaysLeft: raw.recoveryDaysLeft || 0, brokenDate: raw.brokenDate || null, milestones: raw.milestones || [] } })())
      saveDataSync(STORAGE_KEYS.DAILY_GOALS, data.dailyGoals || { reviewTarget: 20, pomodoroTarget: 4, noteTarget: 1, newCardsTarget: 5 })
      saveDataSync(STORAGE_KEYS.STUDY_TIME, data.studyTime || {})
      saveDataSync(STORAGE_KEYS.CARD_TAGS, data.cardTags || [])
      saveDataSync(STORAGE_KEYS.STARRED_CARDS, data.starredCards || [])
      saveDataSync('smartstudy_reflections', data.reflections || [])
      saveDataSync('smartstudy_reflection_prompts', data.reflectionPrompts || null)
      saveDataSync('smartstudy_feynman_sessions', data.feynmanSessions || [])
      saveDataSync(STORAGE_KEYS.EXAMS, data.exams || [])
      saveDataSync(STORAGE_KEYS.WRONG_ANSWERS, data.wrongAnswers || [])
      saveDataSync('smartstudy_wrong_answer_review_log', data.wrongAnswerReviewLog || [])
      saveDataSync(STORAGE_KEYS.CYCLE_LOGS, (data.learningCycleLogs || []).map(c => ({ ...c, microCycleCompleted: c.microCycleCompleted ?? false, microCycleCompletedAt: c.microCycleCompletedAt ?? null, microCycleSteps: c.microCycleSteps ?? [], fullCycleCompleted: c.fullCycleCompleted ?? false, fullCycleCompletedAt: c.fullCycleCompletedAt ?? null })))
      saveDataSync(STORAGE_KEYS.CONTENT_LINKS, data.contentLinks || [])
      saveDataSync(STORAGE_KEYS.GLOBAL_TAGS, data.globalTags || [])
      saveDataSync(STORAGE_KEYS.MIGRATION_V2, data._migrationV2Done || false)
      saveDataSync(STORAGE_KEYS.MASTERY_MILESTONES, data.masteryMilestones || [])
      // 导入后执行 v8 状态迁移（已有有效status保持不变）
      setTimeout(() => migrateV8WrongAnswerStatus({ wrongAnswers: data.wrongAnswers || [] }).catch(() => {}), 0)
      return { success: true }
    } catch (err) {
      return { success: false, error: err.message }
    }
  },

  /** 导出笔记为 Markdown */
  exportNoteAsMarkdown: (noteId) => {
    const note = get().notes.find(n => n.id === noteId); if (!note) return ''
    const tags = (note.tags || []).map(t => `#${t}`).join(' ')
    return `# ${note.title}\n\n${tags}\n\n> 创建时间: ${new Date(note.createdAt).toLocaleString('zh-CN')}\n> 更新时间: ${new Date(note.updatedAt).toLocaleString('zh-CN')}\n\n---\n\n${note.content || ''}`
  },

  /** 全局重置 */
  clearAllCache: () => {
    // 清除 IndexedDB + localStorage
    clearAllData()
    set({
      notes: [], folders: [], flashcards: [], reviewLog: [],
      graphNodes: [], graphLinks: [], graphNodeIdCounter: 1,
      lockedNodes: [], hiddenNodes: [], nodeComments: {},
      connectionStyle: 'bezier', cardMode: false, showGrid: false,
      graphTabs: [{ id: 'main', name: '主图谱', nodes: null, links: null }],
      activeTabId: 'main', graphHistory: [],
      isRecording: false, recordingActions: [],
      annotations: [], undoStack: [], redoStack: [],
      snapshots: [], collapsedGroups: {},
      theme: 'light', themeFollowSystem: false,
      fontSize: 'md', autoSaveInterval: 5, showNotifications: true,
      nodeShape: 'circle', labelPosition: 'bottom',
      edgeColorMode: 'default', edgeWidthMode: 'default',
      forceParams: { charge: -400, linkDistance: 140, collisionRadius: 55 },
      comparisonData: null, comparisonMode: false,
      pomodoroSessions: [], activePomodoro: null,
      studyHeatmap: {}, streak: { current: 0, longest: 0, lastDate: null, protectedDays: 1, recoveryStatus: null, recoveryDaysLeft: 0, brokenDate: null, milestones: [] },
      dailyGoals: { reviewTarget: 20, pomodoroTarget: 4, noteTarget: 1, newCardsTarget: 5 },
      studyTime: {}, cardTags: [], starredCards: [],
      reflections: [], reflectionPrompts: null,
      feynmanSessions: [],
      exams: [],
      learningCycleLogs: [],
      contentLinks: [],
      globalTags: [],
      _migrationV2Done: false,
      masteryMilestones: [],
      reviewSchedule: { scheduleMode: 'standard', activeExamId: null, daysLeft: null },
      achievements: [], unlockedAchievements: [],
      _exportCount: 0, _importCount: 0,
      recentlyDeleted: null,
      dataLoaded: false,
      dataLoadStatus: 'idle',
      dataLoadError: null,
      notesLoadStatus: 'idle',
      flashcardsLoadStatus: 'idle',
      wrongAnswersLoadStatus: 'idle',
      examPapersLoadStatus: 'idle',
      graphLoadStatus: 'idle',
      analyticsLoadStatus: 'idle',
      learningLoadStatus: 'idle',
      gamificationLoadStatus: 'idle',
      plannerLoadStatus: 'idle',
      pathLoadStatus: 'idle',
      bktLoadStatus: 'idle',
      dashboardLoadStatus: 'idle',
      dashboardLoadError: null,
      dashboardSummary: null,
      dashboardQueueItems: [],
    })
    console.log('[Store] 所有状态已重置为默认值')
  },
  })
}
