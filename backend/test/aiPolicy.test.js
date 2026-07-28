/**
 * aiPolicy — 单元测试
 */
const { describe, it } = require('node:test')
const assert = require('node:assert')
const {
  AI_POLICY,
  MAX_TOKENS_ANY,
  getPolicy,
  normalizeRequestOptions,
  setAiParallelMode,
  isAiParallelMode,
} = require('../src/utils/aiPolicy.js')

describe('AI_POLICY', () => {
  const REQUIRED = ['health', 'weekly-insight', 'assistant', 'quiz', 'feynman-review', 'grade-exam', 'flashcards', 'mindmap', 'wrong-answer', 'generate-graph', 'generate-exam', 'default']

  it('定义了所有必需端点策略', () => {
    for (const key of REQUIRED) {
      assert.ok(AI_POLICY[key], `缺少端点: ${key}`)
    }
  })

  it('所有 maxTokens 不超过 MAX_TOKENS_ANY', () => {
    for (const [key, policy] of Object.entries(AI_POLICY)) {
      assert.ok(policy.maxTokens <= MAX_TOKENS_ANY, `${key}: ${policy.maxTokens} > ${MAX_TOKENS_ANY}`)
    }
  })

  it('default maxTokens = 4096', () => {
    assert.equal(AI_POLICY.default.maxTokens, 4096)
  })

  it('weekly-insight maxTokens = 800', () => {
    assert.equal(AI_POLICY['weekly-insight'].maxTokens, 800)
  })

  it('wrong-answer maxTokens = 8000', () => {
    assert.equal(AI_POLICY['wrong-answer'].maxTokens, 8000)
  })

  it('generate-graph maxTokens = 12000', () => {
    assert.equal(AI_POLICY['generate-graph'].maxTokens, 12000)
  })
})

describe('normalizeRequestOptions', () => {
  it('99999 被截断到 MAX_TOKENS_ANY', () => {
    const r = normalizeRequestOptions('default', { maxTokens: 99999 })
    assert.equal(r.maxTokens, MAX_TOKENS_ANY)
  })

  it('已知端点使用策略值', () => {
    const r = normalizeRequestOptions('weekly-insight')
    assert.equal(r.maxTokens, 800)
    assert.equal(r.temperature, 0.3)
  })

  it('未知端点回退到 default', () => {
    const r = normalizeRequestOptions('nonexistent')
    assert.equal(r.maxTokens, 4096)
  })

  it('温度可被覆盖', () => {
    const r = normalizeRequestOptions('assistant', { temperature: 0.1 })
    assert.equal(r.temperature, 0.1)
    assert.equal(r.maxTokens, 2048)
  })
})

describe('getPolicy', () => {
  it('未知端点返回 default', () => {
    const p = getPolicy('unknown')
    assert.equal(p.maxTokens, AI_POLICY.default.maxTokens)
    assert.equal(p.temperature, AI_POLICY.default.temperature)
  })

  it('已知端点返回对应策略', () => {
    const p = getPolicy('weekly-insight')
    assert.equal(p.maxTokens, 800)
    assert.equal(p.temperature, 0.3)
  })

  it('overrides 生效但不超过 MAX_TOKENS_ANY', () => {
    const p = getPolicy('default', { maxTokens: 99999 })
    assert.equal(p.maxTokens, MAX_TOKENS_ANY)
  })

  it('overrides 覆盖 temperature', () => {
    const p = getPolicy('assistant', { temperature: 0.1 })
    assert.equal(p.maxTokens, 2048)
    assert.equal(p.temperature, 0.1)
  })
})

describe('aiParallelMode', () => {
  it('默认关闭', () => {
    assert.equal(isAiParallelMode(), false)
  })

  it('set true 后开启', () => {
    setAiParallelMode(true)
    assert.equal(isAiParallelMode(), true)
    setAiParallelMode(false)
    assert.equal(isAiParallelMode(), false)
  })
})
