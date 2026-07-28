/**
 * aiPolicy — 集中式 AI 请求参数策略
 *
 * 各端点统一从此模块获取 max_tokens、temperature 上限，
 * 禁止各路由随意写 16384/32768/65536。
 * callDeepSeek 内部也会做最终截断，防止调用方绕过。
 */
const AI_POLICY = {
  health:          { maxTokens: 10,    temperature: 0.1, description: '健康检查' },
  'weekly-insight': { maxTokens: 800,  temperature: 0.3, description: '周报洞察' },
  assistant:       { maxTokens: 2048,  temperature: 0.7, description: 'AI 助手短解释' },
  quiz:            { maxTokens: 4096,  temperature: 0.7, description: '随堂提问' },
  'feynman-review': { maxTokens: 4000, temperature: 0.5, description: '费曼评分' },
  'grade-exam':    { maxTokens: 4000,  temperature: 0.3, description: '试卷批改' },
  flashcards:      { maxTokens: 6000,  temperature: 0.5, description: '闪卡生成' },
  mindmap:         { maxTokens: 6000,  temperature: 0.3, description: '思维导图' },
  'wrong-answer':  { maxTokens: 8000,  temperature: 0.1, description: '错题 OCR' },
  'generate-graph': { maxTokens: 12000, temperature: 0.3, description: '图谱生成' },
  'generate-exam': { maxTokens: 12000, temperature: 0.3, description: '试卷生成' },
  default:         { maxTokens: 4096,  temperature: 0.7, description: '默认通用' },
}

const MAX_TOKENS_ANY = 12000 // 普通请求不得超过此值

// AI 并行模式：默认关闭，需 AI_PARALLEL_MODE=on 环境变量启用
let aiParallelMode = process.env.AI_PARALLEL_MODE === 'on'

function setAiParallelMode(enabled) {
  aiParallelMode = !!enabled
}

function isAiParallelMode() {
  return aiParallelMode
}

/**
 * 获取端点对应的 max_tokens 和 temperature，并确保不超 MAX_TOKENS_ANY。
 * overrides 中的值也会被截断。
 *
 * @param {string} endpoint - 端点名
 * @param {object} [overrides] - { maxTokens?, temperature? }
 * @returns {{ maxTokens: number, temperature: number, description: string }}
 */
function normalizeRequestOptions(endpoint, overrides = {}) {
  const policy = AI_POLICY[endpoint] || AI_POLICY.default

  let maxTokens = policy.maxTokens
  if (overrides.maxTokens != null) {
    maxTokens = Math.min(overrides.maxTokens, MAX_TOKENS_ANY)
  } else {
    maxTokens = Math.min(policy.maxTokens, MAX_TOKENS_ANY)
  }

  return {
    maxTokens,
    temperature: overrides.temperature ?? policy.temperature,
    description: policy.description,
  }
}

module.exports = {
  AI_POLICY,
  MAX_TOKENS_ANY,
  getPolicy: normalizeRequestOptions,
  normalizeRequestOptions,
  setAiParallelMode,
  isAiParallelMode,
}
