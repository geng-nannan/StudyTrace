/**
 * localStorage → IndexedDB 数据迁移服务
 * 检测迁移标记，逐一读取所有 STORAGE_KEYS + 硬编码 graph key，
 * 解析 JSON，写入对应 Dexie 表，设置迁移标记防止重复迁移
 */
import { db } from './db.js'
import { STORAGE_KEYS } from '../utils/storage.js'

/** 迁移标记 key（localStorage） */
const MIGRATION_FLAG_KEY = 'studytrace_migrated_to_idb'
const MIGRATION_DATE_KEY = 'studytrace_migration_date'
const MIGRATION_VERSION_KEY = 'studytrace_migration_version'

/**
 * localStorage key → Dexie table name 映射表
 * 配置类数据（theme, fontSize, aiConfig 等）保留在 localStorage，不迁移
 */
const KEY_TO_TABLE_MAP = {
  'smartstudy_notes_v2':                  'notes',
  'smartstudy_notes':                     'notes',
  'smartstudy_flashcards_v3':             'flashcards',
  'smartstudy_flashcards':                'flashcards',
  'smartstudy_folders':                   'folders',
  'smartstudy_graph_nodes_v3':            'graphNodes',
  'smartstudy_graph_nodes':               'graphNodes',
  'smartstudy_graph_links_v3':            'graphLinks',
  'smartstudy_graph_links':               'graphLinks',
  'smartstudy_review_logs':               'reviewLogs',
  'smartstudy_review_log':                'reviewLogs',
  'smartstudy_achievements_v2':           'achievements',
  'smartstudy_achievements':              'achievements',
  'smartstudy_cycle_logs_v2':             'cycleLogs',
  'smartstudy_cycle_logs':                'cycleLogs',
  'smartstudy_feynman_sessions_v2':       'feynmanSessions',
  'smartstudy_feynman_sessions':          'feynmanSessions',
  'smartstudy_reflections':               'reflections',
  'smartstudy_exams':                     'exams',
  'smartstudy_tags_v2':                   'tags',
  'smartstudy_global_tags_v2':            'tags',
  'smartstudy_global_tags':               'tags',
  'smartstudy_content_links_v2':          'contentLinks',
  'smartstudy_content_links':             'contentLinks',
  'smartstudy_daily_goals':               'goals',
  'smartstudy_study_heatmap':             'studyDays',
  'smartstudy_locked_nodes':              '__skip', // 字符串ID数组，由特殊处理块独立迁移
  'smartstudy_hidden_nodes':              '__skip', // 字符串ID数组，由特殊处理块独立迁移
  'smartstudy_graph_snapshots_v3':        'graphSnapshots',
  'smartstudy_snapshots':                 'graphSnapshots',
  'smartstudy_graph_tabs':                'graphTabs',
  'smartstudy_node_comments':             'nodeComments',
  'smartstudy_mastery_milestones_v2':     'masteryMilestones',
  'smartstudy_mastery_milestones':        'masteryMilestones',
  'smartstudy_graph_counter_v3':          '__skip', // 计数器合入 graphNodes
  'smartstudy_connection_style':          '__skip', // UI偏好保留localStorage
  'smartstudy_card_mode':                 '__skip',
  'smartstudy_show_grid':                 '__skip',
  'smartstudy_active_tab':                '__skip',
  'smartstudy_graph_history':             '__skip',
  'smartstudy_annotations':               '__skip', // annotation合入nodes
  'smartstudy_undo_stack':                '__skip', // undo/redo 不迁移
  'smartstudy_redo_stack':                '__skip',
  'smartstudy_collapsed_groups':          '__skip',
  'smartstudy_node_shape':                '__skip',
  'smartstudy_label_pos':                 '__skip',
  'smartstudy_edge_color':                '__skip',
  'smartstudy_edge_width':                '__skip',
  'smartstudy_force_params':              '__skip',
  'smartstudy_theme':                     '__skip', // 配置保留localStorage
  'smartstudy_theme_follow':              '__skip',
  'smartstudy_font_size':                 '__skip',
  'smartstudy_user_profile':              '__skip',
  'smartstudy_user_profile_v2':           '__skip',
  'smartstudy_ai_config':                 '__skip',
  'smartstudy_ai_config_v2':              '__skip',
  'smartstudy_pomodoro_state':            '__skip',
  'smartstudy_pomodoro_log':              '__skip', // 番茄钟日志特殊处理
  'smartstudy_settings':                  '__skip',
  'smartstudy_notifications':             '__skip',
  'smartstudy_auto_save':                 '__skip',
  'smartstudy_export_count':              '__skip',
  'smartstudy_import_count':              '__skip',
  'smartstudy_unlocked_list':             '__skip', // 合入achievements
  'smartstudy_streak_v2':                 '__skip', // streak合入analytics
  'smartstudy_streak':                    '__skip',
  'smartstudy_study_time_v2':             '__skip', // studyTime合入analytics
  'smartstudy_study_time':                '__skip',
  'smartstudy_card_tags':                 '__skip', // 合入tags
  'smartstudy_starred_cards':             '__skip', // 合入flashcards
  'smartstudy_migration_v2':              '__skip', // 迁移标记不迁移
  'smartstudy_ai_assistant_enabled':      '__skip', // 配置保留localStorage
  'smartstudy_reflection_prompts':        '__skip', // 缓存不迁移
}

/** 需要从 localStorage 全量扫描的额外 key（不在 STORAGE_KEYS 中） */
const EXTRA_LS_KEYS = [
  'smartstudy_graph_nodes_v3',
  'smartstudy_graph_links_v3',
  'smartstudy_graph_counter_v3',
  'smartstudy_locked_nodes',
  'smartstudy_hidden_nodes',
  'smartstudy_node_comments',
  'smartstudy_connection_style',
  'smartstudy_card_mode',
  'smartstudy_show_grid',
  'smartstudy_graph_tabs',
  'smartstudy_active_tab',
  'smartstudy_graph_history',
  'smartstudy_annotations',
  'smartstudy_undo_stack',
  'smartstudy_redo_stack',
  'smartstudy_snapshots',
  'smartstudy_collapsed_groups',
  'smartstudy_theme',
  'smartstudy_theme_follow',
  'smartstudy_node_shape',
  'smartstudy_label_pos',
  'smartstudy_edge_color',
  'smartstudy_edge_width',
  'smartstudy_force_params',
  'smartstudy_achievements_v2',
  'smartstudy_cycle_logs_v2',
  'smartstudy_feynman_sessions_v2',
  'smartstudy_tags_v2',
  'smartstudy_global_tags_v2',
  'smartstudy_content_links_v2',
  'smartstudy_mastery_milestones_v2',
  'smartstudy_notes_v2',
  'smartstudy_flashcards_v3',
  'smartstudy_review_logs',
  'smartstudy_reflections',
  'smartstudy_exams',
  'smartstudy_daily_goals',
  'smartstudy_study_heatmap',
  'smartstudy_starred_cards',
  'smartstudy_card_tags',
  'smartstudy_pomodoro_log',
  'smartstudy_user_profile_v2',
  'smartstudy_ai_config_v2',
  'smartstudy_font_size',
  'smartstudy_notifications',
  'smartstudy_auto_save',
  'smartstudy_export_count',
  'smartstudy_import_count',
  'smartstudy_unlocked_list',
  'smartstudy_streak_v2',
  'smartstudy_study_time_v2',
  'smartstudy_migration_v2',
  'smartstudy_ai_assistant_enabled',
  'smartstudy_reflection_prompts',
]

/**
 * 检查是否已完成迁移
 * @returns {boolean} true=已迁移，false=未迁移
 */
export function checkMigrationFlag() {
  return localStorage.getItem(MIGRATION_FLAG_KEY) === 'true'
}

/**
 * 执行 localStorage → IndexedDB 全量数据迁移
 * 逐一读取所有 key，解析 JSON，写入对应 Dexie 表
 * 迁移后设置标记，失败时保留 localStorage 数据不删除
 * @returns {Object} 迁移结果 { success, tablesMigrated, errors }
 */
export async function migrateAllData() {
  if (checkMigrationFlag()) {
    return { success: true, tablesMigrated: 0, errors: [], message: 'Already migrated' }
  }

  const result = { success: true, tablesMigrated: 0, errors: [] }
  const tableWrites = {} // tableName → items[]

  // 收集所有需要迁移的 localStorage key
  const allKeys = new Set()

  // 从 STORAGE_KEYS 常量收集
  Object.values(STORAGE_KEYS).forEach(key => allKeys.add(key))

  // 从额外硬编码 key 收集
  EXTRA_LS_KEYS.forEach(key => allKeys.add(key))

  // 扫描 localStorage 中所有 smartstudy_ 开头的 key
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key && key.startsWith('smartstudy_')) {
      allKeys.add(key)
    }
  }

  // 逐一读取并归类
  for (const lsKey of allKeys) {
    const tableName = KEY_TO_TABLE_MAP[lsKey]
    if (!tableName || tableName === '__skip') continue

    try {
      const raw = localStorage.getItem(lsKey)
      if (!raw) continue

      const data = JSON.parse(raw)
      if (!data) continue

      // 不同数据类型需要不同的处理
      if (tableName === 'studyDays' && typeof data === 'object' && !Array.isArray(data)) {
        // studyHeatmap 是 { "date": count } 格式，需转换为 StudyDay 数组
        const items = Object.entries(data).map(([date, count]) => ({
          date,
          totalMinutes: 0,
          cardCount: typeof count === 'number' ? count : 0,
          noteCount: 0,
        }))
        if (!tableWrites[tableName]) tableWrites[tableName] = []
        tableWrites[tableName].push(...items)
      } else if (Array.isArray(data)) {
        // 确保每个元素有 id（Dexie 要求主键）
        const items = data.map(item => {
          if (!item.id) item.id = generateId()
          return item
        })
        if (!tableWrites[tableName]) tableWrites[tableName] = []
        tableWrites[tableName].push(...items)
      } else if (typeof data === 'object') {
        // 单个对象（如 folders 单项、nodeComments 对象等）
        if (lsKey === 'smartstudy_node_comments' || lsKey === 'smartstudy_node_comments') {
          // nodeComments 是 { nodeId: comment[] } 格式，需转换为 NodeComment 数组
          const items = []
          Object.entries(data).forEach(([nodeId, comments]) => {
            if (Array.isArray(comments)) {
              comments.forEach(comment => {
                items.push({
                  id: comment.id || generateId(),
                  nodeId,
                  text: comment.text || '',
                  createdAt: comment.createdAt || new Date().toISOString(),
                })
              })
            }
          })
          if (!tableWrites[tableName]) tableWrites[tableName] = []
          tableWrites[tableName].push(...items)
        } else {
          // 单个对象直接作为一条记录
          if (!data.id) data.id = generateId()
          if (!tableWrites[tableName]) tableWrites[tableName] = []
          tableWrites[tableName].push(data)
        }
      }
    } catch (err) {
      result.errors.push({ key: lsKey, error: err.message })
      console.warn(`[Migration] 读取 ${lsKey} 失败:`, err.message)
    }
  }

  // 特殊处理：lockedNodes 和 hiddenNodes 合入 graphNodes
  try {
    const lockedRaw = localStorage.getItem('smartstudy_locked_nodes')
    const hiddenRaw = localStorage.getItem('smartstudy_hidden_nodes')
    const lockedNodes = lockedRaw ? JSON.parse(lockedRaw) : []
    const hiddenNodes = hiddenRaw ? JSON.parse(hiddenRaw) : []

    if (tableWrites.graphNodes && tableWrites.graphNodes.length > 0) {
      // 为每个 node 添加 locked 和 hidden 属性
      const lockedSet = new Set(Array.isArray(lockedNodes) ? lockedNodes : [])
      const hiddenSet = new Set(Array.isArray(hiddenNodes) ? hiddenNodes : [])
      tableWrites.graphNodes = tableWrites.graphNodes.map(node => ({
        ...node,
        locked: lockedSet.has(node.id),
        hidden: hiddenSet.has(node.id),
      }))
    }
  } catch (err) {
    result.errors.push({ key: 'locked/hidden merge', error: err.message })
  }

  // 特殊处理：starredCards 合入 flashcards 的 starred 属性
  try {
    const starredRaw = localStorage.getItem('smartstudy_starred_cards')
    const starredCards = starredRaw ? JSON.parse(starredRaw) : []

    if (tableWrites.flashcards && tableWrites.flashcards.length > 0) {
      const starredSet = new Set(Array.isArray(starredCards) ? starredCards : [])
      tableWrites.flashcards = tableWrites.flashcards.map(card => ({
        ...card,
        starred: starredSet.has(card.id),
      }))
    }
  } catch (err) {
    result.errors.push({ key: 'starred merge', error: err.message })
  }

  // 批量写入 Dexie 表
  for (const [tableName, items] of Object.entries(tableWrites)) {
    if (items.length === 0) continue
    try {
      await db.table(tableName).bulkAdd(items, { allKeys: true })
      result.tablesMigrated++
    } catch (err) {
      // bulkAdd 可能因 key 冲突失败，使用 bulkPut 替代
      try {
        await db.table(tableName).bulkPut(items)
        result.tablesMigrated++
      } catch (err2) {
        result.errors.push({ table: tableName, error: err2.message })
        result.success = false
        console.warn(`[Migration] 写入 ${tableName} 失败:`, err2.message)
      }
    }
  }

  // 设置迁移标记
  if (result.success) {
    localStorage.setItem(MIGRATION_FLAG_KEY, 'true')
    localStorage.setItem(MIGRATION_DATE_KEY, new Date().toISOString())
    localStorage.setItem(MIGRATION_VERSION_KEY, '1')
    console.log(`[Migration] 迁移完成：${result.tablesMigrated} 个表，${result.errors.length} 个错误`)
  } else {
    console.warn('[Migration] 迁移部分失败，localStorage 数据保留不删除')
  }

  return result
}

/**
 * 获取迁移状态信息
 * @returns {Object} 迁移状态 { migrated, date, version }
 */
export function getMigrationStatus() {
  return {
    migrated: localStorage.getItem(MIGRATION_FLAG_KEY) === 'true',
    date: localStorage.getItem(MIGRATION_DATE_KEY) || null,
    version: localStorage.getItem(MIGRATION_VERSION_KEY) || null,
  }
}

/** ID 生成辅助函数 */
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2)
}
