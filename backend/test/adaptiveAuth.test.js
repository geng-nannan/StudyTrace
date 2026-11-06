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
