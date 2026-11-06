/**
 * reviewGrading — 复习评分纯函数模块
 *
 * 统一错题/试卷题目的作答判定逻辑。
 * 复用项目现有 questionType 定义：choice | fill | essay
 */

// ─── Types ──────────────────────────────────────────────────────

/** 客观题类型集合 — 由系统自动判定 isCorrect */
const OBJECTIVE_TYPES = new Set(['choice', 'fill'])
/** 主观题类型 */
const SUBJECTIVE_TYPES = new Set(['essay'])

// ─── Question Type Guards ───────────────────────────────────────

export function isObjectiveQuestion(questionType) {
  return OBJECTIVE_TYPES.has(questionType)
}

export function isSubjectiveQuestion(questionType) {
  return SUBJECTIVE_TYPES.has(questionType)
}

// ─── Answer Normalization ───────────────────────────────────────

export function normalizeAnswer(answer) {
  if (typeof answer !== 'string' || !answer.trim()) return ''
  return answer
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[！-～]/g, (ch) =>
      String.fromCharCode(ch.charCodeAt(0) - 0xfee0)
    )
    .replace(/\u3000/g, ' ')
    .toLowerCase()
}

// ─── Choice-Answer Normalization ─────────────────────────────────

/**
 * 将选择题答案统一规范化为小写选项标识集合。
 *
 * 规则（优先级递减）：
 * 1. 如果输入是单字母 A-D（可带 .、 后缀），映射为 a-d
 * 2. 如果输入是选项文本，通过 options 数组匹配前缀字母
 * 3. 如果上述都失败，使用 normalizeAnswer 后的完整文本
 *
 * 返回的 set 中每个条目只有一种规范形式（字母或文本，不会同时存在）。
 *
 * @param {string} rawAnswer - 学生输入的原始答案
 * @param {string[]} [options] - 选项列表 ["A. xxx", "B. yyy", ...]
 * @returns {Set<string>} 规范化后的答案集合
 */
export function normalizeChoiceAnswer(rawAnswer, options = []) {
  const result = new Set()
  if (!rawAnswer || !rawAnswer.trim()) return result

  // 分割多选（逗号/空格/分号分隔）
  const parts = rawAnswer
    .split(/[,，、;\s]+/)
    .map(s => s.trim().replace(/^[.)、\s]*|[.)、\s]*$/g, ''))
    .filter(Boolean)

  for (const part of parts) {
    const lower = part.toLowerCase()
    const firstChar = lower.replace(/^[.)、\s]+/, '').charAt(0)

    // 规则1：单字母选项标识
    if (/^[a-d]$/.test(firstChar) && lower.length <= 3) {
      result.add(firstChar)
      continue
    }

    // 规则2：匹配 options 数组（"A. 苹果" → 找到A → "a"）
    if (options.length > 0) {
      let matched = false
      for (let i = 0; i < options.length; i++) {
        const optLabel = String.fromCharCode(97 + i) // a, b, c, d
        const optText = normalizeAnswer(options[i])
        // 选项文本可能是 "A. 苹果" 或 "苹果"
        const cleanOpt = optText.replace(/^[a-d][.)、\s]*/, '').trim()
        const normPart = normalizeAnswer(part)
        if (normPart === cleanOpt || normPart === optText.replace(/^[a-d][.)\s]*/, '').trim()) {
          result.add(optLabel)
          matched = true
          break
        }
      }
      if (matched) continue
    }

    // 规则3：完整规范化文本比较
    result.add(normalizeAnswer(part))
  }

  return result
}

/**
 * 从正确答案字符串和选项列表提取期望答案集合。
 * @param {string} correctAnswer
 * @param {string[]} [options]
 * @returns {Set<string>}
 */
export function getExpectedAnswerSet(correctAnswer, options = []) {
  return normalizeChoiceAnswer(correctAnswer, options)
}

// ─── Grading ────────────────────────────────────────────────────

/**
 * 客观题自动判分。
 *
 * 选择题：解析答案集合后集合完全相等比较（顺序无关）。
 * 填空题：normalize 后文本比较。
 *
 * @param {Object} question - { questionType, correctAnswer, options? }
 * @param {string} studentAnswer
 * @returns {boolean}
 */
export function gradeObjectiveAnswer(question, studentAnswer) {
  if (!question || !studentAnswer) return false
  if (!isObjectiveQuestion(question.questionType)) return false

  const normAnswer = normalizeAnswer(studentAnswer)
  if (!normAnswer) return false

  const correct = question.correctAnswer
  if (!correct) return false

  if (question.questionType === 'choice') {
    // 解析完整的正确答案集合和学生答案集合
    const correctSet = normalizeChoiceAnswer(correct, question.options)
    const studentSet = normalizeChoiceAnswer(studentAnswer, question.options)

    if (correctSet.size === 0 || studentSet.size === 0) return false
    if (correctSet.size !== studentSet.size) return false

    // 集合完全相等（顺序无关）
    for (const item of correctSet) {
      if (!studentSet.has(item)) return false
    }
    return true
  }

  if (question.questionType === 'fill') {
    const normCorrect = normalizeAnswer(correct)
    return normAnswer === normCorrect
  }

  return false
}

/**
 * 生成复习日志条目。
 * @param {Object} [entry]
 * @param {string} [entry.wrongAnswerId] - 对应错题 id
 * @param {string} [entry.questionType] - choice | fill | essay
 * @param {string} [entry.answerText] - 学生作答原文
 * @param {string} [entry.correctAnswer] - 参考答案
 * @param {boolean} [entry.isCorrect] - 判定结果
 * @param {boolean} [entry.selfAssessed] - 是否自评
 * @param {string} [entry.rating] - again / hard / good / easy
 * @param {string} [entry.sessionId] - 复习会话 id
 * @param {number} [entry.durationMs] - 作答耗时
 */
export function createReviewLogEntry({
  wrongAnswerId,
  questionType,
  answerText,
  correctAnswer,
  isCorrect = false,
  selfAssessed = false,
  rating = 'again',
  sessionId = '',
  durationMs = 0,
} = {}) {
  return {
    id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    wrongAnswerId,
    questionType,
    answerText: normalizeAnswer(answerText) || answerText,
    normalizedAnswer: normalizeAnswer(answerText),
    correctAnswer: correctAnswer || '',
    isCorrect,
    selfAssessed,
    rating,
    scheduledFor: null,
    attemptedAt: new Date().toISOString(),
    durationMs,
    sessionId,
  }
}
