/**
 * Migration 测试
 * 验证 localStorage → IndexedDB 迁移流程：标记检测、数据读写、特殊格式转换
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { migrateAllData, checkMigrationFlag, getMigrationStatus } from '../../db/migration.js'
import { db } from '../../db/db.js'

// Reset IndexedDB between tests
beforeEach(async () => {
  // Clear migration flag
  localStorage.removeItem('studytrace_migrated_to_idb')
  localStorage.removeItem('studytrace_migration_date')
  localStorage.removeItem('studytrace_migration_version')
  // Clear all Dexie tables
  const tables = db.tables
  for (const table of tables) {
    await table.clear()
  }
})

afterEach(async () => {
  // Clean up localStorage test data
  const keysToRemove = []
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (key && key.startsWith('smartstudy_')) keysToRemove.push(key)
  }
  keysToRemove.forEach(k => localStorage.removeItem(k))
  localStorage.removeItem('studytrace_migrated_to_idb')
  localStorage.removeItem('studytrace_migration_date')
  localStorage.removeItem('studytrace_migration_version')
})

describe('Migration', () => {
  it('checkMigrationFlag should return false when not migrated', () => {
    expect(checkMigrationFlag()).toBe(false)
  })

  it('checkMigrationFlag should return true after migration', () => {
    localStorage.setItem('studytrace_migrated_to_idb', 'true')
    expect(checkMigrationFlag()).toBe(true)
  })

  it('migrateAllData should skip if already migrated', async () => {
    localStorage.setItem('studytrace_migrated_to_idb', 'true')
    const result = await migrateAllData()
    expect(result.success).toBe(true)
    expect(result.tablesMigrated).toBe(0)
    expect(result.message).toBe('Already migrated')
  })

  it('migrateAllData should migrate notes from localStorage to IndexedDB', async () => {
    // Seed localStorage with test notes
    const testNotes = [
      { id: 'n1', title: 'Note 1', content: 'Content 1', createdAt: new Date().toISOString() },
      { id: 'n2', title: 'Note 2', content: 'Content 2', createdAt: new Date().toISOString() },
    ]
    localStorage.setItem('smartstudy_notes_v2', JSON.stringify(testNotes))

    const result = await migrateAllData()
    expect(result.success).toBe(true)
    expect(result.tablesMigrated).toBeGreaterThan(0)

    // Verify data in IndexedDB
    const dbNotes = await db.notes.toArray()
    expect(dbNotes.length).toBe(2)
    expect(dbNotes.some(n => n.title === 'Note 1')).toBe(true)

    // Verify migration flag is set
    expect(checkMigrationFlag()).toBe(true)
  })

  it('does not mark malformed legacy JSON as migrated and can retry after repair', async () => {
    localStorage.setItem('smartstudy_notes_v2', '{broken json')

    const failed = await migrateAllData()

    expect(failed.success).toBe(false)
    expect(failed.errors.some(error => error.key === 'smartstudy_notes_v2')).toBe(true)
    expect(checkMigrationFlag()).toBe(false)

    localStorage.setItem('smartstudy_notes_v2', JSON.stringify([{ id: 'retry-note', title: '修复后重试' }]))
    const retried = await migrateAllData()

    expect(retried.success).toBe(true)
    expect(checkMigrationFlag()).toBe(true)
    expect((await db.notes.get('retry-note')).title).toBe('修复后重试')
  })

  it('rolls back all table writes when one table fails', async () => {
    await db.notes.put({ id: 'existing-note', title: '保留笔记' })
    await db.flashcards.put({ id: 'existing-card', front: '保留卡片', back: '答案' })
    localStorage.setItem('smartstudy_notes_v2', JSON.stringify([{ id: 'new-note', title: '新笔记' }]))
    // IndexedDB rejects object-valued primary keys. This fails after the notes
    // table has been written inside the same transaction, so the test checks
    // that the earlier write is rolled back as well.
    localStorage.setItem('smartstudy_flashcards_v3', JSON.stringify([{ id: { invalid: true }, front: '新卡片', back: '答案' }]))

    const result = await migrateAllData()

    expect(result.success).toBe(false)
    expect(checkMigrationFlag()).toBe(false)
    expect((await db.notes.toArray()).map(note => note.id)).toEqual(['existing-note'])
    expect((await db.flashcards.toArray()).map(card => card.id)).toEqual(['existing-card'])
  })

  it('migrateAllData should convert studyHeatmap object to studyDays array', async () => {
    // Seed localStorage with heatmap data (date→count format)
    const heatmap = { '2024-01-15': 5, '2024-01-16': 8 }
    localStorage.setItem('smartstudy_study_heatmap', JSON.stringify(heatmap))

    const result = await migrateAllData()
    expect(result.success).toBe(true)

    const studyDays = await db.studyDays.toArray()
    expect(studyDays.length).toBe(2)
    expect(studyDays.some(d => d.date === '2024-01-15' && d.cardCount === 5)).toBe(true)
  })

  it('migrateAllData should flatten nodeComments to NodeComment records', async () => {
    const comments = {
      'node1': [{ id: 'c1', text: 'Great node', createdAt: new Date().toISOString() }],
      'node2': [{ id: 'c2', text: 'Another comment', createdAt: new Date().toISOString() }],
    }
    localStorage.setItem('smartstudy_node_comments', JSON.stringify(comments))

    const result = await migrateAllData()
    expect(result.success).toBe(true)

    const dbComments = await db.nodeComments.toArray()
    expect(dbComments.length).toBe(2)
    expect(dbComments.some(c => c.nodeId === 'node1' && c.text === 'Great node')).toBe(true)
  })

  it('migrateAllData should merge lockedNodes into graphNodes as locked property', async () => {
    const nodes = [
      { id: 'node1', label: 'A', group: 1 },
      { id: 'node2', label: 'B', group: 2 },
    ]
    localStorage.setItem('smartstudy_graph_nodes_v3', JSON.stringify(nodes))
    localStorage.setItem('smartstudy_locked_nodes', JSON.stringify(['node1']))
    localStorage.setItem('smartstudy_hidden_nodes', JSON.stringify(['node2']))

    const result = await migrateAllData()
    expect(result.success).toBe(true)

    const dbNodes = await db.graphNodes.toArray()
    expect(dbNodes.some(n => n.id === 'node1' && n.locked === true)).toBe(true)
    expect(dbNodes.some(n => n.id === 'node2' && n.hidden === true)).toBe(true)
  })

  it('migrateAllData should merge starredCards into flashcards as starred property', async () => {
    const cards = [
      { id: 'f1', front: 'Q1', back: 'A1' },
      { id: 'f2', front: 'Q2', back: 'A2' },
    ]
    localStorage.setItem('smartstudy_flashcards_v3', JSON.stringify(cards))
    localStorage.setItem('smartstudy_starred_cards', JSON.stringify(['f1']))

    const result = await migrateAllData()
    expect(result.success).toBe(true)

    const dbCards = await db.flashcards.toArray()
    expect(dbCards.some(c => c.id === 'f1' && c.starred === true)).toBe(true)
    expect(dbCards.some(c => c.id === 'f2' && !c.starred)).toBe(true)
  })

  it('getMigrationStatus should return correct status', () => {
    const status = getMigrationStatus()
    expect(status.migrated).toBe(false)
    expect(status.date).toBeNull()

    localStorage.setItem('studytrace_migrated_to_idb', 'true')
    localStorage.setItem('studytrace_migration_date', '2024-01-15T10:00:00Z')
    localStorage.setItem('studytrace_migration_version', '1')

    const updated = getMigrationStatus()
    expect(updated.migrated).toBe(true)
    expect(updated.date).toBe('2024-01-15T10:00:00Z')
    expect(updated.version).toBe('1')
  })
})
