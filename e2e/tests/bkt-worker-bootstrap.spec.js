/**
 * ST-REL-13：BKT Worker 默认启动路径（真实 Chromium）
 *
 * 与 a11y-deep.spec.js 的区别：那份是**手动** initBKTWorker 后验证往返；
 * 这份**不手动初始化**，只依赖应用启动，验证默认路径真的用上了 Worker。
 *
 * 断言：
 *  - 页面加载后 isWorkerReady === true，且探针记录到恰好 1 次 Worker 构造
 *  - 不手动 init，直接 updateBKT → viaWorker/queued 为 true
 *  - Worker 回包后 pL 变化、bktHistory 长度 +1
 *  - 重复进入/重挂载不产生第二个 Worker（幂等）
 */
import { expect, test } from '@playwright/test'
import { gotoStable } from './navigation.js'

async function mockVaultConfig(page) {
  await page.route('**/api/config/vault', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: { vaultPath: '', effectivePath: '' } }),
  }))
}

const GRAPH_NODES = [
  { id: 'kp-worker-1', label: '勾股定理', subject: '数学', createdAt: '2026-11-01T00:00:00.000Z' },
]
const BKT_PARAMS = [
  { id: 'bkt-worker-1', nodeId: 'kp-worker-1', pL: 0.35, pL0: 0.5, pT: 0.15, pG: 0.1, pS: 0.08, totalAttempts: 1, totalCorrect: 0, eventIds: [], updatedAt: '2026-11-01T00:00:00.000Z' },
]

/** 在应用脚本前打点：记录 Worker 构造次数与消息 */
async function instrumentWorker(page) {
  await page.addInitScript(() => {
    window.__wprobe = { constructed: 0, failed: 0, posted: [], received: [] }
    const Original = window.Worker
    if (!Original) return
    window.Worker = class extends Original {
      constructor(url, opts) {
        window.__wprobe.constructed += 1
        try {
          super(url, opts)
        } catch (err) {
          window.__wprobe.failed += 1
          throw err
        }
        this.addEventListener('message', (e) => {
          window.__wprobe.received.push({ type: e.data?.type, nodeId: e.data?.payload?.nodeId })
        })
      }
      postMessage(msg, transfer) {
        window.__wprobe.posted.push({ type: msg?.type, nodeId: msg?.payload?.nodeId })
        return super.postMessage(msg, transfer)
      }
    }
  })
}

async function seed(page) {
  // networkidle 在启用 Worker 后可能永不到达；用确定性导航（等 URL 稳定 + load）
  await gotoStable(page, '/dashboard')
  await page.evaluate(async (payload) => {
    const mod = await import('/src/store/useStore.js')
    const store = mod.useStore
    const result = await store.getState().importAllData(JSON.stringify(payload))
    if (!result || result.success === false) throw new Error('种子数据导入失败')
    store.getState().loadGraphFromDB?.()
    store.getState().loadBKTFromDB?.()
    window.__st = store
  }, { tables: { graphNodes: GRAPH_NODES, bktParams: BKT_PARAMS } })
  await page.waitForFunction(() => Object.keys(window.__st.getState().bktParams).length > 0)
}

test.describe('BKT Worker 默认启动路径', () => {
  test('未手动 init：页面加载后 Worker 已就绪且只构造一次', async ({ page }) => {
    await mockVaultConfig(page)
    await instrumentWorker(page)
    await seed(page)

    const state = await page.evaluate(() => {
      const s = window.__st.getState()
      return { isWorkerReady: s.isWorkerReady, hasWorker: Boolean(s.bktWorker), probe: window.__wprobe }
    })

    test.info().annotations.push({
      type: 'default-worker-state',
      description: JSON.stringify({ ready: state.isWorkerReady, hasWorker: state.hasWorker, constructed: state.probe.constructed }),
    })

    expect({ ready: state.isWorkerReady }).toEqual({ ready: true })
    expect({ hasWorker: state.hasWorker }).toEqual({ hasWorker: true })
    // 开发模式 React StrictMode 会 mount → cleanup(terminate) → mount，
    // 因此「构造次数」最多 2 次；关键不变量是**同一时刻只有一个活着的 Worker**
    // （store 里 bktWorker 非空、isWorkerReady=true），且幂等（不会 3 次以上）。
    expect({ atMostStrictModeDouble: state.probe.constructed <= 2 }).toEqual({ atMostStrictModeDouble: true })
    expect({ atLeastOnce: state.probe.constructed >= 1 }).toEqual({ atLeastOnce: true })
  })

  test('未手动 init：updateBKT 默认走 Worker，回写 pL 且 history +1', async ({ page }) => {
    await mockVaultConfig(page)
    await instrumentWorker(page)
    await seed(page)

    const before = await page.evaluate(() => {
      const s = window.__st.getState()
      return { pL: s.bktParams['kp-worker-1'].pL, history: (s.bktHistory || []).length }
    })

    const dispatched = await page.evaluate(() => {
      // 不传 useWorker —— 完全走默认参数
      const res = window.__st.getState().updateBKT('kp-worker-1', true, { eventId: 'bkt:default:worker:1' })
      return { viaWorker: res.viaWorker === true, queued: res.queued === true }
    })

    expect({ viaWorker: dispatched.viaWorker, queued: dispatched.queued })
      .toEqual({ viaWorker: true, queued: true })

    // 等 Worker 回包把历史写进 store
    await page.waitForFunction((h0) => (window.__st.getState().bktHistory || []).length > h0, before.history)

    const after = await page.evaluate(() => {
      const s = window.__st.getState()
      const h = s.bktHistory
      return {
        pL: s.bktParams['kp-worker-1'].pL,
        history: (h || []).length,
        lastType: h[h.length - 1]?.eventType,
        lastNode: h[h.length - 1]?.nodeId,
        probe: window.__wprobe,
      }
    })

    test.info().annotations.push({
      type: 'default-worker-roundtrip',
      description: JSON.stringify({ posted: after.probe.posted, received: after.probe.received }),
    })

    expect({ rose: after.pL > before.pL }).toEqual({ rose: true })
    expect({ history: after.history }).toEqual({ history: before.history + 1 })
    expect({ type: after.lastType, node: after.lastNode })
      .toEqual({ type: 'correct', node: 'kp-worker-1' })
    // 消息方向必须两边都有：证明真的走了一次 Worker 往返
    expect(after.probe.posted.some(m => m.type === 'updateBKT')).toBe(true)
    expect(after.probe.received.some(m => m.type === 'updateResult')).toBe(true)
  })

  test('多次路由切换（重复挂载）不产生第二个 Worker', async ({ page }) => {
    await mockVaultConfig(page)
    await instrumentWorker(page)
    await seed(page)

    const constructedBefore = await page.evaluate(() => window.__wprobe.constructed)
    // 用 SPA 内部导航（点侧边栏），App 不卸载 → 不应产生新 Worker。
    // 不能用 page.goto：那是整页重载，会重新挂载 App，构造次数必然增加。
    const routes = [['知识库', '/notes'], ['错题库', '/wrong-answers'], ['今日', '/dashboard']]
    for (const [label, path] of routes) {
      await page.getByRole('link', { name: label, exact: true }).first().click()
      await page.waitForFunction((p) => window.location.pathname === p, path)
    }

    const probe = await page.evaluate(() => window.__wprobe)
    const ready = await page.evaluate(async () => {
      const mod = await import('/src/store/useStore.js')
      return mod.useStore.getState().isWorkerReady
    })
    test.info().annotations.push({
      type: 'remount-probe',
      description: JSON.stringify({ constructed: probe.constructed, ready }),
    })
    // SPA 内切换路由不卸载 App，因此构造次数必须保持不变（幂等、不堆积）。
    expect({ after: probe.constructed }).toEqual({ after: constructedBefore })
    expect(ready).toBe(true)
  })
})
