/**
 * apiClient 的后端错误码透传（regression guard）
 *
 * 背景：ApiError 曾写成只有 `data.code === 'AUTH_REQUIRED'` 才落到 `err.code`，
 * 于是 ScanModal 里 `err.code === 'ORIGIN_NO_QUESTIONS'` 永远不成立、可操作提示成了死代码，
 * 用户只会看到后端那句 message 甚至裸状态码。后端每个业务错误都带 code，
 * 客户端必须原样透传，让调用方能据此给出中文指引。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../lib/supabase.js', () => ({
  getAuthHeader: vi.fn(async () => ({})),
}))

import apiClient, { ApiError } from '../../services/apiClient.js'

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
  }
}

describe('apiClient 后端错误码透传', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('把后端 code 透传到 err.code，供调用方给可操作提示', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(502, {
      error: '原卷上没有识别到题目',
      code: 'ORIGIN_NO_QUESTIONS',
    })))

    const err = await apiClient.post('/ai/wrong-answer-paired', {}).catch(e => e)

    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(502)
    expect(err.code).toBe('ORIGIN_NO_QUESTIONS')
    expect(err.message).toBe('原卷上没有识别到题目')
  })

  it('AUTH_REQUIRED 仍然带 code（旧行为的回归保护）', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401, {
      error: '需要登录',
      code: 'AUTH_REQUIRED',
    })))

    const err = await apiClient.get('/wrong-answers').catch(e => e)

    expect(err).toBeInstanceOf(ApiError)
    expect(err.code).toBe('AUTH_REQUIRED')
  })

  it('后端没给 code 时不伪造，只保留 status 与兜底 message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(500, null)))

    const err = await apiClient.post('/ai/wrong-answer-paired', {}).catch(e => e)

    expect(err.code).toBeUndefined()
    expect(err.status).toBe(500)
    expect(err.message).toBe('API 请求失败: 500')
  })
})
