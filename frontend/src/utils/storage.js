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
 * STORAGE_KEY → Dexie table name 映射
 * 用于 loadData/saveData 将 key 自动路由到正确的 IndexedDB 表
 */
const KEY_TO_TABLE = {
  [STORAGE_KEYS.NOTES]:            'notes',
  [STORAGE_KEYS.FLASHCARDS]:       'flashcards',
  [STORAGE_KEYS.FOLDERS]:          'folders',
  [STORAGE_KEYS.REVIEW_LOG]:       'reviewLogs',
  [STORAGE_KEYS.STUDY_HEATMAP]:    'studyDays',
  [STORAGE_KEYS.DAILY_GOALS]:      'goals',
  [STORAGE_KEYS.EXAMS]:            'exams',
  [STORAGE_KEYS.CYCLE_LOGS]:       'cycleLogs',
  [STORAGE_KEYS.CONTENT_LINKS]:    'contentLinks',
  [STORAGE_KEYS.GLOBAL_TAGS]:      'tags',
  [STORAGE_KEYS.MASTERY_MILESTONES]: 'masteryMilestones',
  'smartstudy_graph_nodes_v3':     'graphNodes',
  'smartstudy_graph_links_v3':     'graphLinks',
  'smartstudy_reflections':        'reflections',
  'smartstudy_feynman_sessions':   'feynmanSessions',
  'smartstudy_achievements_v2':    'achievements',
  'smartstudy_graph_snapshots_v3': 'graphSnapshots',
  'smartstudy_snapshots':          'graphSnapshots',
  'smartstudy_graph_tabs':         'graphTabs',
  'smartstudy_node_comments':      'nodeComments',
  [STORAGE_KEYS.WRONG_ANSWERS]:    'wrongAnswers',
  [STORAGE_KEYS.PENDING_IMAGES]:   'pendingImages',
  [STORAGE_KEYS.EXAM_PAPERS]:       'examPapers',
  [STORAGE_KEYS.PENDING_EXAM_REQUESTS]: 'pendingExamRequests',
  // PathFlow v3 新增映射
  [STORAGE_KEYS.FLOW_SESSIONS]:    'flowSessions',
  [STORAGE_KEYS.FLOW_SNAPSHOTS]:   'flowSnapshots',
  [STORAGE_KEYS.ENERGY_PROFILE]:   'energyProfile',
  [STORAGE_KEYS.HABIT_STRENGTH]:   'habitStrength',
  [STORAGE_KEYS.BKT_PARAMS]:       'bktParams',
  [STORAGE_KEYS.BKT_HISTORY]:      'bktHistory',
  [STORAGE_KEYS.DIFFICULTY_CONFIG]: 'difficultyConfig',
  [STORAGE_KEYS.PATH_RECOMMENDATIONS]: 'pathRecommendations',
  [STORAGE_KEYS.MASTERY_GATES]:    'masteryGates',
  [STORAGE_KEYS.GOAL_PLANS]:       'goalPlans',
}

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
    const table = db.table(tableName)
    if (Array.isArray(data)) {
      // 数组数据：先清空表再 bulkPut
      await table.clear()
      if (data.length > 0) {
        await table.bulkPut(data)
      }
    } else if (data && typeof data === 'object') {
      // 单个对象：用 put（有则更新，无则插入）
      await table.put(data)
    }
    return true
  } catch (err) {
    console.error(`[Storage] IndexedDB 保存 ${key} 失败:`, err)
    // fallback 写 localStorage
    return saveToLocalStorage(key, data)
  }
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
    // 清除 IndexedDB 所有业务表
    const businessTables = Object.values(KEY_TO_TABLE)
    for (const tableName of businessTables) {
      await db.table(tableName).clear()
    }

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
