/**
 * R4-N01 逐键验证：原先缺映射的 14 个 key，逐个确认迁移落表 / 显式不迁移
 *
 * 复核修订版的关闭条件之一：对 14 个键分别验证启动迁移、页面回读与再次写入。
 * 本文件覆盖「启动迁移」全部 14 项，并对两个有代表性的页面回读路径做端到端确认。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { create } from 'zustand'
import { migrateAllData } from '../../db/migration.js'
import { db } from '../../db/db.js'
import { createExamPaperSlice } from '../../store/slices/examPaperSlice.js'
import { createBktSlice } from '../../store/slices/bktSlice.js'

/** [localStorage key, 值, 目标表, 期望行数] —— 12 个现在是迁移目标 */
const MIGRATED_CASES = [
  ['smartstudy_wrong_answers_v1', [{ id: 'wa-1', subject: '数学', question: '1+1' }], 'wrongAnswers', 1],
  ['smartstudy_pending_images_v1', [{ id: 'pi-1', fileName: 'a.jpg', status: 'pending' }], 'pendingImages', 1],
  ['smartstudy_exam_papers_v1', [{ id: 'ep-1', subject: '数学', generatedAt: '2026-10-01T00:00:00.000Z' }], 'examPapers', 1],
  ['smartstudy_pending_exam_requests_v1', [{ id: 'per-1', subject: '数学' }], 'pendingExamRequests', 1],
  ['smartstudy_flow_sessions_v1', [{ id: 'fs-1', flowScore: 80 }], 'flowSessions', 1],
  ['smartstudy_flow_snapshots_v1', [{ id: 'fsn-1', sessionId: 'fs-1' }], 'flowSnapshots', 1],
  ['smartstudy_bkt_params_v1', { 'node-1': { pL0: 0.25, pT: 0.2, pG: 0.1, pS: 0.1 } }, 'bktParams', 1],
  ['smartstudy_bkt_history_v1', [{ id: 'bh-1', nodeId: 'node-1', pL: 0.3 }], 'bktHistory', 1],
  ['smartstudy_difficulty_config_v1', { 'node-1': { currentLevel: 2, targetBand: 0.7 } }, 'difficultyConfig', 1],
  ['smartstudy_path_recommendations_v1', [{ id: 'pr-1', generatedAt: '2026-10-01T00:00:00.000Z' }], 'pathRecommendations', 1],
  ['smartstudy_mastery_gates_v1', { 'node-1': { currentGate: 2 } }, 'masteryGates', 1],
  ['smartstudy_goal_plans_v1', [{ id: 'gp-1', targetScore: 90 }], 'goalPlans', 1],
]

/** [localStorage key, 值] —— 2 个显式声明不迁移（会有第二份副本 / 与表结构不同形） */
const SKIPPED_CASES = [
  ['smartstudy_energy_profile_v1', { morning: 'high' }],
  ['smartstudy_habit_strength_v1', { habitScore: 0.8 }],
]

beforeEach(async () => {
  localStorage.clear()
  for (const table of db.tables) await table.clear()
})

afterEach(async () => {
  localStorage.clear()
  for (const table of db.tables) await table.clear()
})

describe('R4-N01 逐键：12 个 key 真的落表', () => {
  for (const [key, value, table, count] of MIGRATED_CASES) {
    it(`${key} → ${table}`, async () => {
      localStorage.setItem(key, JSON.stringify(value))

      const result = await migrateAllData()

      expect(result.success).toBe(true)
      expect(result.tablesMigrated).toBeGreaterThan(0)
      expect(await db.table(table).count()).toBe(count)
      // 迁移不删除 localStorage 原值
      expect(localStorage.getItem(key)).not.toBeNull()
    })
  }

  it('页面回读 A：试卷迁移后 examPaperSlice.loadExamPapersFromDB 能读到', async () => {
    localStorage.setItem('smartstudy_exam_papers_v1', JSON.stringify([
      { id: 'ep-1', subject: '数学', generatedAt: '2026-10-01T00:00:00.000Z' },
      { id: 'ep-2', subject: '物理', generatedAt: '2026-10-02T00:00:00.000Z' },
    ]))
    await migrateAllData()

    const store = create((set, get) => ({ ...createExamPaperSlice(set, get) }))
    const outcome = await store.getState().loadExamPapersFromDB()

    expect(outcome.source).toBe('indexedDB')
    expect(store.getState().examPapers.map(p => p.id).sort()).toEqual(['ep-1', 'ep-2'])
  })

  it('页面回读 B：BKT 参数迁移后 bktSlice.loadBKTFromDB 能读回同一份掌握度', async () => {
    localStorage.setItem('smartstudy_bkt_params_v1', JSON.stringify({
      'node-1': { pL0: 0.25, pT: 0.2, pG: 0.1, pS: 0.1 },
      'node-2': { pL0: 0.6, pT: 0.2, pG: 0.1, pS: 0.1 },
    }))
    await migrateAllData()

    const store = create((set, get) => ({ ...createBktSlice(set, get) }))
    const outcome = await store.getState().loadBKTFromDB()

    expect(outcome.source).toBe('indexedDB')
    expect(store.getState().bktParams['node-1'].pL0).toBe(0.25)
    expect(store.getState().bktParams['node-2'].pL0).toBe(0.6)
  })

  it('再次写入：迁移来的 BKT 参数被 syncBKTToDB 覆盖更新，不产生第二份副本', async () => {
    localStorage.setItem('smartstudy_bkt_params_v1', JSON.stringify({
      'node-1': { pL0: 0.25, pT: 0.2, pG: 0.1, pS: 0.1 },
    }))
    await migrateAllData()

    const store = create((set, get) => ({ ...createBktSlice(set, get) }))
    await store.getState().loadBKTFromDB()
    // 模拟一次掌握度更新后的回写
    store.setState({ bktParams: { 'node-1': { ...store.getState().bktParams['node-1'], pL0: 0.9 } } })
    expect(await store.getState().syncBKTToDB()).toBe(true)

    expect(await db.bktParams.count()).toBe(1)
    expect((await db.bktParams.get('node-1')).pL0).toBe(0.9)
  })
})

describe('R4-N01 逐键：2 个 key 显式不迁移且不报错', () => {
  for (const [key, value] of SKIPPED_CASES) {
    it(`${key} 保留在 localStorage，且计入 leftInLocalStorage`, async () => {
      localStorage.setItem(key, JSON.stringify(value))

      const result = await migrateAllData()

      expect(result.success).toBe(true)
      expect(result.errors).toEqual([])
      expect(result.leftInLocalStorage).toContain(key)
      expect(localStorage.getItem(key)).toBe(JSON.stringify(value))
    })
  }
})
