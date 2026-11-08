/**
 * ST-P0-04 回归：BKT 掌握度必须由真实作答结果驱动并持久化
 *
 * 复现的缺陷：
 *  1. 错题复测/试卷批改走的是「闪卡 correctCount/intervalLevel」间接链路，
 *     bktParams 从不更新 —— AdaptivePath / pathSlice / plannerSlice 读到的 pL 恒为旧值，
 *     界面表现为「答完题掌握度不动」。
 *  2. Worker 回调 updateResult 里写 history 时用 nodeId 去读一个**刚刚被覆盖**的参数对象，
 *     pL 差值恒为 0，eventType 被硬判成 'incorrect'（正确作答也记成答错）。
 *  3. 同步 fallback 只 set 了 bktParams，从不写 bktHistory —— 刷新后历史与掌握度对不上。
 *
 * 本文件先失败、修复后通过。BKT 公式参数不在本任务改动范围（P0 只修正确性）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { create } from 'zustand'

const dbState = {
  bktParams: new Map(),
  bktHistory: new Map(),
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
  return { db: { bktParams, bktHistory } }
})

const { createBktSlice } = await import('../../store/slices/bktSlice.js')
const { posteriorCorrect, posteriorIncorrect, learningTransition, BKT_DEFAULTS } = await import('../../utils/bktFormulas.js')

function createStore() {
  return create((...a) => ({
    ...createBktSlice(...a),
    currentFlowSession: null,
  }))
}

beforeEach(() => {
  dbState.bktParams.clear()
  dbState.bktHistory.clear()
})

afterEach(() => {
  delete globalThis.Worker
})

describe('ST-P0-04 作答结果驱动 BKT 掌握度（同步路径）', () => {
  it('正确作答后 pL 上升且事件类型记为 correct', () => {
    const store = createStore()
    const before = store.getState().bktParams['kp-1']?.pL ?? BKT_DEFAULTS.pL0

    const result = store.getState().updateBKT('kp-1', true, { useWorker: false })

    expect(result).toMatchObject({ success: true, viaWorker: false })
    expect(result.params.pL).toBeGreaterThan(before)
    expect(store.getState().bktParams['kp-1'].pL).toBe(result.params.pL)

    const history = store.getState().bktHistory
    expect(history).toHaveLength(1)
    expect(history[0].eventType).toBe('correct')
    expect(history[0].nodeId).toBe('kp-1')
    expect(history[0].pLBefore).toBeCloseTo(before, 10)
    expect(history[0].pL).toBeCloseTo(result.params.pL, 10)
  })

  it('错误作答后 pL 下降且事件类型记为 incorrect', () => {
    const store = createStore()
    store.getState().initFromSM2('kp-2', 2.5, 10) // pL0 = 0.70
    const before = store.getState().bktParams['kp-2'].pL

    const result = store.getState().updateBKT('kp-2', false, { useWorker: false })

    expect(result.params.pL).toBeLessThan(before)
    const history = store.getState().bktHistory
    expect(history).toHaveLength(1)
    expect(history[0].eventType).toBe('incorrect')
    expect(history[0].pLDelta).toBeLessThan(0)
  })

  it('同步路径也要写 bktHistory，刷新后历史与掌握度一致', async () => {
    const store = createStore()
    store.getState().updateBKT('kp-3', true, { useWorker: false })
    store.getState().updateBKT('kp-3', false, { useWorker: false })

    expect(store.getState().bktHistory).toHaveLength(2)
    // 两次事件都要落库，否则刷新后历史只剩部分
    expect(dbState.bktHistory.size).toBe(2)

    const fresh = createStore()
    const loaded = await fresh.getState().loadBKTFromDB()
    expect(loaded.success).toBe(true)
    expect(fresh.getState().bktHistory).toHaveLength(2)
    expect(fresh.getState().bktParams['kp-3'].pL).toBeCloseTo(store.getState().bktParams['kp-3'].pL, 10)
  })

  it('未知事件（isCorrect 非布尔）不污染掌握度，返回明确失败而非静默猜测', () => {
    const store = createStore()
    store.getState().initFromSM2('kp-4', 2.5, 10)
    const before = JSON.parse(JSON.stringify(store.getState().bktParams['kp-4']))
    const historyBefore = store.getState().bktHistory.length

    const r1 = store.getState().updateBKT('kp-4', 'yes', { useWorker: false })
    const r2 = store.getState().updateBKT('kp-4', undefined, { useWorker: false })
    const r3 = store.getState().updateBKT('', true, { useWorker: false })

    expect(r1).toMatchObject({ success: false })
    expect(r2).toMatchObject({ success: false })
    expect(r3).toMatchObject({ success: false })
    expect(store.getState().bktParams['kp-4']).toEqual(before)
    expect(store.getState().bktHistory).toHaveLength(historyBefore)
  })

  it('重复事件可按 eventId 幂等，不重复推进掌握度', () => {
    const store = createStore()
    store.getState().initFromSM2('kp-5', 2.5, 10)

    const first = store.getState().updateBKT('kp-5', true, { useWorker: false, eventId: 'evt-1' })
    const pLAfterFirst = store.getState().bktParams['kp-5'].pL
    const dup = store.getState().updateBKT('kp-5', true, { useWorker: false, eventId: 'evt-1' })

    expect(first.success).toBe(true)
    expect(dup.duplicate).toBe(true)
    expect(store.getState().bktParams['kp-5'].pL).toBe(pLAfterFirst)
    expect(store.getState().bktHistory).toHaveLength(1)
    expect(store.getState().bktParams['kp-5'].totalAttempts).toBe(1)

    // 不同 eventId 仍然推进
    store.getState().updateBKT('kp-5', true, { useWorker: false, eventId: 'evt-2' })
    expect(store.getState().bktParams['kp-5'].totalAttempts).toBe(2)
    expect(store.getState().bktHistory).toHaveLength(2)
  })

  it('累加式更新基于上一次 pL，而不是每次从默认值重算', () => {
    const store = createStore()
    store.getState().updateBKT('kp-6', true, { useWorker: false })
    const p1 = store.getState().bktParams['kp-6'].pL
    store.getState().updateBKT('kp-6', true, { useWorker: false })
    const p2 = store.getState().bktParams['kp-6'].pL

    const expected = Math.max(0.01, Math.min(0.99,
      learningTransition(posteriorCorrect(p1, BKT_DEFAULTS.pS, BKT_DEFAULTS.pG), BKT_DEFAULTS.pT)))

    expect(p2).toBeGreaterThan(p1)
    expect(p2).toBeCloseTo(expected, 10)
    expect(store.getState().bktParams['kp-6'].totalAttempts).toBe(2)
    expect(store.getState().bktParams['kp-6'].totalCorrect).toBe(2)
  })
})

describe('ST-P0-04 Worker 回调：状态差值必须在写入前计算', () => {
  /** 会真正执行回调的假 Worker */
  class CallbackWorker {
    static pending = []
    constructor() { this.posted = []; CallbackWorker.pending.push(this) }
    postMessage(msg) { this.posted.push(msg) }
    terminate() {}
    /** 模拟 worker 回包 */
    emit(data) { this.onmessage?.({ data }) }
  }

  const pLBefore = 0.5
  const pLAfter = 0.62

  it('updateResult 用 Worker 给出的 pLBefore 判定 correct，不被写入顺序污染', async () => {
    globalThis.Worker = CallbackWorker
    CallbackWorker.pending = []
    const store = createStore()
    store.setState({ bktParams: { 'kp-w': { pL: pLBefore, pL0: pLBefore, pT: 0.15, pG: 0.1, pS: 0.08, totalAttempts: 0, totalCorrect: 0 } } })
    store.getState().initBKTWorker()

    const ok = store.getState().updateBKT('kp-w', true, { useWorker: true })
    expect(ok).toMatchObject({ success: true, queued: true })

    const worker = store.getState().bktWorker
    worker.emit({
      type: 'updateResult',
      payload: {
        nodeId: 'kp-w',
        pLBefore,
        pLDelta: pLAfter - pLBefore,
        eventType: 'correct',
        updatedParams: { ...store.getState().bktParams['kp-w'], pL: pLAfter, totalAttempts: 1, totalCorrect: 1 },
      },
    })

    const params = store.getState().bktParams['kp-w']
    expect(params.pL).toBe(pLAfter)
    expect(params.totalAttempts).toBe(1)

    const history = store.getState().bktHistory
    expect(history).toHaveLength(1)
    expect(history[0].eventType).toBe('correct')
    expect(history[0].pLBefore).toBeCloseTo(pLBefore, 10)
    expect(history[0].pLDelta).toBeCloseTo(pLAfter - pLBefore, 10)
  })

  it('Worker 回包缺 pLBefore 时也不得退化成 incorrect', () => {
    globalThis.Worker = CallbackWorker
    CallbackWorker.pending = []
    const store = createStore()
    store.setState({ bktParams: { 'kp-x': { pL: pLBefore, pL0: pLBefore, pT: 0.15, pG: 0.1, pS: 0.08, totalAttempts: 0, totalCorrect: 0 } } })
    store.getState().initBKTWorker()
    store.getState().updateBKT('kp-x', true, { useWorker: true })

    store.getState().bktWorker.emit({
      type: 'updateResult',
      payload: { nodeId: 'kp-x', updatedParams: { pL: pLAfter, totalAttempts: 1, totalCorrect: 1 } },
    })

    const history = store.getState().bktHistory
    expect(history).toHaveLength(1)
    expect(history[0].eventType).toBe('correct')
    expect(history[0].pLBefore).toBeCloseTo(pLBefore, 10)
  })

  it('batchResult 的事件类型按真实方向记录', () => {
    globalThis.Worker = CallbackWorker
    CallbackWorker.pending = []
    const store = createStore()
    store.setState({
      bktParams: {
        a: { pL: 0.5, pL0: 0.5, pT: 0.15, pG: 0.1, pS: 0.08, totalAttempts: 0, totalCorrect: 0 },
        b: { pL: 0.5, pL0: 0.5, pT: 0.15, pG: 0.1, pS: 0.08, totalAttempts: 0, totalCorrect: 0 },
      },
    })
    store.getState().initBKTWorker()
    store.getState().batchUpdateBKT([{ nodeId: 'a', isCorrect: true }, { nodeId: 'b', isCorrect: false }])

    store.getState().bktWorker.emit({
      type: 'batchResult',
      payload: {
        results: [
          { nodeId: 'a', pLBefore: 0.5, pLDelta: 0.11, eventType: 'correct', updatedParams: { ...store.getState().bktParams.a, pL: 0.61, totalAttempts: 1 } },
          { nodeId: 'b', pLBefore: 0.5, pLDelta: -0.17, eventType: 'incorrect', updatedParams: { ...store.getState().bktParams.b, pL: 0.33, totalAttempts: 1 } },
        ],
      },
    })

    const hist = store.getState().bktHistory
    expect(hist.map(h => h.eventType)).toEqual(['correct', 'incorrect'])
    expect(hist[0].pLDelta).toBeCloseTo(0.11, 10)
    expect(hist[1].pLDelta).toBeCloseTo(-0.17, 10)
  })

  it('Worker 未回传 eventType 时按 totalCorrect 增量判定方向', () => {
    globalThis.Worker = CallbackWorker
    CallbackWorker.pending = []
    const store = createStore()
    store.setState({ bktParams: { c: { pL: 0.5, pL0: 0.5, pT: 0.15, pG: 0.1, pS: 0.08, totalAttempts: 0, totalCorrect: 0 } } })
    store.getState().initBKTWorker()
    store.getState().updateBKT('c', true, { useWorker: true })

    store.getState().bktWorker.emit({
      type: 'updateResult',
      payload: {
        nodeId: 'c',
        pLBefore: 0.5,
        updatedParams: { ...store.getState().bktParams.c, pL: 0.7, totalAttempts: 1, totalCorrect: 1 },
      },
    })

    const hist = store.getState().bktHistory
    expect(hist).toHaveLength(1)
    expect(hist[0].eventType).toBe('correct')
  })

  it('Worker 不可用时自动回落同步算法，掌握度照样更新', () => {
    // 不提供 globalThis.Worker → initBKTWorker 失败
    const store = createStore()
    expect(store.getState().initBKTWorker()).toBeNull()
    expect(store.getState().isWorkerReady).toBe(false)

    const result = store.getState().updateBKT('kp-fb', true)
    expect(result.success).toBe(true)
    expect(result.viaWorker).toBe(false)
    expect(store.getState().bktParams['kp-fb'].pL).toBeGreaterThan(BKT_DEFAULTS.pL0)
    expect(store.getState().bktHistory).toHaveLength(1)
  })

  it('Worker 构造抛错时同样回落同步算法', () => {
    globalThis.Worker = class { constructor() { throw new Error('worker blocked') } }
    const store = createStore()
    expect(store.getState().initBKTWorker()).toBeNull()

    const result = store.getState().updateBKT('kp-fb2', false)
    expect(result.success).toBe(true)
    expect(result.viaWorker).toBe(false)
    expect(store.getState().bktParams['kp-fb2'].totalAttempts).toBe(1)
  })
})

describe('ST-P0-04 IndexedDB 刷新恢复', () => {
  it('loadBKTFromDB 读回掌握度与去重键，重复事件判重仍生效', async () => {
    const store = createStore()
    store.getState().updateBKT('kp-r', true, { useWorker: false, eventId: 'evt-r1' })
    const expectedPL = store.getState().bktParams['kp-r'].pL

    const fresh = createStore()
    await fresh.getState().loadBKTFromDB()

    expect(fresh.getState().bktParams['kp-r'].pL).toBeCloseTo(expectedPL, 10)
    // 刷新后同一 eventId 仍然判重，不重复推进
    const dup = fresh.getState().updateBKT('kp-r', true, { useWorker: false, eventId: 'evt-r1' })
    expect(dup.duplicate).toBe(true)
    expect(fresh.getState().bktParams['kp-r'].pL).toBeCloseTo(expectedPL, 10)
  })

  it('同一节点多次写入只保留一行（主键 nodeId 去重）', async () => {
    const store = createStore()
    store.getState().updateBKT('kp-d', true, { useWorker: false })
    store.getState().updateBKT('kp-d', false, { useWorker: false })

    expect(dbState.bktParams.size).toBe(1)
    const rows = await store.getState().loadBKTFromDB()
    expect(rows.success).toBe(true)
    expect(Object.keys(store.getState().bktParams)).toEqual(['kp-d'])
  })
})
