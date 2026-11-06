/**
 * AI API 客户端
 * 统一访问后端 AI 代理，避免前端直接暴露 API Key
 */
import apiClient, { AI_TIMEOUT_MS } from './apiClient.js'

/**
 * 所有 AI 代理请求统一走 180s 超时（AI_TIMEOUT_MS，覆盖后端 170s 预算）。
 * opts 原样透传：{ signal } 用户取消、{ timeoutMs } 单点覆盖。
 */
function aiPost(path, body, opts) {
  return apiClient.post(path, body, { timeoutMs: AI_TIMEOUT_MS, ...(opts || {}) })
}

export const aiClient = {
  /** AI 问答 */
  quiz(body) {
    return aiPost('/ai/quiz', body)
  },

  /** 知识图谱生成 */
  generateGraph(body) {
    return aiPost('/ai/generate-graph', body)
  },

  /** 闪卡生成 */
  flashcards(body) {
    return aiPost('/ai/flashcards', body)
  },

  /** 为单篇笔记生成结构整理、分类和标签建议 */
  organizeNote(body) {
    return aiPost('/ai/organize-note', body)
  },

  /** 批量分类笔记，只发送短摘录并返回分类建议 */
  classifyNotes(body) {
    return aiPost('/ai/classify-notes', body)
  },

  /** 思维导图 */
  mindmap(body) {
    return aiPost('/ai/mindmap', body)
  },

  /** 费曼学习评估 */
  feynmanReview(body) {
    return aiPost('/ai/feynman-review', body)
  },

  /**
   * 错题 OCR + 批改
   * opts 透传给 fetch（目前用于 { signal }：弹窗关闭/用户取消时中止在途请求）
   */
  wrongAnswer(body, opts) {
    return aiPost('/ai/wrong-answer', body, opts)
  },

  /**
   * 「答题卡 + 原卷」错题识别
   * 原卷（题目）与答题卡（作答）分两批上传，服务端分两轮识别后按题号对应，
   * 避免单批识别把题目文字与学生的答案混在一起。
   */
  wrongAnswerPaired(body, opts) {
    return aiPost('/ai/wrong-answer-paired', body, opts)
  },

  /** 手动录入单题核验（判对错 + 解析 + 标签 + 核验正确答案本身） */
  verifyAnswer(body) {
    return aiPost('/ai/verify-answer', body)
  },

  /** 精确评分（多轮投票，仅解答题；成本为一次识别的数倍，用于重要题目） */
  regrade(body) {
    return aiPost('/ai/regrade', body)
  },

  /** 生成试卷 */
  generateExam(body) {
    return aiPost('/ai/generate-exam', body)
  },

  /** 批改试卷 */
  gradeExam(body) {
    return aiPost('/ai/grade-exam', body)
  },

  /** 每周回顾洞察 */
  weeklyInsight(body) {
    return aiPost('/ai/weekly-insight', body)
  },

  /**
   * 后端连接健康检查
   * @param {{probe?: boolean}} [options] probe=true 时额外核对上游 servedModel（一次极小的上游调用）
   */
  health({ probe = false } = {}) {
    return apiClient.get(probe ? '/ai/health?probe=1' : '/ai/health')
  },
}

/**
 * 把 /ai/health 的结果归为界面判定（C-01）
 *
 * 二选一传入：成功响应的 data，或抛错对象（error.data 携带后端 payload）。
 * 返回 { kind, text }，kind ∈ success | warning | error，供 toast 直接使用。
 * 关键约束：误配与「未核验」都必须归为 warning/error，绝不能显示成连接成功。
 */
export function healthVerdict(data, error) {
  const payload = error?.data || data || {}

  if (payload.status === 'model_mismatch') {
    return {
      kind: 'error',
      text: `⚠️ 上游模型不一致：实际 ${payload.servedModel || '未知'}，期望 ${payload.unifiedModel || payload.model || 'deepseek-flash'}`,
    }
  }
  if (payload.status === 'model_unverified') {
    return {
      kind: 'error',
      text: `⚠️ 无法核验上游模型：${payload.message || '探测未完成'}`,
    }
  }
  if (payload.modelWarning) {
    return {
      kind: 'warning',
      text: `⚠️ 模型配置异常：${payload.modelWarning.message}（实际请求仍使用 ${payload.model}）`,
    }
  }
  if (!error && payload.status === 'ok') {
    return {
      kind: 'success',
      text: `✅ 服务端连接成功！已核验上游模型 ${payload.servedModel || payload.model}`,
    }
  }
  return { kind: 'error', text: `❌ ${payload.message || '无法连接后端，请确保服务已启动'}` }
}

export default aiClient
