/**
 * cloudModeHttpBoundary — 端到端复现：云 Supabase 用户越权触达 host 资源（ST-P0-06）
 *
 * 用真实 app（require src/index.js）+ 云模式环境变量启动，
 * 证明「只要 Supabase 认可这个 JWT」就能：
 *   GET /api/config/vault  读出 host vault 绝对路径；
 *   PUT /api/config/vault  改写 host 配置；
 *   GET /api/local-notes   列出 host 私人笔记；
 *   GET /api/admin/diagnostics 读诊断。
 * 修复后这些必须对普通云用户 403，且响应体不得出现 host 绝对路径。
 *
 * 云管理员若确需这些能力，只能走独立 allowlist（STUDYTRACE_CLOUD_ADMIN_IDS），
 * 与「已登录」严格区分。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'st-cloud-http-'))
const VAULT = path.join(tmp, 'host-vault')
fs.mkdirSync(path.join(VAULT, 'StudyTrace'), { recursive: true })
fs.writeFileSync(path.join(VAULT, 'StudyTrace', '私人笔记.md'), '# 私人笔记\nhost only\n')

process.env.NODE_ENV = 'test'
process.env.SUPABASE_URL = 'https://supabase.example.test'
process.env.SUPABASE_ANON_KEY = 'anon-key'
process.env.OBSIDIAN_VAULT_PATH = VAULT
process.env.STUDYTRACE_TOKEN_FILE = path.join(tmp, '.auth-token')
process.env.STUDYTRACE_VAULT_CONFIG_FILE = path.join(tmp, 'vault-config.json')
process.env.STUDYTRACE_HOST_ADMIN_TOKEN = 'host-admin-token-for-http-tests'
process.env.STUDYTRACE_CLOUD_ADMIN_IDS = ''

// 上游校验结果完全由这张表决定：只有表里的 JWT 是「真实登录用户」
const CLOUD_IDS = new Map([
  ['jwt-a', 'user-a'],
  ['jwt-b', 'user-b'],
])
const realFetch = global.fetch
global.fetch = async (url, init) => {
  const target = String(url && url.url ? url.url : url)
  if (target.includes('/auth/v1/user')) {
    const jwt = String(init.headers.Authorization).replace(/^Bearer /, '')
    if (CLOUD_IDS.has(jwt)) return { ok: true, json: async () => ({ id: CLOUD_IDS.get(jwt) }) }
    return { ok: false, status: 401, json: async () => ({}) }
  }
  return realFetch(url, init)
}

const app = require('../src/index.js')

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn('http://127.0.0.1:' + server.address().port)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test.after(() => {
  global.fetch = realFetch
})

async function call(base, method, url, token, body) {
  const headers = {}
  if (token !== undefined) headers.Authorization = 'Bearer ' + token
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(base + url, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch (_err) {
    json = null
  }
  return { status: res.status, text, json }
}

test('云用户 A 读不到 host 全局 vault 配置，响应不含 host 绝对路径', async () => {
  await withServer(async (base) => {
    for (const token of ['jwt-a', 'jwt-b']) {
      const res = await call(base, 'GET', '/api/config/vault', token)
      assert.equal(res.status, 403, token + ' GET /api/config/vault')
      assert.equal(res.text.includes(VAULT), false, '响应泄露 host 绝对路径')
      assert.equal(res.text.includes('vaultPath'), false)
    }
  })
})

test('云用户 A 改不动 host 全局 vault 配置', async () => {
  await withServer(async (base) => {
    const res = await call(base, 'PUT', '/api/config/vault', 'jwt-a', { vaultPath: tmp })
    assert.equal(res.status, 403)
    assert.equal(fs.existsSync(process.env.STUDYTRACE_VAULT_CONFIG_FILE), false, '不得写入 host 配置文件')
  })
})

test('云用户读写不到 host 本地笔记', async () => {
  await withServer(async (base) => {
    const list = await call(base, 'GET', '/api/local-notes', 'jwt-a')
    assert.equal(list.status, 403)
    assert.equal(list.text.includes('私人笔记'), false)

    const read = await call(base, 'GET', '/api/local-notes/' + encodeURIComponent('私人笔记.md'), 'jwt-a')
    assert.equal(read.status, 403)
    assert.equal(read.text.includes('host only'), false)

    const write = await call(base, 'POST', '/api/local-notes', 'jwt-a', { title: '云写', content: 'x' })
    assert.equal(write.status, 403)
  })
})

test('普通云用户进不了 diagnostics；无凭证与伪造凭证同样拒绝', async () => {
  await withServer(async (base) => {
    for (const token of ['jwt-a', 'jwt-b']) {
      const res = await call(base, 'GET', '/api/admin/diagnostics', token)
      assert.equal(res.status, 403, token + ' 不应拿到诊断')
    }
    const anon = await call(base, 'GET', '/api/admin/diagnostics', undefined)
    assert.equal(anon.status, 401)
    const forged = await call(base, 'GET', '/api/admin/diagnostics', 'jwt-forged')
    assert.equal(forged.status, 401)
  })
})

test('host 管理员令牌进 diagnostics，且响应不含 host 绝对路径', async () => {
  await withServer(async (base) => {
    const res = await call(base, 'GET', '/api/admin/diagnostics', 'host-admin-token-for-http-tests')
    assert.equal(res.status, 200)
    assert.equal(res.json.success, true)
    assert.equal(res.text.includes(VAULT), false)
  })
})
