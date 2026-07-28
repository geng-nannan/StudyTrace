/**
 * aiPolicy — 单元测试
 */
const { describe, it } = require('node:test')
const assert = require('node:assert')
const {
  AI_POLICY,
  MAX_TOKENS_ANY,
  getPolicy,
  setAiParallelMode,
  isAiParallelMode,
} = require('../src/utils/aiPolicy.js')

describe('AI_POLICY', () => {
  it('定义了所有端点策略', () => {
    assert.ok(AI_POLICY.default)
    assert.ok(AI_POLICY.assistant)
    assert.ok(AI_POLICY['weekly-insight'])
    assert.ok(AI_POLICY.flashcards)
    assert.ok(AI_POLICY.ocr)
    assert.ok(AI_POLICY.graph)
    assert.ok(AI_POLICY.exam)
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

  it('ocr maxTokens = 8000', () => {
    assert.equal(AI_POLICY.ocr.maxTokens, 8000)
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
