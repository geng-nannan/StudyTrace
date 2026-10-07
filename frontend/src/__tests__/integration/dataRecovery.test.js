/**
 * 备份恢复与全局重置（ST-AUD-002 / 003 / 005）
 *
 * 用真实 Dexie + fake-indexeddb。关键点：
 *  - 导入必须真的落进 IndexedDB，并且在单个事务里完成（失败整体回滚）
 *  - 导出必须覆盖数据库里的所有业务表（不再靠手写字段清单）
 *  - 全局重置必须等待清理完成，并在失败时如实报告
 *
 * 这里把 storage.js 的 clearAllData 换成可控桩（其余保持真实），
 * 以便稳定验证"清理失败不得谎报成功"这条契约。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { db } from '../../db/db.js'
import { clearAllData } from '../../utils/storage.js'
import { createAppSlice } from '../../store/slices/appSlice.js'

const { realClear } = vi.hoisted(() => ({ realClear: { fn: null } }))

vi.mock('../../utils/storage.js', async (importOriginal) => {
  const actual = await importOriginal()
  realClear.fn = actual.clearAllData
  // 默认透传真实实现；只有"清理失败"用例才覆盖返回值
  return { ...actual, clearAllData: vi.fn((...args) => realClear.fn(...args)) }
})

function createStore() {
  return create((set, get) => ({
    ...createAppSlice(set, get),
    // 其他 slice 的 loader 打桩：按真实语义优先读 IndexedDB（模拟刷新后的加载路径）
    loadNotesFromDB: vi.fn(async () => {
      const rows = await db.notes.toArray()
      set({ notes: rows })
      return { success: true, source: 'indexedDB' }
    }),
    loadFlashcardsFromDB: vi.fn(async () => {
      const rows = await db.flashcards.toArray()
      set({ flashcards: rows })
      return { success: true, source: 'indexedDB' }
    }),
    migrateToV2: vi.fn(),
    incrementExportCount: vi.fn(),
    incrementImportCount: vi.fn(),
  }))
}

const LEGACY_BACKUP = JSON.stringify({
  version: '1.2',
  notes: [{ id: 'imported-note', title: '备份笔记', content: '来自备份' }],
  flashcards: [{ id: 'fc-1', front: 'Q1', back: 'A1' }],
})

beforeEach(async () => {
  vi.mocked(clearAllData).mockClear() // 保留透传真实实现的包装
  for (const table of db.tables) await table.clear()
  localStorage.clear()
})

describe('ST-AUD-002 导入必须落进主数据库', () => {
  it('导入后模拟刷新（走 loadNotesFromDB）读到的是备份内容，而不是旧库', async () => {
    await db.notes.put({ id: 'old-db', title: '旧数据' })
    const store = createStore()
    store.setState({ notes: [{ id: 'old-db', title: '旧数据' }] })

    const res = await store.getState().importAllData(LEGACY_BACKUP)

    expect(res.success).toBe(true)
    expect((await db.notes.toArray()).map((n) => n.id)).toEqual(['imported-note'])
    expect((await db.flashcards.toArray()).map((c) => c.id)).toEqual(['fc-1'])

    await store.getState().loadNotesFromDB()
    expect(store.getState().notes.map((n) => n.id)).toEqual(['imported-note'])
  })

  it('局部备份只替换明确提供的表，缺失表和本机目标设置保持原值', async () => {
    await db.notes.put({ id: 'old-note', title: '旧笔记' })
    await db.flashcards.put({ id: 'keep-card', front: '保留卡片', back: '答案' })
    await db.goals.put({ id: 'daily-goals', type: 'daily', reviewTarget: 37 })
    const store = createStore()
    store.setState({
      notes: [{ id: 'old-note', title: '旧笔记' }],
      flashcards: [{ id: 'keep-card', front: '保留卡片', back: '答案' }],
      dailyGoals: { reviewTarget: 37, pomodoroTarget: 4, noteTarget: 1, newCardsTarget: 5 },
    })

    const res = await store.getState().importAllData(JSON.stringify({
      version: '2.0',
      tables: { notes: [{ id: 'replacement-note', title: '替换笔记' }] },
    }))

    expect(res.success).toBe(true)
    expect((await db.notes.toArray()).map(note => note.id)).toEqual(['replacement-note'])
    expect((await db.flashcards.toArray()).map(card => card.id)).toEqual(['keep-card'])
    expect(store.getState().notes.map(note => note.id)).toEqual(['replacement-note'])
    expect(store.getState().flashcards.map(card => card.id)).toEqual(['keep-card'])
    expect(store.getState().dailyGoals.reviewTarget).toBe(37)
  })

  it('写入失败时整体回滚：返回失败、数据库与内存都不变', async () => {
    await db.notes.put({ id: 'keep-me', title: '原有数据' })
    const store = createStore()
    store.setState({ notes: [{ id: 'keep-me', title: '原有数据' }] })

    // 缺主键的记录会让 bulkPut 抛错（真实数据错误，不用打桩）
    const broken = JSON.stringify({ version: '1.2', notes: [{ title: '缺少 id' }] })
    const res = await store.getState().importAllData(broken)

    expect(res.success).toBe(false)
    expect((await db.notes.toArray()).map((n) => n.id)).toEqual(['keep-me'])
    expect(store.getState().notes.map((n) => n.id)).toEqual(['keep-me'])
  })
})

describe('ST-AUD-003 全量导出覆盖所有业务表', () => {
  it('导出的 tables 覆盖数据库每一张表，且包含旧导出遗漏的 examPapers', async () => {
    await db.examPapers.put({ id: 'p1', title: '期中卷' })
    const store = createStore()

    const json = JSON.parse(await store.getState().exportAllData())

    expect(json.version).toBe('2.0')
    for (const table of db.tables) {
      expect(json.tables, `导出缺少表 ${table.name}`).toHaveProperty(table.name)
    }
    expect(json.tables.examPapers.map((r) => r.id)).toEqual(['p1'])
  })

  it('新格式备份可以被自己导入（导入导出同一 schema）', async () => {
    await db.notes.put({ id: 'n-round', title: '往返笔记' })
    const store = createStore()
    const backup = await store.getState().exportAllData()

    await db.notes.clear()
    const res = await store.getState().importAllData(backup)

    expect(res.success).toBe(true)
    expect((await db.notes.toArray()).map((n) => n.id)).toEqual(['n-round'])
    expect(store.getState().notes.map((n) => n.id)).toEqual(['n-round'])
  })
})

describe('ST-AUD-005 全局重置', () => {
  it('等待清理完成，并清掉所有业务表与内存中的派生数据', async () => {
    await db.notes.put({ id: 'n1', title: 'x' })
    await db.examPapers.put({ id: 'p1', title: '试卷' })
    // subjects 不在 storage.js 的 KEY_TO_TABLE 手写清单里：只有按 Dexie schema 全表清理才会被清掉
    await db.subjects.put({ id: 's1', name: '数学' })
    const store = createStore()
    store.setState({ notes: [{ id: 'n1' }], wrongAnswers: [{ id: 'w1' }], examPapers: [{ id: 'p1' }] })

    const res = await store.getState().clearAllCache()

    expect(res.ok).toBe(true)
    expect(await db.notes.count()).toBe(0)
    expect(await db.examPapers.count()).toBe(0)
    expect(await db.subjects.count()).toBe(0)
    expect(store.getState().notes).toEqual([])
    expect(store.getState().wrongAnswers).toEqual([])
    expect(store.getState().examPapers).toEqual([])
  })

  it('清理失败时返回失败，且不清空内存', async () => {
    vi.mocked(clearAllData).mockImplementationOnce(async () => false)
    const store = createStore()
    store.setState({ notes: [{ id: 'n1' }] })

    const res = await store.getState().clearAllCache()

    expect(res.ok).toBe(false)
    expect(store.getState().notes.map((n) => n.id)).toEqual(['n1'])
  })
})
