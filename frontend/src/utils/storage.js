/**
 * StudyTrace 存储工具 — Dexie 适配层
 * 保留 STORAGE_KEYS 常量（用于迁移识别），所有数据操作改为 IndexedDB
 * 配置类数据（theme, fontSize, aiConfig）继续使用 localStorage
 */
import { db } from '../db/db.js'

/** localStorage key 常量（保留，用于迁移识别和配置数据） */
export const STORAGE_KEYS = {
  NOTES: 'smartstudy_notes_v2',
  FLASHCARDS: 'smartstudy_flashcards_v3',
  FOLDERS: 'smartstudy_folders',
  REVIEW_LOG: 'smartstudy_review_logs',
  SETTINGS: 'smartstudy_settings',
  POMODORO_LOG: 'smartstudy_pomodoro_log',
  STUDY_HEATMAP: 'smartstudy_study_heatmap',
  STREAK: 'smartstudy_streak_v2',
  DAILY_GOALS: 'smartstudy_daily_goals',
  STUDY_TIME: 'smartstudy_study_time_v2',
  CARD_TAGS: 'smartstudy_card_tags',
  STARRED_CARDS: 'smartstudy_starred_cards',
  EXAMS: 'smartstudy_exams',

  CYCLE_LOGS: 'smartstudy_cycle_logs_v2',
  CONTENT_LINKS: 'smartstudy_content_links_v2',
  GLOBAL_TAGS: 'smartstudy_global_tags_v2',
  MIGRATION_V2: 'smartstudy_migration_v2',

  AI_ASSISTANT_ENABLED: 'smartstudy_ai_assistant_enabled',
  MASTERY_MILESTONES: 'smartstudy_mastery_milestones_v2',

  WRONG_ANSWERS: 'smartstudy_wrong_answers_v1',
  PENDING_IMAGES: 'smartstudy_pending_images_v1',

  EXAM_PAPERS: 'smartstudy_exam_papers_v1',
  PENDING_EXAM_REQUESTS: 'smartstudy_pending_exam_requests_v1',

  // PathFlow v3 新增
  FLOW_SESSIONS: 'smartstudy_flow_sessions_v1',
  FLOW_SNAPSHOTS: 'smartstudy_flow_snapshots_v1',
  ENERGY_PROFILE: 'smartstudy_energy_profile_v1',
  HABIT_STRENGTH: 'smartstudy_habit_strength_v1',
  BKT_PARAMS: 'smartstudy_bkt_params_v1',
  BKT_HISTORY: 'smartstudy_bkt_history_v1',
  DIFFICULTY_CONFIG: 'smartstudy_difficulty_config_v1',
  PATH_RECOMMENDATIONS: 'smartstudy_path_recommendations_v1',
  MASTERY_GATES: 'smartstudy_mastery_gates_v1',
  GOAL_PLANS: 'smartstudy_goal_plans_v1',
}

/**
 * localStorage key → 存放位置的权威定义（唯一来源，R4-N01）
 *
 * storage.js 的运行时路由（loadData/saveData/deleteData）与 db/migration.js 的迁移目标表
 * 都从这一份派生。历史事故：migration.js 另抄了一份 KEY_TO_TABLE_MAP，与 KEY_TO_TABLE 脱节，
 * 14 个 STORAGE_KEYS 没有条目，被通用迁移循环静默 continue（数据留在 localStorage、迁移照报成功）。
 *
 * 每条规格三选一：
 *   { table }                     → 迁移到该 Dexie 表
 *   { table, mapKey }             → localStorage 存的是 { 主键值: 记录 } 映射，
 *                                   迁移时逐项转成 { [mapKey]: 主键值, ...记录 }
 *   { skip: '原因' }               → 明确不迁移（保留在 localStorage），原因必须写清
 *   { table, migrationSkip }      → 运行时仍路由到该表，但迁移不搬（会形成第二份副本）
 * migrationOnly: true 表示只有历史版本写过该 key，运行时不再由 storage.js 路由。
 */
export const STORAGE_KEY_ROUTING = {
  // ── 业务数据：IndexedDB ──
  [STORAGE_KEYS.NOTES]:                 { table: 'notes' },
  [STORAGE_KEYS.FLASHCARDS]:            { table: 'flashcards' },
  [STORAGE_KEYS.FOLDERS]:               { table: 'folders' },
  [STORAGE_KEYS.REVIEW_LOG]:            { table: 'reviewLogs' },
  [STORAGE_KEYS.STUDY_HEATMAP]:         { table: 'studyDays' },
  [STORAGE_KEYS.DAILY_GOALS]:           { table: 'goals' },
  [STORAGE_KEYS.EXAMS]:                 { table: 'exams' },
  [STORAGE_KEYS.CYCLE_LOGS]:            { table: 'cycleLogs' },
  [STORAGE_KEYS.CONTENT_LINKS]:         { table: 'contentLinks' },
  [STORAGE_KEYS.GLOBAL_TAGS]:           { table: 'tags' },
  [STORAGE_KEYS.MASTERY_MILESTONES]:    { table: 'masteryMilestones' },
  'smartstudy_graph_nodes_v3':          { table: 'graphNodes' },
  'smartstudy_graph_links_v3':          { table: 'graphLinks' },
  'smartstudy_reflections':             { table: 'reflections' },
  'smartstudy_feynman_sessions':        { table: 'feynmanSessions' },
  'smartstudy_achievements_v2':         { table: 'achievements' },
  'smartstudy_graph_snapshots_v3':      { table: 'graphSnapshots' },
  'smartstudy_snapshots':               { table: 'graphSnapshots' },
  'smartstudy_graph_tabs':              { table: 'graphTabs' },
  'smartstudy_node_comments':           { table: 'nodeComments' },
  [STORAGE_KEYS.WRONG_ANSWERS]:         { table: 'wrongAnswers' },
  [STORAGE_KEYS.PENDING_IMAGES]:        { table: 'pendingImages' },
  [STORAGE_KEYS.EXAM_PAPERS]:           { table: 'examPapers' },
  [STORAGE_KEYS.PENDING_EXAM_REQUESTS]: { table: 'pendingExamRequests' },
  [STORAGE_KEYS.FLOW_SESSIONS]:         { table: 'flowSessions' },
  [STORAGE_KEYS.FLOW_SNAPSHOTS]:        { table: 'flowSnapshots' },
  [STORAGE_KEYS.BKT_PARAMS]:            { table: 'bktParams', mapKey: 'nodeId' },
  [STORAGE_KEYS.BKT_HISTORY]:           { table: 'bktHistory' },
  [STORAGE_KEYS.DIFFICULTY_CONFIG]:     { table: 'difficultyConfig', mapKey: 'nodeId' },
  [STORAGE_KEYS.PATH_RECOMMENDATIONS]:  { table: 'pathRecommendations' },
  [STORAGE_KEYS.MASTERY_GATES]:         { table: 'masteryGates', mapKey: 'nodeId' },
  [STORAGE_KEYS.GOAL_PLANS]:            { table: 'goalPlans' },

  // ── 历史别名：只有旧版本写过，仅供迁移读取 ──
  'smartstudy_notes':                   { table: 'notes', migrationOnly: true },
  'smartstudy_flashcards':              { table: 'flashcards', migrationOnly: true },
  'smartstudy_graph_nodes':             { table: 'graphNodes', migrationOnly: true },
  'smartstudy_graph_links':             { table: 'graphLinks', migrationOnly: true },
  'smartstudy_review_log':              { table: 'reviewLogs', migrationOnly: true },
  'smartstudy_achievements':            { table: 'achievements', migrationOnly: true },
  'smartstudy_cycle_logs':              { table: 'cycleLogs', migrationOnly: true },
  'smartstudy_feynman_sessions_v2':     { table: 'feynmanSessions', migrationOnly: true },
  'smartstudy_tags_v2':                 { table: 'tags', migrationOnly: true },
  'smartstudy_global_tags':             { table: 'tags', migrationOnly: true },
  'smartstudy_content_links':           { table: 'contentLinks', migrationOnly: true },
  'smartstudy_mastery_milestones':      { table: 'masteryMilestones', migrationOnly: true },

  // ── 明确不迁移：每条都必须有原因，迁移循环不再允许「未登记就静默跳过」 ──
  'smartstudy_locked_nodes':            { skip: '由迁移特殊块合入 graphNodes.locked' },
  'smartstudy_hidden_nodes':            { skip: '由迁移特殊块合入 graphNodes.hidden' },
  'smartstudy_starred_cards':           { skip: '由迁移特殊块合入 flashcards.starred' },
  'smartstudy_graph_counter_v3':        { skip: '节点计数器，合入 graphNodes' },
  'smartstudy_unlocked_list':           { skip: '历史成就解锁清单，成就数据已在 achievements 表' },
  [STORAGE_KEYS.ENERGY_PROFILE]:        { table: 'energyProfile', migrationSkip: 'authSlice 直写 localStorage 的云同步画像对象；迁进 energyProfile 表会形成第二份副本（ST-AUD-004），且与 timeSlot 行结构不同形' },
  [STORAGE_KEYS.HABIT_STRENGTH]:        { table: 'habitStrength', migrationSkip: 'authSlice 直写 localStorage 的云同步习惯强度；与 habitStrength 表行结构不同形，迁移只会产生第二份副本' },
  [STORAGE_KEYS.STREAK]:                { skip: '统计状态，analyticsSlice 直写 localStorage' },
  [STORAGE_KEYS.STUDY_TIME]:            { skip: '统计状态，analyticsSlice 直写 localStorage' },
  [STORAGE_KEYS.POMODORO_LOG]:          { skip: '番茄钟非产品功能（docs/PRODUCT.md:57），仅本地统计残留' },
  [STORAGE_KEYS.CARD_TAGS]:             { skip: '卡片标签，flashcardSlice 直写 localStorage' },
  [STORAGE_KEYS.STARRED_CARDS]:         { skip: '星标卡片，flashcardSlice 直写 localStorage' },
  [STORAGE_KEYS.MIGRATION_V2]:          { skip: '迁移标记，不应迁移' },
  [STORAGE_KEYS.AI_ASSISTANT_ENABLED]:  { skip: 'UI 配置，保留 localStorage' },
  [STORAGE_KEYS.SETTINGS]:              { skip: 'UI 设置，保留 localStorage' },
  'smartstudy_streak':                  { skip: 'STREAK 的历史别名' },
  'smartstudy_study_time':              { skip: 'STUDY_TIME 的历史别名' },
  'smartstudy_graph_history':           { skip: '图谱撤销历史（瞬态）' },
  'smartstudy_undo_stack':              { skip: '图谱 undo 栈（瞬态）' },
  'smartstudy_redo_stack':              { skip: '图谱 redo 栈（瞬态）' },
  'smartstudy_annotations':             { skip: '标注，读取时合入 graphNodes' },
  'smartstudy_active_tab':              { skip: 'UI 状态，保留 localStorage' },
  'smartstudy_connection_style':        { skip: 'UI 偏好，保留 localStorage' },
  'smartstudy_card_mode':               { skip: 'UI 偏好，保留 localStorage' },
  'smartstudy_show_grid':               { skip: 'UI 偏好，保留 localStorage' },
  'smartstudy_collapsed_groups':        { skip: 'UI 偏好，保留 localStorage' },
  'smartstudy_node_shape':              { skip: 'UI 偏好，保留 localStorage' },
  'smartstudy_label_pos':               { skip: 'UI 偏好，保留 localStorage' },
  'smartstudy_edge_color':              { skip: 'UI 偏好，保留 localStorage' },
  'smartstudy_edge_width':              { skip: 'UI 偏好，保留 localStorage' },
  'smartstudy_force_params':            { skip: '力导向参数，保留 localStorage' },
  'smartstudy_theme':                   { skip: '配置，保留 localStorage' },
  'smartstudy_theme_follow':            { skip: '配置，保留 localStorage' },
  'smartstudy_font_size':               { skip: '配置，保留 localStorage' },
  'smartstudy_user_profile':            { skip: '用户画像，保留 localStorage' },
  'smartstudy_user_profile_v2':         { skip: '用户画像，保留 localStorage' },
  'smartstudy_ai_config':               { skip: 'AI 配置，保留 localStorage' },
  'smartstudy_ai_config_v2':            { skip: 'AI 配置，保留 localStorage' },
  'smartstudy_pomodoro_state':          { skip: '番茄钟瞬态状态，保留 localStorage' },
  'smartstudy_notifications':           { skip: '配置，保留 localStorage' },
  'smartstudy_auto_save':               { skip: '配置，保留 localStorage' },
  'smartstudy_export_count':            { skip: '统计计数，保留 localStorage' },
  'smartstudy_import_count':            { skip: '统计计数，保留 localStorage' },
  'smartstudy_reflection_prompts':      { skip: '缓存，保留 localStorage' },
  'smartstudy_dag_view_mode':           { skip: 'PathFlow UI 配置，保留 localStorage' },
  'smartstudy_dag_zpd_highlight':       { skip: 'PathFlow UI 配置，保留 localStorage' },
  'smartstudy_flow_view_mode':          { skip: 'PathFlow UI 配置，保留 localStorage' },
  'smartstudy_daily_generate_count':    { skip: 'AI 试卷日计数，examPaperSlice 直写 localStorage' },
  'smartstudy_daily_generate_date':     { skip: 'AI 试卷日计数日期，examPaperSlice 直写 localStorage' },
  'smartstudy_last_sync_at':            { skip: '云同步时间戳，authSlice 直写 localStorage' },
  'smartstudy_sync_timestamps':         { skip: '云同步时间戳表，authSlice 直写 localStorage' },
  'smartstudy_wrong_answer_review_log': { skip: '错题复习日志按设计存 localStorage（appSlice:268 直接读该 key），无对应 Dexie 表' },
  'studytrace_wa_review_log':           { skip: '错题复习日志的历史 key，loadWrongAnswerReviewLog 合并读取，无对应 Dexie 表' },
  'smartstudy_migration_v8_wrong_status': { skip: 'v8 迁移标记，不应迁移' },
}

/** 运行时读写路由：当前仍由 storage.js 路由的 key → Dexie 表名（历史别名除外） */
export const KEY_TO_TABLE = Object.fromEntries(
  Object.entries(STORAGE_KEY_ROUTING)
    .filter(([, spec]) => spec.table && !spec.migrationOnly)
    .map(([key, spec]) => [key, spec.table])
)

/** 迁移目标：db/migration.js 消费的唯一来源（含历史别名；migrationSkip 的键不在其中） */
export const MIGRATION_TABLE_TARGETS = Object.fromEntries(
  Object.entries(STORAGE_KEY_ROUTING)
    .filter(([, spec]) => spec.table && !spec.migrationSkip)
    .map(([key, spec]) => [key, spec.mapKey ? { table: spec.table, mapKey: spec.mapKey } : { table: spec.table }])
)

/** 不迁移的 key → 原因（skip 与 migrationSkip 合并，供迁移守卫与诊断引用） */
export const MIGRATION_SKIP_REASONS = Object.fromEntries(
  Object.entries(STORAGE_KEY_ROUTING)
    .filter(([, spec]) => spec.skip || spec.migrationSkip)
    .map(([key, spec]) => [key, spec.skip || spec.migrationSkip])
)

/**
 * 配置类数据 key 列表 — 这些保留在 localStorage（<1MB）
 */
const CONFIG_KEYS = new Set([
  'smartstudy_theme',
  'smartstudy_theme_follow',
  'smartstudy_font_size',
  'smartstudy_user_profile',
  'smartstudy_user_profile_v2',
  'smartstudy_ai_config',
  'smartstudy_ai_config_v2',
  'smartstudy_settings',
  'smartstudy_notifications',
  'smartstudy_auto_save',
  'smartstudy_pomodoro_state',
  'smartstudy_connection_style',
  'smartstudy_card_mode',
  'smartstudy_show_grid',
  'smartstudy_node_shape',
  'smartstudy_label_pos',
  'smartstudy_edge_color',
  'smartstudy_edge_width',
  'smartstudy_force_params',
  'smartstudy_collapsed_groups',
  STORAGE_KEYS.AI_ASSISTANT_ENABLED,
  'smartstudy_reflection_prompts',
  'smartstudy_export_count',
  'smartstudy_import_count',
  'smartstudy_unlocked_list',
  'smartstudy_locked_nodes',
  'smartstudy_hidden_nodes',
  'smartstudy_active_tab',
  'smartstudy_annotations',
  'smartstudy_undo_stack',
  'smartstudy_redo_stack',
  'smartstudy_graph_counter_v3',
  'smartstudy_graph_history',
  // PathFlow UI 配置
  'smartstudy_dag_view_mode',
  'smartstudy_dag_zpd_highlight',
  'smartstudy_flow_view_mode',
])

/**
 * 从存储加载数据
 * 配置类 key 从 localStorage 读取，业务数据从 IndexedDB 读取
 * @param {string} key - STORAGE_KEYS 常量或 localStorage key
 * @returns {Promise<any|null>} 数据或 null
 */
export async function loadData(key) {
  // 配置类数据直接读 localStorage
  if (CONFIG_KEYS.has(key)) {
    return loadFromLocalStorage(key)
  }

  // 业务数据从 IndexedDB 读取
  const tableName = KEY_TO_TABLE[key]
  if (!tableName) {
    // 未映射的 key，fallback 到 localStorage
    return loadFromLocalStorage(key)
  }

  try {
    const table = db.table(tableName)
    const items = await table.toArray()
    return items.length > 0 ? items : null
  } catch (err) {
    console.warn(`[Storage] IndexedDB 加载 ${key} 失败，fallback localStorage:`, err)
    return loadFromLocalStorage(key)
  }
}

/**
 * 同步版本 — 仅用于 store 初始化时需要同步读取的场景
 * 业务数据优先从 localStorage 读取（迁移前兼容），配置数据直接读 localStorage
 * @param {string} key - STORAGE_KEYS 常量或 localStorage key
 * @returns {any|null} 数据或 null
 */
export function loadDataSync(key) {
  try {
    const data = localStorage.getItem(key)
    return data ? JSON.parse(data) : null
  } catch (error) {
    console.error(`加载数据失败 [${key}]:`, error)
    return null
  }
}

/**
 * 保存数据到存储
 * 配置类 key 写 localStorage，业务数据写 IndexedDB
 * @param {string} key - STORAGE_KEYS 常量或 localStorage key
 * @param {any} data - 要保存的数据
 * @returns {Promise<boolean>} 是否成功
 */
export async function saveData(key, data) {
  // 配置类数据直接写 localStorage
  if (CONFIG_KEYS.has(key)) {
    return saveToLocalStorage(key, data)
  }

  // 业务数据写 IndexedDB
  const tableName = KEY_TO_TABLE[key]
  if (!tableName) {
    // 未映射的 key，fallback 写 localStorage
    return saveToLocalStorage(key, data)
  }

  try {
    // Dexie 的 Table 泛型在 checkJs 下会触发「类型实例化过深」，这里按 any 使用；
    // 表名来自 KEY_TO_TABLE 白名单，不存在拼写漂移风险。
    const table = /** @type {any} */ (db.table(tableName))
    if (Array.isArray(data)) {
      // 清空 + 批量写入必须在同一事务里：否则中途失败会留下被清空的表（ST-AUD-004）
      await /** @type {any} */ (db).transaction('rw', table, async () => {
        await table.clear()
        if (data.length > 0) {
          await table.bulkPut(data)
        }
      })
    } else if (data && typeof data === 'object') {
      // 单个对象：用 put（有则更新，无则插入）
      await table.put(data)
    }
    return true
  } catch (err) {
    console.error(`[Storage] IndexedDB 保存 ${key} 失败:`, err)
    // 已映射到 IndexedDB 的表不再回落写 localStorage：那会产生第二份副本，
    // 并把失败上报成成功（ST-AUD-004）。调用方据返回值自行处理。
    return false
  }
}

/** 数据库里的所有业务表名（取自 Dexie schema，避免手写清单漂移）（ST-AUD-003） */
export function listBusinessTables() {
  return db.tables.map((t) => t.name)
}

/**
 * 在单个事务里整表替换给定表；任意一张失败则全部回滚（ST-AUD-002）。
 * 只处理「记录数组」形状的表，返回实际写入的表名。
 */
export async function replaceTablesInTransaction(tables) {
  const names = Object.keys(tables).filter(
    (name) => Array.isArray(tables[name]) && db.tables.some((t) => t.name === name)
  )
  if (names.length === 0) throw new Error('没有可导入的数据表')

  const tableList = names.map((name) => /** @type {any} */ (db.table(name)))
  await /** @type {any} */ (db).transaction('rw', tableList, async () => {
    for (const name of names) {
      const table = db.table(name)
      await table.clear()
      if (tables[name].length > 0) await table.bulkPut(tables[name])
    }
  })
  return names
}

/**
 * 同步版本 — store 中某些场景需要同步保存到 localStorage
 * @param {string} key
 * @param {any} data
 * @returns {boolean}
 */
export function saveDataSync(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data))
    return true
  } catch (error) {
    console.error(`保存数据失败 [${key}]:`, error)
    return false
  }
}

/**
 * 删除数据
 * 配置类 key 从 localStorage 删除，业务数据从 IndexedDB 删除
 * @param {string} key - STORAGE_KEYS 常量或 localStorage key
 * @param {string} [id] - 可选的单条记录 ID
 * @returns {Promise<boolean>}
 */
export async function deleteData(key, id) {
  if (CONFIG_KEYS.has(key)) {
    try {
      localStorage.removeItem(key)
      return true
    } catch (err) {
      console.error(`删除数据失败 [${key}]:`, err)
      return false
    }
  }

  const tableName = KEY_TO_TABLE[key]
  if (!tableName) {
    try {
      localStorage.removeItem(key)
      return true
    } catch (err) {
      console.error(`删除数据失败 [${key}]:`, err)
      return false
    }
  }

  try {
    if (id) {
      await db.table(tableName).delete(id)
    } else {
      await db.table(tableName).clear()
    }
    return true
  } catch (err) {
    console.error(`[Storage] IndexedDB 删除 ${key} 失败:`, err)
    return false
  }
}

/**
 * 清除所有 StudyTrace 数据（IndexedDB + localStorage）
 * 保留迁移标记（防止重复迁移）和配置类数据（用户偏好）
 * @returns {Promise<boolean>}
 */
export async function clearAllData() {
  try {
    // 清除 IndexedDB 的所有表：直接取 Dexie schema，不用手写清单
    // （KEY_TO_TABLE 只有 33 项、db.js 有 40+ 张表，漏掉的表会留下残数据）（ST-AUD-005）
    await /** @type {any} */ (db).transaction('rw', db.tables, async () => {
      for (const table of db.tables) {
        await table.clear()
      }
    })

    // 清除 localStorage 中所有 smartstudy_ 开头的业务数据（保留配置和迁移标记）
    const preserveKeys = new Set([
      'studytrace_migrated_to_idb',
      'studytrace_migration_date',
      'studytrace_migration_version',
      ...CONFIG_KEYS,
    ])

    const keysToRemove = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.startsWith('smartstudy_') && !preserveKeys.has(key)) {
        keysToRemove.push(key)
      }
    }
    keysToRemove.forEach(k => localStorage.removeItem(k))

    console.log('[Storage] 所有业务数据已清除（保留配置和迁移标记）')
    return true
  } catch (err) {
    console.error('[Storage] 清除数据失败:', err)
    return false
  }
}

/**
 * 保存数据到 localStorage（用于配置类数据 <1MB）
 * @param {string} key
 * @param {any} data
 * @returns {boolean}
 */
export function saveToLocalStorage(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data))
    return true
  } catch (error) {
    console.error(`保存到 localStorage 失败 [${key}]:`, error)
    return false
  }
}

/**
 * 从 localStorage 读取数据（用于配置读取）
 * @param {string} key
 * @returns {any|null}
 */
export function loadFromLocalStorage(key) {
  try {
    const data = localStorage.getItem(key)
    return data ? JSON.parse(data) : null
  } catch (error) {
    console.error(`从 localStorage 加载失败 [${key}]:`, error)
    return null
  }
}
