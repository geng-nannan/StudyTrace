/**
 * R4-N01 行为回归：被漏掉的 key 现在真的会迁移，且任何 key 都不会静默消失
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { migrateAllData, checkMigrationFlag } from '../../db/migration.js'
import { db } from '../../db/db.js'

beforeEach(async () => {
  localStorage.clear()
  for (const table of db.tables) await table.clear()
})

afterEach(async () => {
  localStorage.clear()
  for (const table of db.tables) await table.clear()
})

describe('迁移缺口修复：原先被静默跳过的 key', () => {
  it('错题、试卷、待处理试卷请求数组型 key 会写进对应表', async () => {
    localStorage.setItem('smartstudy_wrong_answers_v1', JSON.stringify([
      { id: 'wa1', subject: '数学', question: '1+1' },
    ]))
    localStorage.setItem('smartstudy_exam_papers_v1', JSON.stringify([
      { id: 'ep1', subject: '数学', status: 'completed' },
    ]))
    localStorage.setItem('smartstudy_pending_exam_requests_v1', JSON.stringify([
      { id: 'per1', subject: '数学' },
    ]))

    const result = await migrateAllData()

    expect(result.success).toBe(true)
    expect((await db.wrongAnswers.get('wa1')).subject).toBe('数学')
    expect((await db.examPapers.get('ep1')).subject).toBe('数学')
    expect((await db.pendingExamRequests.get('per1')).subject).toBe('数学')
  })

  it('BKT 参数是 { nodeId: 参数 } 映射，按主键展开成 bktParams 行', async () => {
    localStorage.setItem('smartstudy_bkt_params_v1', JSON.stringify({
      'node-1': { pL0: 0.3, pT: 0.2, pG: 0.1, pS: 0.1 },
      'node-2': { pL0: 0.5, pT: 0.2, pG: 0.1, pS: 0.1 },
    }))
    localStorage.setItem('smartstudy_mastery_gates_v1', JSON.stringify({
      'node-1': { currentGate: 2 },
    }))

    const result = await migrateAllData()

    expect(result.success).toBe(true)
    const params = await db.bktParams.toArray()
    expect(params.map(p => p.nodeId).sort()).toEqual(['node-1', 'node-2'])
    expect(params.find(p => p.nodeId === 'node-1').pL0).toBe(0.3)
    expect((await db.masteryGates.get('node-1')).currentGate).toBe(2)
  })

  it('未登记的 smartstudy_ key 会被上报并保留，不再静默跳过', async () => {
    localStorage.setItem('smartstudy_some_future_key', JSON.stringify([{ id: 'x' }]))

    const result = await migrateAllData()

    expect(result.success).toBe(true)
    expect(result.unregisteredKeys.map(item => item.key)).toContain('smartstudy_some_future_key')
    // 原值必须还在，迁移从不删除 localStorage
    expect(localStorage.getItem('smartstudy_some_future_key')).not.toBeNull()
    // 上报不阻断迁移标记，否则用户会被一个陌生的 key 永久卡在迁移失败页
    expect(checkMigrationFlag()).toBe(true)
  })

  it('已登记为「不迁移」的 key 只出现在 leftInLocalStorage，不算错误', async () => {
    localStorage.setItem('smartstudy_theme', JSON.stringify('dark'))
    localStorage.setItem('smartstudy_streak_v2', JSON.stringify({ current: 3 }))

    const result = await migrateAllData()

    expect(result.success).toBe(true)
    expect(result.errors).toEqual([])
    expect(result.leftInLocalStorage).toContain('smartstudy_theme')
    expect(result.leftInLocalStorage).toContain('smartstudy_streak_v2')
    expect(result.unregisteredKeys).toEqual([])
    expect(localStorage.getItem('smartstudy_theme')).toBe('"dark"')
  })

  it('缺主键的单条记录只丢该条并记账，不炸掉整批', async () => {
    // bktParams 的主键是 nodeId；数组形态里缺 nodeId 的那条无法落表
    localStorage.setItem('smartstudy_bkt_params_v1', JSON.stringify([
      { nodeId: 'node-ok', pL0: 0.4 },
      { pL0: 0.3 },
    ]))

    const result = await migrateAllData()

    expect(result.success).toBe(true)
    expect(result.skippedItems.some(item => item.key === 'smartstudy_bkt_params_v1')).toBe(true)
    expect(await db.bktParams.get('node-ok')).toBeTruthy()
    expect(await db.bktParams.count()).toBe(1)
  })

  it('迁移失败时返回可读的 error 字段，界面不再只显示「未知错误」', async () => {
    localStorage.setItem('smartstudy_notes_v2', '{broken json')

    const result = await migrateAllData()

    expect(result.success).toBe(false)
    expect(typeof result.error).toBe('string')
    expect(result.error).toContain('smartstudy_notes_v2')
  })
})
