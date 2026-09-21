const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  createAuthMiddleware,
  loadOrCreateLocalToken,
  _internal,
} = require('../src/middleware/auth.js')

const { safeEqual } = _internal

function makeCtx(authHeader) {
  const req = {
    id: 'test-req-id',
    headers: authHeader === undefined ? {} : { authorization: authHeader },
    get(name) {
      return this.headers[String(name).toLowerCase()]
    },
  }
  let statusCode = null
  let payload = null
  let nextCalled = false
  const res = {
    status(code) {
      statusCode = code
      return this
    },
    json(body) {
      payload = body
      return this
    },
  }
  const next = () => {
    nextCalled = true
  }
  return { req, res, next, getState: () => ({ statusCode, payload, nextCalled }) }
}

function tmpTokenFile() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'st-auth-')), '.auth-token')
}

test('loadOrCreateLocalToken creates file once, reuses it afterwards', () => {
  const file = tmpTokenFile()
  const first = loadOrCreateLocalToken(file)
  assert.match(first, /^[0-9a-f]{64}$/)
  const stat = fs.statSync(file)
  // POSIX 下应为 0600（Windows 权限语义不同，仅在有 mode 概念时校验）
  if (process.platform !== 'win32') {
    assert.equal(stat.mode & 0o777, 0o600)
  }
  const second = loadOrCreateLocalToken(file)
  assert.equal(second, first)
})

test('safeEqual accepts equal tokens and rejects different ones', () => {
  assert.equal(safeEqual('abc', 'abc'), true)
  assert.equal(safeEqual('abc', 'abd'), false)
  assert.equal(safeEqual('abc', 'abcd'), false)
  assert.equal(safeEqual('', ''), true)
})

test('auth middleware rejects missing Authorization with 401 AUTH_REQUIRED', async () => {
  const middleware = createAuthMiddleware({ tokenFile: tmpTokenFile() })
  const { req, res, next, getState } = makeCtx(undefined)
  await middleware(req, res, next)
  const { statusCode, payload, nextCalled } = getState()
  assert.equal(statusCode, 401)
  assert.equal(payload.code, 'AUTH_REQUIRED')
  assert.equal(nextCalled, false)
})

test('auth middleware rejects malformed and empty bearer tokens', async () => {
  const middleware = createAuthMiddleware({ tokenFile: tmpTokenFile() })
  for (const header of ['Basic abc', 'Bearer', 'Bearer   ']) {
    const { req, res, next, getState } = makeCtx(header)
    await middleware(req, res, next)
    assert.equal(getState().statusCode, 401, `header: ${header}`)
    assert.equal(getState().nextCalled, false)
  }
})

test('auth middleware accepts the generated local token and rejects strangers', async () => {
  const file = tmpTokenFile()
  const middleware = createAuthMiddleware({ tokenFile: file })
  const token = loadOrCreateLocalToken(file)

  const ok = makeCtx(`Bearer ${token}`)
  await middleware(ok.req, ok.res, ok.next)
  assert.equal(ok.getState().nextCalled, true)
  assert.equal(ok.getState().statusCode, null)

  const bad = makeCtx(`Bearer ${'0'.repeat(64)}`)
  await middleware(bad.req, bad.res, bad.next)
  assert.equal(bad.getState().statusCode, 401)
  assert.equal(bad.getState().nextCalled, false)
})

test('auth middleware does not leak internal info in 401 body', async () => {
  const middleware = createAuthMiddleware({ tokenFile: tmpTokenFile() })
  const { req, res, getState } = makeCtx(undefined)
  await middleware(req, res, () => {})
  const body = JSON.stringify(getState().payload)
  for (const banned of ['stack', '/Users/', '/home/', 'token-file', '.auth-token']) {
    assert.equal(body.includes(banned), false, `should not contain: ${banned}`)
  }
})

test('cloud mode verifies Supabase JWT via /auth/v1/user and caches success', async () => {
  let calls = 0
  const fetchImpl = async () => {
    calls += 1
    return { ok: true }
  }
  const middleware = createAuthMiddleware({
    supabaseUrl: 'https://supabase.example.com/',
    supabaseAnonKey: 'anon-key',
    fetchImpl,
  })
  const jwt = 'header.payload.signature'

  const first = makeCtx(`Bearer ${jwt}`)
  await middleware(first.req, first.res, first.next)
  assert.equal(first.getState().nextCalled, true)
  assert.equal(calls, 1)

  // 第二次命中缓存，不再发网络请求
  const second = makeCtx(`Bearer ${jwt}`)
  await middleware(second.req, second.res, second.next)
  assert.equal(second.getState().nextCalled, true)
  assert.equal(calls, 1)
})

test('cloud mode rejects when Supabase verification fails without upstream leak', async () => {
  const fetchImpl = async () => {
    return { ok: false, status: 403, url: 'https://supabase.example.com/auth/v1/user' }
  }
  const middleware = createAuthMiddleware({
    supabaseUrl: 'https://supabase.example.com',
    supabaseAnonKey: 'anon-key',
    fetchImpl,
  })
  const { req, res, next, getState } = makeCtx('Bearer bad.jwt.value')
  await middleware(req, res, next)
  const { statusCode, payload, nextCalled } = getState()
  assert.equal(statusCode, 401)
  assert.equal(nextCalled, false)
  const body = JSON.stringify(payload)
  assert.equal(body.includes('supabase.example.com'), false)
})
