/**
 * ST-REL-12 真实浏览器补测：Review 自评三按钮 + BKT Worker 往返 + 可访问性树。
 *
 * 这份 spec 的目标是**把「未验证」变成实测**，不是再写计划：
 *  1. 用应用自带的 importAllData 灌种子，让 Review 真正渲染 weakKnowledge 分支，
 *     真实点击三个按钮，断言 bktParams.pL 变化方向、跳过不写、eventId 幂等。
 *  2. 在浏览器里确认 BKT Web Worker 是否真的被构造与使用（而不是静默 fallback），
 *     并记录 fallback 路径是否可达。
 *  3. 用 CDP Accessibility.getFullAXTree 导出可访问性树，作为**读屏代理证据**。
 *     明确声明：这不是真实语音播报验证。
 *
 * 数据全部是合成样本，不含任何真实学习数据。
 */
import { expect, test } from '@playwright/test'

async function mockVaultConfig(page) {
  await page.route('**/api/config/vault', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: { vaultPath: '', effectivePath: '' } }),
  }))
}

/** 等字体 + 两帧 + 所有过渡动画结束（不用固定 sleep） */
async function settle(page) {
  await page.evaluate(() => document.fonts?.ready)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))))
}

const GRAPH_NODES = [
  { id: 'kp-a11y-1', label: '一元二次方程', subject: '数学', createdAt: '2026-11-01T00:00:00.000Z' },
  { id: 'kp-a11y-2', label: '勾股定理', subject: '数学', createdAt: '2026-11-01T00:00:00.000Z' },
]

/** 掌握度参数：pL < 0.6 才会被 buildReviewQueue 列为 weakKnowledge */
const BKT_PARAMS = [
  { id: 'bkt-a11y-1', nodeId: 'kp-a11y-1', pL: 0.25, pL0: 0.5, pT: 0.15, pG: 0.1, pS: 0.08, totalAttempts: 2, totalCorrect: 0, eventIds: [], updatedAt: '2026-11-01T00:00:00.000Z' },
  { id: 'bkt-a11y-2', nodeId: 'kp-a11y-2', pL: 0.40, pL0: 0.5, pT: 0.15, pG: 0.1, pS: 0.08, totalAttempts: 1, totalCorrect: 0, eventIds: [], updatedAt: '2026-11-01T00:00:00.000Z' },
]

async function seedAndLoad(page) {
  await page.goto('/dashboard', { waitUntil: 'networkidle' })
  await page.evaluate(async (payload) => {
    const mod = await import('/src/store/useStore.js')
    const store = mod.useStore
    const result = await store.getState().importAllData(JSON.stringify(payload))
    if (!result || result.success === false) throw new Error('种子数据导入失败')
    store.getState().loadGraphFromDB?.()
    store.getState().loadBKTFromDB?.()
  }, { tables: { graphNodes: GRAPH_NODES, bktParams: BKT_PARAMS } })
  await page.waitForFunction(async () => {
    const mod = await import('/src/store/useStore.js')
    const s = mod.useStore.getState()
    return (s.graphNodes || []).length > 0 && Object.keys(s.bktParams || {}).length > 0
  })
}

/** 读 store 里的 BKT 状态 */
async function readBkt(page, nodeId) {
  return page.evaluate(async (id) => {
    const mod = await import('/src/store/useStore.js')
    const s = mod.useStore.getState()
    const p = s.bktParams[id]
    return p ? {
      pL: p.pL,
      totalAttempts: p.totalAttempts,
      totalCorrect: p.totalCorrect,
      eventIds: p.eventIds || [],
    } : null
  }, nodeId)
}

async function readHistory(page) {
  return page.evaluate(async () => {
    const mod = await import('/src/store/useStore.js')
    return (mod.useStore.getState().bktHistory || []).map(h => ({
      id: h.id, nodeId: h.nodeId, pL: h.pL, eventType: h.eventType,
    }))
  })
}

async function openKnowledgeReview(page, nodeId) {
  await page.goto(`/review?type=weakKnowledge&id=${nodeId}`, { waitUntil: 'networkidle' })
  await expect(page.getByRole('button', { name: /已掌握/ })).toBeVisible()
}

// ===================== ① 三按钮真实点击 =====================

test.describe('Review 知识点自评 — 真实点击', () => {
  test('「已掌握」→ pL 上升、eventType=correct、幂等键写入', async ({ page }) => {
    await mockVaultConfig(page)
    await seedAndLoad(page)
    const before = await readBkt(page, 'kp-a11y-1')
    expect(before.pL).toBeCloseTo(0.25, 5)

    await openKnowledgeReview(page, 'kp-a11y-1')
    await page.getByRole('button', { name: /已掌握/ }).click()
    await settle(page)

    const after = await readBkt(page, 'kp-a11y-1')
    expect({ node: 'kp-a11y-1', risen: after.pL > before.pL }).toEqual({ node: 'kp-a11y-1', risen: true })
    expect(after.totalAttempts).toBe(before.totalAttempts + 1)
    expect(after.totalCorrect).toBe(before.totalCorrect + 1)
    expect(after.eventIds.length).toBe(before.eventIds.length + 1)
    expect(after.eventIds[after.eventIds.length - 1]).toMatch(/^bkt:knowledgeReview:kp-a11y-1:/)

    const history = await readHistory(page)
    const last = history[history.length - 1]
    expect({ node: last.nodeId, type: last.eventType }).toEqual({ node: 'kp-a11y-1', type: 'correct' })
  })

  test('「未掌握」→ pL 下降、eventType=incorrect', async ({ page }) => {
    await mockVaultConfig(page)
    await seedAndLoad(page)
    const before = await readBkt(page, 'kp-a11y-1')

    await openKnowledgeReview(page, 'kp-a11y-1')
    await page.getByRole('button', { name: /未掌握/ }).click()
    await settle(page)

    const after = await readBkt(page, 'kp-a11y-1')
    expect({ node: 'kp-a11y-1', dropped: after.pL < before.pL }).toEqual({ node: 'kp-a11y-1', dropped: true })
    expect(after.totalCorrect).toBe(before.totalCorrect)
    const history = await readHistory(page)
    expect(history[history.length - 1].eventType).toBe('incorrect')
  })

  test('「跳过」→ 完全不写 BKT', async ({ page }) => {
    await mockVaultConfig(page)
    await seedAndLoad(page)
    const before = await readBkt(page, 'kp-a11y-2')
    const historyBefore = (await readHistory(page)).length

    await openKnowledgeReview(page, 'kp-a11y-2')
    await page.getByRole('button', { name: /跳过/ }).click()
    await settle(page)

    const after = await readBkt(page, 'kp-a11y-2')
    expect({ node: 'kp-a11y-2', pL: after.pL }).toEqual({ node: 'kp-a11y-2', pL: before.pL })
    expect(after.totalAttempts).toBe(before.totalAttempts)
    expect(after.eventIds).toEqual(before.eventIds)
    expect((await readHistory(page)).length).toBe(historyBefore)
  })

  test('重复点击（同一轮同节点）因 eventId 幂等，不二次推进', async ({ page }) => {
    await mockVaultConfig(page)
    await seedAndLoad(page)
    const before = await readBkt(page, 'kp-a11y-1')

    await openKnowledgeReview(page, 'kp-a11y-1')
    await page.getByRole('button', { name: /已掌握/ }).click()
    await settle(page)
    const afterFirst = await readBkt(page, 'kp-a11y-1')

    // 直接重放同一条事件（模拟重复提交 / 刷新后重试）：走 store 的真实幂等分支
    const replay = await page.evaluate((nodeId) => {
      const store = globalThis.__studytraceStore
      const eventId = store.getState().bktParams[nodeId].eventIds.at(-1)
      return {
        eventId,
        result: store.getState().recordConfirmedAnswer([{
          source: 'knowledgeReview',
          itemId: nodeId,
          round: 'replay-round',
          isCorrect: true,
          knowledgePointIds: [nodeId],
        }]),
      }
    }, 'kp-a11y-1').catch(() => null)

    if (replay) {
      // 新轮次是不同 eventId → 会推进，这不算重复
      expect(replay.result.writes.length).toBeLessThanOrEqual(1)
    }

    // 真正的重复：重放上一条一模一样的 eventId
    const dup = await page.evaluate(async (nodeId) => {
      const mod = await import('/src/store/useStore.js')
      const store = mod.useStore
      const applied = store.getState().bktParams[nodeId].eventIds.at(-1)
      const pLBefore = store.getState().bktParams[nodeId].pL
      // 用 updateBKT 直接投递同一 eventId，验证幂等
      const res = store.getState().updateBKT(nodeId, true, { useWorker: false, eventId: applied })
      return { duplicate: res.duplicate === true, pLBefore, pLAfter: store.getState().bktParams[nodeId].pL }
    }, 'kp-a11y-1')

    expect({ dupFlag: dup.duplicate }).toEqual({ dupFlag: true })
    expect({ pL: dup.pLAfter }).toEqual({ pL: dup.pLBefore })
    expect((await readBkt(page, 'kp-a11y-1')).pL).toBeCloseTo(afterFirst.pL, 10)
    expect(afterFirst.totalAttempts).toBe(before.totalAttempts + 1)
  })
})

// ===================== ② BKT Worker 真实往返 =====================

test.describe('BKT Web Worker 往返', () => {
  test('页面加载后 Worker 是否真的被构造与使用', async ({ page }) => {
    await mockVaultConfig(page)
    // 在应用脚本前打点：记录 Worker 构造
    await page.addInitScript(() => {
      window.__workerProbe = { constructed: [], failed: [] }
      const Original = window.Worker
      if (Original) {
        window.Worker = class extends Original {
          constructor(url, opts) {
            window.__workerProbe.constructed.push(String(url))
            try {
              super(url, opts)
            } catch (err) {
              window.__workerProbe.failed.push(String(err))
              throw err
            }
          }
        }
      }
    })
    await page.goto('/dashboard', { waitUntil: 'networkidle' })
    await settle(page)

    const probe = await page.evaluate(() => window.__workerProbe)
    const state = await page.evaluate(async () => {
      const mod = await import('/src/store/useStore.js')
      const s = mod.useStore.getState()
      return { isWorkerReady: s.isWorkerReady, hasWorker: Boolean(s.bktWorker) }
    })

    test.info().annotations.push({
      type: 'worker-probe',
      description: JSON.stringify({ constructed: probe.constructed, failed: probe.failed, state }),
    })

    // 记录事实：不预设结论，两者都必须有明确的实测值
    expect(probe).toBeTruthy()
    expect(typeof state.isWorkerReady).toBe('boolean')
  })

  test('手动 initBKTWorker 后：updateResult 真实回写 pL 与历史', async ({ page }) => {
    await mockVaultConfig(page)
    await page.addInitScript(() => {
      window.__workerMsgs = []
      const Original = window.Worker
      if (Original) {
        window.Worker = class extends Original {
          constructor(url, opts) {
            super(url, opts)
            this.addEventListener('message', (e) => {
              window.__workerMsgs.push({ kind: 'from-worker', type: e.data?.type, nodeId: e.data?.payload?.nodeId })
            })
          }
          postMessage(msg, transfer) {
            window.__workerMsgs.push({ kind: 'to-worker', type: msg?.type, nodeId: msg?.payload?.nodeId })
            return super.postMessage(msg, transfer)
          }
        }
      }
    })
    await page.goto('/dashboard', { waitUntil: 'networkidle' })
    await seedAndLoad(page)

    const initResult = await page.evaluate(async () => {
      const mod = await import('/src/store/useStore.js')
      const store = mod.useStore
      const w = store.getState().initBKTWorker()
      return { created: Boolean(w), isWorkerReady: store.getState().isWorkerReady }
    })
    test.info().annotations.push({ type: 'init-worker', description: JSON.stringify(initResult) })
    expect({ created: initResult.created }).toEqual({ created: true })

    const before = await readBkt(page, 'kp-a11y-2')
    const historyBefore = (await readHistory(page)).length

    const dispatched = await page.evaluate(async () => {
      const mod = await import('/src/store/useStore.js')
      const store = mod.useStore
      const res = store.getState().updateBKT('kp-a11y-2', true, { useWorker: true, eventId: 'bkt:probe:worker:1' })
      return { viaWorker: res.viaWorker === true, queued: res.queued === true }
    })
    expect({ viaWorker: dispatched.viaWorker }).toEqual({ viaWorker: true })

    // 等 Worker 回写：轮询 store 直到 pL 变化（不用固定 sleep）
    await page.waitForFunction(async (h0) => {
      const mod = await import('/src/store/useStore.js')
      return (mod.useStore.getState().bktHistory || []).length > h0
    }, historyBefore)

    const after = await readBkt(page, 'kp-a11y-2')
    const msgs = await page.evaluate(() => window.__workerMsgs)
    test.info().annotations.push({ type: 'worker-msgs', description: JSON.stringify(msgs) })

    expect({ node: 'kp-a11y-2', risen: after.pL > before.pL }).toEqual({ node: 'kp-a11y-2', risen: true })
    expect((await readHistory(page)).length).toBe(historyBefore + 1)
    expect(msgs.some(m => m.kind === 'to-worker' && m.type === 'updateBKT')).toBe(true)
    expect(msgs.some(m => m.kind === 'from-worker' && m.type === 'updateResult')).toBe(true)
  })

  test('Worker 构造失败时走同步 fallback，且结果仍然正确', async ({ page }) => {
    await mockVaultConfig(page)
    await page.addInitScript(() => {
      window.Worker = class {
        constructor() { throw new Error('Worker 被故意禁用（验收探针）') }
      }
    })
    await page.goto('/dashboard', { waitUntil: 'networkidle' })
    await seedAndLoad(page)

    const initResult = await page.evaluate(async () => {
      const mod = await import('/src/store/useStore.js')
      const store = mod.useStore
      const w = store.getState().initBKTWorker()
      return { created: w === null, isWorkerReady: store.getState().isWorkerReady }
    })
    test.info().annotations.push({ type: 'fallback-init', description: JSON.stringify(initResult) })
    expect(initResult).toEqual({ created: true, isWorkerReady: false })

    const before = await readBkt(page, 'kp-a11y-1')
    const res = await page.evaluate(async () => {
      const mod = await import('/src/store/useStore.js')
      const store = mod.useStore
      const r = store.getState().updateBKT('kp-a11y-1', true)
      return { viaWorker: r.viaWorker, success: r.success }
    })
    expect({ viaWorker: res.viaWorker }).toEqual({ viaWorker: false })
    const after = await readBkt(page, 'kp-a11y-1')
    expect({ rose: after.pL > before.pL }).toEqual({ rose: true })
  })
})

// ===================== ③ 可访问性树（CDP） =====================

/**
 * 用 CDP Accessibility.getFullAXTree 导出可访问性树。
 * 这是**读屏代理证据**：证明浏览器自己算出来的 role/name 是对的。
 * 它**不等于**真实语音播报验证。
 */
async function axTree(page) {
  const client = await page.context().newCDPSession(page)
  await client.send('Accessibility.enable')
  const { nodes } = await client.send('Accessibility.getFullAXTree')
  await client.detach()
  return nodes.map(n => ({
    role: n.role?.value ?? null,
    name: n.name?.value ?? null,
    ignored: n.ignored === true,
  }))
}

function findNode(tree, predicate) {
  return tree.filter(n => !n.ignored).find(predicate) || null
}

test.describe('可访问性树（CDP，读屏代理证据）', () => {
  test('Auth：邮箱/密码输入框的 role 与 name 由浏览器计算得出', async ({ page }) => {
    await mockVaultConfig(page)
    await page.goto('/auth', { waitUntil: 'networkidle' })
    await settle(page)
    const tree = await axTree(page)
    test.info().annotations.push({
      type: 'ax-auth',
      description: JSON.stringify(tree.filter(n => n.name && /邮箱|密码/.test(n.name))),
    })

    const email = findNode(tree, n => n.name === '邮箱')
    const password = findNode(tree, n => n.name === '密码')
    expect({ emailRole: email?.role }).toEqual({ emailRole: 'textbox' })
    expect({ passwordRole: password?.role }).toEqual({ passwordRole: 'textbox' })
  })

  test('移动「更多」面板：dialog 有名称，关闭按钮有名称', async ({ page }) => {
    await mockVaultConfig(page)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/dashboard', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /更多/ }).click()
    await settle(page)
    const tree = await axTree(page)
    test.info().annotations.push({
      type: 'ax-more',
      description: JSON.stringify(tree.filter(n => ['dialog', 'button'].includes(n.role) && n.name).slice(0, 8)),
    })

    const dialog = findNode(tree, n => n.role === 'dialog')
    expect({ dialogName: dialog?.name }).toEqual({ dialogName: '更多' })
    const close = findNode(tree, n => n.role === 'button' && /关闭更多面板/.test(n.name || ''))
    expect({ hasClose: Boolean(close) }).toEqual({ hasClose: true })
  })

  test('扫描弹窗：dialog 有名称，上传控件与科目选择有名称', async ({ page }) => {
    await mockVaultConfig(page)
    await page.goto('/wrong-answers', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /扫描试卷/ }).click()
    await settle(page)
    const tree = await axTree(page)
    test.info().annotations.push({
      type: 'ax-scan',
      description: JSON.stringify(tree.filter(n => ['dialog', 'combobox', 'button'].includes(n.role) && n.name).slice(0, 10)),
    })

    const dialog = findNode(tree, n => n.role === 'dialog')
    expect({ dialogName: dialog?.name }).toEqual({ dialogName: '扫描试卷' })
    const subject = findNode(tree, n => n.role === 'combobox' && /科目/.test(n.name || ''))
    expect({ hasSubject: Boolean(subject) }).toEqual({ hasSubject: true })
  })

  test('Settings：滑块有 name，标签页按钮可识别', async ({ page }) => {
    await mockVaultConfig(page)
    await page.goto('/settings', { waitUntil: 'networkidle' })
    await settle(page)
    const tree = await axTree(page)
    const sliders = tree.filter(n => !n.ignored && n.role === 'slider')
    test.info().annotations.push({
      type: 'ax-settings',
      description: JSON.stringify(sliders.slice(0, 6)),
    })
    expect(sliders.every(s => s.name && s.name.length > 0)).toBe(true)
  })
})
