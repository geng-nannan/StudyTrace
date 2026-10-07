/**
 * 数据持久化可靠性（ST-AUD-004 / 018 / 019）
 *
 * 用真实 Dexie + fake-indexeddb（见 src/__tests__/setup.js）走真实落库链路：
 *  - 004：数组保存必须在一个事务里清空+写入，失败要保留原表且返回 false
 *  - 018：删除必须真的从 IndexedDB 删掉，撤销要能恢复；失败不得谎报成功
 *  - 019：保存 action 必须返回持久化结果，界面据此决定是否显示"已保存"
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { db } from '../../db/db.js'
import { saveData, STORAGE_KEYS } from '../../utils/storage.js'
import { createFlashcardSlice } from '../../store/slices/flashcardSlice.js'
import { createNotesSlice } from '../../store/slices/notesSlice.js'
import { createAnalyticsSlice } from '../../store/slices/analyticsSlice.js'
import { createLearningSlice } from '../../store/slices/learningSlice.js'
import { createWrongAnswerSlice } from '../../store/slices/wrongAnswerSlice.js'
import { createKnowledgeSlice } from '../../store/slices/knowledgeSlice.js'
import { createAppSlice } from '../../store/slices/appSlice.js'
import { toLocalDateKey } from '../../utils/date.js'

const sleep = (ms = 0) => new Promise((r) => setTimeout(r, ms))

function createUndoStore() {
  return create((set, get) => ({
    notes: [],
    flashcards: [],
    ...createFlashcardSlice(set, get),
    checkAchievements: vi.fn(),
  }))
}

function createNotesStore() {
  return create((set, get) => ({
    ...createNotesSlice(set, get),
    checkAchievements: vi.fn(),
    addGlobalTag: vi.fn(() => true),
    globalTags: [],
    updateTagCounts: vi.fn(),
  }))
}

function createAnalyticsStore() {
  return create((set, get) => ({
    ...createAnalyticsSlice(set, get),
    checkAchievements: vi.fn(),
    triggerDebouncedSync: vi.fn(),
    reviewLog: [], notes: [], flashcards: [],
  }))
}

function createLearningStore() {
  return create((set, get) => ({
    ...createLearningSlice(set, get),
    invalidateDashboardSummary: vi.fn(),
    checkAchievements: vi.fn(),
  }))
}

function createWrongAnswerStore() {
  return create((set, get) => ({
    ...createWrongAnswerSlice(set, get),
    invalidateDashboardSummary: vi.fn(),
  }))
}

function createKnowledgeStore() {
  return create((set, get) => createKnowledgeSlice(set, get))
}

function createDashboardStore() {
  return create((set, get) => createAppSlice(set, get))
}

beforeEach(async () => {
  for (const table of db.tables) await table.clear()
  localStorage.clear()
})

describe('ST-AUD-004 数组保存的事务性', () => {
  it('写入失败时保留原表、返回 false，且不悄悄改写成 localStorage 副本', async () => {
    await db.notes.bulkPut([{ id: 'old-db', title: '旧数据' }])
    // 用真实的数据错误注入：缺主键的记录会让 bulkPut 抛错（比打桩更接近真实故障）
    const badRows = [{ title: '缺少主键的记录' }]

    const ok = await saveData(STORAGE_KEYS.NOTES, badRows)

    expect(ok).toBe(false)
    const rows = await db.notes.toArray()
    expect(rows.map((r) => r.id)).toEqual(['old-db']) // 原表不能被清空
    expect(localStorage.getItem(STORAGE_KEYS.NOTES)).toBeNull() // 不该出现第二份副本
  })

  it('正常写入仍然成功且落库', async () => {
    const ok = await saveData(STORAGE_KEYS.NOTES, [{ id: 'n-ok', title: '正常' }])

    expect(ok).toBe(true)
    expect((await db.notes.toArray()).map((r) => r.id)).toEqual(['n-ok'])
  })
})

describe('ST-AUD-018 删除与撤销的持久化', () => {
  it('删除笔记会真的从 IndexedDB 删除（刷新后不复活）', async () => {
    await db.notes.put({ id: 'n1', title: '会被删掉' })
    const store = createUndoStore()
    store.setState({ notes: [{ id: 'n1', title: '会被删掉' }] })

    await store.getState().deleteWithUndo('note', { id: 'n1', title: '会被删掉' })
    await sleep()

    expect((await db.notes.toArray()).map((n) => n.id)).toEqual([])
  })

  it('撤销删除会把记录恢复进 IndexedDB', async () => {
    await db.notes.put({ id: 'n2', title: '会被撤销' })
    const store = createUndoStore()
    store.setState({ notes: [{ id: 'n2', title: '会被撤销' }] })

    await store.getState().deleteWithUndo('note', { id: 'n2', title: '会被撤销' })
    store.getState().undoDelete()
    await sleep()

    expect((await db.notes.toArray()).map((n) => n.id)).toEqual(['n2'])
  })

  it('数据库删除失败时保留记录并报告失败，不谎报删除成功', async () => {
    await db.notes.put({ id: 'n3', title: '删不掉' })
    const store = createUndoStore()
    store.setState({ notes: [{ id: 'n3', title: '删不掉' }] })
    const spy = vi.spyOn(db.notes, 'delete').mockRejectedValue(new Error('IndexedDB 不可用'))

    const result = await store.getState().deleteWithUndo('note', { id: 'n3', title: '删不掉' })
    spy.mockRestore()

    expect(result.ok).toBe(false)
    expect(store.getState().notes.map((n) => n.id)).toEqual(['n3']) // 内存里也不能少
    expect((await db.notes.toArray()).map((n) => n.id)).toEqual(['n3'])
  })
})

describe('ST-AUD-019 保存必须返回持久化结果', () => {
  it('IndexedDB 更新失败时 updateNote 返回 false', async () => {
    await db.notes.put({ id: 'n10', title: '旧标题', content: '旧内容' })
    const store = createNotesStore()
    store.setState({ notes: [{ id: 'n10', title: '旧标题', content: '旧内容' }] })
    const spy = vi.spyOn(db.notes, 'update').mockRejectedValue(new Error('IndexedDB 写入失败'))

    const ok = await store.getState().updateNote('n10', { title: '新标题' })
    spy.mockRestore()

    expect(ok).toBe(false)
  })

  it('IndexedDB 更新成功时 updateNote 返回 true 且落库', async () => {
    await db.notes.put({ id: 'n11', title: '旧', updatedAt: '2026-01-01T00:00:00.000Z' })
    const store = createNotesStore()
    store.setState({ notes: [{ id: 'n11', title: '旧', updatedAt: '2026-01-01T00:00:00.000Z' }] })

    const ok = await store.getState().updateNote('n11', { title: '新' })

    expect(ok).toBe(true)
    expect((await db.notes.get('n11')).title).toBe('新')
  })

  it('新建笔记可通过 persistNote 拿到真实落库结果', async () => {
    const store = createNotesStore()
    const note = store.getState().addNote({ title: '新建', content: '内容' })

    expect(store.getState().persistNote).toBeTypeOf('function')
    await expect(store.getState().persistNote(note.id)).resolves.toBe(true)
    expect((await db.notes.get(note.id)).title).toBe('新建')
  })
})

describe('S1 每日学习统计必须能从 IndexedDB 恢复', () => {
  it('每日目标写入主库，清除 localStorage 后仍能恢复', async () => {
    const store = createAnalyticsStore()
    await expect(store.getState().setDailyGoals({ reviewTarget: 37 })).resolves.toEqual({ success: true })
    expect((await db.goals.get('daily-goals')).reviewTarget).toBe(37)

    localStorage.removeItem(STORAGE_KEYS.DAILY_GOALS)
    const reloaded = createAnalyticsStore()
    await reloaded.getState().loadAnalyticsFromDB()
    expect(reloaded.getState().dailyGoals.reviewTarget).toBe(37)
  })

  it('热力图活动写入 studyDays，清除 localStorage 后仍能恢复', async () => {
    const store = createAnalyticsStore()
    const saved = await store.getState()._recordStudyActivity()
    expect(saved.success).toBe(true)

    localStorage.removeItem(STORAGE_KEYS.STUDY_HEATMAP)
    const reloaded = createAnalyticsStore()
    await reloaded.getState().loadAnalyticsFromDB()
    expect(reloaded.getState().studyHeatmap[toLocalDateKey()]).toBe(1)
  })
})

describe('S2 考试编辑和删除以 IndexedDB 成功为准', () => {
  it('编辑和删除都落入 IndexedDB', async () => {
    await db.exams.put({ id: 'exam-1', name: '旧名称', examDate: '2026-10-01' })
    const store = createLearningStore()
    store.setState({ exams: [{ id: 'exam-1', name: '旧名称', examDate: '2026-10-01' }] })

    expect(await store.getState().updateExam('exam-1', { name: '新名称' })).toBe(true)
    expect((await db.exams.get('exam-1')).name).toBe('新名称')
    expect(await store.getState().deleteExam('exam-1')).toBe(true)
    expect(await db.exams.get('exam-1')).toBeUndefined()
  })

  it('数据库编辑失败时内存保持旧值', async () => {
    await db.exams.put({ id: 'exam-2', name: '旧值' })
    const store = createLearningStore()
    store.setState({ exams: [{ id: 'exam-2', name: '旧值' }] })
    const spy = vi.spyOn(db.exams, 'put').mockRejectedValue(new Error('写入失败'))

    expect(await store.getState().updateExam('exam-2', { name: '不应生效' })).toBe(false)
    spy.mockRestore()
    expect(store.getState().exams[0].name).toBe('旧值')
    expect((await db.exams.get('exam-2')).name).toBe('旧值')
  })
})

describe('N10 错题删除失败不提前移除内存记录', () => {
  it('数据库删除失败时保留记录并返回失败', async () => {
    await db.wrongAnswers.put({ id: 'wa-1', questionText: '保留这题' })
    const store = createWrongAnswerStore()
    store.setState({ wrongAnswers: [{ id: 'wa-1', questionText: '保留这题' }] })
    const spy = vi.spyOn(db.wrongAnswers, 'delete').mockRejectedValue(new Error('写入失败'))

    const result = await store.getState().deleteWrongAnswer('wa-1')
    spy.mockRestore()
    expect(result.ok).toBe(false)
    expect(store.getState().wrongAnswers.map(item => item.id)).toEqual(['wa-1'])
    expect((await db.wrongAnswers.get('wa-1')).questionText).toBe('保留这题')
  })
})

describe('N01/N02 图谱更改和快照删除持久化', () => {
  it('删除节点会原子清除关联边，撤销可恢复，快照删除后不复活', async () => {
    const store = createKnowledgeStore()
    store.getState().setGraphData(
      [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
      [{ source: 'a', target: 'b', label: '边' }],
    )
    await db.graphLinks.toArray()
    store.getState().deleteGraphNode('a')
    await vi.waitFor(async () => expect(await db.graphNodes.get('a')).toBeUndefined())
    expect(await db.graphLinks.count()).toBe(0)

    store.getState().undo()
    await vi.waitFor(async () => expect(await db.graphNodes.get('a')).toBeDefined())
    expect(await db.graphLinks.count()).toBe(1)

    const snapshot = store.getState().saveSnapshot('保留前快照')
    await vi.waitFor(async () => expect(await db.graphSnapshots.get(snapshot.id)).toBeDefined())
    store.getState().deleteSnapshot(snapshot.id)
    await vi.waitFor(async () => expect(await db.graphSnapshots.get(snapshot.id)).toBeUndefined())
  })

  it('创建知识点时沿用请求 ID 并保存到 IndexedDB', async () => {
    const store = createKnowledgeStore()
    const node = store.getState().addGraphNode({ id: 'kp-custom', label: '自定义知识点' })
    expect(node.id).toBe('kp-custom')
    await vi.waitFor(async () => expect((await db.graphNodes.get('kp-custom'))?.label).toBe('自定义知识点'))
  })
})

describe('N05/N06 首页摘要刷新与全量数量', () => {
  it('首页显示全量到期数，样本只负责渲染；摘要失效后重新读取数据库', async () => {
    const dueDate = new Date(Date.now() - 60_000).toISOString()
    await db.flashcards.bulkPut(Array.from({ length: 12 }, (_, index) => ({
      id: `dashboard-card-${index}`,
      front: `问题 ${index}`,
      back: `答案 ${index}`,
      nextReviewDate: dueDate,
    })))
    const store = createDashboardStore()

    await store.getState().loadDashboardSummaryFromDB()
    expect(store.getState().dashboardSummary.dueFlashcardCount).toBe(12)
    expect(store.getState().dashboardSummary.dueFlashcards).toHaveLength(10)

    await db.notes.put({ id: 'dashboard-note', title: '新笔记' })
    store.getState().invalidateDashboardSummary()
    expect(store.getState().dashboardLoadStatus).toBe('idle')
    await store.getState().loadDashboardSummaryFromDB()
    expect(store.getState().dashboardSummary.noteCount).toBe(1)
  })
})
