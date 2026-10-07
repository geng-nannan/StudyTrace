/**
 * aiPolicy — 集中式 AI 请求参数策略
 *
 * normalizeRequestOptions 返回 { max_tokens, temperature, thinking }，
 * callDeepSeek 内部据此截断，防止调用方绕过。
 *
 * thinking（ST-PLAN-20260922 D1）：结构化 JSON 输出端点关闭思考
 * （{ thinking: { type: 'disabled' } }），自由文本生成端点保留服务端默认。
 */

const AI_POLICY = {
  health:           { maxTokens: 10,    temperature: 0.1, description: '健康检查' },
  'weekly-insight': { maxTokens: 800,  temperature: 0.3, description: '周报洞察' },
  assistant:        { maxTokens: 2048, temperature: 0.7, description: 'AI 助手短解释' },
  quiz:             { maxTokens: 4096, temperature: 0.7, description: '随堂提问' },
  'feynman-review': { maxTokens: 4000, temperature: 0.5, description: '费曼评分', thinking: 'disabled' },
  'grade-exam':     { maxTokens: 4000, temperature: 0.3, description: '试卷批改', thinking: 'disabled' },
  flashcards:       { maxTokens: 6000, temperature: 0.5, description: '闪卡生成', thinking: 'disabled' },
  'note-organize':  { maxTokens: 6000, temperature: 0.25, description: '笔记结构整理', thinking: 'disabled' },
  'note-classify':  { maxTokens: 3000, temperature: 0.1, description: '笔记自动分类', thinking: 'disabled' },
  mindmap:          { maxTokens: 6000, temperature: 0.3, description: '思维导图', thinking: 'disabled' },
  'wrong-answer':   { maxTokens: 12000, temperature: 0, description: '错题 OCR + 客观评分', thinking: 'disabled' },
  // 答题卡 + 原卷：同一路由内两轮识别（先只读原卷出题目，再只读答题卡出作答），
  // 两轮都是同样的结构化 JSON 输出，故沿用与 wrong-answer 相同的预算与温度
  'wrong-answer-paired': { maxTokens: 12000, temperature: 0, description: '原卷题目 + 答题卡作答分轮识别', thinking: 'disabled' },
  'verify-answer':  { maxTokens: 2000, temperature: 0.1, description: '手动录入单题核验', thinking: 'disabled' },
  'generate-graph': { maxTokens: 12000, temperature: 0.3, description: '图谱生成', thinking: 'disabled' },
  'generate-exam':  { maxTokens: 12000, temperature: 0.3, description: '试卷生成', thinking: 'disabled' },
  default:          { maxTokens: 4096, temperature: 0.7, description: '默认通用' },
}

const MAX_TOKENS_ANY = 12000

// 并行模式：默认关闭，需 AI_PARALLEL_MODE=on 环境变量启用
let aiParallelMode = process.env.AI_PARALLEL_MODE === 'on'

function setAiParallelMode(enabled) { aiParallelMode = !!enabled }
function isAiParallelMode() { return aiParallelMode }

/**
 * 返回 { max_tokens, temperature, thinking }。
 * 兼容 maxTokens 和 max_tokens 两种参数名。
 * 无论调用方传入多少，max_tokens 不得超过 MAX_TOKENS_ANY。
 * thinking 仅在策略显式声明（或调用方覆盖）时出现，否则为 undefined（随服务端默认）。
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
    thinking: overrides.thinking ?? policy.thinking,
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
