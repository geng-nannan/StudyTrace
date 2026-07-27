/**
 * v7 知识模型迁移测试
 * 验证 migrateV7KnowledgeModel：科目提取、幂等性、空数据处理、静态数据保护、"待整理"标记
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { migrateV7KnowledgeModel } from '../../db/migration.js'
import { db } from '../../db/db.js'

const MIGRATION_VERSION_KEY = 'studytrace_migration_version'

beforeEach(async () => {
  localStorage.removeItem(MIGRATION_VERSION_KEY)
  const tables = db.tables
  for (const table of tables) {
    await table.clear()
  }
})

afterEach(async () => {
  localStorage.removeItem(MIGRATION_VERSION_KEY)
  const tables = db.tables
  for (const table of tables) {
    await table.clear()
  }
})

describe('v7 Knowledge Model Migration', () => {
  it('should create subjects from wrong answer subjects', async () => {
    // Seed wrong answers with distinct subjects
    await db.wrongAnswers.bulkAdd([
      { id: 'wa1', subject: '数学', questionType: 'choice', createdAt: new Date().toISOString(), isCorrect: false },
      { id: 'wa2', subject: '数学', questionType: 'fill', createdAt: new Date().toISOString(), isCorrect: false },
      { id: 'wa3', subject: '英语', questionType: 'choice', createdAt: new Date().toISOString(), isCorrect: true },
    ])

    const result = await migrateV7KnowledgeModel()

    expect(result.success).toBe(true)
    expect(result.subjectsCreated).toBe(2)

    const subjects = await db.subjects.toArray()
    expect(subjects.length).toBe(2)
    const names = subjects.map(s => s.name).sort()
    expect(names).toEqual(['数学', '英语'])
  })

  it('should be idempotent', async () => {
    await db.wrongAnswers.bulkAdd([
      { id: 'wa1', subject: '物理', questionType: 'choice', createdAt: new Date().toISOString(), isCorrect: false },
      { id: 'wa2', subject: '化学', questionType: 'choice', createdAt: new Date().toISOString(), isCorrect: false },
    ])

    // Run migration first time
    await migrateV7KnowledgeModel()
    const subjectsAfterFirst = await db.subjects.toArray()
    expect(subjectsAfterFirst.length).toBe(2)

    // Run migration second time
    const result = await migrateV7KnowledgeModel()
    expect(result.success).toBe(true)
    expect(result.subjectsCreated).toBe(0)

    // Verify no duplicate subjects
    const subjectsAfterSecond = await db.subjects.toArray()
    expect(subjectsAfterSecond.length).toBe(2)
  })

  it('should handle empty data gracefully', async () => {
    const result = await migrateV7KnowledgeModel()

    expect(result.success).toBe(true)
    expect(result.subjectsCreated).toBe(0)
    expect(result.nodesTagged).toBe(0)
    expect(result.contentLinksCreated).toBe(0)
    expect(result.errors).toEqual([])

    const subjects = await db.subjects.toArray()
    expect(subjects.length).toBe(0)
  })

  it('should not delete existing data', async () => {
    // Pre-populate subjects and other tables with existing records
    const existingSubjectId = 'existing-subj-1'
    await db.subjects.add({ id: existingSubjectId, name: '历史' })
    await db.notes.add({ id: 'n1', title: 'Existing Note', content: 'test' })

    // Now run migration with some wrong answers
    await db.wrongAnswers.bulkAdd([
      { id: 'wa1', subject: '数学', questionType: 'choice', createdAt: new Date().toISOString(), isCorrect: false },
      { id: 'wa2', subject: '英语', questionType: 'fill', createdAt: new Date().toISOString(), isCorrect: true },
    ])

    const result = await migrateV7KnowledgeModel()
    expect(result.success).toBe(true)

    // Existing subject remains untouched
    const existingSubject = await db.subjects.get(existingSubjectId)
    expect(existingSubject).toBeTruthy()
    expect(existingSubject.name).toBe('历史')

    // Existing note remains
    const notes = await db.notes.toArray()
    expect(notes.length).toBe(1)

    // New subjects were added alongside existing one
    const subjects = await db.subjects.toArray()
    expect(subjects.length).toBe(3)
  })

  it('should create 待整理 tag for uncertain associations', async () => {
    // Add wrong answers with a subject
    await db.wrongAnswers.bulkAdd([
      { id: 'wa1', subject: '物理', questionType: 'choice', createdAt: new Date().toISOString(), isCorrect: false },
    ])

    // Add graph nodes whose tags match the subject name
    await db.graphNodes.bulkAdd([
      { id: 'node1', label: '力学', tags: ['物理', '力学'] },
      { id: 'node2', label: '光学', tags: ['物理', '光学'] },
      { id: 'node3', label: '化学式', tags: ['化学'] },
    ])

    const result = await migrateV7KnowledgeModel()
    expect(result.success).toBe(true)
    expect(result.subjectsCreated).toBe(1)
    expect(result.nodesTagged).toBe(2)

    // Nodes with '物理' tag should get '待整理'
    const node1 = await db.graphNodes.get('node1')
    expect(node1.tags).toContain('待整理')

    const node2 = await db.graphNodes.get('node2')
    expect(node2.tags).toContain('待整理')

    // Node with only '化学' tag should NOT be tagged (化学 was not extracted as a subject)
    const node3 = await db.graphNodes.get('node3')
    expect(node3.tags).not.toContain('待整理')
  })
})
