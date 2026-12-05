/**
 * 统一认证中间件（漏洞补缺书 ST-SEC-001 / ST-SEC-002）
 *
 * 两种模式，按环境变量自动判定：
 * - 云模式：配置了 SUPABASE_URL + SUPABASE_ANON_KEY 时，
 *   通过 Supabase /auth/v1/user 校验前端传入的 JWT。
 * - 本地模式（默认）：使用仅在本机生成的配对令牌。
 *   令牌由后端首次启动时生成，写入 <backend>/.auth-token（0600，不入 git），
 *   不写进前端源码；前端在设置页完成一次配对后存入 localStorage。
 *
 * 令牌传递方式：Authorization: Bearer <token>
 * 未认证统一返回 401 + code=AUTH_REQUIRED，不泄露任何内部信息。
 *
 * ST-P0-06 授权边界：
 *   requireAuth 只回答「你是谁」，不再等价于「你能碰 host 资源」。
 *   通过认证后把身份写进 req.session：
 *     { kind: 'local' }            本机配对令牌持有者 = host 持有者
 *     { kind: 'cloud', userId }    经 Supabase 校验的云端登录用户
 *   host 私域资源（全局 vault 配置 / 本地笔记 / diagnostics）另由
 *   requireHostAdmin 把关：本地配对恒通过；云端只有显式 allowlist
 *   (STUDYTRACE_CLOUD_ADMIN_IDS) 或持有独立管理员令牌才通过。
 *   绝不把「已登录」当「管理员」。
 */
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

/**
 * JWT 成功校验结果的缓存 TTL（默认 60 秒，原为 5 分钟）。
 *
 * 撤销窗口：Supabase 侧注销 / 封禁 / 改密之后，本服务在 TTL 到期前仍会认这条
 * 已缓存的 JWT，即撤销存在最长 <TTL> 的延迟。默认从 300s 收到 60s，把窗口
 * 压到 1 分钟，同时保留缓存——不能为了「实时撤销」取 0：鉴权排在所有限流器
 * 之前，关掉缓存等于让每个请求都打一次 Supabase，伪造 token 可放大成上游 DoS。
 * 可用 STUDYTRACE_JWT_CACHE_TTL_MS 调整（毫秒），非法值回落默认值。
 */
const DEFAULT_TOKEN_CACHE_TTL_MS = 60 * 1000
/** TTL 上限：超过 30 分钟就等于基本撤销不掉，视为非法配置回落默认值 */
const MAX_TOKEN_CACHE_TTL_MS = 30 * 60 * 1000
// 失败结果也缓存（缺口报告 P2-12）：只缓存成功时，每个伪造 JWT 都要打一次
// Supabase /auth/v1/user；鉴权又排在所有限流器之前，等于把无限量伪造
// token 放大成上游 DoS。失败只缓存短 TTL，真实用户重新登录不受影响。
// 失败缓存固定 30s，不受 STUDYTRACE_JWT_CACHE_TTL_MS 影响（撤销窗口讨论的
// 是「成功凭据还能用多久」，与失败缓存无关）。
const FAILURE_CACHE_TTL_MS = 30 * 1000
const TOKEN_CACHE_MAX = 500

/**
 * 解析 JWT 成功缓存 TTL。只接受正整数毫秒且不超过上限，其余一律回落默认 60s。
 * 非法配置不得抛错（否则服务启动即 500），也不得放宽撤销窗口。
 * @returns {number} 毫秒
 */
function resolveJwtCacheTtlMs(raw = process.env.STUDYTRACE_JWT_CACHE_TTL_MS) {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_TOKEN_CACHE_TTL_MS
  const text = String(raw).trim()
  if (!/^\d+$/.test(text)) return DEFAULT_TOKEN_CACHE_TTL_MS
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_TOKEN_CACHE_TTL_MS) {
    return DEFAULT_TOKEN_CACHE_TTL_MS
  }
  return value
}

// ST-P0-06：Supabase 校验必须是有界的。此前 fetch 不带 AbortSignal，
// 上游半死（TCP 已连、永不返回）时每个请求都会挂到 Node 默认超时，
// 而鉴权排在限流之前，等于把上游故障放大成本服务的连接耗尽。
const DEFAULT_VERIFY_TIMEOUT_MS = 5 * 1000

function defaultTokenFile() {
  // 允许把令牌文件移出仓库目录：测试用临时文件，避免读到真实配对令牌（C-02）
  return process.env.STUDYTRACE_TOKEN_FILE || path.resolve(__dirname, '../../.auth-token')
}

/**
 * 读取或生成本地配对令牌
 * @param {string} tokenFile 令牌文件绝对路径
 * @returns {string} 令牌（64 位 hex）
 */
function loadOrCreateLocalToken(tokenFile) {
  const file = tokenFile || defaultTokenFile()
  try {
    const existing = fs.readFileSync(file, 'utf8').trim()
    if (existing) return existing
  } catch (_err) {
    // 文件不存在则生成
  }
  const token = crypto.randomBytes(32).toString('hex')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, `${token}\n`, { mode: 0o600 })
  try {
    fs.chmodSync(file, 0o600)
  } catch (_err) {
    // Windows 等文件系统不支持 POSIX 权限时忽略
  }
  return token
}

/**
 * 长度无关的时序安全比较
 */
function safeEqual(a, b) {
  const ab = Buffer.from(String(a))
  const bb = Buffer.from(String(b))
  if (ab.length !== bb.length) {
    // 长度不等时也执行一次比较，避免用时序推断长度
    crypto.timingSafeEqual(ab, ab)
    return false
  }
  return crypto.timingSafeEqual(ab, bb)
}

/**
 * 云模式：调用 Supabase 校验 JWT（带 TTL 缓存，避免每请求一次网络往返；
 * 成功缓存默认 60 秒（可用 STUDYTRACE_JWT_CACHE_TTL_MS 调整），失败缓存 30 秒）
 *
 * 返回身份或 null：null 表示「未通过校验」，调用方不得据此推断任何用户身份。
 */
function rememberVerifyResult(cache, jwt, entry) {
  cache.set(jwt, entry)
  while (cache.size > TOKEN_CACHE_MAX) {
    cache.delete(cache.keys().next().value)
  }
}

async function verifySupabaseToken(jwt, {
  supabaseUrl,
  supabaseAnonKey,
  cache,
  fetchImpl,
  timeoutMs = DEFAULT_VERIFY_TIMEOUT_MS,
  successTtlMs,
  now = Date.now,
}) {
  const timestamp = now()
  const hit = cache.get(jwt)
  if (hit && hit.expiresAt > timestamp) return hit.identity
  if (hit) cache.delete(jwt)

  const impl = fetchImpl || global.fetch
  if (!impl) return null
  // identity: null = 未通过；{ userId } = 通过（userId 可能为 null，未知上游格式）
  const successTtl = successTtlMs === undefined ? resolveJwtCacheTtlMs() : successTtlMs
  const remember = (identity) => rememberVerifyResult(cache, jwt, {
    identity,
    expiresAt: now() + (identity ? successTtl : FAILURE_CACHE_TTL_MS),
  })

  // 显式超时（ST-P0-06 复核项 2 重做）。
  //
  // 旧实现只做「setTimeout → controller.abort()」，且定时器还 unref 了。两个问题：
  //   1) unref 让定时器不计入事件循环存活，空循环下 Node 直接退出，
  //      abort 永不触发；单独跑表现为静默 exit 0，node --test 里表现为悬挂。
  //   2) 更根本：abort 只是「发信号」，若上游实现忽略该信号（mock、某些 polyfill、
  //      TCP 半死时 fetch 内部也不一定及时拒绝），await 依旧永不结算。
  //
  // 因此改成 **Promise.race**：超时分支自己产出一个会结算的 promise，
  // 不依赖上游配合，也不依赖事件循环是否「愿意」为 unref 定时器醒来。
  // 定时器保持 ref，结算后立即 clearTimeout。
  const controller = typeof AbortController === 'function' ? new AbortController() : null
  let timer = null
  const timeoutBudget = Math.max(1, timeoutMs)
  const timeoutPromise = new Promise((_resolve, reject) => {
    timer = setTimeout(() => {
      if (controller) controller.abort()
      const err = new Error(`Supabase 校验超时（${timeoutBudget}ms）`)
      err.name = 'TimeoutError'
      err.code = 'AUTH_VERIFY_TIMEOUT'
      reject(err)
    }, timeoutBudget)
  })
  try {
    const res = await Promise.race([
      impl(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
        headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${jwt}` },
        ...(controller ? { signal: controller.signal } : {}),
      }),
      timeoutPromise,
    ])
    if (!res || !res.ok) {
      remember(null)
      return null
    }
    let userId = null
    try {
      const body = typeof res.json === 'function' ? await res.json() : res.body
      if (body && typeof body.id === 'string' && body.id) userId = body.id
    } catch (_err) {
      // 上游响应不是 JSON 时仍然算通过（Supabase 已认可该 JWT），只是没有 userId
      userId = null
    }
    const identity = { userId }
    remember(identity)
    return identity
  } catch (_err) {
    // 上游不可达/超时同样按失败短缓存，避免无效 token 把超时请求打成雪崩
    remember(null)
    return null
  } finally {
    if (timer) clearTimeout(timer)
    // 明确释放 abort 定时器引用，防止长生命周期测试进程被拖住
    if (controller) controller.signal.onabort = null
  }
}

function unauthorized(res, req) {
  res.status(401).json({
    error: '需要认证：请先完成本机配对或登录',
    code: 'AUTH_REQUIRED',
    ...(req && req.id ? { requestId: req.id } : {}),
  })
}

function forbiddenHostResource(res, req) {
  res.status(403).json({
    error: '该操作仅限本机持有者：云端账号不能访问本机 vault 配置、本地笔记与诊断信息',
    code: 'HOST_ADMIN_REQUIRED',
    ...(req && req.id ? { requestId: req.id } : {}),
  })
}

/**
 * 会被误当成「身份」的保留字。云端 userId 来自 Supabase，理论上不会等于这些值，
 * 但 allowlist 里出现它们等于给「本地身份冒充」留口子——配置层直接丢弃。
 */
const RESERVED_IDENTITY_ALIASES = new Set([
  'local', 'admin', 'root', 'host', 'host_owner', 'system', 'self', 'me', 'owner', 'master',
])

/**
 * 疑似「企图冒充本地身份 / 注入配置」的条目：含路径、括号、引号、等号、反斜杠或
 * 内部空白的都不是合法 Supabase userId（userId 是 UUID 之类的裸标识符）。
 * 命中即整份配置作废——这属于攻击性输入，不做「忽略这一条继续用其余」的降级。
 */
const SUSPICIOUS_ID_PATTERN = /[\s/\\{}[\]()<>"'=,;:|]/

/** 一个 allowlist 条目是否可作为合法云端 userId 使用 */
function isAcceptableAdminId(item) {
  if (typeof item !== 'string') return false
  // 纯空白已在外面过滤；这里挡掉残留首尾空白与内部空白
  if (item !== item.trim() || item === '') return false
  if (RESERVED_IDENTITY_ALIASES.has(item.toLowerCase())) return false
  // 纯数字 / true / false / null 之类的字面量不是 Supabase userId；
  // '12345' 在配置里必然是笔误或注入尝试，不能当身份用
  if (/^[+-]?\d+(\.\d+)?$/.test(item)) return false
  if (/^(true|false|null|undefined|nan)$/i.test(item)) return false
  if (SUSPICIOUS_ID_PATTERN.test(item)) return false
  return true
}

// 非法配置告警的一次性标记：同一进程只提示一次，避免每个请求刷屏。
// 单位是「进程」，不是「配置」——配置只在启动时读一次，重复告警没有新信息。
let adminConfigWarningEmitted = false

/**
 * 告警：云端管理员 allowlist 因非法配置被整体作废。
 *
 * 只输出**条目数量**，绝不输出原始值——配置里可能混进邮箱、真实 UUID、
 * 甚至误贴的 token，日志一旦落盘就等于泄露。诊断只需要知道「配置坏了 + 坏了几条」，
 * 具体哪一条由运维自己去比对环境变量。
 *
 * @param {number} rejectedCount 被整体作废的条目数
 */
function warnAdminAllowlistRejected(rejectedCount) {
  if (adminConfigWarningEmitted) return
  adminConfigWarningEmitted = true
  console.warn(`[Auth] 云端管理员 allowlist 已作废，${rejectedCount} 项被拒`)
}

/** 仅供测试：重置「已告警」标记（不导出到中间件公开 API） */
function resetAdminConfigWarningForTest() {
  adminConfigWarningEmitted = false
}

/**
 * 读取云端管理员 allowlist（测试与部署可显式覆盖）。
 *
 * 容错策略：**逐条丢弃非法项，绝不放过任何可疑值**。
 * - 非字符串（数字、对象……）→ 丢弃，不 String() 强转后当成 id；
 * - 空项 / 纯空白项 → 丢弃；
 * - 保留字（local / admin / root / host / system ……）→ 视为「冒充本地身份」直接丢弃；
 * - 校验错误的配置不得抛错（否则服务直接 500），结果只是「没有管理员」，
 *   全部云用户回落到 403 的安全默认。
 *
 * @returns {Set<string>} 合法云端 userId 集合（可能为空集）
 */
function parseAdminIds(raw) {
  const result = new Set()
  if (raw === undefined || raw === null) return result
  let items
  if (Array.isArray(raw)) {
    items = raw
  } else if (typeof raw === 'string') {
    items = raw.split(',')
  } else {
    // 非字符串、非数组的配置（数字/对象等）一律按「无管理员」处理
    return result
  }
  // 整份作废时统一走这里：告警（带上被拒条目数）后返回空集，
  // 让调用方回落到「没有云端管理员」的安全默认。
  const rejectAll = (rejectedCount) => {
    warnAdminAllowlistRejected(rejectedCount)
    return new Set()
  }
  // 显式给的配置却是空的（'' / '   ' / []）算配置错误：回落到「无管理员」并告警，
  // 否则运维把变量写空会以为已经配好管理员，只看见莫名其妙的 403。
  if (items.length === 0) return rejectAll(0)
  for (const item of items) {
    // 空槽（数组里的 null/undefined）等价于「该项未配置」；其它非字符串一律可疑
    if (item === undefined || item === null) continue
    if (typeof item !== 'string') return rejectAll(items.length)
    const trimmed = item.trim()
    // 空项 / 纯空白项：如 'a,,b'、'a,' → 配置本身有错，整体作废（fail closed）
    if (!trimmed) return rejectAll(items.length)
    if (trimmed.startsWith('[') || trimmed.endsWith(']')) {
      // JSON 数组写法等整串注入 → 整体作废
      return rejectAll(items.length)
    }
    if (!isAcceptableAdminId(trimmed)) {
      // 保留字 / 非字符串 / 可疑字符 → 整体作废
      return rejectAll(items.length)
    }
    result.add(trimmed)
  }
  return result
}

/**
 * 解析主机管理员判定所需配置。只在创建时读一次环境变量。
 * @param {object} options
 * @param {string} [options.adminToken] 独立 host 管理员令牌（默认 STUDYTRACE_HOST_ADMIN_TOKEN）
 * @param {string|Iterable} [options.cloudAdminIds] 云端管理员 allowlist（默认 STUDYTRACE_CLOUD_ADMIN_IDS）
 */
function resolveAdminPolicy(options = {}) {
  const adminToken = options.adminToken || process.env.STUDYTRACE_HOST_ADMIN_TOKEN || ''
  const rawIds = options.cloudAdminIds !== undefined
    ? options.cloudAdminIds
    : process.env.STUDYTRACE_CLOUD_ADMIN_IDS
  // 显式传入的 Set 也要过一遍校验：测试/调用方可能塞进保留字
  const cloudAdminIds = rawIds instanceof Set
    ? parseAdminIds([...rawIds])
    : parseAdminIds(rawIds)
  return { adminToken, cloudAdminIds }
}

/**
 * host 私域资源闸门（ST-P0-06）。必须在 requireAuth 之后挂载。
 *
 * 放行条件（任一）：
 *   1. req.session.kind === 'local' —— 本机配对令牌 = 单机语义保持原样；
 *   2. 独立 host 管理员令牌匹配（与用户登录凭证无关的第二种凭证）；
 *   3. 云端身份的 userId 在显式 allowlist 中（默认空 = 全部云用户被拒）。
 * 其余一律 403 HOST_ADMIN_REQUIRED，且不透露 host 侧任何细节。
 */
function requireHostAdmin(options = {}) {
  const { adminToken, cloudAdminIds } = resolveAdminPolicy(options)

  return function hostAdminGate(req, res, next) {
    const session = req && req.session
    if (session && session.kind === 'local') {
      next()
      return
    }

    const header = req.get ? req.get('Authorization') || '' : ''
    const match = /^Bearer\s+(.+)$/i.exec(header)
    const presented = match ? match[1].trim() : ''

    // requireAuth 已把独立管理员令牌识别成 session.kind === 'admin'：
    // 这是与用户登录凭证分离的第二种凭证，直接放行。
    if (session && session.kind === 'admin') {
      next()
      return
    }

    // 同理，闸门自身也认令牌——但只在请求未绑定云端身份时生效。
    // 已绑定云端身份的请求即便携带管理员令牌也拒绝：否则拿到令牌的
    // 云用户等于越界成 host 管理员。
    if (adminToken && presented && safeEqual(presented, adminToken) && !session) {
      req.session = { kind: 'admin', admin: true }
      next()
      return
    }

    if (session && session.kind === 'cloud' && session.userId && cloudAdminIds.has(session.userId)) {
      req.session = { ...session, admin: true }
      next()
      return
    }

    forbiddenHostResource(res, req)
  }
}

/**
 * 创建认证中间件
 * @param {object} options
 * @param {string} [options.tokenFile] 本地令牌文件路径（默认 backend/.auth-token）
 * @param {string} [options.supabaseUrl] 覆盖 process.env.SUPABASE_URL
 * @param {string} [options.supabaseAnonKey] 覆盖 process.env.SUPABASE_ANON_KEY
 * @param {string} [options.adminToken] 独立 host 管理员令牌
 * @param {string} [options.cloudAdminIds] 云端管理员 allowlist
 * @param {number} [options.verifyTimeoutMs] Supabase 校验超时
 * @param {number} [options.jwtCacheTtlMs] JWT 成功缓存 TTL（默认取 STUDYTRACE_JWT_CACHE_TTL_MS，再默认 60s）
 * @param {Function} [options.fetchImpl] 测试注入用
 */
function createAuthMiddleware(options = {}) {
  const supabaseUrl = options.supabaseUrl || process.env.SUPABASE_URL
  const supabaseAnonKey = options.supabaseAnonKey || process.env.SUPABASE_ANON_KEY
  const cloudMode = Boolean(supabaseUrl && supabaseAnonKey)
  const localToken = cloudMode
    ? null
    : loadOrCreateLocalToken(options.tokenFile)
  // 注意：此处不需要 cloudAdminIds（requireHostAdmin 那条链路才用），只取 adminToken。
  // 解构出未使用的 cloudAdminIds 会被 lint 判为死代码（2026-12-05 清理）。
  const { adminToken } = resolveAdminPolicy(options)
  const cache = new Map()

  return async function requireAuth(req, res, next) {
    const header = req.get ? req.get('Authorization') || '' : ''
    const match = /^Bearer\s+(.+)$/i.exec(header)
    const token = match ? match[1].trim() : ''
    if (!token) {
      unauthorized(res, req)
      return
    }

    // 独立管理员令牌：只证明「你是本机管理员」，不是普通用户登录态
    if (adminToken && safeEqual(token, adminToken)) {
      req.session = { kind: 'admin', admin: true }
      next()
      return
    }

    let identity = { userId: null }
    let ok = false
    if (cloudMode) {
      identity = await verifySupabaseToken(token, {
        supabaseUrl,
        supabaseAnonKey,
        cache,
        fetchImpl: options.fetchImpl,
        ...(options.verifyTimeoutMs ? { timeoutMs: options.verifyTimeoutMs } : {}),
        ...(options.jwtCacheTtlMs !== undefined ? { successTtlMs: options.jwtCacheTtlMs } : {}),
      })
      ok = Boolean(identity)
    } else {
      ok = safeEqual(token, localToken)
    }

    if (!ok) {
      unauthorized(res, req)
      return
    }
    // 云模式：userId 只取自上游 /auth/v1/user 的响应体。
    // 不从本地解码 JWT 声明取 sub——未经验证的声明可被伪造。
    req.session = cloudMode
      ? { kind: 'cloud', userId: identity.userId || null }
      : { kind: 'local' }
    next()
  }
}

module.exports = {
  createAuthMiddleware,
  requireHostAdmin,
  loadOrCreateLocalToken,
  _internal: {
    safeEqual,
    verifySupabaseToken,
    unauthorized,
    forbiddenHostResource,
    resolveAdminPolicy,
    resolveJwtCacheTtlMs,
    parseAdminIds,
    resetAdminConfigWarningForTest,
  },
}