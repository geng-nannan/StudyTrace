/**
 * AI API 客户端
 * 统一访问后端 AI 代理，避免前端直接暴露 API Key
 */
import apiClient from './apiClient.js'

export const aiClient = {
  /** AI 问答 */
  quiz(body) {
    return apiClient.post('/ai/quiz', body)
  },

  /** 知识图谱生成 */
  generateGraph(body) {
    return apiClient.post('/ai/generate-graph', body)
  },

  /** 闪卡生成 */
  flashcards(body) {
    return apiClient.post('/ai/flashcards', body)
  },

  /** 思维导图 */
  mindmap(body) {
    return apiClient.post('/ai/mindmap', body)
  },

  /** 费曼学习评估 */
  feynmanReview(body) {
    return apiClient.post('/ai/feynman-review', body)
  },

  /** 错题 OCR + 批改 */
  wrongAnswer(body) {
    return apiClient.post('/ai/wrong-answer', body)
  },

  /** 手动录入单题核验（判对错 + 解析 + 标签 + 核验正确答案本身） */
  verifyAnswer(body) {
    return apiClient.post('/ai/verify-answer', body)
  },

  /** 精确评分（多轮投票，仅解答题；成本为一次识别的数倍，用于重要题目） */
  regrade(body) {
    return apiClient.post('/ai/regrade', body)
  },

  /** 生成试卷 */
  generateExam(body) {
    return apiClient.post('/ai/generate-exam', body)
  },

  /** 批改试卷 */
  gradeExam(body) {
    return apiClient.post('/ai/grade-exam', body)
  },

  /** 每周回顾洞察 */
  weeklyInsight(body) {
    return apiClient.post('/ai/weekly-insight', body)
  },

  /** 后端连接健康检查 */
  health() {
    return apiClient.get('/ai/health')
  },
}

export default aiClient
