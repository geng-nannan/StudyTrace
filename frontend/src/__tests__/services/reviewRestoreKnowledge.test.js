/**
 * Review restore：知识点会话的恢复语义（charization / characterization tests）
 *
 * 先只写测试，不改实现。目标语义：
 *  1. weakKnowledge / staleKnowledge 会话在刷新后能恢复 items、completedIds、currentItemId
 *  2. 源节点已删除时，只过滤该条，其余与进度保留
 *  3. 全部源都失效时，restoreSession 必须返回 null（表示不可恢复），
 *     而不是返回一个 items 为空的“可恢复”会话去覆盖旧快照
 *
 * 有效性的判据是 sourceId 是否仍作为 graph node 存在（调用方负责构造集合），
 * 不按 mastery 是否低于阈值判断。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { restoreSession, saveSession } from '../../services/reviewSession.js'

const KEY = 'studytrace-review-snapshot-v1'

function item(type, id) {
  return {
    id: `${type}-${id}`,
    sourceType: type,
    sourceId: String(id),
    title: `知识点 ${id}`,
    priority: 2,
    reason: '掌握度偏低',
    estimatedMinutes: 15,
  }
}

function snapshot(items, completedIds, currentItemId) {
  return {
    sessionId: 'sess-restore-test',
    items,
    currentItemId: currentItemId || items[0]?.id || null,
    completedIds: completedIds || [],
    skippedIds: [],
    startedAt: new Date().toISOString(),
    completed: false,
  }
}

beforeEach(() => { sessionStorage.clear() })

describe('restoreSession：知识点会话恢复', () => {
  it('weakKnowledge：有效节点仍存在 → 保留 items / completedIds / currentItemId', () => {
    saveSession(snapshot([item('weakKnowledge', 'kp-1'), item('weakKnowledge', 'kp-2')], ['weakKnowledge-kp-1'], 'weakKnowledge-kp-2'))
    const restored = restoreSession(new Set(['weakKnowledge:kp-1', 'weakKnowledge:kp-2']))
    expect(restored).not.toBeNull()
    expect(restored.items.map(i => i.id)).toEqual(['weakKnowledge-kp-1', 'weakKnowledge-kp-2'])
    expect(restored.completedIds).toEqual(['weakKnowledge-kp-1'])
    expect(restored.currentItemId).toBe('weakKnowledge-kp-2')
  })

  it('staleKnowledge：有效节点仍存在 → 保留 items 与进度', () => {
    saveSession(snapshot([item('staleKnowledge', 'kp-9'), item('staleKnowledge', 'kp-10')], ['staleKnowledge-kp-9'], 'staleKnowledge-kp-10'))
    const restored = restoreSession(new Set(['staleKnowledge:kp-9', 'staleKnowledge:kp-10']))
    expect(restored).not.toBeNull()
    expect(restored.items).toHaveLength(2)
    expect(restored.completedIds).toEqual(['staleKnowledge-kp-9'])
    expect(restored.currentItemId).toBe('staleKnowledge-kp-10')
  })

  it('节点已删除：只过滤该条，其余条目与进度保留', () => {
    saveSession(snapshot([item('weakKnowledge', 'kp-1'), item('weakKnowledge', 'kp-2'), item('weakKnowledge', 'kp-3')], ['weakKnowledge-kp-1'], 'weakKnowledge-kp-3'))
    const restored = restoreSession(new Set(['weakKnowledge:kp-1', 'weakKnowledge:kp-2']))
    expect(restored).not.toBeNull()
    expect(restored.items.map(i => i.id)).toEqual(['weakKnowledge-kp-1', 'weakKnowledge-kp-2'])
    expect(restored.completedIds).toEqual(['weakKnowledge-kp-1'])
    // 当前项 kp-3 已被删除 → 回落到第一个可用项
    expect(restored.currentItemId).toBe('weakKnowledge-kp-1')
  })

  it('全部失效：返回 null，而不是返回 items 为空的“可恢复”会话', () => {
    saveSession(snapshot([item('weakKnowledge', 'kp-1'), item('weakKnowledge', 'kp-2')], ['weakKnowledge-kp-1'], 'weakKnowledge-kp-2'))
    const restored = restoreSession(new Set())
    expect(restored).toBeNull()
    // 旧快照不被静默清掉或覆盖
    const raw = sessionStorage.getItem(KEY)
    expect(raw).toBeTruthy()
    expect(JSON.parse(raw).sessionId).toBe('sess-restore-test')
  })

  it('未提供有效集合时不额外过滤（既有调用语义不变）', () => {
    saveSession(snapshot([item('weakKnowledge', 'kp-1')], [], 'weakKnowledge-kp-1'))
    const restored = restoreSession()
    expect(restored).not.toBeNull()
    expect(restored.items).toHaveLength(1)
  })
})