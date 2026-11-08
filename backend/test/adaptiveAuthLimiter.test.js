/**
 * adaptiveAuthLimiter — /api/adaptive-difficulty 认证入口限流（ST-P0-06 复核项 1）
 *
 * 复现的事实：index.js 给 /api/ai、/api/local-notes、/api/config、/api/admin
 * 都挂了 authAttemptLimiter（第 111-114 行），唯独 /api/adaptive-difficulty
 * 只挂 requireAuth（第 126 行）。该前缀的认证尝试因此完全不占任何配额：
 * 无凭证/伪造凭证可以无限制地打这条路径。
 *
 * 验收：
 *   1) 无凭证高并发请求必须被限流（出现 429），而不是全部走到 401；
 *   2) 持有效配对令牌的正常请求不应被误限；
 *   3) 限流响应带明确的 code，便于前端区分「限流」与「未认证」。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'st-adaptive-limit-'))
process.env.NODE_ENV = 'test'
process.env.STUDYTRACE_TOKEN_FILE = path.join(tmp, '.auth-token')
process.env.STUDYTRACE_VAULT_CONFIG_FILE = path.join(tmp, 'vault-config.json')
// 确保走本地配对模式，不受开发机残留的云配置影响
delete process.env.SUPABASE_URL
delete process.env.SUPABASE_ANON_KEY

const app = require('../src/index.js')
const { loadOrCreateLocalToken } = require('../src/middleware/auth.js')

/**
 * 两个用例都会被同一个 IP 的认证入口配额影响（限流器是进程级单例）。
 * 每个用例开始前清空配额窗口，让断言只考察本用例自己制造的流量，
 * 而不是靠放宽阈值来"转绿"。
 */
const authLimiterStore = app.get('authAttemptLimiterStore')
function resetAuthBudget() {
  if (!authLimiterStore) throw new Error('未取得 authAttemptLimiter 的 store，无法隔离用例')
  authLimiterStore.resetAll()
}

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn('http://127.0.0.1:' + server.address().port)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

const ADJUST_URL = '/api/adaptive-difficulty/adjust'

function post(base, token, body = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (token !== undefined) headers.Authorization = 'Bearer ' + token
  return fetch(base + ADJUST_URL, { method: 'POST', headers, body: JSON.stringify(body) })
}

test('无凭证高并发请求被限流（不是无限 401）', async () => {
  resetAuthBudget()
  await withServer(async (base) => {
    const statuses = []
    for (let i = 0; i < 200; i += 1) {
      const res = await post(base, undefined, {})
      statuses.push(res.status)
      if (res.status === 429) {
        const body = await res.json()
        assert.equal(body.code, 'AUTH_RATE_LIMITED', '限流响应必须带 AUTH_RATE_LIMITED')
        break
      }
    }
    assert.ok(
      statuses.includes(429),
      '无凭证洪泛必须在 200 次内触发限流，实际状态序列: ' + JSON.stringify(statuses.slice(0, 20))
    )
  })
})

test('持有效配对令牌的正常调用不被误限', async () => {
  const token = loadOrCreateLocalToken()
  resetAuthBudget()
  await withServer(async (base) => {
    const statuses = []
    for (let i = 0; i < 5; i += 1) {
      const res = await post(base, token, { subject: '数学', recentAccuracy: 0.6 })
      statuses.push(res.status)
      await res.text()
    }
    assert.equal(
      statuses.includes(429),
      false,
      '正常用户不应被认证入口限流误伤，实际: ' + JSON.stringify(statuses)
    )
    assert.equal(statuses.includes(401), false, '有效令牌不应 401')
  })
})