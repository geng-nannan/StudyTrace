/**
 * App Slice — 应用全局管理
 * 从原 useStore.js 行 475-483, 560-573, 1987-2203 区域提取
 * 包含：theme, fontSize, userProfile, dataLoaded, activeTab, 数据导入导出, 全局重置
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { clearAllData } from '../../utils/storage.js'
import { migrateAllData, checkMigrationFlag } from '../../db/migration.js'

const defaultGraphNodes = [
  { id: '1', label: '代数', group: 1, content: '代数是数学的重要分支，研究数、数量、关系与结构。', tags: ['数学', '基础'] },
  { id: '2', label: '函数', group: 1, content: '函数描述变量之间的依赖关系，是代数的核心概念。', tags: ['数学', '核心'] },
  { id: '3', label: '方程', group: 1, content: '方程是含有未知数的等式，是代数解题的基本工具。', tags: ['数学', '工具'] },
  { id: '4', label: '几何', group: 2, content: '几何研究空间形状、大小和位置关系。', tags: ['数学', '基础'] },
  { id: '5', label: '三角形', group: 2, content: '三角形是最基本的几何图形，有三条边和三个角。', tags: ['几何', '基础'] },
  { id: '6', label: '圆', group: 2, content: '圆是平面上到定点距离等于定长的点的集合。', tags: ['几何', '基础'] },
  { id: '7', label: '概率', group: 3, content: '概率研究随机事件发生的可能性大小。', tags: ['数学', '统计'] },
  { id: '8', label: '统计', group: 3, content: '统计是收集、分析、解释数据的科学方法。', tags: ['数学', '数据'] },
  { id: '9', label: '一次函数', group: 1, content: '形如 y=kx+b 的函数，图像为一条直线。', tags: ['函数', '基础'] },
  { id: '10', label: '二次函数', group: 1, content: '形如 y=ax²+bx+c 的函数，图像为抛物线。', tags: ['函数', '进阶'] },
  { id: '11', label: '勾股定理', group: 2, content: '直角三角形中，两直角边平方和等于斜边平方。a²+b²=c²', tags: ['几何', '定理'] },
  { id: '12', label: '相似三角形', group: 2, content: '对应角相等、对应边成比例的两个三角形。', tags: ['几何', '进阶'] },
]

const defaultGraphLinks = [
  { source: '1', target: '2', label: '包含', strength: 3 },
  { source: '1', target: '3', label: '包含', strength: 3 },
  { source: '2', target: '9', label: '子类', strength: 2 },
  { source: '2', target: '10', label: '子类', strength: 2 },
  { source: '4', target: '5', label: '包含', strength: 3 },
  { source: '4', target: '6', label: '包含', strength: 3 },
  { source: '5', target: '11', label: '定理', strength: 2 },
  { source: '5', target: '12', label: '相关', strength: 2 },
  { source: '7', target: '8', label: '相关', strength: 3 },
  { source: '3', target: '9', label: '应用', strength: 2 },
  { source: '6', target: '5', label: '关联', strength: 1 },
  { source: '9', target: '10', label: '进阶', strength: 2 },
]

export const createAppSlice = (set, get) => ({
  // ==================== State ====================
  theme: loadDataSync('smartstudy_theme') || 'light',
  themeFollowSystem: loadDataSync('smartstudy_theme_follow') || false,
  fontSize: loadDataSync('smartstudy_font_size') || 'md',
  autoSaveInterval: loadDataSync('smartstudy_auto_save') || 5,
  showNotifications: loadDataSync('smartstudy_notifications') ?? true,
  userProfile: loadDataSync('smartstudy_user_profile') || { name: '', grade: '', subject: '', motto: '' },
  dataLoaded: false,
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
   * 核心初始化函数 — 加载所有 slice 数据
   * 1. 检查迁移标记，未迁移则自动执行 localStorage → IndexedDB 迁移
   * 2. 从 IndexedDB 加载各 slice 数据
   * 3. 设置 dataLoaded = true
   */
  loadAllDataFromDB: async () => {
    try {
      // Step 1: 检查并执行迁移
      if (!checkMigrationFlag()) {
        console.log('[App] 检测到未迁移数据，开始自动迁移...')
        const result = await migrateAllData()
        if (result.success) {
          console.log('[App] 迁移完成')
        } else {
          console.warn('[App] 迁移部分失败，使用 localStorage fallback')
        }
      }

      // Step 2: 从 IndexedDB 加载各 slice 数据
      await get().loadNotesFromDB()
      await get().loadFlashcardsFromDB()
      await get().loadGraphFromDB()
      await get().loadLearningFromDB()
      await get().loadGamificationFromDB()
      await get().loadAnalyticsFromDB()
      get().loadAiConfigFromDB()
      // Phase 1-4: 加载新增 slice 的 DB 数据
      await Promise.allSettled([
        get().loadWrongAnswersFromDB?.(),
        get().loadExamPapersFromDB?.(),
        get().loadFlowFromDB?.(),
        get().loadPathFromDB?.(),
        get().loadBKTFromDB?.(),
        get().loadPlannerFromDB?.(),
      ])

      // Step 3: V2 标签迁移（兼容旧数据）
      get().migrateToV2()

      // Step 4: 设置 dataLoaded
      set({ dataLoaded: true })
      console.log('[App] 所有数据加载完成')

      // Step 5: 初始化云认证（非阻塞）
      if (get().initAuth) {
        get().initAuth()
      }
    } catch (err) {
      console.error('[App] loadAllDataFromDB 失败:', err)
      set({ dataLoaded: true }) // 即使失败也允许 UI 渲染（fallback 到 localStorage）
    }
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
        graphNodes: data.graphNodes || defaultGraphNodes,
        graphLinks: data.graphLinks || defaultGraphLinks,
        graphNodeIdCounter: data.graphNodeIdCounter || 13,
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
      saveDataSync('smartstudy_graph_nodes_v3', data.graphNodes || defaultGraphNodes)
      saveDataSync('smartstudy_graph_links_v3', data.graphLinks || defaultGraphLinks)
      saveDataSync('smartstudy_graph_counter_v3', data.graphNodeIdCounter || 13)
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
      saveDataSync(STORAGE_KEYS.CYCLE_LOGS, (data.learningCycleLogs || []).map(c => ({ ...c, microCycleCompleted: c.microCycleCompleted ?? false, microCycleCompletedAt: c.microCycleCompletedAt ?? null, microCycleSteps: c.microCycleSteps ?? [], fullCycleCompleted: c.fullCycleCompleted ?? false, fullCycleCompletedAt: c.fullCycleCompletedAt ?? null })))
      saveDataSync(STORAGE_KEYS.CONTENT_LINKS, data.contentLinks || [])
      saveDataSync(STORAGE_KEYS.GLOBAL_TAGS, data.globalTags || [])
      saveDataSync(STORAGE_KEYS.MIGRATION_V2, data._migrationV2Done || false)
      saveDataSync(STORAGE_KEYS.MASTERY_MILESTONES, data.masteryMilestones || [])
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
      graphNodes: defaultGraphNodes, graphLinks: defaultGraphLinks, graphNodeIdCounter: 13,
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
    })
    console.log('[Store] 所有状态已重置为默认值')
  },
})
