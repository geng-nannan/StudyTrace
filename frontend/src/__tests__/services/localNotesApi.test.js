/**
 * localNotesApi — 本地笔记（Obsidian vault）HTTP 契约测试（E-03 / G-03）
 *
 * 背景：Notes.jsx 原来用裸 fetch 调用本地笔记接口，不检查 res.ok 与业务 success，
 * 使 401/404/500 与 {success:false} 都可能被当作"自动保存成功"。
 * 这里锁定：失败必须抛出，成功才返回后端数据。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../lib/supabase.js', () => ({ getAuthHeader: vi.fn(async () => ({})) }))

import { localNotesApi } from '../../services/apiClient.js'

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
  }
}

describe('localNotesApi', () => {
  beforeEach(() => { global.fetch = vi.fn() })
  afterEach(() => { vi.restoreAllMocks() })

  it('保存成功时返回后端数据', async () => {
    fetch.mockResolvedValue(jsonResponse(200, { success: true, data: { id: 'n1' } }))

    await expect(localNotesApi.save('n1', { title: 'T' })).resolves.toMatchObject({ success: true })
  })

  it.each([401, 403, 404, 500])('保存遇到 HTTP %i 时抛出，不能当成功', async (status) => {
    fetch.mockResolvedValue(jsonResponse(status, { success: false, error: '拒绝写入' }))

    await expect(localNotesApi.save('n1', { title: 'T' })).rejects.toThrow()
  })

  it('创建成功时返回新笔记 id', async () => {
    fetch.mockResolvedValue(jsonResponse(200, { success: true, data: { id: 'new-1' } }))

    await expect(localNotesApi.create({ title: 'T' })).resolves.toBe('new-1')
  })

  it('HTTP 200 但 success:false 也要抛出（业务失败不能当成功）', async () => {
    fetch.mockResolvedValue(jsonResponse(200, { success: false, error: '笔记已存在' }))

    await expect(localNotesApi.save('n1', {})).rejects.toThrow('笔记已存在')
  })

  it('列表请求失败时抛出，不能退化成空列表', async () => {
    fetch.mockResolvedValue(jsonResponse(500, { success: false, error: '下游错误' }))

    await expect(localNotesApi.list()).rejects.toThrow()
  })

  it('删除失败时抛出，不能假定已删除', async () => {
    fetch.mockResolvedValue(jsonResponse(500, { success: false, error: '删除失败' }))

    await expect(localNotesApi.remove('n1')).rejects.toThrow()
  })
})
