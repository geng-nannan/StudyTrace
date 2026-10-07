/**
 * aiClient.health — 探测开关（E-06 / G-06）
 *
 * 默认探活零上游调用；设置页「测试连接」需要显式 probe 才能核对上游 servedModel，
 * 否则模型漂移永远不会在界面上暴露。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../lib/supabase.js', () => ({ getAuthHeader: vi.fn(async () => ({})) }))

import aiClient from '../../services/aiClient.js'

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
  }
}

describe('aiClient.health', () => {
  beforeEach(() => { global.fetch = vi.fn() })
  afterEach(() => { vi.restoreAllMocks() })

  it('默认不触发上游探测', async () => {
    fetch.mockResolvedValue(jsonResponse({ success: true, status: 'ok', model: 'deepseek-flash' }))

    await aiClient.health()

    expect(fetch.mock.calls[0][0]).toBe('/api/ai/health')
  })

  it('probe 选项请求上游 servedModel', async () => {
    fetch.mockResolvedValue(jsonResponse({ success: true, status: 'ok', servedModel: 'deepseek-flash', modelMatch: true }))

    const data = await aiClient.health({ probe: true })

    expect(fetch.mock.calls[0][0]).toBe('/api/ai/health?probe=1')
    expect(data.modelMatch).toBe(true)
  })
})
