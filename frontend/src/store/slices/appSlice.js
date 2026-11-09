/**
 * App Slice — 应用全局管理
 * 从原 useStore.js 行 475-483, 560-573, 1987-2203 区域提取
 * 包含：theme, fontSize, userProfile, dataLoaded, activeTab, 数据导入导出, 全局重置
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS, replaceTablesInTransaction } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { clearAllData } from '../../utils/storage.js'
import { migrateAllData, checkMigrationFlag, migrateV8WrongAnswerStatus } from '../../db/migration.js'
import { canEnterWrongAnswerReview } from '../../domain/wrongAnswerStatus.js'
import { toLocalDateKey, getLocalDayRange, parseLocalDate } from '../../utils/date.js'
import { APP_VERSION } from '../../config/version.js'

/**
 * 备份 → { 表名: 记录数组 }。
 * 2.0 备份自带 tables；旧版扁平备份按字段映射到对应表（ST-AUD-002/003）。
 */
function backupToTables(data) {
  if (data && typeof data.tables === 'object' && data.tables !== null) return data.tables
  const m = {}
  const put = (table, rows) => { if (Array.isArray(rows)) m[table] = rows }
  put('notes', data.notes)
  put('flashcards', data.flashcards)
  put('folders', data.folders)
  put('reviewLogs', data.reviewLog)
  put('graphNodes', data.graphNodes)
  put('graphLinks', data.graphLinks)
  put('graphTabs', data.graphTabs)
  put('graphSnapshots', data.snapshots)
  put('reflections', data.reflections)
  put('feynmanSessions', data.feynmanSessions)
  put('exams', data.exams)
  put('wrongAnswers', data.wrongAnswers)
  put('cycleLogs', data.learningCycleLogs)
  put('contentLinks', data.contentLinks)
  put('tags', data.globalTags)
  put('masteryMilestones', data.masteryMilestones)
  put('achievements', data.achievements)
  return m
}

/** { 表名: 记录数组 } → 旧版扁平字段视图，让内存更新复用同一条路径（ST-AUD-002） */
function flattenBackup(tables, raw = {}) {
  const arr = (name) => (Array.isArray(tables[name]) ? tables[name] : undefined)
  const studyDays = arr('studyDays') || []
  const storedGoals = arr('goals') || []
  const flashcards = arr('flashcards') || []
  const graphNodes = arr('graphNodes') || []
  const nodeComments = {}
  for (const comment of arr('nodeComments') || []) {
    if (!comment?.nodeId) continue
    if (!nodeComments[comment.nodeId]) nodeComments[comment.nodeId] = []
    nodeComments[comment.nodeId].push({
      id: comment.id,
      text: comment.text || comment.comment || '',
      createdAt: comment.createdAt || new Date().toISOString(),
    })
  }
  return {
    ...raw,
    notes: arr('notes'),
    flashcards: arr('flashcards'),
    folders: arr('folders'),
    reviewLog: arr('reviewLogs'),
    graphNodes: arr('graphNodes'),
    graphLinks: arr('graphLinks'),
    graphTabs: arr('graphTabs'),
    snapshots: arr('graphSnapshots'),
    graphNodeIdCounter: raw.graphNodeIdCounter ?? Math.max(0, ...graphNodes.map(node => Number(node.id) || 0)) + 1,
    lockedNodes: raw.lockedNodes ?? graphNodes.filter(node => node.locked).map(node => node.id),
    hiddenNodes: raw.hiddenNodes ?? graphNodes.filter(node => node.hidden).map(node => node.id),
    nodeComments: raw.nodeComments ?? nodeComments,
    studyHeatmap: raw.studyHeatmap ?? Object.fromEntries(studyDays.map(day => [day.date, day.cardCount ?? day.count ?? 0])),
    studyTime: raw.studyTime ?? Object.fromEntries(studyDays.map(day => [day.date, day.totalMinutes ?? 0])),
    dailyGoals: raw.dailyGoals ?? storedGoals.find(goal => goal.id === 'daily-goals') ?? storedGoals.find(goal => goal.type === 'daily'),
    pomodoroSessions: raw.pomodoroSessions ?? arr('pomodoroSessions'),
    starredCards: raw.starredCards ?? flashcards.filter(card => card.starred).map(card => card.id),
    cardTags: raw.cardTags ?? [...new Set(flashcards.flatMap(card => Array.isArray(card.tags) ? card.tags : []))],
    reflections: arr('reflections'),
    feynmanSessions: arr('feynmanSessions'),
    exams: arr('exams'),
    wrongAnswers: arr('wrongAnswers'),
    learningCycleLogs: arr('cycleLogs'),
    contentLinks: arr('contentLinks'),
    globalTags: arr('tags'),
    masteryMilestones: arr('masteryMilestones'),
    achievements: arr('achievements'),
  }
}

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
  graphLoadSource: null,
  graphLoadWarning: null,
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
      const today = toLocalDateKey(now)
      const [todayStart] = getLocalDayRange(now)
      const [sevenDaysAgo] = getLocalDayRange(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6))
      const nextWeekEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 23, 59, 59, 999)

      // 1. 计数查询（count 高效，不传输整表）
      const noteCount = await db.notes.count()
      const flashcardCount = await db.flashcards.count()
      const graphNodeCount = await db.graphNodes.count()
      const wrongAnswerCount = await db.wrongAnswers.count()
      const allGraphNodes = await db.graphNodes.toArray()
      const masteredCount = allGraphNodes.filter(n => n.mastery && n.mastery > 0.7).length

      // 2. 到期闪卡（最多 10 条）
      const dueFlashcards = await db.flashcards
        .where('nextReviewDate')
        .belowOrEqual(now.toISOString())
        .limit(10)
        .toArray()
      const dueFlashcardCount = await db.flashcards
        .where('nextReviewDate')
        .belowOrEqual(now.toISOString())
        .count()

      // 3. 到期错题 — 使用统一到期判定 isWrongAnswerDue，查询全量再过滤
      const allWrongAnswers = await db.wrongAnswers.toArray()
      const eligibleWrongAnswers = allWrongAnswers
        .filter(w => canEnterWrongAnswerReview(w, now))
        .sort((a, b) => new Date(a.nextReviewDate || 0) - new Date(b.nextReviewDate || 0))
      const dueWrongAnswerCount = eligibleWrongAnswers.length
      const dueWrongAnswers = eligibleWrongAnswers.slice(0, 10)

      // 4. 今日计划（最多 5 条）
      const todayTasks = await db.studyTasks
        .where('date').equals(today).limit(5).toArray()

      // 5. 临近考试（最多 3 条）
      const upcomingExams = (await db.exams.toArray())
        .filter(exam => {
          const date = parseLocalDate(exam.examDate)
          return !Number.isNaN(date.getTime()) && date >= todayStart && date < nextWeekEnd
        })
        .slice(0, 3)

      // 6. 薄弱知识点（BKT pL<0.6，最多 10 条）
      const allBkt = await db.bktParams.toArray()
      const weakKnowledgeNodes = allBkt
        .filter(p => (p.pL ?? 0.5) < 0.6)
        .slice(0, 10)

      // 7. 本周复习数量（reviewLogs 按 reviewTime 范围）
      let weeklyReviews = 0
      try {
        weeklyReviews = await db.reviewLogs
          .where('reviewTime').above(sevenDaysAgo.toISOString()).count()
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
            ? logs.filter(r => (r.reviewedAt || '') >= sevenDaysAgo.toISOString()).length
            : 0
        }
      } catch { /* 本地复习日志损坏：周统计按 0 计 */ }

      set({
        dashboardSummary: {
          noteCount,
          flashcardCount,
          graphNodeCount,
          wrongAnswerCount,
          masteredCount,
          dueFlashcardCount,
          dueWrongAnswerCount,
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

  invalidateDashboardSummary: () => {
    set({ dashboardLoadStatus: 'idle' })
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

  /**
   * 导出全部数据为 JSON。
   * 改为从 IndexedDB 逐表读取（含 planner/examPapers/学科章节等旧导出遗漏的表），
   * schema 版本 2.0：{ version, appVersion, exportDate, tables: { 表名: 记录数组 } }（ST-AUD-003）。
   * 不再依赖"页面是否访问过"的内存切片。
   *
   * version 与 appVersion 是**两个不同的东西**：
   *   version    —— 备份 schema 版本，决定这份 JSON 结构怎么解析（结构校验只看它）
   *   appVersion —— 导出这份备份时的应用版本，纯元数据，仅用于排障与对账
   * 导入侧不校验、不比较 appVersion，缺字段的旧备份照常导入。
   */
  exportAllData: async () => {
    get().incrementExportCount()
    const tables = {}
    for (const table of db.tables) {
      tables[table.name] = await table.toArray()
    }
    return JSON.stringify({
      version: '2.0',
      appVersion: APP_VERSION,
      exportDate: new Date().toISOString(),
      scope: 'all-db-tables',
      tables,
    }, null, 2)
  },

  /** 旧版扁平导出（保留给外部工具/回归对照，不再作为导出主路径） */
  exportAllDataLegacy: () => {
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

  /**
   * 导入 JSON 数据。
   * 顺序：先在单个跨表事务里整表替换 IndexedDB，提交成功后才更新内存并返回成功
   * （旧实现只写内存 + localStorage，刷新后会读回旧库并让"导入成功"变成谎报）（ST-AUD-002）。
   * 同时支持 2.0（tables）与旧版扁平备份。
   */
  importAllData: async (jsonStr) => {
    try {
      const raw = JSON.parse(jsonStr)
      if (!raw || typeof raw !== 'object') throw new Error('无效的数据格式')
      const suppliedTables = backupToTables(raw)
      const knownSuppliedTables = Object.keys(suppliedTables).filter(name => db.tables.some(table => table.name === name))
      if (knownSuppliedTables.length === 0) throw new Error('无效的数据格式：找不到可导入的数据表')
      for (const name of knownSuppliedTables) {
        if (!Array.isArray(suppliedTables[name])) throw new Error(`无效的数据格式：${name} 必须是数组`)
      }

      // 旧版/局部备份缺少的表沿用当前数据库内容；只有备份明确包含的表才被替换。
      // 先读取缺失表，再统一事务提交，避免数据库保留旧数据而内存误清空。
      const tables = { ...suppliedTables }
      for (const table of db.tables) {
        if (!Array.isArray(tables[table.name])) tables[table.name] = await table.toArray()
      }

      // 1) 先落库：任意一张表失败则整体回滚，内存与 localStorage 都不动
      await replaceTablesInTransaction(tables)

      // 2) 提交成功后再更新内存（复用原有扁平字段路径）
      const data = flattenBackup(tables, raw)
      const current = get()
      const omittedTableFields = [
        ['notes', 'notes'], ['flashcards', 'flashcards'], ['folders', 'folders'],
        ['reviewLog', 'reviewLogs'], ['graphNodes', 'graphNodes'], ['graphLinks', 'graphLinks'],
        ['graphTabs', 'graphTabs'], ['snapshots', 'graphSnapshots'], ['reflections', 'reflections'],
        ['feynmanSessions', 'feynmanSessions'], ['exams', 'exams'], ['wrongAnswers', 'wrongAnswers'],
        ['learningCycleLogs', 'cycleLogs'], ['contentLinks', 'contentLinks'], ['globalTags', 'tags'],
        ['masteryMilestones', 'masteryMilestones'], ['studyHeatmap', 'studyDays'],
        ['studyTime', 'studyDays'], ['dailyGoals', 'goals'], ['pomodoroSessions', 'pomodoroSessions'],
        ['nodeComments', 'nodeComments'], ['graphNodeIdCounter', 'graphNodes'],
        ['lockedNodes', 'graphNodes'], ['hiddenNodes', 'graphNodes'], ['cardTags', 'flashcards'],
        ['starredCards', 'flashcards'],
      ]
      for (const [field, tableName] of omittedTableFields) {
        if (!Array.isArray(suppliedTables[tableName]) && raw[field] === undefined) data[field] = current[field]
      }
      const localOnlyFields = [
        'graphNodeIdCounter', 'lockedNodes', 'hiddenNodes', 'nodeComments', 'activeTabId',
        'annotations', 'undoStack', 'redoStack', 'pomodoroSessions', 'studyHeatmap', 'streak',
        'dailyGoals', 'studyTime', 'cardTags', 'starredCards', 'wrongAnswerReviewLog',
        'reflectionPrompts', '_migrationV2Done',
      ]
      for (const field of localOnlyFields) {
        if (data[field] === undefined) data[field] = current[field]
      }
      get().incrementImportCount()
      // appVersion 只作为来源元数据回传，绝不参与结构校验或版本比较
      const sourceAppVersion = typeof raw.appVersion === 'string' && raw.appVersion ? raw.appVersion : undefined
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
      // appVersion 只回传来源信息（旧备份没有该字段时为 undefined），不参与任何校验
      return { success: true, appVersion: sourceAppVersion }
    } catch (err) {
      console.error('[Store] 导入失败:', err)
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
  clearAllCache: async () => {
    // 必须等待清理真正完成；失败时不能谎报成功、也不能清空内存（ST-AUD-005）
    const cleared = await clearAllData()
    if (!cleared) {
      console.warn('[Store] 数据清理失败，内存状态保持不变')
      return { ok: false, error: '数据清理失败，请重试' }
    }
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
      graphLoadSource: null,
      graphLoadWarning: null,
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
      // 此前遗漏的派生数据：清理后不清内存会让它们在下一次写入时又落回库里（ST-AUD-005）
      wrongAnswers: [],
      wrongAnswerReviewLog: [],
      examPapers: [],
      pendingExamRequests: [],
      pendingImages: [],
    })
    console.log('[Store] 所有状态已重置为默认值')
    return { ok: true }
  },
  })
}
