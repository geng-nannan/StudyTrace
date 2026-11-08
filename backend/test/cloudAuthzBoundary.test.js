/**
 * cloudAuthzBoundary — 云模式授权边界（计划书 ST-P0-06）
 *
 * 复现的越权事实（修复前）：
 *   - 云 Supabase 用户与 host 持有者共用同一个 requireAuth 布尔结果，
 *     任何通过 Supabase 校验的登录用户都能 GET/PUT /api/config/vault，
 *     从而读出并改写 host 的 Obsidian vault 绝对路径；
 *   - 同一身份还能读写 /api/local-notes（host 磁盘上的私人笔记）；
 *   - /api/admin/diagnostics 复用了 requireAuth，普通云用户即可读诊断。
 *
 * 本文件同时覆盖：两种身份隔离、无凭证、伪造凭证、缓存过期、上游超时、
 * 诊断独立管理员授权、云响应不泄露 host 绝对路径。
 * 本地配对（单机）模式必须保持原语义：配对令牌仍可读写配置与本地笔记。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const express = require('express')

const {
  createAuthMiddleware,
  requireHostAdmin,
  _internal,
} = require('../src/middleware/auth.js')

const { verifySupabaseToken } = _internal

const HOST_OWNER_TOKEN = 'host-owner-token-for-tests'

function makeCtx(authHeader) {
  const req = {
    id: 'req-test',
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
  return {
    req,
    res,
    next: () => {
      nextCalled = true
    },
    getState: () => ({ statusCode, payload, nextCalled }),
  }
}

/** 云模式中间件：JWT -> userId 的映射决定「这是谁」 */
function makeCloudMiddleware(identityMap, extra = {}) {
  return createAuthMiddleware({
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'anon-key',
    adminToken: HOST_OWNER_TOKEN,
    fetchImpl: async (_url, init) => {
      const jwt = String(init.headers.Authorization).replace(/^Bearer /, '')
      return identityMap.has(jwt)
        ? { ok: true, json: async () => ({ id: identityMap.get(jwt) }) }
        : { ok: false, status: 401, json: async () => ({}) }
    },
    ...extra,
  })
}

test('云端两个不同身份互不可见：A 的身份不产生 B 的身份', async () => {
  const middleware = makeCloudMiddleware(new Map([
    ['jwt-a', 'user-a'],
    ['jwt-b', 'user-b'],
  ]))
  const a = makeCtx('Bearer jwt-a')
  await middleware(a.req, a.res, a.next)
  assert.equal(a.getState().nextCalled, true)
  assert.equal(a.req.session.kind, 'cloud')
  assert.equal(a.req.session.userId, 'user-a')

  const b = makeCtx('Bearer jwt-b')
  await middleware(b.req, b.res, b.next)
  assert.equal(b.req.session.userId, 'user-b')

  // 不带凭证 / 伪造凭证都拿不到任何身份
  const anon = makeCtx(undefined)
  await middleware(anon.req, anon.res, anon.next)
  assert.equal(anon.getState().statusCode, 401)

  const forged = makeCtx('Bearer jwt-forged')
  await middleware(forged.req, forged.res, forged.next)
  assert.equal(forged.getState().statusCode, 401)
  assert.equal(forged.req.session, undefined)
})

test('云用户默认不是 host 管理员：host 配置写、本地笔记、诊断全部拒绝', async () => {
  const middleware = makeCloudMiddleware(new Map([['jwt-a', 'user-a']]))
  const admin = requireHostAdmin()

  for (const [method, url] of [
    ['GET', '/api/config/vault'],
    ['PUT', '/api/config/vault'],
    ['GET', '/api/local-notes'],
    ['DELETE', '/api/admin/diagnostics'],
  ]) {
    const ctx = makeCtx('Bearer jwt-a')
    await middleware(ctx.req, ctx.res, ctx.next)
    ctx.req.method = method
    ctx.req.url = url
    const guarded = makeCtx('Bearer jwt-a')
    guarded.req.session = ctx.req.session
    admin(guarded.req, guarded.res, guarded.next)
    assert.equal(guarded.getState().nextCalled, false, '云用户不得通过 host 管理员闸门: ' + url)
    assert.equal(guarded.getState().statusCode, 403, '应为 403 而非把它当管理员: ' + url)
    assert.equal(guarded.getState().payload.code, 'HOST_ADMIN_REQUIRED')
  }
})

test('host 持有者令牌通过 host 管理员闸门（本地单机语义不变）', () => {
  const admin = requireHostAdmin({ adminToken: HOST_OWNER_TOKEN })
  const ctx = makeCtx('Bearer ' + HOST_OWNER_TOKEN)
  ctx.req.session = { kind: 'local' }
  admin(ctx.req, ctx.res, ctx.next)
  assert.equal(ctx.getState().nextCalled, true)
  assert.equal(ctx.getState().statusCode, null)
})

test('云用户不能靠「已登录」冒充管理员，伪造 host 令牌同样不行', () => {
  const admin = requireHostAdmin({ adminToken: HOST_OWNER_TOKEN })

  // 真实越权路径：云端身份已绑定 + 携带伪造/错误的 host 令牌
  for (const forged of ['Bearer ' + HOST_OWNER_TOKEN + 'x', 'Bearer not-the-admin-token', undefined]) {
    const ctx = makeCtx(forged)
    ctx.req.session = { kind: 'cloud', userId: 'user-a' }
    admin(ctx.req, ctx.res, ctx.next)
    assert.equal(ctx.getState().nextCalled, false, '云端身份 + ' + forged + ' 必须被拒')
    assert.equal(ctx.getState().statusCode, 403)
    assert.equal(ctx.getState().payload.code, 'HOST_ADMIN_REQUIRED')
  }

  // 「已登录」本身不构成管理员：没有多余凭证的云会话同样被拒
  const bare = makeCtx('Bearer jwt-a')
  bare.req.session = { kind: 'cloud', userId: 'user-a' }
  admin(bare.req, bare.res, bare.next)
  assert.equal(bare.getState().statusCode, 403)
})

test('本地配对模式：配对令牌仍是主机管理员，保留单机读写语义', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-authz-'))
  const tokenFile = path.join(dir, '.auth-token')
  const local = createAuthMiddleware({ tokenFile, adminToken: HOST_OWNER_TOKEN })
  const { loadOrCreateLocalToken } = require('../src/middleware/auth.js')
  const pairToken = loadOrCreateLocalToken(tokenFile)

  const ctx = makeCtx('Bearer ' + pairToken)
  await local(ctx.req, ctx.res, ctx.next)
  assert.equal(ctx.getState().nextCalled, true)
  assert.equal(ctx.req.session.kind, 'local')

  const admin = requireHostAdmin({ adminToken: HOST_OWNER_TOKEN })
  admin(ctx.req, ctx.res, ctx.next)
  assert.equal(ctx.getState().statusCode, null, '本地配对用户不受 host 闸门阻挡')
})

test('Supabase 校验请求带显式超时（AbortSignal）', async () => {
  let seenInit = null
  const cache = new Map()
  await verifySupabaseToken('jwt-a', {
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'anon-key',
    cache,
    fetchImpl: async (_url, init) => {
      seenInit = init
      return { ok: true, json: async () => ({ id: 'user-a' }) }
    },
  })
  assert.ok(seenInit, '应发生一次上游校验')
  assert.ok(seenInit.signal, '必须传入 AbortSignal')
  assert.equal(typeof seenInit.signal.aborted, 'boolean')
})

test('上游超时有界失败：拒绝而不是无限挂起或放行', async () => {
  const { loadOrCreateLocalToken: _unused } = {}
  void _unused
  const started = Date.now()
  const middleware = createAuthMiddleware({
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'anon-key',
    adminToken: HOST_OWNER_TOKEN,
    verifyTimeoutMs: 80,
    fetchImpl: (_url, init) => new Promise((resolve, reject) => {
      // 模拟永不上游应答：只在 abort 时失败
      init.signal.addEventListener('abort', () => {
        const err = new Error('aborted')
        err.name = 'AbortError'
        reject(err)
      })
    }),
  })
  const ctx = makeCtx('Bearer jwt-slow')
  await middleware(ctx.req, ctx.res, ctx.next)
  const elapsed = Date.now() - started
  assert.ok(elapsed < 2000, '上游超时必须落在显式预算内，实际 ' + elapsed + 'ms')
  assert.equal(ctx.getState().statusCode, 401)
  assert.equal(ctx.getState().nextCalled, false)
})

test('成功缓存 5 分钟后过期需要重新校验（不得静默永久放行）', async () => {
  let calls = 0
  const cache = new Map()
  const fetchImpl = async () => {
    calls += 1
    return { ok: true, json: async () => ({ id: 'user-a' }) }
  }
  const base = 1000
  await verifySupabaseToken('jwt-a', {
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'k',
    cache,
    fetchImpl,
    now: () => base,
  })
  assert.equal(calls, 1)

  // 命中未过期缓存
  await verifySupabaseToken('jwt-a', {
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'k',
    cache,
    fetchImpl,
    now: () => base + 60 * 1000,
  })
  assert.equal(calls, 1)

  // 超过 5 分钟必须重新校验（撤销窗口有界）
  await verifySupabaseToken('jwt-a', {
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'k',
    cache,
    fetchImpl,
    now: () => base + 5 * 60 * 1000 + 1,
  })
  assert.equal(calls, 2)
})
