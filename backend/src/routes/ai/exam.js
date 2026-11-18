/**
 * 试卷生成与批改路由（generate-exam / grade-exam）。
 *
 * 两个校验器（validateGeneratedExamQuestions / validateGradedExamResults）只被这两条
 * 路由使用，因此随路由一起搬入本模块，并由门面 routes/ai.js 转出给测试。
 */
const express = require('express')
const router = express.Router()
const { requestSignal, callDeepSeekWithDedupe, invalidateCachedResponse } = require('../../lib/deepseek.js')
const { normalizeRequestOptions } = require('../../utils/aiPolicy.js')
const { clientSafeMessage, safeErrorSummary } = require('../../utils/errorResponse.js')
const { getGenerateExamPrompt, getGradeExamPrompt } = require('../../utils/examPrompts.js')
const { readFields, sendFieldError, sendBusyIfNeeded } = require('./shared.js')

const { PARTIAL_THRESHOLD } = require('../../utils/grading.js')

const EXAM_QUESTION_TYPES = new Set(['choice', 'fill', 'essay'])

/**
 * grade-exam 的题型口径：只有 essay 走得分率判定，其余一律按客观题处理。
 * 试卷里缺 questionType 时保守当作解答题（grade-exam 只批改解答题）。
 */
function reviewType(question) {
  return question?.questionType === 'essay' || question?.questionType === undefined ? 'essay' : 'objective'
}

/**
 * 单题正确性的既定规则（ST-P0-03 / task-8）：
 * - 解答题：得分率 ≥ PARTIAL_THRESHOLD(0.8) 视为正确——与 utils/grading.js 的
 *   normalizeGrading 完全一致，避免两条链路给出不同结论。
 *   这是「学习掌握」口径（80%），不是考试及格线（60%）；及格线若要做，
 *   另设 isPassing，不复用这里的 isCorrect，也不把 60% 混进 BKT。
 * - 客观题：由客观判分决定，但在本路由里没有字符匹配依据，只能采信模型给的分数；
 *   有分数时按得分率三档（全对 / 一半 / 全错）还原，无分数时才退回模型自报。
 * 模型自报的 isCorrect 与重算结果不一致时，一律以重算结果为准。
 */
function resolveResultCorrectness(type, score, maxScore) {
  if (!Number.isFinite(maxScore) || maxScore <= 0) return false
  if (type === 'essay') return score / maxScore >= PARTIAL_THRESHOLD
  return score > 0
}
const EXAM_DIFFICULTIES = new Set(['easy', 'medium', 'hard'])
const EXAM_SOURCE_TYPES = new Set(['original', 'variant', 'new', 'comprehensive'])

function validateGeneratedExamQuestions(questions, expectedCount) {
  const invalid = (message) => ({ ok: false, message })
  if (!Array.isArray(questions) || questions.length !== expectedCount) {
    return invalid(`题目数量不匹配：请求 ${expectedCount} 题，实际 ${Array.isArray(questions) ? questions.length : 0} 题`)
  }
  const normalized = []
  const seen = new Set()
  for (let index = 0; index < questions.length; index++) {
    const question = questions[index]
    if (!question || typeof question !== 'object' || Array.isArray(question)) return invalid(`第 ${index + 1} 题结构无效`)
    if (!Number.isInteger(question.index) || question.index !== index + 1 || seen.has(question.index)) {
      return invalid(`第 ${index + 1} 题题号缺失、重复或顺序错误`)
    }
    seen.add(question.index)
    if (!EXAM_QUESTION_TYPES.has(question.questionType)) return invalid(`第 ${index + 1} 题题型无效`)
    if (typeof question.questionText !== 'string' || !question.questionText.trim()) return invalid(`第 ${index + 1} 题题干为空`)
    if (typeof question.correctAnswer !== 'string' || !question.correctAnswer.trim()) return invalid(`第 ${index + 1} 题答案为空`)
    if (typeof question.explanation !== 'string') return invalid(`第 ${index + 1} 题解析格式无效`)
    if (!Array.isArray(question.tags) || question.tags.some(tag => typeof tag !== 'string')) return invalid(`第 ${index + 1} 题标签格式无效`)
    if (!EXAM_DIFFICULTIES.has(question.difficulty)) return invalid(`第 ${index + 1} 题难度无效`)
    if (!EXAM_SOURCE_TYPES.has(question.sourceType)) return invalid(`第 ${index + 1} 题来源类型无效`)
    if (typeof question.points !== 'number' || !Number.isFinite(question.points) || question.points <= 0 || question.points > 100) {
      return invalid(`第 ${index + 1} 题分值无效`)
    }
    if (question.questionType === 'choice' && (!Array.isArray(question.options) || question.options.length < 2 ||
      question.options.some(option => typeof option !== 'string' || !option.trim()))) {
      return invalid(`第 ${index + 1} 道选择题选项不完整`)
    }
    if (question.questionType !== 'choice' && question.options !== undefined &&
      (!Array.isArray(question.options) || question.options.some(option => typeof option !== 'string'))) {
      return invalid(`第 ${index + 1} 题选项格式无效`)
    }
    normalized.push({
      ...question,
      options: Array.isArray(question.options) ? question.options : [],
      tags: question.tags.slice(0, 5),
      sourceWrongAnswerId: typeof question.sourceWrongAnswerId === 'string' ? question.sourceWrongAnswerId : null,
    })
  }
  return { ok: true, questions: normalized }
}

function validateGradedExamResults(results, questions) {
  const invalid = (message) => ({ ok: false, message })
  if (!Array.isArray(results) || results.length !== questions.length) {
    return invalid(`评分数量不匹配：应为 ${questions.length} 项`)
  }
  const questionByIndex = new Map()
  for (let index = 0; index < questions.length; index++) {
    const questionIndex = questions[index]?.index ?? index + 1
    if (!Number.isInteger(questionIndex) || questionByIndex.has(questionIndex)) return invalid('试卷题号无效或重复')
    questionByIndex.set(questionIndex, questions[index])
  }
  const seen = new Set()
  const normalized = []
  for (const result of results) {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return invalid('评分项结构无效')
    const question = questionByIndex.get(result.questionIndex)
    if (!question) return invalid('评分结果包含未知题号')
    if (seen.has(result.questionIndex)) return invalid('评分结果包含重复题号')
    seen.add(result.questionIndex)
    const maxScore = Number.isFinite(question.points) && question.points > 0
      ? question.points
      : Number.isFinite(question.maxScore) && question.maxScore > 0 ? question.maxScore : 10
    if (typeof result.score !== 'number' || !Number.isFinite(result.score) || result.score < 0 || result.score > maxScore) {
      return invalid(`第 ${result.questionIndex} 题分数超出 0~${maxScore} 范围`)
    }
    if (typeof result.isCorrect !== 'boolean') return invalid(`第 ${result.questionIndex} 题正确性标记无效`)
    if (result.aiFeedback !== undefined && typeof result.aiFeedback !== 'string') return invalid(`第 ${result.questionIndex} 题反馈格式无效`)
    // 正确性以项目既定规则重算，不盲信模型自报（ST-P0-03）：
    // 解答题与 grading.js 一致按得分率阈值判定；模型偶尔给出
    // 「12/20 分却标记 isCorrect=false」这类自相矛盾的输出。
    const isCorrect = resolveResultCorrectness(reviewType(question), result.score, maxScore)
    normalized.push({ questionIndex: result.questionIndex, isCorrect, score: result.score, aiFeedback: result.aiFeedback || '' })
  }
  if (seen.size !== questions.length) return invalid('评分结果缺少题目')
  return { ok: true, gradedResults: normalized }
}


router.post('/ai/generate-exam', async (req, res) => {
  // 参数校验：题型白名单 + 字段类型（ST-AUD-006）
  if (!req.body?.paperType || !['basic', 'reinforce', 'sprint'].includes(req.body.paperType)) {
    return res.status(400).json({ error: '试卷类型无效，可选: basic / reinforce / sprint' })
  }
  const check = readFields(req.body, {
    subject: { type: 'string', label: '科目', required: true, missingMessage: '请选择科目' },
    questionCount: { type: 'number', label: '题目数量', min: 0, max: 1000 },
    wrongAnswers: { type: 'array', label: '错题列表', default: [] },
    knowledgePoints: { type: 'array', label: '知识点列表', default: [] },
    examName: { type: 'string', label: '试卷名称' },
  })
  if (!check.ok) return sendFieldError(res, check)
  const { subject, questionCount, wrongAnswers, knowledgePoints, examName } = check.values
  const paperType = req.body.paperType
  const signal = requestSignal(req, res)

  const count = Math.min(Math.max(questionCount || 10, 5), 30)

  try {
    const { systemPrompt, userPrompt } = getGenerateExamPrompt(
      paperType,
      subject.trim(),
      wrongAnswers || [],
      knowledgePoints || [],
      examName || ''
    )

    console.log(`[/ai/generate-exam] 开始生成：题数=${count}`)

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `${userPrompt}\n\n请生成 ${count} 道题目。` },
    ]

    const content = await callDeepSeekWithDedupe(messages, { ...normalizeRequestOptions("generate-exam"), signal })

    // 解析 JSON 响应
    let parsed
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/)
      if (!jsonMatch) throw new Error('AI 返回格式错误：未找到 JSON')
      parsed = JSON.parse(jsonMatch[0])
    } catch (parseErr) {
      console.error('[/ai/generate-exam] JSON 解析失败:', safeErrorSummary(parseErr))
      invalidateCachedResponse(messages)
      return res.status(502).json({
        error: 'AI 返回格式异常，请重试',
        code: 'AI_OUTPUT_INVALID',
      })
    }

    if (!parsed || !Array.isArray(parsed.questions)) {
      invalidateCachedResponse(messages)
      return res.status(502).json({
        error: 'AI 返回数据格式无效：缺少 questions 数组',
        code: 'AI_OUTPUT_INVALID',
      })
    }

    const validation = validateGeneratedExamQuestions(parsed.questions, count)
    if (!validation.ok) {
      console.warn('[/ai/generate-exam] AI 输出结构校验失败:', validation.message)
      invalidateCachedResponse(messages)
      return res.status(502).json({ error: 'AI 返回的试卷结构不完整，请重试' })
    }
    const questions = validation.questions

    // 统计 sourceConfig
    const sourceConfig = {
      original: questions.filter(q => q.sourceType === 'original').length,
      variant: questions.filter(q => q.sourceType === 'variant').length,
      new: questions.filter(q => q.sourceType === 'new').length,
      comprehensive: questions.filter(q => q.sourceType === 'comprehensive').length,
      total: questions.length,
    }

    console.log(`[/ai/generate-exam] 生成完成：${questions.length} 题`, sourceConfig)

    res.json({
      success: true,
      data: { questions, sourceConfig },
    })
  } catch (err) {
    console.error('[/ai/generate-exam]', safeErrorSummary(err))
    if (sendBusyIfNeeded(res, err)) return
    if (err.message?.includes('timeout') || err.message?.includes('超时')) {
      return res.status(504).json({ error: 'AI 生成超时，请减少题目数量后重试' })
    }
    res.status(500).json({ error: clientSafeMessage(err, '生成试卷失败，请稍后重试') })
  }
})

// ==================== 试卷批改（解答题 AI 评分）====================
router.post('/ai/grade-exam', async (req, res) => {
  const { questions, answers } = req.body
  const signal = requestSignal(req, res)

  // 参数校验
  if (!questions || !Array.isArray(questions) || questions.length === 0) {
    return res.status(400).json({ error: '题目列表不能为空' })
  }
  if (!answers || typeof answers !== 'object') {
    return res.status(400).json({ error: '答案数据不能为空' })
  }

  try {
    const { systemPrompt, userPrompt } = getGradeExamPrompt(questions, answers)

    console.log(`[/ai/grade-exam] 开始批改：${questions.length} 道解答题`)

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ]

    const content = await callDeepSeekWithDedupe(messages, { ...normalizeRequestOptions("grade-exam"), signal })

    // 解析 JSON 响应
    let parsed
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/)
      if (!jsonMatch) throw new Error('AI 返回格式错误：未找到 JSON')
      parsed = JSON.parse(jsonMatch[0])
    } catch (parseErr) {
      console.error('[/ai/grade-exam] JSON 解析失败:', safeErrorSummary(parseErr))
      invalidateCachedResponse(messages)
      return res.status(502).json({
        error: 'AI 返回格式异常，请重试',
        code: 'AI_OUTPUT_INVALID',
      })
    }

    if (!parsed || !Array.isArray(parsed.gradedResults)) {
      invalidateCachedResponse(messages)
      return res.status(502).json({
        error: 'AI 返回数据格式无效：缺少 gradedResults 数组',
        code: 'AI_OUTPUT_INVALID',
      })
    }

    const validation = validateGradedExamResults(parsed.gradedResults, questions)
    if (!validation.ok) {
      console.warn('[/ai/grade-exam] AI 输出结构校验失败:', validation.message)
      invalidateCachedResponse(messages)
      return res.status(502).json({ error: 'AI 返回的评分结构无效，请重试' })
    }
    const gradedResults = validation.gradedResults

    const totalScore = gradedResults.reduce((sum, gr) => sum + (gr.score || 0), 0)

    console.log(`[/ai/grade-exam] 批改完成：总分 ${totalScore}`)

    res.json({
      success: true,
      data: { gradedResults, totalScore },
    })
  } catch (err) {
    console.error('[/ai/grade-exam]', safeErrorSummary(err))
    if (sendBusyIfNeeded(res, err)) return
    if (err.message?.includes('timeout') || err.message?.includes('超时')) {
      return res.status(504).json({ error: 'AI 批改超时，请稍后重试' })
    }
    res.status(500).json({ error: clientSafeMessage(err, '批改试卷失败，请稍后重试') })
  }
})

module.exports = router
module.exports.validateGeneratedExamQuestions = validateGeneratedExamQuestions
module.exports.validateGradedExamResults = validateGradedExamResults
