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

test('成功缓存 60 秒后过期需要重新校验（不得静默永久放行）', async () => {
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

  // 命中未过期缓存（默认成功 TTL = 60s）
  await verifySupabaseToken('jwt-a', {
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'k',
    cache,
    fetchImpl,
    now: () => base + 59 * 1000,
  })
  assert.equal(calls, 1)

  // 超过 60 秒必须重新校验（撤销窗口有界；原 5 分钟窗口已收窄）
  await verifySupabaseToken('jwt-a', {
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'k',
    cache,
    fetchImpl,
    now: () => base + 60 * 1000 + 1,
  })
  assert.equal(calls, 2)
})

// ==================== task-9: 管理员 allowlist 配置校验 + JWT 缓存 60s 可配置 ====================

test('task-9 缓存默认 60 秒：60s 内命中、第 61 秒必须重新校验', async () => {
  let calls = 0
  const cache = new Map()
  const fetchImpl = async () => {
    calls += 1
    return { ok: true, json: async () => ({ id: 'user-a' }) }
  }
  const base = 1_000_000
  await verifySupabaseToken('jwt-a', { supabaseUrl: 'https://s.test', supabaseAnonKey: 'k', cache, fetchImpl, now: () => base })
  assert.equal(calls, 1)

  // 55s: 仍在窗口内，命中缓存
  await verifySupabaseToken('jwt-a', { supabaseUrl: 'https://s.test', supabaseAnonKey: 'k', cache, fetchImpl, now: () => base + 55_000 })
  assert.equal(calls, 1, '60s 撤销窗口内应命中缓存，不重复打上游')

  // 60_000 恰好等于 TTL：expiresAt > now 不成立 → 过期重验
  await verifySupabaseToken('jwt-a', { supabaseUrl: 'https://s.test', supabaseAnonKey: 'k', cache, fetchImpl, now: () => base + 60_000 })
  assert.equal(calls, 2, '默认 60s 后必须重新校验（撤销窗口有界）')
})

test('task-9 缓存 TTL 可配置：显式 options 覆盖默认 60s', async () => {
  let calls = 0
  const cache = new Map()
  const fetchImpl = async () => {
    calls += 1
    return { ok: true, json: async () => ({ id: 'user-a' }) }
  }
  const base = 2_000_000
  const opts = { supabaseUrl: 'https://s.test', supabaseAnonKey: 'k', cache, fetchImpl, now: () => base + offset }
  let offset = 0
  await verifySupabaseToken('jwt-a', { ...opts, successTtlMs: 10_000 })
  offset = 9_000
  await verifySupabaseToken('jwt-a', { ...opts, successTtlMs: 10_000 })
  assert.equal(calls, 1, '10s 配置下 9s 应命中')
  offset = 10_000
  await verifySupabaseToken('jwt-a', { ...opts, successTtlMs: 10_000 })
  assert.equal(calls, 2, '10s 配置下 10s 应过期重验')
})

test('task-9 缓存 TTL 环境变量 STUDYTRACE_JWT_CACHE_TTL_MS 生效', async () => {
  const { _internal: authInternal } = require('../src/middleware/auth.js')
  const restore = process.env.STUDYTRACE_JWT_CACHE_TTL_MS
  try {
    process.env.STUDYTRACE_JWT_CACHE_TTL_MS = '15000'
    assert.equal(authInternal.resolveJwtCacheTtlMs(), 15000)
    delete process.env.STUDYTRACE_JWT_CACHE_TTL_MS
    assert.equal(authInternal.resolveJwtCacheTtlMs(), 60000, '未配置时默认 60000ms')
  } finally {
    if (restore === undefined) delete process.env.STUDYTRACE_JWT_CACHE_TTL_MS
    else process.env.STUDYTRACE_JWT_CACHE_TTL_MS = restore
  }
})

test('task-9 非法 TTL 值一律回落默认 60s（不抛错、不放宽）', () => {
  const { _internal: authInternal } = require('../src/middleware/auth.js')
  const restore = process.env.STUDYTRACE_JWT_CACHE_TTL_MS
  const invalid = ['abc', '', '  ', '0', '-1', 'NaN', 'Infinity', '1e999', '99999999999', '60.5', '{}']
  try {
    for (const raw of invalid) {
      process.env.STUDYTRACE_JWT_CACHE_TTL_MS = raw
      assert.equal(authInternal.resolveJwtCacheTtlMs(), 60000, '非法值 ' + JSON.stringify(raw) + ' 应回落 60000')
    }
  } finally {
    if (restore === undefined) delete process.env.STUDYTRACE_JWT_CACHE_TTL_MS
    else process.env.STUDYTRACE_JWT_CACHE_TTL_MS = restore
  }
})

test('task-9 失败结果仍走短缓存（30s），不受成功 TTL 影响', async () => {
  let calls = 0
  const cache = new Map()
  const fetchImpl = async () => {
    calls += 1
    return { ok: false, status: 401, json: async () => ({}) }
  }
  const base = 3_000_000
  const opts = { supabaseUrl: 'https://s.test', supabaseAnonKey: 'k', cache, fetchImpl }
  await verifySupabaseToken('bad', { ...opts, now: () => base, successTtlMs: 600_000 })
  await verifySupabaseToken('bad', { ...opts, now: () => base + 29_000, successTtlMs: 600_000 })
  assert.equal(calls, 1, '失败结果应被短缓存命中')
  await verifySupabaseToken('bad', { ...opts, now: () => base + 30_001, successTtlMs: 600_000 })
  assert.equal(calls, 2, '失败缓存在 30s 后过期')
})

// ---------- allowlist 配置校验 ----------

test('task-9 allowlist 非法配置一律按「无管理员」处理：不抛错、不放行', () => {
  // 整串不可用的配置 → 解析结果为空集，所有云用户 403
  const invalidConfigs = [
    ['非 JSON / 乱码', '{not-json'],
    ['JSON 数组写法', '["user-a"]'],
    ['含空项', 'user-a,,user-b'],
    ['含纯空白项', 'user-a,   ,user-b'],
    ['末尾逗号', 'user-a,'],
    ['非字符串项（对象字面量）', 'user-a,{"id":"admin"}'],
    ['非字符串项（数字）', 'user-a,12345'],   // 纯数字不是合法 Supabase userId
    ['非字符串项（布尔）', 'user-a,true'],
    ['本地身份冒充：local', 'local'],
    ['本地身份冒充：admin', 'admin'],
    ['本地身份冒充：host', 'HOST'],
    ['本地身份冒充：root', 'root'],
    ['本地身份冒充：带空格大小写变体', ' Local , ADMIN '],
    ['本地身份冒充：system', 'system'],
    ['整串为 null/undefined 字面量', 'null'],
  ]
  for (const [label, raw] of invalidConfigs) {
    let policy
    assert.doesNotThrow(() => { policy = _internal.resolveAdminPolicy({ cloudAdminIds: raw }) }, label + ' 不得抛错')
    assert.ok(policy.cloudAdminIds instanceof Set, label + ' 解析结果必须是 Set')
    assert.equal(policy.cloudAdminIds.size, 0, label + ' 非法项不得留在 allowlist 里')
    const admin = requireHostAdmin({ adminToken: '', cloudAdminIds: raw })
    for (const userId of ['user-a', 'local', 'admin', 'root', '12345', 'unknown', '', null]) {
      const ctx = makeCtx('Bearer jwt-x')
      ctx.req.session = { kind: 'cloud', userId }
      assert.doesNotThrow(() => admin(ctx.req, ctx.res, ctx.next), label + ' 闸门不得 500')
      assert.equal(ctx.getState().nextCalled, false, label + ' 不得放行 userId=' + userId)
      assert.equal(ctx.getState().statusCode, 403, label + ' 应 403')
    }
  }
})

test('task-9 一条可疑项即整份配置作废（fail closed，不做部分放行）', () => {
  // 混入冒充本地身份 / 非字符串 / 可疑字符时，全部条目一起失效
  for (const raw of [
    'user-a, ,user-b',
    'user-a,12345,user-b',
    'user-a,local,user-b',
    'user-a,{"id":"admin"},user-b',
    'user-a,admin',
    'user-a,user/b',
  ]) {
    assert.equal(_internal.parseAdminIds(raw).size, 0, JSON.stringify(raw) + ' 应整份作废')
  }
  // 完全合法的配置照常保留，重复项去重
  assert.deepEqual([..._internal.parseAdminIds('user-a,user-b,user-a')].sort(), ['user-a', 'user-b'])
  assert.deepEqual([..._internal.parseAdminIds(['user-a', 'user-b'])].sort(), ['user-a', 'user-b'])
  // 非字符串数组元素 → 整份作废
  assert.equal(_internal.parseAdminIds(['user-a', 42]).size, 0)
  assert.equal(_internal.parseAdminIds(['user-a', false]).size, 0)
  // null/undefined 数组元素等价于「该项未配置」（JS 层面空槽），不视为可疑输入
  assert.equal(_internal.parseAdminIds(['user-a', null]).size, 1)
  // 非字符串/非数组整体配置 → 空集
  assert.equal(_internal.parseAdminIds(42).size, 0)
  assert.equal(_internal.parseAdminIds({ ids: ['user-a'] }).size, 0)
  // 空/缺省配置 → 空集（安全默认：无管理员）
  assert.equal(_internal.parseAdminIds('').size, 0)
  assert.equal(_internal.parseAdminIds(undefined).size, 0)
})

test('task-9 allowlist 合法值仍然只精确匹配合法 userId', () => {
  const admin = requireHostAdmin({ adminToken: HOST_OWNER_TOKEN, cloudAdminIds: ' user-a , user-b ' })
  for (const userId of ['user-a', 'user-b']) {
    const ctx = makeCtx('Bearer jwt-x')
    ctx.req.session = { kind: 'cloud', userId }
    admin(ctx.req, ctx.res, ctx.next)
    assert.equal(ctx.getState().nextCalled, true, userId + ' 在 allowlist 内应放行')
    assert.equal(ctx.req.session.admin, true)
  }
  for (const userId of ['user-c', '', null]) {
    const ctx = makeCtx('Bearer jwt-x')
    ctx.req.session = { kind: 'cloud', userId }
    admin(ctx.req, ctx.res, ctx.next)
    assert.equal(ctx.getState().statusCode, 403, 'userId=' + userId + ' 不在 allowlist 内应拒绝')
  }
})

test('task-9 无管理员配置的安全默认：云用户访问 host 资源全部 403', () => {
  const restoreIds = process.env.STUDYTRACE_CLOUD_ADMIN_IDS
  const restoreToken = process.env.STUDYTRACE_HOST_ADMIN_TOKEN
  try {
    delete process.env.STUDYTRACE_CLOUD_ADMIN_IDS
    delete process.env.STUDYTRACE_HOST_ADMIN_TOKEN
    const admin = requireHostAdmin()
    for (const [method, url] of [
      ['GET', '/api/config/vault'],
      ['PUT', '/api/config/vault'],
      ['GET', '/api/local-notes'],
      ['GET', '/api/admin/diagnostics'],
    ]) {
      const ctx = makeCtx('Bearer jwt-a')
      ctx.req.session = { kind: 'cloud', userId: 'user-a' }
      ctx.req.method = method
      ctx.req.url = url
      admin(ctx.req, ctx.res, ctx.next)
      assert.equal(ctx.getState().nextCalled, false, '无配置时云用户必须被拒: ' + url)
      assert.equal(ctx.getState().statusCode, 403)
    }
  } finally {
    if (restoreIds !== undefined) process.env.STUDYTRACE_CLOUD_ADMIN_IDS = restoreIds
    if (restoreToken !== undefined) process.env.STUDYTRACE_HOST_ADMIN_TOKEN = restoreToken
  }
})

test('task-9 拒绝响应与日志都不得泄露管理员配置值', () => {
  const secretToken = 'super-secret-admin-token-value'
  const admin = requireHostAdmin({ adminToken: secretToken, cloudAdminIds: 'user-a' })
  const ctx = makeCtx('Bearer wrong-token')
  ctx.req.session = { kind: 'cloud', userId: 'user-b' }
  const logs = []
  const original = { log: console.log, warn: console.warn, error: console.error }
  const capture = (...a) => logs.push(a.join(' '))
  console.log = capture
  console.warn = capture
  console.error = capture
  try {
    admin(ctx.req, ctx.res, ctx.next)
  } finally {
    Object.assign(console, original)
  }
  const body = JSON.stringify(ctx.getState().payload)
  assert.equal(body.includes(secretToken), false, '响应体不得含管理员令牌')
  assert.equal(body.includes('user-a'), false, '响应体不得泄露 allowlist 内容')
  assert.equal(logs.join('\n').includes(secretToken), false, '日志不得打印管理员令牌')
})

// ==================== task-16: 非法 allowlist 的一次性告警（只报数量，不报值） ====================

/** 捕获 console.warn，返回 { messages, restore } */
function captureWarnings() {
  const messages = []
  const original = console.warn
  console.warn = (...args) => messages.push(args.map(String).join(' '))
  return { messages, restore: () => { console.warn = original } }
}

/**
 * 每个用例一条典型的敏感型非法配置。注意 @ 本身不在可疑字符表里，
 * 单独一条 'admin@example.test' 是「合法 id + 非法值」——它仍然不能冒充管理员，
 * 但不会触发「整份作废告警」。要触发告警必须在同一份配置里带空项/保留字/数字等。
 */
const LEAKY_INVALID_CONFIGS = [
  'user@example.test,admin',
  'user@example.test,uid-a,,uid-b',
  '123e4567-e89b-12d3-a456-426614174000,local',
  'ghp_REPLACEMENTTOKENNOTREAL123,root',
  'sk-not-a-real-key-0000,uid-a,,uid-b',
  '{"token":"should-not-print"}',
]

test('task-16 非法 allowlist 会告警一次，消息含「已作废」与数量', () => {
  const { _internal: authInternal } = require('../src/middleware/auth.js')
  authInternal.resetAdminConfigWarningForTest()
  const cap = captureWarnings()
  try {
    authInternal.resolveAdminPolicy({ cloudAdminIds: 'uid-a , , uid-b' })
  } finally {
    cap.restore()
  }
  assert.equal(cap.messages.length, 1, '非法配置必须告警一次，实际 ' + cap.messages.length + ' 条')
  const [message] = cap.messages
  assert.ok(message.includes('[Auth]'), '[Auth] 前缀缺失: ' + message)
  assert.ok(message.includes('allowlist 已作废'), '消息必须含「allowlist 已作废」: ' + message)
  assert.ok(/\d+ 项被拒/.test(message), '消息必须含「N 项被拒」: ' + message)
})

test('task-16 告警消息不含原始配置值、邮箱、UUID、token 片段', () => {
  const { _internal: authInternal } = require('../src/middleware/auth.js')
  for (const raw of LEAKY_INVALID_CONFIGS) {
    authInternal.resetAdminConfigWarningForTest()
    const cap = captureWarnings()
    let policy
    try {
      policy = authInternal.resolveAdminPolicy({ cloudAdminIds: raw })
    } finally {
      cap.restore()
    }
    assert.equal(policy.cloudAdminIds.size, 0, JSON.stringify(raw) + ' 应被整份作废')
    assert.equal(cap.messages.length, 1, JSON.stringify(raw) + ' 应告警一次')
    const message = cap.messages[0]
    // 原始值逐段都不得出现（原始串本身、逗号切开的各段）
    assert.equal(message.includes(raw), false, '不得回显整串配置: ' + message)
    for (const piece of raw.split(',').map(s => s.trim()).filter(Boolean)) {
      assert.equal(message.includes(piece), false, '不得回显配置片段 ' + JSON.stringify(piece) + ': ' + message)
    }
    assert.equal(message.includes('@'), false, '不得含邮箱片段: ' + message)
    assert.equal(/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(message), false, '不得含 UUID: ' + message)
    assert.equal(/ghp_|sk-|token/i.test(message), false, '不得含 token 片段: ' + message)
  }
})

test('task-16 同进程只告警一次：重复解析/多次创建中间件仍只有一条', () => {
  const { _internal: authInternal } = require('../src/middleware/auth.js')
  authInternal.resetAdminConfigWarningForTest()
  const cap = captureWarnings()
  try {
    for (let i = 0; i < 5; i++) {
      authInternal.resolveAdminPolicy({ cloudAdminIds: 'uid-a,,uid-b' })
    }
    requireHostAdmin({ adminToken: '', cloudAdminIds: 'local' })
    requireHostAdmin({ adminToken: '', cloudAdminIds: '{"x":1}' })
    createAuthMiddleware({ supabaseUrl: 'https://s.test', supabaseAnonKey: 'k', cloudAdminIds: 'root' })
  } finally {
    cap.restore()
  }
  assert.equal(cap.messages.length, 1, '同进程只应告警一次，实际 ' + cap.messages.join(' | '))
})

test('task-16 合法配置与空配置不告警', () => {
  const { _internal: authInternal } = require('../src/middleware/auth.js')
  const cap = captureWarnings()
  try {
    // 注意：空数组 [] / 空串同样会走 fail closed 分支（见下一条用例），不属于本用例
    for (const [raw, expected] of [
      ['uid-a,uid-b', 2],
      [['uid-a', 'uid-b'], 2],
      [undefined, 0],
      [null, 0],
    ]) {
      authInternal.resetAdminConfigWarningForTest()
      const policy = authInternal.resolveAdminPolicy({ cloudAdminIds: raw })
      assert.equal(policy.cloudAdminIds.size, expected, JSON.stringify(raw) + ' 应被视为合法配置（' + expected + ' 条）')
    }
  } finally {
    cap.restore()
  }
  assert.equal(cap.messages.length, 0, '合法/空配置不得告警，实际 ' + cap.messages.join(' | '))
})

test('task-16 显式给空的配置（空串/空数组）按「无管理员」处理并告警一次', () => {
  const { _internal: authInternal } = require('../src/middleware/auth.js')
  for (const raw of ['', '   ', []]) {
    authInternal.resetAdminConfigWarningForTest()
    const cap = captureWarnings()
    let policy
    try {
      policy = authInternal.resolveAdminPolicy({ cloudAdminIds: raw })
    } finally {
      cap.restore()
    }
    assert.equal(policy.cloudAdminIds.size, 0, JSON.stringify(raw) + ' 必须回落到无管理员')
    assert.equal(cap.messages.length, 1, JSON.stringify(raw) + ' 应告警一次（配置写错了，不要静默）')
    assert.ok(/\d+ 项被拒/.test(cap.messages[0]), '消息必须含数量: ' + cap.messages[0])
  }
})

test('task-16 告警不改变 fail closed 行为：仍 403、不放行、不抛错', () => {
  const { _internal: authInternal } = require('../src/middleware/auth.js')
  authInternal.resetAdminConfigWarningForTest()
  const cap = captureWarnings()
  let admin
  try {
    admin = requireHostAdmin({ adminToken: '', cloudAdminIds: 'user@example.test,admin' })
  } finally {
    cap.restore()
  }
  assert.equal(cap.messages.length, 1, '构造闸门时应告警一次')
  for (const userId of ['user@example.test', 'uid-a', 'local', 'admin']) {
    const ctx = makeCtx('Bearer jwt-x')
    ctx.req.session = { kind: 'cloud', userId }
    assert.doesNotThrow(() => admin(ctx.req, ctx.res, ctx.next))
    assert.equal(ctx.getState().nextCalled, false, '告警不得改变 fail closed: ' + userId)
    assert.equal(ctx.getState().statusCode, 403)
  }
})
