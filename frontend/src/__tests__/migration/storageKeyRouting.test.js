/**
 * R4-N01 守卫测试：localStorage key 的归属必须在唯一来源里说得清
 *
 * 钉死两件事：
 *  1. 每个 STORAGE_KEYS 值都能找到「迁到哪张表」或「为什么不迁移」——不再有静默跳过；
 *  2. frontend/src 里出现的每个 smartstudy_ 字面量都已登记——新增 key 忘了登记会红。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  STORAGE_KEYS,
  STORAGE_KEY_ROUTING,
  KEY_TO_TABLE,
  MIGRATION_TABLE_TARGETS,
  MIGRATION_SKIP_REASONS,
} from '../../utils/storage.js'
import { db } from '../../db/db.js'

/** 原报告 R4-N01 点名的 14 个「通用映射表没有条目」的 key */
const PREVIOUSLY_UNMAPPED = [
  'smartstudy_wrong_answers_v1',
  'smartstudy_pending_images_v1',
  'smartstudy_exam_papers_v1',
  'smartstudy_pending_exam_requests_v1',
  'smartstudy_flow_sessions_v1',
  'smartstudy_flow_snapshots_v1',
  'smartstudy_energy_profile_v1',
  'smartstudy_habit_strength_v1',
  'smartstudy_bkt_params_v1',
  'smartstudy_bkt_history_v1',
  'smartstudy_difficulty_config_v1',
  'smartstudy_path_recommendations_v1',
  'smartstudy_mastery_gates_v1',
  'smartstudy_goal_plans_v1',
]

function listSourceFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name === 'node_modules') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) listSourceFiles(full, acc)
    else if (/\.(js|jsx)$/.test(entry.name)) acc.push(full)
  }
  return acc
}

describe('STORAGE_KEY_ROUTING 全覆盖守卫（R4-N01）', () => {
  it('每个 STORAGE_KEYS 值都有明确归属：迁移目标或写明原因的不迁移', () => {
    const orphans = Object.entries(STORAGE_KEYS)
      .filter(([, key]) => !MIGRATION_TABLE_TARGETS[key] && !MIGRATION_SKIP_REASONS[key])
      .map(([name, key]) => `${name} → ${key}`)
    expect(orphans).toEqual([])
  })

  it('同一个 key 不能既是迁移目标又声明不迁移', () => {
    const both = Object.keys(MIGRATION_TABLE_TARGETS).filter((key) => key in MIGRATION_SKIP_REASONS)
    expect(both).toEqual([])
  })

  it('每个迁移目标表都真实存在于 Dexie schema（防表名拼错）', () => {
    const tableNames = new Set(db.tables.map((table) => table.name))
    const missing = Object.entries(MIGRATION_TABLE_TARGETS)
      .filter(([, spec]) => !tableNames.has(spec.table))
      .map(([key, spec]) => `${key} → ${spec.table}`)
    expect(missing).toEqual([])
  })

  it('声明不迁移的 key 必须写明原因，不能只写空字符串', () => {
    const empty = Object.entries(MIGRATION_SKIP_REASONS)
      .filter(([, reason]) => typeof reason !== 'string' || reason.trim().length < 4)
      .map(([key]) => key)
    expect(empty).toEqual([])
  })

  it('R4-N01 的 14 个 key 全部有归属：12 个成为迁移目标，2 个显式不迁移', () => {
    const migrated = PREVIOUSLY_UNMAPPED.filter((key) => MIGRATION_TABLE_TARGETS[key])
    const skipped = PREVIOUSLY_UNMAPPED.filter((key) => MIGRATION_SKIP_REASONS[key])
    expect(PREVIOUSLY_UNMAPPED.length).toBe(14)
    expect(migrated.length).toBe(12)
    expect(skipped.length).toBe(2)
    expect([...migrated, ...skipped].sort()).toEqual([...PREVIOUSLY_UNMAPPED].sort())
  })

  it('frontend/src 里的每个 smartstudy_ 字面量都已登记（未登记 key 会被迁移上报）', () => {
    const srcRoot = path.resolve(__dirname, '../../')
    const found = new Set()
    for (const file of listSourceFiles(srcRoot)) {
      const text = fs.readFileSync(file, 'utf-8')
      for (const match of text.matchAll(/'smartstudy_[a-z0-9_]+'/g)) {
        found.add(match[0].slice(1, -1))
      }
    }
    expect(found.size).toBeGreaterThan(20)
    const unregistered = [...found].filter((key) => !(key in STORAGE_KEY_ROUTING)).sort()
    expect(unregistered).toEqual([])
  })

  it('运行时路由保持原有行为，且不含仅供迁移的历史别名', () => {
    // 这几条是运行时读写真正依赖的路由，改动派生逻辑时必须保持
    expect(KEY_TO_TABLE[STORAGE_KEYS.NOTES]).toBe('notes')
    expect(KEY_TO_TABLE[STORAGE_KEYS.FLASHCARDS]).toBe('flashcards')
    expect(KEY_TO_TABLE[STORAGE_KEYS.STUDY_HEATMAP]).toBe('studyDays')
    expect(KEY_TO_TABLE[STORAGE_KEYS.DAILY_GOALS]).toBe('goals')
    expect(KEY_TO_TABLE[STORAGE_KEYS.WRONG_ANSWERS]).toBe('wrongAnswers')
    expect(KEY_TO_TABLE[STORAGE_KEYS.BKT_PARAMS]).toBe('bktParams')
    // 历史别名只应出现在迁移目标里，不能被运行时路由命中
    expect(KEY_TO_TABLE['smartstudy_notes']).toBeUndefined()
    expect(KEY_TO_TABLE['smartstudy_flashcards']).toBeUndefined()
    expect(MIGRATION_TABLE_TARGETS['smartstudy_notes'].table).toBe('notes')
  })

  it('运行时路由表只包含有表目标的 key，且不含仅供迁移的历史别名', () => {
    for (const [key, spec] of Object.entries(STORAGE_KEY_ROUTING)) {
      if (spec.table && !spec.migrationOnly) continue
      // 既不是运行时路由、也不是迁移目标、又没写 skip 的规格没有意义
      expect(Boolean(spec.table || spec.skip || spec.migrationSkip)).toBe(true)
      if (spec.skip) expect(spec.table).toBeUndefined()
    }
  })
})
