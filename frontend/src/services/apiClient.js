/**
 * 统一 API 客户端
 * 自动拼接 env.apiBase 前缀，统一错误处理
 * 安全整改（ST-SEC-001/002）：所有请求统一携带凭证——
 * 云模式带 Supabase JWT；本地模式带配对令牌（设置 → 高级 → 服务配对）
 *
 * 超时策略：
 * - 普通本地接口走 DEFAULT_TIMEOUT_MS（15s），卡死的后端不再让调用方无限挂起；
 * - AI 接口（services/aiClient.js）走 AI_TIMEOUT_MS（180s），必须盖住后端预算，
 *   否则后端还在算、前端已取消；
 * - 用户取消信号与超时信号组合后传给 fetch，两者原因可区分：
 *   用户取消 → AbortError；超时 → TimeoutError（自带中文 message）。
 */
import { env } from '../config/env.js'
import { getAuthHeader } from '../lib/supabase.js'

export const PAIRING_TOKEN_KEY = 'studytrace_pairing_token'

export function getPairingToken() {
  try {
    return localStorage.getItem(PAIRING_TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function setPairingToken(token) {
  try {
    if (token) localStorage.setItem(PAIRING_TOKEN_KEY, token.trim())
    else localStorage.removeItem(PAIRING_TOKEN_KEY)
  } catch {
    /* localStorage 不可用时忽略 */
  }
}

export async function buildAuthHeaders() {
  // 云模式：Supabase session 优先
  const cloud = /** @type {{ Authorization?: string }} */ (await getAuthHeader().catch(() => ({})))
  if (cloud.Authorization) return cloud
  const token = getPairingToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
    // 后端的业务错误码必须原样透传：调用方（如 ScanModal 的 ORIGIN_NO_QUESTIONS 分支）
    // 靠它给出可操作的中文提示，而不是把一句英文/裸状态码甩给用户
    if (data?.code) this.code = data.code
  }
}

/** 普通本地接口默认超时（ms） */
export const DEFAULT_TIMEOUT_MS = 15000
/**
 * AI 接口超时（ms），必须覆盖后端统一截止时间：
 * backend/src/routes/ai.js:138 REQUEST_DEADLINE_MS 默认 170000，
 * 单次上游调用预算 120000（见 backend/src/routes/ai.js:559）。
 * 这里留 10s 余量：后端算到 170s 时前端仍在等，不会提前取消。
 */
export const AI_TIMEOUT_MS = 180000

function createTimeoutReason(timeoutMs) {
  const message = `请求超时（${timeoutMs}ms）`
  if (typeof DOMException === 'function') return new DOMException(message, 'TimeoutError')
  const error = new Error(message)
  error.name = 'TimeoutError'
  return error
}

/**
 * 创建「到点自动 abort、原因可区分」的超时信号。
 *
 * 不用 AbortSignal.timeout() 的原因：它的 message 是英文且不受测试假定时器控制。
 * 调用方必须在请求结束后调用 cleanup()，否则定时器会拖到超时才释放。
 *
 * @param {number} timeoutMs 超时毫秒；Infinity / 非正数表示不设超时
 * @returns {{ signal: AbortSignal, cleanup: () => void }}
 */
export function createTimeoutSignal(timeoutMs) {
  const controller = new AbortController()
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return { signal: controller.signal, cleanup: () => {} }
  }
  const timer = setTimeout(() => controller.abort(createTimeoutReason(timeoutMs)), timeoutMs)
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timer),
  }
}

/**
 * 合成用户取消信号与超时信号，返回 { signal, cleanup }。
 * cleanup 用于摘掉退化实现里挂在长生命周期用户信号上的监听，避免请求结束后残留。
 * 取消原因原样透传：用户取消是 AbortError，超时是 TimeoutError，
 * 保证 catch 分支能区分「用户主动取消」和「等太久」。
 */
function mergeAbortSignals(signals) {
  const list = signals.filter(Boolean)
  if (list.length === 0) return { signal: undefined, cleanup: () => {} }
  if (list.length === 1) return { signal: list[0], cleanup: () => {} }
  if (typeof AbortSignal.any === 'function') {
    return { signal: AbortSignal.any(list), cleanup: () => {} }
  }

  // 退化实现：老浏览器没有 AbortSignal.any（如 iOS < 17.4）
  const controller = new AbortController()
  const bound = []
  const onAbort = () => {
    // 取真正先中止的那个信号的 reason，不要把超时/取消混成同一个 AbortError
    const winner = list.find((signal) => signal.aborted)
    controller.abort(winner?.reason)
  }
  for (const signal of list) {
    if (signal.aborted) {
      controller.abort(signal.reason)
      return { signal: controller.signal, cleanup: () => {} }
    }
    signal.addEventListener('abort', onAbort, { once: true })
    bound.push(signal)
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      for (const signal of bound) signal.removeEventListener('abort', onAbort)
    },
  }
}

/** 只取合成后的 signal（调用方自行管理生命周期时使用） */
export function combineAbortSignals(signals) {
  return mergeAbortSignals(signals).signal
}

async function request(method, path, body, opts = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, signal: userSignal, ...restOpts } = opts
  const url = `${env.apiBase}${path}`
  const authHeaders = await buildAuthHeaders()
  const headers = {
    ...(body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
    ...authHeaders,
    ...(opts.headers || {}),
  }

  const timeout = createTimeoutSignal(timeoutMs)
  const merged = mergeAbortSignals([userSignal, timeout.signal])

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: merged.signal,
      ...restOpts,
    })

    if (!res.ok) {
      let data
      try { data = await res.json() } catch { data = null }
      if (res.status === 401 && data?.code === 'AUTH_REQUIRED' && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('studytrace:auth-required'))
      }
      throw new ApiError(
        data?.error || `API 请求失败: ${res.status}`,
        res.status,
        data
      )
    }

    const contentType = res.headers.get('content-type')
    if (contentType && contentType.includes('application/json')) {
      return res.json()
    }
    return res.text()
  } finally {
    // 请求结束（成功 / 失败 / 取消）都要清掉超时定时器与中止监听
    merged.cleanup()
    timeout.cleanup()
  }
}

const apiClient = {
  post(path, body, opts) {
    return request('POST', path, body, opts)
  },
  get(path, opts) {
    return request('GET', path, null, opts)
  },
  put(path, body, opts) {
    return request('PUT', path, body, opts)
  },
  delete(path, opts) {
    return request('DELETE', path, null, opts)
  },
}

/**
 * 本地笔记（Obsidian vault）接口
 * request() 已保证 4xx/5xx 抛出；这里再校验业务字段 success，
 * 避免「HTTP 200 + success:false」被调用方当成保存成功。
 */
function unwrapLocalNote(body) {
  if (!body || body.success !== true) {
    const error = new Error(body?.error || '本地笔记操作失败')
    // Error 类型上没有 code 字段，用 Object.assign 挂业务码（运行时行为不变）
    Object.assign(error, { code: 'LOCAL_NOTE_FAILED' })
    throw error
  }
  return body
}

export const localNotesApi = {
  list: () => apiClient.get('/local-notes').then(unwrapLocalNote),
  create: (data) => apiClient.post('/local-notes', data).then(unwrapLocalNote).then(body => body.data?.id),
  save: (id, data) => apiClient.put(`/local-notes/${id}`, data).then(unwrapLocalNote),
  remove: (id) => apiClient.delete(`/local-notes/${id}`).then(unwrapLocalNote),
}

/** Obsidian vault 配置（只读）：用于判断本地模式入口是否可用（C-04） */
export const vaultApi = {
  get: () => apiClient.get('/config/vault'),
}

export { ApiError }
export default apiClient
