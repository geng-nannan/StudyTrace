/**
 * task-34 备份导出 appVersion
 *
 * 复现的缺口（修复前实测失败）：
 *   导出备份里只有 schema 版本 version: '2.0'，没有任何字段记录「这份备份是哪个
 *   应用版本导出的」。用户反馈问题时无法判断备份来自哪个版本，排障只能靠猜。
 *
 * 约束（楠已批准的范围）：
 *   - version: '2.0' 的 schema 语义**不变**；appVersion 是并列的新字段。
 *   - appVersion 不参与结构校验，不因版本不同拒绝导入。
 *   - 缺 appVersion 的旧备份必须仍能导入。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { create } from 'zustand'
import { createAppSlice } from '../../store/slices/appSlice.js'
import { createGamificationSlice } from '../../store/slices/gamificationSlice.js'
import { db } from '../../db/db.js'
import { APP_VERSION } from '../../config/version.js'

function createStore() {
  // exportAllData/importAllData 会调用 gamificationSlice 的计数动作，必须一起装上
  return create((...a) => ({ ...createAppSlice(...a), ...createGamificationSlice(...a) }))
}

beforeEach(async () => {
  for (const table of db.tables) await table.clear()
})

describe('task-34 导出携带 appVersion', () => {
  it('备份对象里有 appVersion，且等于统一版本来源', async () => {
    const store = createStore()
    const json = JSON.parse(await store.getState().exportAllData())

    expect(json.appVersion).toBe(APP_VERSION)
    expect(json.appVersion).toBe('1.1.0')
  })

  it('schema 版本仍是 2.0，未被 appVersion 取代', async () => {
    const store = createStore()
    const json = JSON.parse(await store.getState().exportAllData())

    expect(json.version).toBe('2.0')
    // 两个字段并存，语义不同
    expect(Object.keys(json)).toEqual(expect.arrayContaining(['version', 'appVersion']))
  })
})

describe('task-34 导入兼容', () => {
  it('缺 appVersion 的旧备份仍可导入', async () => {
    const store = createStore()
    const legacy = {
      version: '2.0',
      exportDate: '2025-01-01T00:00:00.000Z',
      scope: 'all-db-tables',
      tables: { notes: [{ id: 'n1', title: '旧笔记', content: 'x', folderId: null, tags: [], createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z' }] },
    }

    const res = await store.getState().importAllData(JSON.stringify(legacy))

    expect(res.success).toBe(true)
    expect(res.appVersion).toBeUndefined()
    expect(store.getState().notes.map(n => n.id)).toContain('n1')
  })

  it('appVersion 不同不导致拒绝导入', async () => {
    const store = createStore()
    const future = {
      version: '2.0',
      appVersion: '9.9.9',
      exportDate: '2026-01-01T00:00:00.000Z',
      scope: 'all-db-tables',
      tables: { notes: [{ id: 'n2', title: '未来备份', content: 'y', folderId: null, tags: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }] },
    }

    const res = await store.getState().importAllData(JSON.stringify(future))

    expect(res.success).toBe(true)
    expect(store.getState().notes.map(n => n.id)).toContain('n2')
  })

  it('结构校验不受 appVersion 影响（缺表仍报错）', async () => {
    const store = createStore()
    const broken = { version: '2.0', appVersion: '1.1.0', tables: {} }
    const res = await store.getState().importAllData(JSON.stringify(broken))

    expect(res.success).toBe(false)
    expect(res.error).toMatch(/无效的数据格式/)
  })

  it('导出→导入往返：数据等价，且来源 appVersion 可读', async () => {
    const store = createStore()
    await db.notes.add({
      id: 'rt-1', folderId: null, title: '往返笔记', content: '正文',
      tags: ['a'], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    })
    const exported = await store.getState().exportAllData()

    for (const table of db.tables) await table.clear()

    const fresh = createStore()
    const res = await fresh.getState().importAllData(exported)
    expect(res.success).toBe(true)

    const rows = await db.notes.toArray()
    expect(rows.map(r => r.id)).toEqual(['rt-1'])
    expect(rows[0].title).toBe('往返笔记')

    // 再导出一次：数据等价且仍带 appVersion
    const again = JSON.parse(await fresh.getState().exportAllData())
    expect(again.appVersion).toBe(APP_VERSION)
    expect(again.version).toBe('2.0')
    expect(again.tables.notes.map(n => n.id)).toEqual(['rt-1'])
  })
})
