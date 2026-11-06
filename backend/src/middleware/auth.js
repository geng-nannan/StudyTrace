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
 */
const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const TOKEN_CACHE_TTL_MS = 5 * 60 * 1000
// 失败结果也缓存（缺口报告 P2-12）：只缓存成功时，每个伪造 JWT 都要打一次
// Supabase /auth/v1/user；鉴权又排在所有限流器之前，等于把无限量伪造
// token 放大成上游 DoS。失败只缓存短 TTL，真实用户重新登录不受影响。
const FAILURE_CACHE_TTL_MS = 30 * 1000
const TOKEN_CACHE_MAX = 500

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
 * 成功缓存 5 分钟，失败缓存 30 秒）
 */
function rememberVerifyResult(cache, jwt, entry) {
  cache.set(jwt, entry)
  while (cache.size > TOKEN_CACHE_MAX) {
    cache.delete(cache.keys().next().value)
  }
}

async function verifySupabaseToken(jwt, { supabaseUrl, supabaseAnonKey, cache, fetchImpl }) {
  const now = Date.now()
  const hit = cache.get(jwt)
  if (hit && hit.expiresAt > now) return hit.ok
  if (hit) cache.delete(jwt)

  const impl = fetchImpl || global.fetch
  if (!impl) return false
  try {
    const res = await impl(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      headers: { apikey: supabaseAnonKey, Authorization: `Bearer ${jwt}` },
    })
    if (!res.ok) {
      rememberVerifyResult(cache, jwt, { ok: false, expiresAt: now + FAILURE_CACHE_TTL_MS })
      return false
    }
    rememberVerifyResult(cache, jwt, { ok: true, expiresAt: now + TOKEN_CACHE_TTL_MS })
    return true
  } catch (_err) {
    // 上游不可达/超时同样按失败短缓存，避免无效 token 把超时请求打成雪崩
    rememberVerifyResult(cache, jwt, { ok: false, expiresAt: now + FAILURE_CACHE_TTL_MS })
    return false
  }
}

function unauthorized(res, req) {
  res.status(401).json({
    error: '需要认证：请先完成本机配对或登录',
    code: 'AUTH_REQUIRED',
    ...(req && req.id ? { requestId: req.id } : {}),
  })
}

/**
 * 创建认证中间件
 * @param {object} options
 * @param {string} [options.tokenFile] 本地令牌文件路径（默认 backend/.auth-token）
 * @param {string} [options.supabaseUrl] 覆盖 process.env.SUPABASE_URL
 * @param {string} [options.supabaseAnonKey] 覆盖 process.env.SUPABASE_ANON_KEY
 * @param {Function} [options.fetchImpl] 测试注入用
 */
function createAuthMiddleware(options = {}) {
  const supabaseUrl = options.supabaseUrl || process.env.SUPABASE_URL
  const supabaseAnonKey = options.supabaseAnonKey || process.env.SUPABASE_ANON_KEY
  const cloudMode = Boolean(supabaseUrl && supabaseAnonKey)
  const localToken = cloudMode
    ? null
    : loadOrCreateLocalToken(options.tokenFile)
  const cache = new Map()

  return async function requireAuth(req, res, next) {
    const header = req.get ? req.get('Authorization') || '' : ''
    const match = /^Bearer\s+(.+)$/i.exec(header)
    const token = match ? match[1].trim() : ''
    if (!token) {
      unauthorized(res, req)
      return
    }

    let ok = false
    if (cloudMode) {
      ok = await verifySupabaseToken(token, { supabaseUrl, supabaseAnonKey, cache, fetchImpl: options.fetchImpl })
    } else {
      ok = safeEqual(token, localToken)
    }

    if (!ok) {
      unauthorized(res, req)
      return
    }
    next()
  }
}

module.exports = {
  createAuthMiddleware,
  loadOrCreateLocalToken,
  _internal: { safeEqual, verifySupabaseToken, unauthorized },
}
