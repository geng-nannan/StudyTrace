/**
 * 掌握度纯函数层（不依赖 Zustand / Dexie，便于属性测试与跨链路复用）。
 */

export const MASTERY_SOURCES = Object.freeze({
  WRONG_ANSWER: 'wrongAnswer',
  EXAM_PAPER: 'examPaper',
  KNOWLEDGE_REVIEW: 'knowledgeReview',
})

export const MASTERY_SKIP_REASONS = Object.freeze({
  NO_KNOWLEDGE_POINT: 'NO_KNOWLEDGE_POINT',
  INVALID_NODE_IDS: 'INVALID_NODE_IDS',
  MULTIPLE_NODES: 'MULTIPLE_NODES',
  UNKNOWN_OUTCOME: 'UNKNOWN_OUTCOME',
})

/** @type {Set<string>} */
const SOURCE_SET = new Set(Object.values(MASTERY_SOURCES))

/** 只有显式布尔才是「已确认结果」；null / undefined / 'true' / 0 一律未知 */
export function isConfirmedOutcome(isCorrect) {
  return isCorrect === true || isCorrect === false
}

/** graphNodes 索引：只按明确 id 建索引，不做 label / tag 模糊匹配 */
export function buildNodeIdIndex(graphNodes) {
  const index = new Map()
  ;(Array.isArray(graphNodes) ? graphNodes : []).forEach(node => {
    if (node && node.id !== null && node.id !== undefined && String(node.id) !== '') {
      index.set(String(node.id), node)
    }
  })
  return index
}

/**
 * @typedef {Object} BktNodeOk
 * @property {true} ok
 * @property {string} nodeId
 */
/**
 * @typedef {Object} BktNodeFail
 * @property {false} ok
 * @property {string} reason
 * @property {string[]} nodeIds
 */
/**
 * @typedef {BktNodeOk|BktNodeFail} BktNodeResolution
 */
/**
 * @typedef {Object} MasteryWritePlan
 * @property {true} write
 * @property {string} source
 * @property {string} itemId
 * @property {string} nodeId
 * @property {boolean} isCorrect
 * @property {string} eventId
 */
/**
 * @typedef {Object} MasterySkipPlan
 * @property {false} write
 * @property {string|null} source
 * @property {string} itemId
 * @property {string[]} nodeIds
 * @property {string} reason
 * @property {null} eventId
 */
/**
 * @typedef {MasteryWritePlan|MasterySkipPlan} MasteryPlan
 */
/**
 * @typedef {Object} MasterySkipDiagnostic
 * @property {string} itemId
 * @property {string|null} source
 * @property {string[]} nodeIds
 * @property {string} reason
 */

/**
 * 保守映射：条目关联的知识点 id → 唯一有效 BKT 节点。
 * 只在 graphNodes 里存在同 id 时才算有效；多有效节点不猜主知识点。
 * @param {*} knowledgePointIds
 * @param {Array} graphNodes
 * @returns {BktNodeResolution}
 */
export function resolveSingleBktNode(knowledgePointIds, graphNodes) {
  const rawIds = Array.isArray(knowledgePointIds) ? knowledgePointIds : []
  const ids = []
  const seen = new Set()
  rawIds.forEach(id => {
    if (id === null || id === undefined) return
    const key = String(id).trim()
    if (!key || seen.has(key)) return
    seen.add(key)
    ids.push(key)
  })

  if (ids.length === 0) {
    return { ok: false, reason: MASTERY_SKIP_REASONS.NO_KNOWLEDGE_POINT, nodeIds: [] }
  }

  const index = buildNodeIdIndex(graphNodes)
  const validIds = ids.filter(id => index.has(id))
  if (validIds.length === 0) {
    return { ok: false, reason: MASTERY_SKIP_REASONS.INVALID_NODE_IDS, nodeIds: ids }
  }
  if (validIds.length > 1) {
    return { ok: false, reason: MASTERY_SKIP_REASONS.MULTIPLE_NODES, nodeIds: validIds }
  }
  return { ok: true, nodeId: validIds[0] }
}

/** 空值统一为字符串；不产生 'undefined' 之类的脏 key */
function token(value) {
  if (value === null || value === undefined) return ''
  const text = String(value).trim()
  return text
}

/**
 * @typedef {Object} MasteryEventRef
 * @property {string} source
 * @property {string} itemId
 * @property {string} round
 * @property {string} nodeId
 */

/**
 * eventId：来源 + 条目 + 作答轮次 + 节点。
 * 同一条作答重复提交 → 同 id；换轮次或换节点 → 不同 id。
 * @param {Partial<MasteryEventRef>} [ref]
 * @returns {string|null}
 */
export function buildMasteryEventId({ source, itemId, round, nodeId } = {}) {
  const src = token(source)
  if (!SOURCE_SET.has(src)) return null
  const item = token(itemId)
  const rnd = token(round)
  const node = token(nodeId)
  if (!item || !rnd || !node) return null
  return `bkt:${src}:${item}:${rnd}:${node}`
}

/**
 * @typedef {Object} MasteryEntry
 * @property {string} source
 * @property {string} itemId
 * @property {string} round
 * @property {*} isCorrect
 * @property {string[]} [knowledgePointIds]
 * @property {Array} [graphNodes]
 */

/**
 * 把一次已确认的作答解析成「写/不写 BKT」的决策。
 *
 * source 取值 wrongAnswer | examPaper | knowledgeReview；round 是各来源自己的作答轮次。
 * @param {Partial<MasteryEntry>} [params]
 * @returns {MasteryPlan}
 */
export function planMasteryWrite({ source, itemId, round, isCorrect, knowledgePointIds, graphNodes } = /** @type {Partial<MasteryEntry>} */ ({})) {
  /** @param {string} reason @param {string[]} nodeIds @returns {MasteryPlan} */
  const skip = (reason, nodeIds = []) => ({
    write: /** @type {false} */ (false),
    reason,
    source: source ?? null,
    itemId: token(itemId),
    nodeIds,
    eventId: /** @type {null} */ (null),
  })

  if (!SOURCE_SET.has(source)) return skip(MASTERY_SKIP_REASONS.UNKNOWN_OUTCOME)
  const item = token(itemId)
  if (!item) return skip(MASTERY_SKIP_REASONS.UNKNOWN_OUTCOME)

  const resolved = resolveSingleBktNode(knowledgePointIds, graphNodes)
  if (resolved.ok !== true) {
    const fail = /** @type {BktNodeFail} */ (resolved)
    return skip(fail.reason, fail.nodeIds)
  }

  const nodeIds = [resolved.nodeId]
  if (!isConfirmedOutcome(isCorrect)) return skip(MASTERY_SKIP_REASONS.UNKNOWN_OUTCOME, nodeIds)

  const eventId = buildMasteryEventId({ source: String(source), itemId: item, round, nodeId: resolved.nodeId })
  if (!eventId) return skip(MASTERY_SKIP_REASONS.UNKNOWN_OUTCOME, nodeIds)

  /** @type {MasteryPlan} */
  const plan = { write: true, source: String(source), itemId: item, nodeId: resolved.nodeId, isCorrect, eventId }
  return plan
}

/**
 * 批量决策：保持入参顺序，写出与跳过分开返回。
 * @param {Array} entries
 * @param {Array} graphNodes
 * @returns {{ writes: Array<any>, skips: MasterySkipDiagnostic[] }}
 */
export function planMasteryWrites(entries, graphNodes) {
  /** @type {Array<any>} */
  const writes = []
  /** @type {MasterySkipDiagnostic[]} */
  const skips = []
  ;(Array.isArray(entries) ? entries : []).forEach(entry => {
    const plan = planMasteryWrite({ ...entry, graphNodes })
    if (plan.write === true) {
      writes.push(plan)
    } else {
      // 这里直接推入跳过诊断（跳过计划本身就是诊断形状，不必再转一次）
      skips.push(/** @type {MasterySkipDiagnostic} */ (plan))
    }
  })
  return { writes, skips }
}

/**
 * 诊断用：跳过记录只保留可断言的字段，不含题干预文本。
 * @param {MasteryPlan|null|undefined} plan
 * @returns {MasterySkipDiagnostic|null}
 */
export function toSkipDiagnostic(plan) {
  if (!plan || plan.write !== false) return null
  return {
    itemId: plan.itemId,
    source: plan.source,
    nodeIds: [...(plan.nodeIds || [])],
    reason: plan.reason,
  }
}
