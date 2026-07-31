/**
 * v2 Tags Transaction — 标签迁移永久测试
 *
 * 验证：
 * 1. 不在迁移中执行 db.tags.clear()
 * 2. 已有标签对象完整保留（id/color/counts/createdAt）
 * 3. 只新增缺失标签
 * 4. 写入失败时 Store、localStorage 和完成标志全部回滚
 * 5. 空数据迁移也正确写入完成标志
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { create } from 'zustand'
import { createLearningSlice } from '../../store/slices/learningSlice.js'
import { db } from '../../db/db.js'

// 确保使用 fake-indexeddb（已在 vitest.setup 中全局注册）
import 'fake-indexeddb/auto'

const MIGRATION_V2_KEY = 'smartstudy_migration_v2'

beforeEach(async () => {
  localStorage.removeItem(MIGRATION_V2_KEY)
  const tables = db.tables
  for (const table of tables) {
    await table.clear()
  }
})

afterEach(async () => {
  localStorage.removeItem(MIGRATION_V2_KEY)
  const tables = db.tables
  for (const table of tables) {
    await table.clear()
  }
})

function createTestStore() {
  return create((set, get) => ({
    ...createLearningSlice(set, get),
    notes: [],
    flashcards: [],
    graphNodes: [],
    feynmanSessions: [],
    reflections: [],
    checkAchievements: () => [],
  }))
}

describe('v2 Tags Transaction', () => {
  it('已有标签在迁移后完整保留（id/color/counts/createdAt 不变）', async () => {
    const existingTag = {
      id: 'tag-old-1',
      name: '数学',
      color: '#6366f1',
      counts: { notes: 5, flashcards: 3, nodes: 2, feynman: 1, reflections: 0 },
      createdAt: '2026-01-15T00:00:00.000Z',
    }
    await db.tags.put(existingTag)

    // 创建一个有标签的笔记，让迁移能发现"数学"标签名
    await db.notes.put({
      id: 'note-1',
      title: '数学笔记',
      content: '内容',
      tags: ['数学'],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    })

    const useStore = createTestStore()
    // 确保 _migrationV2Done 为 false
    useStore.setState({ _migrationV2Done: false })

    const result = await useStore.getState().migrateToV2()
    expect(result.success).toBe(true)

    // 验证旧标签完整保留
    const tags = await db.tags.toArray()
    const preserved = tags.find(t => t.id === 'tag-old-1')
    expect(preserved).toBeTruthy()
    expect(preserved.name).toBe('数学')
    expect(preserved.color).toBe('#6366f1')
    expect(preserved.counts).toEqual(existingTag.counts)
    expect(preserved.createdAt).toBe('2026-01-15T00:00:00.000Z')

    // Store 中 tags 包含旧标签
    const storeTags = useStore.getState().globalTags
    expect(storeTags.some(t => t.id === 'tag-old-1')).toBe(true)
  })

  it('迁移不执行 db.tags.clear()，已有标签数量不变', async () => {
    await db.tags.put({ id: 't1', name: '语文', color: '#22c55e', counts: {}, createdAt: '2026-01-01T00:00:00.000Z' })
    await db.tags.put({ id: 't2', name: '英语', color: '#f97316', counts: {}, createdAt: '2026-01-02T00:00:00.000Z' })
    await db.notes.put({
      id: 'n-1', title: '语文笔记', content: '内容',
      tags: ['语文', '英语', '物理'],
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    })

    const useStore = createTestStore()
    useStore.setState({ _migrationV2Done: false })

    const result = await useStore.getState().migrateToV2()
    expect(result.success).toBe(true)

    const tags = await db.tags.toArray()
    // 2 个旧标签 + "物理" 是新标签 = 3 个
    expect(tags.length).toBe(3)
    expect(tags.some(t => t.id === 't1')).toBe(true)
    expect(tags.some(t => t.id === 't2')).toBe(true)
    expect(tags.some(t => t.name === '物理')).toBe(true)
  })

  it('只新增缺失标签，不覆盖已有名称', async () => {
    await db.tags.put({ id: 't-math', name: '数学', color: '#abc123', counts: { notes: 10 }, createdAt: '2026-01-01T00:00:00.000Z' })
    await db.notes.put({
      id: 'n-1', title: '笔记', content: '内容',
      tags: ['数学', '历史'],
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    })

    const useStore = createTestStore()
    useStore.setState({ _migrationV2Done: false })

    await useStore.getState().migrateToV2()

    const tags = await db.tags.toArray()
    const mathTag = tags.find(t => t.name === '数学')
    // "数学" 标签保留原有的 id、color、counts
    expect(mathTag.id).toBe('t-math')
    expect(mathTag.color).toBe('#abc123')
    expect(mathTag.counts.notes).toBe(10)
    // "历史" 是新标签
    expect(tags.some(t => t.name === '历史')).toBe(true)
  })

  it('空数据迁移也正确写入 localStorage 完成标志', async () => {
    const useStore = createTestStore()
    useStore.setState({ _migrationV2Done: false })

    const result = await useStore.getState().migrateToV2()
    expect(result.success).toBe(true)
    expect(result.count).toBe(0)

    // localStorage 标记写入
    const flag = localStorage.getItem(MIGRATION_V2_KEY)
    expect(flag).toBeTruthy()
    expect(JSON.parse(flag)).toBe(true)

    // Store 标记
    expect(useStore.getState()._migrationV2Done).toBe(true)
  })

  it('迁移失败不设置完成标志（允许重试）', async () => {
    // 模拟 tags 表不可用的情况：先让 db.tags.toArray 抛异常
    const originalToArray = db.tags.toArray
    db.tags.toArray = () => { throw new Error('DB locked') }

    const useStore = createTestStore()
    useStore.setState({ _migrationV2Done: false })

    const result = await useStore.getState().migrateToV2()
    expect(result.success).toBe(false)

    // 标记不应写入
    const flag = localStorage.getItem(MIGRATION_V2_KEY)
    expect(flag).toBeNull()

    // Store 标记不应改
    expect(useStore.getState()._migrationV2Done).toBe(false)

    // 恢复
    db.tags.toArray = originalToArray
  })

  it('迁移完成且已有标签时返回 alreadyMigrated', async () => {
    await db.tags.put({ id: 't1', name: '化学', color: '#8b5cf6', counts: {}, createdAt: '2026-01-01T00:00:00.000Z' })

    const useStore = createTestStore()
    useStore.setState({ _migrationV2Done: true })

    const result = await useStore.getState().migrateToV2()
    expect(result.success).toBe(true)
    expect(result.alreadyMigrated).toBe(true)
  })
})
