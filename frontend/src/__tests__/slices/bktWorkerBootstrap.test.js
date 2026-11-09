/**
 * ST-REL-13：BKT Worker 接到应用启动路径（task-33）
 *
 * 背景：initBKTWorker 此前只被测试调用，应用运行时从未构造 Worker，
 * 所有掌握度计算静默走同步 fallback（见 docs/A11Y.md §5.2）。
 * 楠批准把接线补上，同时要求：
 *   1) 幂等——重复调用不得产生第二个 Worker；
 *   2) 保留 fallback——Worker 不可用时 updateBKT 仍同步算对。
 *
 * 本文件先失败：启动路径还没有接线，initBKTWorker 也不幂等。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { create } from 'zustand'

const constructed = []
let failConstruction = false

class FakeWorker {
  constructor(url, opts) {
    if (failConstruction) throw new Error('Worker 构造失败（测试注入）')
    this.url = String(url)
    this.opts = opts
    this.onmessage = null
    this.onerror = null
    this.terminated = false
    this.posted = []
    constructed.push(this)
  }

  postMessage(msg) {
    this.posted.push(msg)
    // 立即模拟 Worker 回包，让测试可以同步断言回写结果
    if (msg.type === 'updateBKT') {
      const { nodeId, isCorrect, currentParams } = msg.payload
      const pLBefore = currentParams?.pL ?? 0.5
      const pLAfter = isCorrect ? Math.min(0.99, pLBefore + 0.1) : Math.max(0.01, pLBefore - 0.05)
      setTimeout(() => {
        this.onmessage?.({
          data: {
            type: 'updateResult',
            payload: {
              nodeId,
              updatedParams: {
                ...currentParams,
                pL: pLAfter,
                totalAttempts: (currentParams?.totalAttempts || 0) + 1,
                totalCorrect: (currentParams?.totalCorrect || 0) + (isCorrect ? 1 : 0),
              },
              pLBefore,
              pLDelta: pLAfter - pLBefore,
              eventType: isCorrect ? 'correct' : 'incorrect',
              eventId: msg.payload.eventId ?? null,
            },
          },
        })
      }, 0)
    }
  }

  terminate() {
    this.terminated = true
  }
}

vi.mock('../../db/db.js', () => {
  const params = new Map()
  const history = new Map()
  return {
    db: {
      bktParams: {
        put: vi.fn(async (row) => { params.set(String(row.nodeId), { ...row }); return row.nodeId }),
        bulkPut: vi.fn(async (rows) => { rows.forEach(r => params.set(String(r.nodeId), { ...r })) }),
        toArray: vi.fn(async () => Array.from(params.values())),
      },
      bktHistory: {
        put: vi.fn(async (row) => { history.set(String(row.id), { ...row }); return row.id }),
        bulkPut: vi.fn(async (rows) => { rows.forEach(r => history.set(String(r.id), { ...r })) }),
        toArray: vi.fn(async () => Array.from(history.values())),
      },
    },
  }
})

const { createBktSlice } = await import('../../store/slices/bktSlice.js')

function createStore() {
  return create((...a) => ({ ...createBktSlice(...a), currentFlowSession: null }))
}

beforeEach(() => {
  constructed.length = 0
  failConstruction = false
  globalThis.Worker = FakeWorker
})

afterEach(() => {
  delete globalThis.Worker
})

describe('initBKTWorker 幂等', () => {
  it('第一次调用构造 Worker 并置 isWorkerReady', () => {
    const store = createStore()
    const w = store.getState().initBKTWorker()
    expect({ created: Boolean(w), ready: store.getState().isWorkerReady }).toEqual({ created: true, ready: true })
    expect(constructed).toHaveLength(1)
  })

  it('重复调用不产生第二个 Worker', () => {
    const store = createStore()
    store.getState().initBKTWorker()
    store.getState().initBKTWorker()
    store.getState().initBKTWorker()
    expect({ count: constructed.length }).toEqual({ count: 1 })
    expect(store.getState().isWorkerReady).toBe(true)
  })

  it('已就绪时返回同一个 Worker 实例', () => {
    const store = createStore()
    const first = store.getState().initBKTWorker()
    const second = store.getState().initBKTWorker()
    expect(second).toBe(first)
  })

  it('terminate 之后可以重新构造', () => {
    const store = createStore()
    store.getState().initBKTWorker()
    store.getState().terminateBKTWorker()
    expect(store.getState().isWorkerReady).toBe(false)
    store.getState().initBKTWorker()
    expect({ count: constructed.length }).toEqual({ count: 2 })
  })
})

describe('启动接线', () => {
  it('应用启动入口（App 挂载）会初始化 Worker', async () => {
    const fs = await import('node:fs/promises')
    const path = await import('node:path')
    // cwd 会随调用方式变化（仓库根 / frontend 目录）：两种根都试，找不到就明确失败。
    const candidates = ['src/App.jsx', 'frontend/src/App.jsx']
    let appSource = null
    for (const rel of candidates) {
      try {
        appSource = await fs.readFile(path.resolve(process.cwd(), rel), 'utf8')
        break
      } catch (err) {
        if (err.code !== 'ENOENT') throw err
      }
    }
    expect(appSource, '未找到 App.jsx：cwd=' + process.cwd()).toBeTruthy()
    // 必须真的调用（允许可选调用写法 initBKTWorker?.()），而不是只取引用
    expect(appSource).toMatch(/initBKTWorker\?\.?\(\)/)
    // 必须在 useEffect 里（挂载时执行），不能是模块顶层立即执行
    const effectIdx = appSource.indexOf('initBKTWorker?.()')
    expect(effectIdx).toBeGreaterThan(0)
    const before = appSource.slice(Math.max(0, effectIdx - 400), effectIdx)
    expect(before).toMatch(/useEffect\(/)
  })
})

describe('fallback 行为不退', () => {
  it('Worker 构造失败时 isWorkerReady=false', () => {
    failConstruction = true
    const store = createStore()
    const w = store.getState().initBKTWorker()
    expect({ created: w, ready: store.getState().isWorkerReady }).toEqual({ created: null, ready: false })
  })

  it('Worker 构造失败后 updateBKT 走同步路径且 pL 正确变化', () => {
    failConstruction = true
    const store = createStore()
    store.getState().initBKTWorker()
    store.getState().initFromSM2('kp-fb', 2.5, 10) // pL0 = 0.70
    const before = store.getState().bktParams['kp-fb'].pL

    const res = store.getState().updateBKT('kp-fb', true)

    expect({ viaWorker: res.viaWorker }).toEqual({ viaWorker: false })
    expect(store.getState().bktParams['kp-fb'].pL).toBeGreaterThan(before)
    expect(store.getState().bktHistory).toHaveLength(1)
    expect(store.getState().bktHistory[0].eventType).toBe('correct')
  })

  it('Worker 可用时 updateBKT 默认走 Worker 且回写 pL 与历史', async () => {
    const store = createStore()
    store.getState().initBKTWorker()
    store.getState().initFromSM2('kp-w', 2.5, 10)
    const before = store.getState().bktParams['kp-w'].pL

    const res = store.getState().updateBKT('kp-w', true)
    expect({ viaWorker: res.viaWorker, queued: res.queued }).toEqual({ viaWorker: true, queued: true })

    // 等 FakeWorker 的回包落地
    await new Promise(resolve => setTimeout(resolve, 5))

    expect(store.getState().bktParams['kp-w'].pL).toBeGreaterThan(before)
    expect(store.getState().bktHistory).toHaveLength(1)
    expect(store.getState().bktHistory[0].eventType).toBe('correct')
  })
})
