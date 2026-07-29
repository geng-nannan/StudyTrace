/**
 * localStorage → IndexedDB 数据迁移服务
 * 检测迁移标记，逐一读取所有 STORAGE_KEYS + 硬编码 graph key，
 * 解析 JSON，写入对应 Dexie 表，设置迁移标记防止重复迁移
 */
import { db } from './db.js'
import { STORAGE_KEYS } from '../utils/storage.js'
import { generateId } from '../utils/id.js'
import { deriveWrongAnswerStatus, VALID_STATUSES } from '../domain/wrongAnswerStatus.js'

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
 * v7 知识模型迁移：从 wrongAnswers / examPapers 提取科目，创建 Subject 记录，
 * 标记 graphNodes "待整理"（当标签匹配科目名时），创建 contentLinks 推断关联
 * 幂等、安全、不自动绑定未确认的关系
 * @returns {Object} 迁移结果 { success, subjectsCreated, nodesTagged, contentLinksCreated, errors }
 */
export async function migrateV7KnowledgeModel() {
  const currentVersion = localStorage.getItem(MIGRATION_VERSION_KEY)
  if (currentVersion && parseInt(currentVersion, 10) >= 7) {
    return { success: true, subjectsCreated: 0, nodesTagged: 0, contentLinksCreated: 0, errors: [], message: 'Already migrated to v7' }
  }

  const result = { success: true, subjectsCreated: 0, nodesTagged: 0, contentLinksCreated: 0, errors: [] }

  try {
    // ── a. 从 wrongAnswers 和 examPapers 收集科目名 ──
    const subjectSet = new Set()

    try {
      const wrongAnswers = await db.wrongAnswers.toArray()
      wrongAnswers.forEach(wa => {
        if (wa.subject && typeof wa.subject === 'string') {
          subjectSet.add(wa.subject.trim())
        }
      })
    } catch (err) {
      result.errors.push({ source: 'wrongAnswers', error: err.message })
      console.warn('[Migration v7] 读取 wrongAnswers 失败:', err.message)
    }

    try {
      const examPapers = await db.examPapers.toArray()
      examPapers.forEach(ep => {
        if (ep.subject && typeof ep.subject === 'string') {
          subjectSet.add(ep.subject.trim())
        }
      })
    } catch (err) {
      result.errors.push({ source: 'examPapers', error: err.message })
      console.warn('[Migration v7] 读取 examPapers 失败:', err.message)
    }

    // ── b. 为每个唯一科目创建 Subject 记录（不重复） ──
    for (const subjectName of subjectSet) {
      try {
        const existing = await db.subjects.where('name').equals(subjectName).first()
        if (!existing) {
          await db.subjects.add({ id: generateId(), name: subjectName })
          result.subjectsCreated++
        }
      } catch (err) {
        result.errors.push({ subject: subjectName, error: err.message })
        console.warn(`[Migration v7] 创建科目「${subjectName}」失败:`, err.message)
      }
    }

    // ── c. graphNodes 标签匹配科目名 → 标记"待整理" ──
    try {
      const graphNodes = await db.graphNodes.toArray()
      const subjectArray = [...subjectSet]
      for (const node of graphNodes) {
        const nodeTags = node.tags || []
        const matched = nodeTags.some(tag => subjectArray.includes(tag))
        if (matched && !nodeTags.includes('待整理')) {
          await db.graphNodes.update(node.id, { tags: [...nodeTags, '待整理'] })
          result.nodesTagged++
        }
      }
    } catch (err) {
      result.errors.push({ source: 'graphNodes', error: err.message })
      console.warn('[Migration v7] 处理 graphNodes 失败:', err.message)
    }

    // ── d. 创建 contentLinks（仅对确定的关系：wrongAnswer → subject） ──
    try {
      const allSubjects = await db.subjects.toArray()
      const subjectMap = new Map(allSubjects.map(s => [s.name, s.id]))

      const wrongAnswers = await db.wrongAnswers.toArray()
      for (const wa of wrongAnswers) {
        const subjectId = wa.subject ? subjectMap.get(wa.subject.trim()) : null
        if (!subjectId || !wa.id) continue

        // 检查是否已存在同类链接（避免重复）
        const existing = await db.contentLinks
          .where('sourceType').equals('wrongAnswer')
          .filter(link => link.sourceId === wa.id && link.targetType === 'subject' && link.targetId === subjectId && link.linkType === 'belongs_to')
          .first()

        if (!existing) {
          await db.contentLinks.add({
            id: generateId(),
            sourceType: 'wrongAnswer',
            sourceId: wa.id,
            targetType: 'subject',
            targetId: subjectId,
            linkType: 'belongs_to',
          })
          result.contentLinksCreated++
        }
      }
    } catch (err) {
      result.errors.push({ source: 'contentLinks', error: err.message })
      console.warn('[Migration v7] 创建 contentLinks 失败:', err.message)
    }

    // ── e. 设置迁移版本 ──
    localStorage.setItem(MIGRATION_VERSION_KEY, '7')

    console.log(`[Migration v7] 完成：${result.subjectsCreated} 科目，${result.nodesTagged} 待整理标记，${result.contentLinksCreated} 链接`)
  } catch (err) {
    result.success = false
    result.errors.push({ global: err.message })
    console.error('[Migration v7] 迁移失败:', err.message)
  }

  return result
}

/**
 * 获取迁移状态信息
 * @returns {Object} 迁移状态 { migrated, date, version }
 */
/**
 * v8 迁移：为所有错题补充 status 字段。
 * 已有有效 status 的条目跳过；无 status 的条目用 deriveWrongAnswerStatus 推导。
 * 只增加/修正 status，不删除任何旧字段。幂等。
 *
 * @param {Object} [options]
 * @param {Array}  [options.wrongAnswers] - 可选的错题数组，不传则从 IndexedDB 读取
 * @returns {{ success: boolean, migrated: number, skipped: number, errors: string[] }}
 */
export async function migrateV8WrongAnswerStatus({ wrongAnswers: externalWAs } = {}) {
  const result = { success: true, migrated: 0, skipped: 0, errors: [] }
  const MIGRATION_KEY = 'smartstudy_migration_v8_wrong_status'

  try {
    // 检查是否已执行（幂等）
    if (localStorage.getItem(MIGRATION_KEY) === 'true') {
      return { ...result, message: 'Already migrated' }
    }

    // 1. 收集所有错题
    let items = externalWAs
    if (!items) {
      try {
        items = await db.wrongAnswers.toArray()
      } catch {
        items = []
      }
    }

    // 2. 也尝试从 localStorage 读取
    let localItems = []
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.WRONG_ANSWERS)
      if (raw) localItems = JSON.parse(raw)
    } catch {}

    // 合并去重
    const seenIds = new Set()
    const allItems = []
    for (const item of items) {
      if (item.id && !seenIds.has(item.id)) {
        seenIds.add(item.id)
        allItems.push(item)
      }
    }
    for (const item of localItems) {
      if (item.id && !seenIds.has(item.id)) {
        seenIds.add(item.id)
        allItems.push(item)
      }
    }

    // 3. 推导/补全 status
    for (const wa of allItems) {
      try {
        // 已有有效 status → 跳过
        if (wa.status && VALID_STATUSES.has(wa.status)) {
          result.skipped++
          continue
        }

        const derived = deriveWrongAnswerStatus(wa)
        wa.status = derived
        result.migrated++

        // 4. 写入 IndexedDB
        try {
          await db.wrongAnswers.put(wa)
        } catch (err) {
          result.errors.push(`IndexedDB 写入失败 ${wa.id}: ${err.message}`)
        }
      } catch (err) {
        result.errors.push(`处理错题 ${wa.id} 失败: ${err.message}`)
      }
    }

    // 5. 写回 localStorage
    try {
      const finalList = localItems.map(old => {
        const updated = allItems.find(w => w.id === old.id)
        return updated || old
      })
      // 同时补全不在 localItems 中的条目
      for (const wa of allItems) {
        if (!finalList.find(w => w.id === wa.id)) {
          finalList.push(wa)
        }
      }
      localStorage.setItem(STORAGE_KEYS.WRONG_ANSWERS, JSON.stringify(finalList))
    } catch (err) {
      result.errors.push(`localStorage 写入失败: ${err.message}`)
    }

    // 6. 设置迁移标记
    localStorage.setItem(MIGRATION_KEY, 'true')
    localStorage.setItem(MIGRATION_VERSION_KEY, '8')

    console.log(`[Migration v8] 完成：${result.migrated} 条已迁移，${result.skipped} 条已跳过`)
  } catch (err) {
    result.success = false
    result.errors.push(`v8 迁移失败: ${err.message}`)
    console.error('[Migration v8] 失败:', err.message)
  }

  return result
}

export function getMigrationStatus() {
  return {
    migrated: localStorage.getItem(MIGRATION_FLAG_KEY) === 'true',
    date: localStorage.getItem(MIGRATION_DATE_KEY) || null,
    version: localStorage.getItem(MIGRATION_VERSION_KEY) || null,
  }
}
