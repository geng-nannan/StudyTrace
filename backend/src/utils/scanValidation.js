/**
 * 扫描输出逐题校验（错题扫描契约 v2 §2.5 / SC-09）
 *
 * 模型输出是**不可信输入**：题号可能是数字、题型可能是自造词、页码可能是 -1、
 * confidence 可能是 3、options 可能是字符串。旧实现只有零散兜底，坏字段会一路流到
 * 前端与入库层。这个模块把「一次批量的 questions 数组」收敛成确定的形状：
 *   - 结构不成立（不是数组 / 全是空条目）→ 明确失败码，路由回 502 AI_OUTPUT_INVALID；
 *   - 单题字段越界 → 就地纠正为安全值，并记账 warnings；
 *   - 超量 → 截断并记账。
 *
 * 契约要点：
 *   - 越界不静默修正，必须能被观测（satisfies「异常不得抛出导致 500，逐项收敛」）。
 *   - `confidence` 越界一律 null（**不猜**）；`maxScore` 非正/非有限一律 null（**不猜**）。
 *   - 校验只做「类型与范围」，不做「业务语义」判断（例如不给解答题补分）。
 */

const VALID_QUESTION_TYPES = ['choice', 'fill', 'essay']
/** 契约 v2 §1：参考答案来源枚举。必须与 ai.js 的 ANSWER_SOURCES 保持一致。 */
const VALID_ANSWER_SOURCES = ['ai_derived', 'paper_printed', 'user_provided']
const DEFAULT_MAX_COUNT = 60
const MAX_OPTIONS = 10
const MAX_OPTION_CHARS = 2000
const MAX_TAGS = 5
const MAX_TAG_CHARS = 32
const MAX_TEXT_CHARS = 8000
const MAX_ANSWER_CHARS = 4000

function isPlainString(value) {
  return typeof value === 'string'
}

function coerceText(value, maxChars = MAX_TEXT_CHARS) {
  if (isPlainString(value)) return value.trim().slice(0, maxChars)
  if (typeof value === 'number' && Number.isFinite(value)) return String(value).slice(0, maxChars)
  return ''
}

/** 题号类字段：只接受字符串或有限数字，其它一律 null（题号宁可为空，不可猜） */
function coerceQuestionNumber(value) {
  if (isPlainString(value)) {
    const trimmed = value.trim()
    return trimmed ? trimmed.slice(0, 64) : null
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function coerceConfidence(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  if (value < 0 || value > 1) return null
  return value
}

function coercePageNumber(value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) return null
  return value
}

function coerceMaxScore(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  // 常见模型写法的字符串形态（"4" / "4分"）也收敛成数字
  if (isPlainString(value)) {
    const parsed = Number(value.replace(/[^\d.]/g, ''))
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return null
}

/**
 * 参考答案来源：只接受契约 §1 的三个枚举值。
 *
 * 这个字段决定前端要不要提示「AI 推导答案，请核对」——把它丢掉会让
 * `paper_printed`（印在卷子上的权威答案）和 `ai_derived`（模型自己算的）
 * 变得无法区分，属于信息损失。因此这里原样透传合法值，
 * 非法值不猜、置为 undefined 并记账（路由层的 normalizeAnswerSource 会兜底成 ai_derived）。
 */
function coerceAnswerSource(value, warnings) {
  if (value == null || value === '') return undefined
  if (VALID_ANSWER_SOURCES.includes(value)) return value
  warnings.push(`answerSource「${String(value).slice(0, 32)}」不在枚举内，已丢弃（按 ai_derived 处理）`)
  return undefined
}

function coerceOptions(value, warnings) {
  if (!Array.isArray(value)) {
    if (value != null) warnings.push('options 不是数组，已置为空数组')
    return []
  }
  const options = value
    .map(item => (isPlainString(item) ? item.trim() : ''))
    .filter(Boolean)
    .slice(0, MAX_OPTIONS)
    .map(item => item.slice(0, MAX_OPTION_CHARS))
  if (value.length > MAX_OPTIONS) warnings.push(`options 超过 ${MAX_OPTIONS} 项，已截断`)
  return options
}

function coerceTags(value, warnings) {
  if (!Array.isArray(value)) {
    if (value != null) warnings.push('tags 不是数组，已置为空数组')
    return []
  }
  const tags = value
    .map(item => (isPlainString(item) ? item.trim().slice(0, MAX_TAG_CHARS) : ''))
    .filter(Boolean)
    .slice(0, MAX_TAGS)
  if (value.length > MAX_TAGS) warnings.push(`tags 超过 ${MAX_TAGS} 项，已截断`)
  return tags
}

/** 单题收敛（导出供测试与路由复用；不改动入参对象） */
function validateScanQuestion(raw, index) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const warnings = []

  const questionText = coerceText(src.questionText)
  // 阅读材料（ST-P0-01）：语文/英语阅读题的原文与题干分开存。
  // 这个字段曾在校验层被整个丢掉——路由里的 typeof q.passageText === 'string'
  // 恒为假，材料原文恒被写成空串，学生复习时只能看到「概括本文景物特点」却看不到原文。
  // 与题干同规：非字符串收敛为 ''、按 MAX_TEXT_CHARS 截断（不为材料单独放宽限额）。
  const passageText = coerceText(src.passageText)
  const correctAnswer = coerceText(src.correctAnswer, MAX_ANSWER_CHARS)

  let questionType = src.questionType
  if (!VALID_QUESTION_TYPES.includes(questionType)) {
    if (questionType != null && questionType !== '') {
      warnings.push(`questionType「${String(questionType).slice(0, 32)}」不在枚举内，已回落为 choice`)
    }
    questionType = 'choice'
  }

  const rawConfidence = src.confidence
  const confidence = coerceConfidence(rawConfidence)
  if (rawConfidence != null && confidence === null) warnings.push('confidence 越界，已置为 null')

  const rawPageNumber = src.pageNumber
  const pageNumber = coercePageNumber(rawPageNumber)
  if (rawPageNumber != null && pageNumber === null) warnings.push('pageNumber 不是正整数，已置为 null')

  const rawMaxScore = src.maxScore
  const maxScore = coerceMaxScore(rawMaxScore)
  if (rawMaxScore != null && maxScore === null) warnings.push('maxScore 非正数或非有限值，已置为 null')

  const rawIndex = src.index
  const normalizedIndex = typeof rawIndex === 'number' && Number.isInteger(rawIndex) && rawIndex >= 0
    ? rawIndex
    : index

  return {
    question: {
      index: normalizedIndex,
      questionNumber: coerceQuestionNumber(src.questionNumber),
      pageNumber,
      questionType,
      questionText,
      passageText,
      options: coerceOptions(src.options, warnings),
      studentAnswer: coerceText(src.studentAnswer, MAX_ANSWER_CHARS),
      correctionText: coerceText(src.correctionText, MAX_ANSWER_CHARS),
      answerPageNumber: coercePageNumber(src.answerPageNumber),
      correctAnswer,
      // 契约 v2 §1 / §7：参考答案来源必须原样带下去，否则「印在卷子上的答案」
      // 与「AI 自己算的答案」在前端就分不出来了
      answerSource: coerceAnswerSource(src.answerSource, warnings),
      maxScore,
      explanation: coerceText(src.explanation, MAX_ANSWER_CHARS),
      tags: coerceTags(src.tags, warnings),
      confidence,
      reviewed: typeof src.reviewed === 'boolean' ? src.reviewed : true,
      note: coerceText(src.note, MAX_ANSWER_CHARS),
      scorePoints: Array.isArray(src.scorePoints) ? src.scorePoints : undefined,
      gradingFailed: typeof src.gradingFailed === 'boolean' ? src.gradingFailed : undefined,
      score: typeof src.score === 'number' && Number.isFinite(src.score) ? src.score : undefined,
      isCorrect: typeof src.isCorrect === 'boolean' ? src.isCorrect : undefined,
      referencePoints: Array.isArray(src.referencePoints) ? src.referencePoints : undefined,
    },
    warnings,
  }
}

/**
 * 校验一次批量的模型输出。
 *
 * @param {*} raw 模型解析出的 questions（不可信）
 * @param {{maxCount?: number}} [options]
 * @returns {{ok:true, questions:Array, warnings:object} | {ok:false, code:string, message:string, warnings:object}}
 */
function validateScanQuestions(raw, options = {}) {
  const maxCount = Number.isInteger(options.maxCount) && options.maxCount > 0
    ? options.maxCount
    : DEFAULT_MAX_COUNT
  const warnings = { truncated: 0, dropped: 0, items: [] }

  if (!Array.isArray(raw)) {
    return {
      ok: false,
      code: 'AI_OUTPUT_INVALID',
      message: '识别结果格式不正确（questions 不是数组）',
      warnings,
    }
  }

  const source = raw.length > maxCount ? raw.slice(0, maxCount) : raw.slice()
  if (raw.length > maxCount) warnings.truncated = raw.length - maxCount

  const questions = []
  source.forEach((item, position) => {
    const { question, warnings: itemWarnings } = validateScanQuestion(item, position)
    const isEmpty = !question.questionText && !question.correctAnswer
    if (isEmpty) {
      warnings.dropped += 1
      return
    }
    if (itemWarnings.length > 0) warnings.items.push({ index: position, fields: itemWarnings })
    questions.push(question)
  })

  if (questions.length === 0 && raw.length > 0) {
    return {
      ok: false,
      code: 'AI_OUTPUT_INVALID',
      message: '识别结果里没有一道可用的题目（题目文本与参考答案都为空）',
      warnings,
    }
  }

  return { ok: true, questions, warnings }
}

module.exports = {
  validateScanQuestions,
  validateScanQuestion,
  VALID_QUESTION_TYPES,
  VALID_ANSWER_SOURCES,
  DEFAULT_MAX_COUNT,
}
