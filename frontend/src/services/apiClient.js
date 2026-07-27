/**
 * 统一 API 客户端
 * 自动拼接 env.apiBase 前缀，统一错误处理
 */
import { env } from '../config/env.js'

class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

async function request(method, path, body, opts = {}) {
  const url = `${env.apiBase}${path}`
  const headers = opts.headers || { 'Content-Type': 'application/json' }

  const res = await fetch(url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    ...opts,
  })

  if (!res.ok) {
    let data
    try { data = await res.json() } catch { data = null }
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

export { ApiError }
export default apiClient
