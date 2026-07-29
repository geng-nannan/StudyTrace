/**
 * v8 错题状态迁移测试
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { migrateV8WrongAnswerStatus } from '../../db/migration.js'
import { WRONG_ANSWER_STATUS } from '../../domain/wrongAnswerStatus.js'
import { db } from '../../db/db.js'
import { STORAGE_KEYS } from '../../utils/storage.js'

const MIGRATION_KEY = 'smartstudy_migration_v8_wrong_status'
const MIGRATION_VERSION_KEY = 'studytrace_migration_version'

beforeEach(async () => {
  localStorage.removeItem(MIGRATION_KEY)
  localStorage.removeItem(MIGRATION_VERSION_KEY)
  const tables = db.tables
  for (const table of tables) {
    await table.clear()
  }
})

afterEach(async () => {
  localStorage.removeItem(MIGRATION_KEY)
  localStorage.removeItem(MIGRATION_VERSION_KEY)
  const tables = db.tables
  for (const table of tables) {
    await table.clear()
  }
})

function makeWA(overrides = {}) {
  return {
    id: `wa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    questionText: '1+1=?',
    correctAnswer: '2',
    subject: '数学',
    questionType: 'choice',
    isCorrect: false,
    explanation: '',
    tags: [],
    knowledgePointIds: [],
    reviewed: false,
    nextReviewDate: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  }
}

describe('migrateV8WrongAnswerStatus', () => {
  it('draft 状态推导正确', async () => {
    await db.wrongAnswers.add(makeWA({ questionText: '', correctAnswer: '' }))
    const result = await migrateV8WrongAnswerStatus()
    expect(result.success).toBe(true)
    expect(result.migrated).toBe(1)
    const items = await db.wrongAnswers.toArray()
    expect(items[0].status).toBe(WRONG_ANSWER_STATUS.DRAFT)
  })

  it('confirmed 状态推导正确', async () => {
    await db.wrongAnswers.add(makeWA({ correctAnswer: '', reviewed: false, nextReviewDate: null }))
    const result = await migrateV8WrongAnswerStatus()
    const items = await db.wrongAnswers.toArray()
    expect(items[0].status).toBe(WRONG_ANSWER_STATUS.CONFIRMED)
  })

  it('corrected 状态推导正确', async () => {
    await db.wrongAnswers.add(makeWA({ reviewed: false, nextReviewDate: null }))
    const result = await migrateV8WrongAnswerStatus()
    const items = await db.wrongAnswers.toArray()
    expect(items[0].status).toBe(WRONG_ANSWER_STATUS.CORRECTED)
  })

  it('reviewing 状态推导正确', async () => {
    await db.wrongAnswers.add(makeWA({ reviewed: true }))
    const result = await migrateV8WrongAnswerStatus()
    const items = await db.wrongAnswers.toArray()
    expect(items[0].status).toBe(WRONG_ANSWER_STATUS.REVIEWING)
  })

  it('mastered 状态推导正确', async () => {
    await db.wrongAnswers.add(makeWA({ graduated: true }))
    const result = await migrateV8WrongAnswerStatus()
    const items = await db.wrongAnswers.toArray()
    expect(items[0].status).toBe(WRONG_ANSWER_STATUS.MASTERED)
  })

  it('archived 状态推导正确', async () => {
    await db.wrongAnswers.add(makeWA({ archived: true }))
    const result = await migrateV8WrongAnswerStatus()
    const items = await db.wrongAnswers.toArray()
    expect(items[0].status).toBe(WRONG_ANSWER_STATUS.ARCHIVED)
  })

  it('已有有效状态不被覆盖', async () => {
    localStorage.removeItem(MIGRATION_KEY)
    const wa = makeWA({ status: WRONG_ANSWER_STATUS.MASTERED, reviewed: false })
    // 通过参数直接传入，跳过 IndexedDB 的读取
    const result = await migrateV8WrongAnswerStatus({ wrongAnswers: [wa] })
    expect(result.migrated).toBe(0)
    // 已有 status 的会被跳过
    expect(result.skipped + result.migrated).toBeGreaterThanOrEqual(1)
  })

  it('重复执行不产生变化', async () => {
    await db.wrongAnswers.add(makeWA({ questionText: '', correctAnswer: '' }))
    await migrateV8WrongAnswerStatus()
    const result2 = await migrateV8WrongAnswerStatus()
    expect(result2.migrated).toBe(0)
    expect(result2.skipped).toBe(0) // 标记已设置，不会再处理
    expect(result2.message).toContain('Already migrated')
  })

  it('原题目字段不丢失', async () => {
    await db.wrongAnswers.add(makeWA({
      questionText: '测试题',
      correctAnswer: '答案',
      explanation: '解析文本',
      tags: ['数学'],
      knowledgePointIds: ['kp1'],
      sourceImageId: 'img-123',
    }))
    await migrateV8WrongAnswerStatus()
    const items = await db.wrongAnswers.toArray()
    expect(items[0].questionText).toBe('测试题')
    expect(items[0].correctAnswer).toBe('答案')
    expect(items[0].explanation).toBe('解析文本')
    expect(items[0].tags).toEqual(['数学'])
    expect(items[0].knowledgePointIds).toEqual(['kp1'])
    expect(items[0].sourceImageId).toBe('img-123')
  })

  it('localStorage 同步更新', async () => {
    const wa = makeWA({ reviewed: true })
    await db.wrongAnswers.add(wa)
    // 也写入 localStorage
    localStorage.setItem(STORAGE_KEYS.WRONG_ANSWERS, JSON.stringify([wa]))
    await migrateV8WrongAnswerStatus()
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.WRONG_ANSWERS))
    expect(stored[0].status).toBe(WRONG_ANSWER_STATUS.REVIEWING)
  })
})
