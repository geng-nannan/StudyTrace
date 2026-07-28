/**
 * aiPolicy — 集中式 AI 请求参数策略
 *
 * 各端点统一从此模块获取 max_tokens、temperature 上限，
 * 禁止各路由随意写 32768/65536。
 */
const AI_POLICY = {
  // 端点 → 策略
  default:       { maxTokens: 4096,   temperature: 0.7, description: '默认通用' },
  assistant:     { maxTokens: 2048,   temperature: 0.7, description: 'AI 助手短解释' },
  'weekly-insight': { maxTokens: 800, temperature: 0.3, description: '周报洞察' },
  feynman:       { maxTokens: 4000,   temperature: 0.5, description: '费曼评分' },
  flashcards:    { maxTokens: 6000,   temperature: 0.5, description: '闪卡生成' },
  ocr:           { maxTokens: 8000,   temperature: 0.1, description: 'OCR 识别' },
  graph:         { maxTokens: 12000,  temperature: 0.3, description: '图谱分析' },
  exam:          { maxTokens: 12000,  temperature: 0.3, description: '试卷分析' },
}

const MAX_TOKENS_ANY = 12000 // 普通请求不得超过此值

// AI 并行模式：默认关闭
let aiParallelMode = false

function setAiParallelMode(enabled) {
  aiParallelMode = !!enabled
}

function isAiParallelMode() {
  return aiParallelMode
}

/**
 * 获取端点对应的 AI 策略。
 * @param {string} endpoint - 端点名，匹配 AI_POLICY 中的 key
 * @param {object} [overrides] - 临时覆盖
 * @returns {{ maxTokens: number, temperature: number, description: string }}
 */
function getPolicy(endpoint, overrides = {}) {
  const policy = AI_POLICY[endpoint] || AI_POLICY.default
  return {
    maxTokens: Math.min(overrides.maxTokens || policy.maxTokens, MAX_TOKENS_ANY),
    temperature: overrides.temperature ?? policy.temperature,
    description: policy.description,
  }
}

module.exports = {
  AI_POLICY,
  MAX_TOKENS_ANY,
  getPolicy,
  setAiParallelMode,
  isAiParallelMode,
}
