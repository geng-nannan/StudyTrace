/**
 * ST-P0-04b 回归：确认结果的来源 → BKT 掌握度主链路
 *
 * 复现的缺陷：
 *  1. Review.jsx 知识点任务里硬编码 updateBKT(sourceId, true)，没有任何真实作答却记「学会了」。
 *  2. 错题复测 submitWrongAnswerReview 从不写 BKT，答对答错掌握度都不动。
 *  3. 试卷批改 updateMasteryFromExam 只改闪卡 correctCount，BKT 参数不动。
 *  4. knowledgePointIds 若按名称/标签模糊匹配，会把 A 知识点的作答记到 B 上；
 *     多知识点时还要「猜主知识点」。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { create } from 'zustand'
import {
  planMasteryWrite,
  planMasteryWrites,
  buildMasteryEventId,
  resolveSingleBktNode,
  toSkipDiagnostic,
  MASTERY_SKIP_REASONS,
  MASTERY_SOURCES,
} from '../../utils/mastery.js'

vi.mock('../../db/db.js', () => {
  const store = new Map()
  const history = new Map()
  return {
    db: {
      bktParams: {
        put: vi.fn(async (row) => { store.set(String(row.nodeId), { ...row }); return row.nodeId }),
        bulkPut: vi.fn(async (rows) => { rows.forEach(r => store.set(String(r.nodeId), { ...r })); return rows.length }),
        toArray: vi.fn(async () => Array.from(store.values())),
      },
      bktHistory: {
        put: vi.fn(async (row) => { history.set(String(row.id), { ...row }); return row.id }),
        bulkPut: vi.fn(async (rows) => { rows.forEach(r => history.set(String(r.id), { ...r })) }),
        toArray: vi.fn(async () => Array.from(history.values())),
      },
    },
  }
})

const { createBktSlice } = await import('../../store/slices/bktSlice.js')

const GRAPH = [
  { id: 'kp-1', label: '一元二次方程' },
  { id: 'kp-2', label: '二次函数' },
  { id: 'kp-3', label: '勾股定理' },
]

function createStore() {
  return create((...a) => ({
    ...createBktSlice(...a),
    currentFlowSession: null,
    graphNodes: GRAPH,
  }))
}

beforeEach(() => {
  delete globalThis.Worker
})

describe('知识点 id → BKT 节点：只认明确 id', () => {
  it('graphNodes 里同 id 才算有效节点', () => {
    expect(resolveSingleBktNode(['kp-1'], GRAPH)).toEqual({ ok: true, nodeId: 'kp-1' })
  })

  it('知识点 id 不存在时不写入', () => {
    const plan = planMasteryWrite({
      source: MASTERY_SOURCES.KNOWLEDGE_REVIEW,
      itemId: 'kp-x',
      round: '2026-11-08T10:00:00.000Z',
      isCorrect: true,
      knowledgePointIds: ['kp-x'],
      graphNodes: GRAPH,
    })
    expect(plan.write).toBe(false)
    expect(plan.reason).toBe(MASTERY_SKIP_REASONS.INVALID_NODE_IDS)
  })

  it('不按名称/标签模糊匹配，也不自动创建节点', () => {
    const before = JSON.parse(JSON.stringify(GRAPH))
    const plan = planMasteryWrite({
      source: MASTERY_SOURCES.WRONG_ANSWER,
      itemId: 'wa-1',
      round: 'r1',
      isCorrect: true,
      // 名称能对上，但 id 不是 graphNodes 的 id
      knowledgePointIds: ['一元二次方程'],
      graphNodes: GRAPH,
    })
    expect(plan.write).toBe(false)
    expect(plan.reason).toBe(MASTERY_SKIP_REASONS.INVALID_NODE_IDS)
    expect(GRAPH).toEqual(before)
  })

  it('零知识点时记录 NO_KNOWLEDGE_POINT', () => {
    const plan = planMasteryWrite({
      source: MASTERY_SOURCES.WRONG_ANSWER,
      itemId: 'wa-1',
      round: 'r1',
      isCorrect: false,
      knowledgePointIds: [],
      graphNodes: GRAPH,
    })
    expect(plan).toMatchObject({ write: false, reason: MASTERY_SKIP_REASONS.NO_KNOWLEDGE_POINT })
  })
})

describe('保守规则：多知识点不猜主知识点', () => {
  it('两个有效节点 → 不写入并记录 MULTIPLE_NODES', () => {
    const plan = planMasteryWrite({
      source: MASTERY_SOURCES.EXAM_PAPER,
      itemId: 'p1-q1',
      round: 'p1:attempt-1',
      isCorrect: false,
      knowledgePointIds: ['kp-1', 'kp-2'],
      graphNodes: GRAPH,
    })
    expect(plan.write).toBe(false)
    expect(plan.reason).toBe(MASTERY_SKIP_REASONS.MULTIPLE_NODES)
    expect(plan.nodeIds).toEqual(['kp-1', 'kp-2'])
  })

  it('一个有效 + 一个无效 id → 只有一个有效节点，照常写入', () => {
    const plan = planMasteryWrite({
      source: MASTERY_SOURCES.EXAM_PAPER,
      itemId: 'p1-q2',
      round: 'p1:attempt-1',
      isCorrect: true,
      knowledgePointIds: ['kp-2', 'deleted-node'],
      graphNodes: GRAPH,
    })
    expect(plan).toMatchObject({ write: true, nodeId: 'kp-2', isCorrect: true })
  })

  it('跳过记录可断言且不含题干预文本', () => {
    const plan = planMasteryWrite({
      source: MASTERY_SOURCES.WRONG_ANSWER,
      itemId: 'wa-9',
      round: 'r1',
      isCorrect: true,
      knowledgePointIds: ['kp-1', 'kp-3'],
      graphNodes: GRAPH,
    })
    const diag = toSkipDiagnostic(plan)
    expect(diag).toEqual({
      itemId: 'wa-9',
      source: 'wrongAnswer',
      nodeIds: ['kp-1', 'kp-3'],
      reason: 'MULTIPLE_NODES',
    })
    expect(Object.keys(diag).sort()).toEqual(['itemId', 'nodeIds', 'reason', 'source'])
  })

  it('批量决策保持顺序并分开返回写入与跳过', () => {
    const { writes, skips } = planMasteryWrites([
      { source: 'wrongAnswer', itemId: 'wa-1', round: 'r1', isCorrect: true, knowledgePointIds: ['kp-1'] },
      { source: 'wrongAnswer', itemId: 'wa-2', round: 'r1', isCorrect: true, knowledgePointIds: ['kp-1', 'kp-2'] },
      { source: 'wrongAnswer', itemId: 'wa-3', round: 'r1', isCorrect: null, knowledgePointIds: ['kp-3'] },
    ], GRAPH)
    expect(writes.map(w => w.itemId)).toEqual(['wa-1'])
    expect(skips.map(s => s.itemId)).toEqual(['wa-2', 'wa-3'])
  })
})

describe('未确认结果一律不写 BKT', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['字符串 true', 'true'],
    ['数字 1', 1],
  ])('%s 不算确认结果', (_label, value) => {
    const plan = planMasteryWrite({
      source: 'wrongAnswer',
      itemId: 'wa-1',
      round: 'r1',
      isCorrect: value,
      knowledgePointIds: ['kp-1'],
      graphNodes: GRAPH,
    })
    expect(plan.write).toBe(false)
    expect(plan.reason).toBe(MASTERY_SKIP_REASONS.UNKNOWN_OUTCOME)
  })
})

describe('eventId：来源 + 条目 + 轮次 + 节点', () => {
  it('格式固定', () => {
    expect(buildMasteryEventId({
      source: 'examPaper', itemId: 'paper-1:q3', round: 'paper-1:attempt-2', nodeId: 'kp-2',
    })).toBe('bkt:examPaper:paper-1:q3:paper-1:attempt-2:kp-2')
  })

  it('换轮次或换节点会得到不同 id', () => {
    const base = { source: 'wrongAnswer', itemId: 'wa-1', round: 'r1', nodeId: 'kp-1' }
    expect(buildMasteryEventId(base)).not.toBe(buildMasteryEventId({ ...base, round: 'r2' }))
    expect(buildMasteryEventId(base)).not.toBe(buildMasteryEventId({ ...base, nodeId: 'kp-2' }))
  })

  it('缺轮次或缺节点不生成 eventId', () => {
    expect(buildMasteryEventId({ source: 'wrongAnswer', itemId: 'wa-1', nodeId: 'kp-1' })).toBeNull()
    expect(buildMasteryEventId({ source: 'wrongAnswer', itemId: 'wa-1', round: 'r1' })).toBeNull()
  })
})

describe('重复事件幂等（复用 bktSlice eventId）', () => {
  it('同一事件重复提交不二次推进掌握度', () => {
    const store = createStore()
    const eventId = buildMasteryEventId({ source: 'wrongAnswer', itemId: 'wa-1', round: 'r1', nodeId: 'kp-1' })

    const first = store.getState().updateBKT('kp-1', true, { useWorker: false, eventId })
    const pLAfterFirst = store.getState().bktParams['kp-1'].pL
    const historyAfterFirst = store.getState().bktHistory.length

    const second = store.getState().updateBKT('kp-1', true, { useWorker: false, eventId })

    expect(first.duplicate).toBe(false)
    expect(second.duplicate).toBe(true)
    expect(store.getState().bktParams['kp-1'].pL).toBeCloseTo(pLAfterFirst, 12)
    expect(store.getState().bktHistory).toHaveLength(historyAfterFirst)
  })

  it('刷新恢复后幂等仍然成立，pL 与历史一致', async () => {
    const store = createStore()
    const eventId = buildMasteryEventId({ source: 'knowledgeReview', itemId: 'kp-2', round: '2026-11-08T09:00:00.000Z', nodeId: 'kp-2' })
    store.getState().updateBKT('kp-2', true, { useWorker: false, eventId })
    const pLBeforeReload = store.getState().bktParams['kp-2'].pL

    const fresh = createStore()
    await fresh.getState().loadBKTFromDB()
    expect(fresh.getState().bktParams['kp-2'].pL).toBeCloseTo(pLBeforeReload, 12)

    const afterReload = fresh.getState().updateBKT('kp-2', true, { useWorker: false, eventId })
    expect(afterReload.duplicate).toBe(true)
    expect(fresh.getState().bktParams['kp-2'].pL).toBeCloseTo(pLBeforeReload, 12)
  })
})
