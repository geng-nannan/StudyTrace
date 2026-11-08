/**
 * hangingAuthFetch — 「上游永不响应」的悬挂回归（ST-P0-06 复核项 2）
 *
 * 复现的失败形态（修复前）：
 *   verifySupabaseToken 里超时定时器调了 timer.unref()，
 *   而 mock fetch 返回永不 settle 的 promise。unref 的定时器不计入事件循环存活，
 *   事件循环判定「无事可做」→ abort 永不触发 → await 永不结算。
 *   单独跑表现为进程静默退出（EXIT=0 且无任何输出）；
 *   在 node --test 里表现为该用例悬挂、后续用例 cancelled、整体 exit 1。
 *
 * 修复目标：超时必须「可结算」——不需要 unref 来让进程退出，
 *   而是正常地走到超时分支、返回有界失败结果，测试本身能自己结束并断言超时路径。
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const { _internal } = require('../src/middleware/auth.js')
const { verifySupabaseToken } = _internal

test('上游永不响应时，verifySupabaseToken 在有界时间内自行结算并返回失败', async () => {
  const started = Date.now()
  const cache = new Map()
  const identity = await verifySupabaseToken('jwt-never', {
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'anon-key',
    cache,
    timeoutMs: 80,
    // 永不 settle：模拟上游 TCP 半死（连接建立但永不应答）
    fetchImpl: () => new Promise(() => {}),
  })
  const elapsed = Date.now() - started

  assert.equal(identity, null, '超时必须判为未通过')
  assert.ok(elapsed < 2000, '必须在有界时间内结算，实际 ' + elapsed + 'ms')
  assert.ok(elapsed >= 60, '应确实等到超时预算而不是瞬间返回，实际 ' + elapsed + 'ms')
})

test('永不响应的上游会被 abort：signal 真的触发过', async () => {
  let abortedSignal = null
  const cache = new Map()
  await verifySupabaseToken('jwt-abort', {
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'anon-key',
    cache,
    timeoutMs: 50,
    fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
      // 真实 fetch 在 abort 时会以 AbortError 拒绝；这里同样只在 abort 时拒绝
      init.signal.addEventListener('abort', () => {
        abortedSignal = init.signal
        const err = new Error('The operation was aborted')
        err.name = 'AbortError'
        reject(err)
      })
    }),
  })
  assert.ok(abortedSignal, '超时定时器必须真的触发 abort')
  assert.equal(abortedSignal.aborted, true)
})

test('超时失败进入短失败缓存，不会反复打上游', async () => {
  const cache = new Map()
  let calls = 0
  const opts = {
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'anon-key',
    cache,
    timeoutMs: 40,
    fetchImpl: () => {
      calls += 1
      return new Promise(() => {})
    },
  }
  await verifySupabaseToken('jwt-cache', opts)
  await verifySupabaseToken('jwt-cache', opts)
  assert.equal(calls, 1, '超时结果应在失败 TTL 内命中缓存')
})

test('认证中间件在上游永不响应时返回 401，不悬挂', async () => {
  const { createAuthMiddleware } = require('../src/middleware/auth.js')
  const middleware = createAuthMiddleware({
    supabaseUrl: 'https://supabase.example.test',
    supabaseAnonKey: 'anon-key',
    verifyTimeoutMs: 60,
    fetchImpl: () => new Promise(() => {}),
  })
  let statusCode = null
  let payload = null
  let nextCalled = false
  const req = {
    id: 'req-hang',
    headers: { authorization: 'Bearer never.responds' },
    get(name) {
      return this.headers[String(name).toLowerCase()]
    },
  }
  const res = {
    status(code) { statusCode = code; return this },
    json(body) { payload = body; return this },
  }

  const started = Date.now()
  await middleware(req, res, () => { nextCalled = true })
  const elapsed = Date.now() - started

  assert.equal(nextCalled, false)
  assert.equal(statusCode, 401)
  assert.equal(payload.code, 'AUTH_REQUIRED')
  assert.ok(elapsed < 2000, '中间件必须在有界时间内返回，实际 ' + elapsed + 'ms')
})
