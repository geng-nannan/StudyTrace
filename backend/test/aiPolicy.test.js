/**
 * aiPolicy — 单元测试
 */
const { describe, it } = require('node:test')
const assert = require('node:assert')
const {
  AI_POLICY,
  MAX_TOKENS_ANY,
  normalizeRequestOptions,
  parallelBranchBudget,
  setAiParallelMode,
  isAiParallelMode,
} = require('../src/utils/aiPolicy.js')

describe('AI_POLICY', () => {
  const REQUIRED = ['health', 'weekly-insight', 'assistant', 'quiz', 'feynman-review', 'grade-exam', 'flashcards', 'mindmap', 'wrong-answer', 'verify-answer', 'generate-graph', 'generate-exam', 'default']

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

  it('generate-exam maxTokens = 12000', () => {
    assert.equal(AI_POLICY['generate-exam'].maxTokens, 12000)
  })

  it('feynman-review maxTokens = 4000', () => {
    assert.equal(AI_POLICY['feynman-review'].maxTokens, 4000)
  })

  it('grade-exam maxTokens = 4000', () => {
    assert.equal(AI_POLICY['grade-exam'].maxTokens, 4000)
  })
})

describe('normalizeRequestOptions', () => {
  it('返回 { max_tokens, temperature }', () => {
    const r = normalizeRequestOptions('default')
    assert.ok('max_tokens' in r)
    assert.ok('temperature' in r)
    assert.equal(r.max_tokens, 4096)
  })

  it('99999 被截断到 MAX_TOKENS_ANY', () => {
    const r = normalizeRequestOptions('default', { max_tokens: 99999 })
    assert.equal(r.max_tokens, MAX_TOKENS_ANY)
  })

  it('兼容旧 maxTokens 参数名', () => {
    const r = normalizeRequestOptions('default', { maxTokens: 99999 })
    assert.equal(r.max_tokens, MAX_TOKENS_ANY)
  })

  it('已知端点使用策略值', () => {
    const r = normalizeRequestOptions('weekly-insight')
    assert.equal(r.max_tokens, 800)
    assert.equal(r.temperature, 0.3)
  })

  it('未知端点回退到 default', () => {
    const r = normalizeRequestOptions('nonexistent')
    assert.equal(r.max_tokens, 4096)
  })

  it('温度可被覆盖', () => {
    const r = normalizeRequestOptions('assistant', { temperature: 0.1 })
    assert.equal(r.temperature, 0.1)
    assert.equal(r.max_tokens, 2048)
  })

  it('generate-exam 返回 12000', () => {
    const r = normalizeRequestOptions('generate-exam')
    assert.equal(r.max_tokens, 12000)
  })

  it('feynman-review 返回 4000', () => {
    const r = normalizeRequestOptions('feynman-review')
    assert.equal(r.max_tokens, 4000)
  })

  it('grade-exam 返回 4000', () => {
    const r = normalizeRequestOptions('grade-exam')
    assert.equal(r.max_tokens, 4000)
  })
})

describe('parallelBranchBudget', () => {
  it('图谱三路每路最多 4000', () => {
    const b = parallelBranchBudget('generate-graph', 3)
    assert.equal(b, 4000)
  })

  it('图谱两路每路最多 6000', () => {
    const b = parallelBranchBudget('generate-graph', 2)
    assert.equal(b, 6000)
  })

  it('闪卡三路每路最多 2000', () => {
    const b = parallelBranchBudget('flashcards', 3)
    assert.equal(b, 2000)
  })

  it('闪卡两路每路最多 3000', () => {
    const b = parallelBranchBudget('flashcards', 2)
    assert.equal(b, 3000)
  })

  it('所有并行分支总预算不超过端点预算', () => {
    assert.equal(parallelBranchBudget('generate-graph', 3) * 3, 12000)
    assert.equal(parallelBranchBudget('flashcards', 3) * 3, 6000)
    assert.equal(parallelBranchBudget('generate-graph', 2) * 2, 12000)
    assert.equal(parallelBranchBudget('flashcards', 2) * 2, 6000)
  })
})

describe('aiParallelMode', () => {
  it('默认关闭', () => {
    assert.equal(isAiParallelMode(), process.env.AI_PARALLEL_MODE === 'on')
  })

  it('setAiParallelMode 控制', () => {
    setAiParallelMode(true)
    assert.equal(isAiParallelMode(), true)
    setAiParallelMode(false)
    assert.equal(isAiParallelMode(), false)
  })
})

describe('thinking 策略（ST-PLAN-20260922 D1）', () => {
  // 结构化 JSON 输出：关闭 thinking（省 reasoning token、降延迟）
  const THINKING_DISABLED = ['wrong-answer', 'grade-exam', 'generate-exam', 'flashcards', 'generate-graph', 'mindmap', 'feynman-review']
  // 自由文本生成：保留服务端默认（不显式传参）
  const THINKING_DEFAULT = ['quiz', 'weekly-insight']

  it('结构化输出端点关闭 thinking', () => {
    for (const key of THINKING_DISABLED) {
      assert.equal(normalizeRequestOptions(key).thinking, 'disabled', `${key} 应关闭 thinking`)
    }
  })

  it('自由文本生成端点不显式设置 thinking', () => {
    for (const key of THINKING_DEFAULT) {
      assert.equal(normalizeRequestOptions(key).thinking, undefined, `${key} 不应携带 thinking`)
    }
  })

  it('thinking 可被调用方覆盖', () => {
    assert.equal(normalizeRequestOptions('flashcards', { thinking: 'disabled' }).thinking, 'disabled')
    assert.equal(normalizeRequestOptions('quiz', { thinking: 'disabled' }).thinking, 'disabled')
    assert.equal(normalizeRequestOptions('quiz', { thinking: 'enabled' }).thinking, 'enabled')
  })
})
