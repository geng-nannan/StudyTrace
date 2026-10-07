/**
 * 统一 API 客户端
 * 自动拼接 env.apiBase 前缀，统一错误处理
 * 安全整改（ST-SEC-001/002）：所有请求统一携带凭证——
 * 云模式带 Supabase JWT；本地模式带配对令牌（设置 → 高级 → 服务配对）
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
  const cloud = await getAuthHeader().catch(() => ({}))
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

async function request(method, path, body, opts = {}) {
  const url = `${env.apiBase}${path}`
  const authHeaders = await buildAuthHeaders()
  const headers = {
    ...(body !== undefined || method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
    ...authHeaders,
    ...(opts.headers || {}),
  }

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    ...opts,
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
    error.code = 'LOCAL_NOTE_FAILED'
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
