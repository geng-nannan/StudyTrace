/**
 * localStorage → IndexedDB 数据迁移服务
 * 检测迁移标记，按 utils/storage.js 的 STORAGE_KEY_ROUTING（唯一来源）逐 key 读取，
 * 解析 JSON，写入对应 Dexie 表，设置迁移标记防止重复迁移。
 * 未登记 / 不迁移 / 缺主键的 key 一律写进结果，不再静默跳过（R4-N01）。
 */
import { db } from './db.js'
import { STORAGE_KEYS, MIGRATION_TABLE_TARGETS, MIGRATION_SKIP_REASONS } from '../utils/storage.js'
import { generateId } from '../utils/id.js'
import { deriveWrongAnswerStatus, VALID_STATUSES } from '../domain/wrongAnswerStatus.js'

/** 迁移标记 key（localStorage） */
const MIGRATION_FLAG_KEY = 'studytrace_migrated_to_idb'
const MIGRATION_DATE_KEY = 'studytrace_migration_date'
const MIGRATION_VERSION_KEY = 'studytrace_migration_version'

/**
 * localStorage key → 目标表 的映射不再在本文件维护（R4-N01）。
 * 唯一来源：utils/storage.js 的 STORAGE_KEY_ROUTING，
 * 本文件通过 MIGRATION_TABLE_TARGETS / MIGRATION_SKIP_REASONS 消费它。
 * 历史事故：这里的副本漏掉 14 个 STORAGE_KEYS，通用循环静默 continue 且迁移照报成功。
 */

/**
 * 额外扫描的 key 列表已删除：可迁移键取自 MIGRATION_TABLE_TARGETS，
 * 加上 localStorage 里实际存在的 smartstudy_ 前缀键（未登记的会被记账上报，不再静默跳过）。
 */

/**
 * 检查是否已完成迁移
 * @returns {boolean} true=已迁移，false=未迁移
 */
export function checkMigrationFlag() {
  return localStorage.getItem(MIGRATION_FLAG_KEY) === 'true'
}

/**
 * 把 localStorage 里的 JSON 值转成目标表可写入的记录数组（R4-N01）
 * - spec.mapKey：{ 主键值: 记录 } → [{ [mapKey]: 主键值, ...记录 }]
 * - studyDays：{ 日期: 计数 } → StudyDay 行
 * - nodeComments：{ 节点ID: 评论[] } → NodeComment 行
 * - 其余：数组透传；单个对象作为一条记录
 * 缺主键的记录只丢该条并记入 skippedItems，不让一条坏记录炸掉整批（NCL-43 的教训）
 */
function toTableRecords(data, spec, lsKey, result) {
  const tableName = spec.table
  const keyPath = db.table(tableName).schema.primKey.keyPath
  const pkField = typeof keyPath === 'string' && keyPath ? keyPath : 'id'
  const rows = []

  if (spec.mapKey) {
    if (Array.isArray(data)) {
      rows.push(...data)
    } else if (data && typeof data === 'object') {
      for (const [key, value] of Object.entries(data)) {
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          rows.push({ [spec.mapKey]: key, ...value })
        } else {
          rows.push({ [spec.mapKey]: key, value })
        }
      }
    }
  } else if (tableName === 'studyDays' && data && typeof data === 'object' && !Array.isArray(data)) {
    for (const [date, count] of Object.entries(data)) {
      rows.push({ date, totalMinutes: 0, cardCount: typeof count === 'number' ? count : 0, noteCount: 0 })
    }
  } else if (tableName === 'nodeComments' && data && typeof data === 'object' && !Array.isArray(data)) {
    for (const [nodeId, comments] of Object.entries(data)) {
      if (!Array.isArray(comments)) continue
      for (const comment of comments) {
        rows.push({
          id: comment.id || generateId(),
          nodeId,
          text: comment.text || '',
          createdAt: comment.createdAt || new Date().toISOString(),
        })
      }
    }
  } else if (Array.isArray(data)) {
    rows.push(...data)
  } else if (data && typeof data === 'object') {
    rows.push(data)
  }

  const accepted = []
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      result.skippedItems.push({ key: lsKey, reason: '不是对象记录' })
      continue
    }
    const record = { ...row }
    if (pkField === 'id' && (record.id === undefined || record.id === null || record.id === '')) {
      record.id = generateId()
    }
    if (record[pkField] === undefined || record[pkField] === null || record[pkField] === '') {
      result.skippedItems.push({ key: lsKey, reason: `缺少主键 ${pkField}` })
      continue
    }
    accepted.push(record)
  }
  return accepted
}

/**
 * 执行 localStorage → IndexedDB 全量数据迁移
 * 逐一读取所有已登记 key，解析 JSON，写入对应 Dexie 表
 * 迁移后设置标记，失败时保留 localStorage 数据不删除
 * @returns {Object} 迁移结果
 *   { success, tablesMigrated, errors, error?,
 *     unregisteredKeys,   // 有数据但没登记归属的 key（已保留，需人工确认）
 *     leftInLocalStorage, // 按规格明确不迁移、原样留在 localStorage 的 key
 *     skippedItems }      // 因缺主键被丢弃的单条记录（只丢该条，不炸整批）
 */
export async function migrateAllData() {
  if (checkMigrationFlag()) {
    return {
      success: true, tablesMigrated: 0, errors: [],
      unregisteredKeys: [], leftInLocalStorage: [], skippedItems: [],
      message: 'Already migrated',
    }
  }

  const result = {
    success: true,
    tablesMigrated: 0,
    errors: [],
    unregisteredKeys: [],   // 有数据但没登记归属的 key
    leftInLocalStorage: [], // 已登记为「不迁移」、原样留在 localStorage 的 key
    skippedItems: [],       // 缺主键等只丢单条记录的情况
  }
  const tableWrites = {} // tableName → items[]

  // 收集所有需要迁移的 localStorage key：注册表 ∪ STORAGE_KEYS ∪ 实际存在的 smartstudy_ 键
  const allKeys = new Set()

  Object.keys(MIGRATION_TABLE_TARGETS).forEach(key => allKeys.add(key))
  Object.values(STORAGE_KEYS).forEach(key => allKeys.add(key))

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key && key.startsWith('smartstudy_')) {
      allKeys.add(key)
    }
  }

  // 逐一读取并归类
  for (const lsKey of allKeys) {
    const spec = MIGRATION_TABLE_TARGETS[lsKey]

    // 先读原始值：只有真的有数据、又没被处理的 key 才需要记账（禁止静默跳过）
    let raw = null
    try {
      raw = localStorage.getItem(lsKey)
    } catch (err) {
      result.errors.push({ key: lsKey, error: err.message })
      result.success = false
      continue
    }
    if (!raw) continue

    if (!spec) {
      if (MIGRATION_SKIP_REASONS[lsKey]) {
        // 已登记为不迁移：保留在 localStorage，仅记录以便诊断
        result.leftInLocalStorage.push(lsKey)
      } else {
        // 未登记：旧实现的静默丢失点，现在必须出现在结果里
        result.unregisteredKeys.push({ key: lsKey, bytes: raw.length })
        console.warn(`[Migration] 未登记的 localStorage key，保留未迁移：${lsKey}`)
      }
      continue
    }

    try {
      const data = JSON.parse(raw)
      if (!data) continue

      const items = toTableRecords(data, spec, lsKey, result)
      if (items.length > 0) {
        if (!tableWrites[spec.table]) tableWrites[spec.table] = []
        tableWrites[spec.table].push(...items)
      }
    } catch (err) {
      result.errors.push({ key: lsKey, error: err.message })
      result.success = false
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
    result.success = false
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
    result.success = false
  }

  // 单个跨表事务写入：其中任何一张表失败都整体回滚，迁移标记保持未完成。
  const writes = Object.entries(tableWrites).filter(([, items]) => items.length > 0)
  if (result.success && writes.length > 0) {
    const tables = writes.map(([tableName]) => db.table(tableName))
    try {
      await db.transaction('rw', tables, async () => {
        for (const [tableName, items] of writes) {
          await db.table(tableName).bulkPut(items)
        }
      })
      result.tablesMigrated = writes.length
    } catch (err) {
      result.errors.push({ table: 'transaction', error: err.message })
      result.success = false
      console.warn('[Migration] 跨表事务写入失败:', err.message)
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

  if (!result.success) {
    const first = result.errors[0]
    result.error = first
      ? `${first.key || first.table || first.source || '迁移'}: ${first.error}`
      : '迁移未完成'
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
    } catch { /* legacy localStorage 数据损坏：按空处理，不阻断迁移 */ }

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
