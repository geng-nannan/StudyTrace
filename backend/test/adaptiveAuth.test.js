/**
 * adaptiveAuth — 自适应引擎端点必须与 AI/笔记/配置路由同等受认证保护
 * （测评残余项：/api/adaptive-* 未挂 requireAuth）
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

// 令牌文件改指临时目录：测试不读取真实配对令牌（C-02）
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-')),
  'local'
)

const { loadOrCreateLocalToken } = require('../src/middleware/auth.js')

const ADAPTIVE_ENDPOINTS = [
  { method: 'POST', path: '/api/adaptive-difficulty/adjust' },
]

/** 已删除的端点：带合法令牌访问应为 404（路由不存在），不能是 200/500 */
const REMOVED_ENDPOINTS = [
  '/api/adaptive-path/zpd',
  '/api/bkt/update',
]

/** 启动真实 app（随机端口），结束后关闭 */
async function withServer(fn) {
  const app = require('../src/index.js')
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test('adaptive 端点未携带凭证一律 401 AUTH_REQUIRED', async () => {
  await withServer(async (base) => {
    for (const ep of ADAPTIVE_ENDPOINTS) {
      const res = await fetch(base + ep.path, {
        method: ep.method,
        headers: { 'Content-Type': 'application/json' },
        ...(ep.method === 'POST' ? { body: '{}' } : {}),
      })
      const body = await res.json().catch(() => ({}))
      assert.equal(res.status, 401, `${ep.method} ${ep.path} 应返回 401，实际 ${res.status}`)
      assert.equal(body.code, 'AUTH_REQUIRED', `${ep.method} ${ep.path} 应返回 AUTH_REQUIRED`)
    }
  })
})

test('已删除的 zpd / bkt/update 端点不再可用', async () => {
  await withServer(async (base) => {
    const token = loadOrCreateLocalToken()
    for (const path of REMOVED_ENDPOINTS) {
      const res = await fetch(base + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: '{}',
      })
      assert.equal(res.status, 404, `${path} 应返回 404，实际 ${res.status}`)
    }
  })
})

test('携带本地配对令牌的 adjust 请求可正常进入业务处理', async () => {
  await withServer(async (base) => {
    const token = loadOrCreateLocalToken()
    const res = await fetch(base + '/api/adaptive-difficulty/adjust', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        nodeId: 'node-1',
        currentDifficulty: 3,
        recentAccuracy: [1, 1, 0],
        targetBand: [0.7, 0.85],
      }),
    })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.code, 0)
  })
})

// ==================== adaptive 入参校验回归（ST-AUD-006） ====================
// 这三个用例对应本轮修复前真实观测到的三个坏行为，钉住不让它们回来：
//   "abc"      → 原先 TypeError → 500（栈进日志）
//   [1,"x",{}] → 原先 200，且对用户文案里出现「正确率均值为 NaN%」
//   20 万长数组 → 原先 200 照收，无上限
const INVALID_ADJUST_CASES = [
  { label: 'recentAccuracy 是字符串', body: { nodeId: 'n1', currentDifficulty: 3, recentAccuracy: 'abc' } },
  { label: 'recentAccuracy 混入非数字元素', body: { nodeId: 'n1', currentDifficulty: 3, recentAccuracy: [1, 'x', {}] } },
  { label: 'recentAccuracy 超长（无上限漏洞）', body: { nodeId: 'n1', currentDifficulty: 3, recentAccuracy: new Array(200000).fill(0.5) } },
  { label: 'currentDifficulty 是字符串 "3"', body: { nodeId: 'n1', currentDifficulty: '3', recentAccuracy: [1] } },
  { label: 'currentDifficulty 越界 9', body: { nodeId: 'n1', currentDifficulty: 9, recentAccuracy: [1] } },
  { label: 'currentDifficulty 非整数 3.5', body: { nodeId: 'n1', currentDifficulty: 3.5, recentAccuracy: [1] } },
  { label: 'targetBand 是字符串', body: { nodeId: 'n1', currentDifficulty: 3, recentAccuracy: [1], targetBand: 'zz' } },
  { label: 'targetBand 逆序', body: { nodeId: 'n1', currentDifficulty: 3, recentAccuracy: [1], targetBand: [0.9, 0.1] } },
  { label: 'recentAccuracy 为空数组', body: { nodeId: 'n1', currentDifficulty: 3, recentAccuracy: [] } },
  { label: 'nodeId 为空串', body: { nodeId: '', currentDifficulty: 3, recentAccuracy: [1] } },
]

// 边界合法值不能被误伤：正好 200 个样本是上限内的合法输入
test('adaptive adjust 的边界合法值仍返回 200', async () => {
  await withServer(async (base) => {
    const token = loadOrCreateLocalToken()
    const res = await fetch(base + '/api/adaptive-difficulty/adjust', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ nodeId: 'n1', currentDifficulty: 1, recentAccuracy: new Array(200).fill(0.5) }),
    })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.code, 0)
  })
})

test('adaptive adjust 的畸形入参一律 400，不落 500、不出 NaN', async () => {
  await withServer(async (base) => {
    const token = loadOrCreateLocalToken()
    for (const c of INVALID_ADJUST_CASES) {
      const res = await fetch(base + '/api/adaptive-difficulty/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(c.body),
      })
      const raw = await res.text()
      assert.equal(res.status, 400, `${c.label} 应返回 400，实际 ${res.status}`)
      assert.ok(!raw.includes('NaN'), `${c.label} 的响应文案不得出现 NaN：${raw.slice(0, 120)}`)
    }
  })
})

// ==================== 未认证流量不得先付 body 解析成本 ====================
// 派生活动：requireAuth 必须在 body parser 之前。修复前三棵写盘前缀是「先解析 2MB
// 再 401」。
//
// ST-P0-06 复核项 1 修正：原用例还断言「未认证请求不应占用限流配额」，
// 那条断言把缺陷本身写成了规格——authAttemptLimiter 的 skip 恰好豁免了
// 无凭证流量，使无凭证洪泛完全不受限。现在无凭证请求与带凭证请求共用配额，
// 因此本用例只保留它真正要守的东西：
//   1) 每个请求都必须被认证层拒绝（401），绝不能落到业务层；
//   2) 一旦触发认证入口限流，只能返回 429 + AUTH_RATE_LIMITED，
//      不允许出现其它状态码（例如 400/500/解析错误）。
const WRITE_PREFIXES = ['/api/local-notes', '/api/config', '/api/adaptive-difficulty']

test('未认证 2MB 请求在 body parser 之前即被拒绝，不落到业务层', async () => {
  await withServer(async (base) => {
    const bigBody = JSON.stringify({ pad: 'x'.repeat(2 * 1024 * 1024) })
    for (const prefix of WRITE_PREFIXES) {
      const statuses = []
      for (let i = 0; i < 45; i++) {
        const res = await fetch(base + prefix, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: bigBody,
        })
        statuses.push(res.status)
        await res.arrayBuffer().catch(() => {})
      }
      const distribution = statuses.reduce((a, s) => ((a[s] = (a[s] || 0) + 1), a), {})
      assert.deepEqual(
        statuses.filter((s) => s !== 401 && s !== 429),
        [],
        `${prefix} 未认证请求只能 401 或 429，实际分布：${JSON.stringify(distribution)}`
      )
      // 必须真的被认证层拦下：401 占主体，429 至多因入口限流出现
      assert.ok(
        distribution[401] > 0,
        `${prefix} 必须存在被认证层拒绝的请求，实际分布：${JSON.stringify(distribution)}`
      )
    }
  })
})

