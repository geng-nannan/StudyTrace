/**
 * 回归：掌握度必须投影到 graphNodes.mastery，「知识掌握率」不能恒为 0%
 *
 * 复现的缺陷（2026-12-04 查实）：
 *  - 权威掌握度存在 db.bktParams[nodeId].pL（bktSlice 写入，链路完好）
 *  - 但统计页 / 今日页读的是 graphNodes[].mastery（Analytics.jsx:68 →
 *    services/learningProgress.js:86 的 knowledgeMasteryRate；appSlice.js:216 的 masteredCount）
 *  - graphNodes.mastery 在全仓**没有任何写入路径**（graphNodes 只有 knowledgeSlice.js 的
 *    bulkPut 与 migration.js 的 tags update 两处写，都不带 mastery）
 *  - 后果：只要有知识点，统计页的「知识掌握率」恒为 0%，Dashboard 的 masteredCount 恒为 0
 *
 * 修复后：recordConfirmedAnswer 同步回写 graphNodes.mastery（内存 + Dexie），
 * loadBKTFromDB 对历史数据做一次性回填（只补缺失，不覆盖已有值）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'

const dbState = {
  bktParams: new Map(),
  bktHistory: new Map(),
  graphNodes: new Map(),
}

vi.mock('../../db/db.js', () => {
  const bktParams = {
    put: vi.fn(async (row) => { dbState.bktParams.set(String(row.nodeId), { ...row }); return row.id }),
    bulkPut: vi.fn(async (rows) => {
      rows.forEach(r => dbState.bktParams.set(String(r.nodeId), { ...r }))
      return rows.length
    }),
    toArray: vi.fn(async () => Array.from(dbState.bktParams.values())),
  }
  const bktHistory = {
    put: vi.fn(async (row) => { dbState.bktHistory.set(String(row.id), { ...row }); return row.id }),
    toArray: vi.fn(async () => Array.from(dbState.bktHistory.values())),
  }
  const graphNodes = {
    toArray: vi.fn(async () => Array.from(dbState.graphNodes.values())),
    update: vi.fn(async (id, patch) => {
      const cur = dbState.graphNodes.get(String(id))
      if (!cur) return 0
      dbState.graphNodes.set(String(id), { ...cur, ...patch })
      return 1
    }),
  }
  const transaction = vi.fn(async (_mode, _table, fn) => fn())
  return { db: { bktParams, bktHistory, graphNodes, transaction } }
})

const { createBktSlice } = await import('../../store/slices/bktSlice.js')
const { knowledgeMasteryRate } = await import('../../services/learningProgress.js')

const createStore = () => create((set, get) => ({
  ...createBktSlice(set, get),
  graphNodes: [],
  knowledgePointIds: [],
}))

const seedNode = (id, mastery) => {
  dbState.graphNodes.set(String(id), mastery === undefined
    ? { id, label: id }
    : { id, label: id, mastery })
}

describe('掌握度投影到 graphNodes.mastery', () => {
  beforeEach(() => {
    dbState.bktParams.clear()
    dbState.bktHistory.clear()
    dbState.graphNodes.clear()
    vi.clearAllMocks()
  })

  it('recordConfirmedAnswer 后 graphNodes.mastery 被写入（内存 + Dexie）', async () => {
    seedNode('kp-1')
    const store = createStore()
    store.setState({ graphNodes: [{ id: 'kp-1', label: 'kp-1' }] })

    store.getState().recordConfirmedAnswer([
      { source: 'knowledgeReview', itemId: 'item-1', round: 1, isCorrect: true, knowledgePointIds: ['kp-1'] },
    ])

    const node = store.getState().graphNodes.find(n => n.id === 'kp-1')
    expect(typeof node.mastery).toBe('number')
    expect(node.mastery).toBeGreaterThan(0)

    const persisted = dbState.graphNodes.get('kp-1')
    expect(typeof persisted.mastery).toBe('number')
    expect(persisted.mastery).toBeCloseTo(node.mastery, 10)
  })

  it('写入的 mastery 与 bktParams.pL 同源，不产生第二套口径', async () => {
    seedNode('kp-1')
    const store = createStore()
    store.setState({ graphNodes: [{ id: 'kp-1', label: 'kp-1' }] })

    store.getState().recordConfirmedAnswer([
      { source: 'knowledgeReview', itemId: 'item-1', round: 1, isCorrect: true, knowledgePointIds: ['kp-1'] },
    ])

    const pL = store.getState().bktParams['kp-1'].pL
    const mastery = store.getState().graphNodes.find(n => n.id === 'kp-1').mastery
    expect(mastery).toBeCloseTo(pL, 10)
  })

  it('统计页的知识掌握率不再恒为 0（答对后应 > 0）', async () => {
    seedNode('kp-1')
    const store = createStore()
    store.setState({ graphNodes: [{ id: 'kp-1', label: 'kp-1' }] })

    const before = knowledgeMasteryRate(store.getState().graphNodes)
    expect(before).toBe(0)

    store.getState().recordConfirmedAnswer([
      { source: 'knowledgeReview', itemId: 'item-1', round: 1, isCorrect: true, knowledgePointIds: ['kp-1'] },
    ])

    const after = knowledgeMasteryRate(store.getState().graphNodes)
    expect(after).not.toBe(0)
  })

  it('未命中的节点不被改写', async () => {
    seedNode('kp-1')
    seedNode('kp-other', 0.5)
    const store = createStore()
    store.setState({
      graphNodes: [{ id: 'kp-1', label: 'kp-1' }, { id: 'kp-other', label: 'kp-other', mastery: 0.5 }],
    })

    store.getState().recordConfirmedAnswer([
      { source: 'knowledgeReview', itemId: 'item-1', round: 1, isCorrect: true, knowledgePointIds: ['kp-1'] },
    ])

    expect(store.getState().graphNodes.find(n => n.id === 'kp-other').mastery).toBe(0.5)
  })

  it('graphNodes 表不存在时 recordConfirmedAnswer 不抛错', async () => {
    const store = createStore()
    store.setState({ graphNodes: undefined })

    expect(() => store.getState().recordConfirmedAnswer([
      { source: 'knowledgeReview', itemId: 'item-1', round: 1, isCorrect: true, knowledgePointIds: ['kp-1'] },
    ])).not.toThrow()
  })

  describe('loadBKTFromDB 一次性回填', () => {
    it('把历史 bktParams.pL 补进缺失的 graphNodes.mastery', async () => {
      dbState.bktParams.set('kp-1', { nodeId: 'kp-1', pL: 0.9, pT: 0.2, pG: 0.1, pS: 0.1 })
      seedNode('kp-1')

      const store = createStore()
      const result = await store.getState().loadBKTFromDB()

      expect(result.success).toBe(true)
      expect(result.backfilled).toBe(1)
      expect(dbState.graphNodes.get('kp-1').mastery).toBeCloseTo(0.9, 10)
    })

    it('不覆盖已有的 mastery', async () => {
      dbState.bktParams.set('kp-1', { nodeId: 'kp-1', pL: 0.9, pT: 0.2, pG: 0.1, pS: 0.1 })
      seedNode('kp-1', 0.3)

      const store = createStore()
      const result = await store.getState().loadBKTFromDB()

      expect(result.backfilled).toBe(0)
      expect(dbState.graphNodes.get('kp-1').mastery).toBe(0.3)
    })

    it('graphNodes 表不存在时仍成功返回，不影响 BKT 加载', async () => {
      dbState.bktParams.set('kp-1', { nodeId: 'kp-1', pL: 0.9, pT: 0.2, pG: 0.1, pS: 0.1 })
      const { db } = await import('../../db/db.js')
      const original = db.graphNodes
      db.graphNodes = undefined

      try {
        const store = createStore()
        const result = await store.getState().loadBKTFromDB()
        expect(result.success).toBe(true)
        expect(store.getState().bktParams['kp-1'].pL).toBeCloseTo(0.9, 10)
      } finally {
        db.graphNodes = original
      }
    })
  })
})
