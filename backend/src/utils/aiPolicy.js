/**
 * aiPolicy — 集中式 AI 请求参数策略
 *
 * normalizeRequestOptions 返回 { max_tokens, temperature }，
 * callDeepSeek 内部据此截断，防止调用方绕过。
 */

const AI_POLICY = {
  health:           { maxTokens: 10,    temperature: 0.1, description: '健康检查' },
  'weekly-insight': { maxTokens: 800,  temperature: 0.3, description: '周报洞察' },
  assistant:        { maxTokens: 2048, temperature: 0.7, description: 'AI 助手短解释' },
  quiz:             { maxTokens: 4096, temperature: 0.7, description: '随堂提问' },
  'feynman-review': { maxTokens: 4000, temperature: 0.5, description: '费曼评分' },
  'grade-exam':     { maxTokens: 4000, temperature: 0.3, description: '试卷批改' },
  flashcards:       { maxTokens: 6000, temperature: 0.5, description: '闪卡生成' },
  mindmap:          { maxTokens: 6000, temperature: 0.3, description: '思维导图' },
  'wrong-answer':   { maxTokens: 8000, temperature: 0.1, description: '错题 OCR' },
  'generate-graph': { maxTokens: 12000, temperature: 0.3, description: '图谱生成' },
  'generate-exam':  { maxTokens: 12000, temperature: 0.3, description: '试卷生成' },
  default:          { maxTokens: 4096, temperature: 0.7, description: '默认通用' },
}

const MAX_TOKENS_ANY = 12000

// 并行模式：默认关闭，需 AI_PARALLEL_MODE=on 环境变量启用
let aiParallelMode = process.env.AI_PARALLEL_MODE === 'on'

function setAiParallelMode(enabled) { aiParallelMode = !!enabled }
function isAiParallelMode() { return aiParallelMode }

/**
 * 返回 { max_tokens, temperature }。
 * 兼容 maxTokens 和 max_tokens 两种参数名。
 * 无论调用方传入多少，max_tokens 不得超过 MAX_TOKENS_ANY。
 */
function normalizeRequestOptions(endpoint, overrides = {}) {
  const policy = AI_POLICY[endpoint] || AI_POLICY.default
  const requested = overrides.max_tokens ?? overrides.maxTokens
  const max_tokens = requested != null
    ? Math.min(requested, MAX_TOKENS_ANY)
    : Math.min(policy.maxTokens, MAX_TOKENS_ANY)

  return {
    max_tokens,
    temperature: overrides.temperature ?? policy.temperature,
  }
}

/**
 * 并行预算分配：返回每路可用的 max_tokens。
 * total = 端点预算，branches = 并行路数。
 * 每路分摊，确保总和不超过端点预算。
 */
function parallelBranchBudget(endpoint, branches) {
  const policy = AI_POLICY[endpoint]
  if (!policy) return Math.floor(MAX_TOKENS_ANY / branches)
  const total = Math.min(policy.maxTokens, MAX_TOKENS_ANY)
  return Math.floor(total / branches)
}

module.exports = {
  AI_POLICY,
  MAX_TOKENS_ANY,
  normalizeRequestOptions,
  parallelBranchBudget,
  setAiParallelMode,
  isAiParallelMode,
}
