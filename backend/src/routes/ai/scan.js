/**
 * 错题扫描路由：单批（wrong-answer）与答题卡+原卷配对（wrong-answer-paired）。
 *
 * 这是后端最大的一块业务：多模态识别、题号匹配、参考要点归一、三态判定、日志。
 * 只被这两条路由使用的 helper（normalizeAnswerSource / deriveScanGradingStatus /
 * finiteScoreOr / normalizeReferencePoints / collectInvalidReferenceWeights / logScan）
 * 随路由一起搬入，不放进 shared。
 */
const express = require('express')
const router = express.Router()
const { requestSignal, callDeepSeek, callDeepSeekWithDedupe, extractJSON, invalidateCachedResponse } = require('../../lib/deepseek.js')
const { normalizeRequestOptions } = require('../../utils/aiPolicy.js')
const { LIMITS, validateImages } = require('../../utils/aiLimits.js')
const { clientSafeMessage, safeErrorSummary } = require('../../utils/errorResponse.js')
const { normalizeGrading, DEFAULT_ESSAY_MAX, DEFAULT_SIMPLE_MAX } = require('../../utils/grading.js')
const { parseQuestionNumber, mainQuestionNumber, matchAnswerToQuestion, toMatchCandidates } = require('../../utils/questionMatch.js')
const { validateScanQuestions, VALID_ANSWER_SOURCES } = require('../../utils/scanValidation.js')
const { readFields, sendFieldError, sendBusyIfNeeded } = require('./shared.js')
const { SCAN_SYSTEM_PROMPT } = require('../../prompts/scan.js')

/** 契约 v2 §1：参考答案来源枚举。白名单以 scanValidation 为唯一来源，避免两处漂移。 */
const ANSWER_SOURCES = new Set(VALID_ANSWER_SOURCES)

/** 契约 v2 §2：提示词版本。任何扫描提示词改动都必须同步抬版本号，便于按版本回归。 */
const SCAN_PROMPT_VERSION = 'scan-v2'

// ==================== 错题扫描识别（多模态） ====================

/** allowlist 归一：不在这里的来源一律回落 ai_derived（宁可低估「纸上已有答案」） */
function normalizeAnswerSource(value) {
  return ANSWER_SOURCES.has(value) ? value : 'ai_derived'
}

/**
 * 契约 v2 §2.1 gradingStatus 推导（单批模式）：
 * - 模型明确没给出评分 → failed（前端显示「评分未完成」）
 * - 解答题有得分点、或任何题型拿到了有限分值 → completed
 * - 其余（解答题没点也没分）→ unavailable
 * 注意：`score === null` 与「判 0 分」是两件事，这里只描述「评分有没有拿到」，
 * 不参与 isCorrect 的取值（那由路由里的三态规则决定）。
 */
function deriveScanGradingStatus(questionType, normalized, rawScore) {
  if (normalized.gradingFailed) return 'failed'
  if (questionType === 'essay' && normalized.scorePoints.length > 0) return 'completed'
  if (rawScore !== null) return 'completed'
  return 'unavailable'
}

/**
 * 契约 v2 §2.2：把一个有限数当分值用（模型可能给 "4" 这种字符串）。
 * 只有确定是有限数才回填，读不出就回落默认满分——**不猜**。
 */
function finiteScoreOr(value, fallback) {
  // 非正数不是合法分值/权重（0 分是「判 0」的结果，不是模型给的分值），一律回落默认值
  if (Number.isFinite(value) && value > 0) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.replace(/[^\d.]/g, ''))
    if (Number.isFinite(parsed) && parsed > 0) return parsed
  }
  return fallback
}

/**
 * 契约 v2 §2.2：原卷轮的得分点归一到「参考要点」{point, weight}。
 * 这里**不做** hit/miss 判定（没有学生作答可判），也不计算分数：
 * 只保留要点文本与权重，权重和不为正时按等分回填，供前端展示参考解法。
 */
function normalizeReferencePoints(rawPoints) {
  if (!Array.isArray(rawPoints)) return []
  const points = rawPoints
    .filter(p => p && typeof p === 'object' && typeof p.point === 'string' && p.point.trim())
    .slice(0, 8)
    .map(p => ({
      point: p.point.trim(),
      weight: finiteScoreOr(p.weight, null),
    }))
  if (points.length === 0) return []
  const fallbackWeight = 1 / points.length
  return points.map(p => ({ point: p.point, weight: p.weight === null ? fallbackWeight : p.weight }))
}

/**
 * 参考要点权重必须是正有限数（契约 §2.2：权重是分值占比，0/负数没有意义）。
 * 这里只负责**找出**非法权重，由路由层给出明确错误码——绝不在展示层静默等分，
 * 否则模型输出的 -3 会被悄悄改成等分权重，用户完全看不到上游输出有问题。
 * 缺省权重（undefined/null/空串）不算错：那正是「模型没给权重」→ 等分回填。
 * @returns {Array<{questionNumber:string|null,index:number,pointIndex:number,weight:*}>}
 */
function collectInvalidReferenceWeights(questions) {
  const invalid = []
  if (!Array.isArray(questions)) return invalid
  questions.forEach((q, qi) => {
    const rawPoints = Array.isArray(q && q.scorePoints) ? q.scorePoints : []
    rawPoints.forEach((point, pi) => {
      if (!point || typeof point !== 'object') return
      const weight = point.weight
      if (weight === undefined || weight === null
        || (typeof weight === 'string' && !weight.trim())) return
      const numeric = typeof weight === 'number'
        ? weight
        : Number(String(weight).replace(/[^\d.+-]/g, ''))
      if (!Number.isFinite(numeric) || numeric <= 0) {
        invalid.push({
          questionNumber: typeof q.questionNumber === 'string' ? q.questionNumber : null,
          index: q.index || qi + 1,
          pointIndex: pi + 1,
          weight,
        })
      }
    })
  })
  return invalid
}

/**
 * 契约 v2 §2.7：结构化扫描日志的统一出口。
 * 只记录「阶段 / 耗时 / 题数 / 错误码」这类指标，
 * **绝不**记录 Base64 图片、Authorization 或整段题干文本（隐私与日志体积双重考虑）。
 */
function logScan(batchId, stage, fields = {}) {
  const parts = Object.entries(fields)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${key}=${value}`)
  console.log(`[/ai/wrong-answer-paired] batchId=${batchId} stage=${stage}${parts.length ? ' ' + parts.join(' ') : ''}`)
}

/**
 * 把模型输出的一题构造为对外题目对象（2026-12-05 从 handler 内联箭头函数抽出）。
 *
 * 这里每一条字段规则都对应契约的一条，都是踩过坑定下的——**不要为了「少写几行」
 * 合并或简化任何一条**：
 *   - §2.1 三态一致：isCorrect 为 null 时 score/scoreRate/verdict 也必须是 null。
 *     normalizeGrading 对「模型没给判定」的选择/填空会回落成 score=0、verdict='weak'，
 *     原样输出会让界面变成「对错未知，但得 0 分」——用户读成「做错了」，正是 A01
 *     禁止的自动回填。
 *   - §2.3 题号结构化只加字段，不改动模型给的 questionNumber 原文。
 *   - 红笔订正 correctionText 与原始作答分开存，**不参与判分**。
 *   - gradingFailed=true 表示模型未给评分，前端显示「评分未完成」，不可记 0 分。
 *
 * @param {object} q       模型输出的一题（已过 validateScanQuestions）
 * @param {number} idx     数组下标（0 起），用于生成稳定 questionId 与兜底 index
 * @param {string} batchId 批次号
 */
function buildScanQuestion(q, idx, batchId) {
  const questionType = q.questionType
  // 客观评分归一化（实现见 utils/grading.js，含单元测试）
  const normalized = normalizeGrading(q)
  const rawScore = Number.isFinite(q.score) ? q.score : null
  const gradingStatus = deriveScanGradingStatus(questionType, normalized, rawScore)
  // 契约 §2.1：score 为 null 时 isCorrect 必须是 null，不得用 false 冒充「判错了」
  const isCorrect = normalized.score === null
    ? null
    : (gradingStatus === 'unavailable' && !normalized.gradingFailed ? null : normalized.isCorrect)
  // 题号结构化（契约 §2.3）：结构化结果只加字段，不改动模型给的 questionNumber 原文
  const numbering = parseQuestionNumber(q.questionNumber)

  const unjudged = isCorrect === null
  const score = unjudged ? null : normalized.score
  const scoreRate = unjudged ? null : normalized.scoreRate
  const verdict = unjudged ? null : normalized.verdict

  return {
    // 契约 §2.1：稳定题目 ID（同一批次内可复现，前端据此做增量更新）
    questionId: `${batchId}-q-${idx + 1}`,
    index: q.index || idx + 1,
    questionType,
    questionText: q.questionText || '',
    // 阅读材料（语文/英语阅读题的原文）：与题干分开存，复习时要先能看到材料才做得下去
    passageText: typeof q.passageText === 'string' ? q.passageText.trim() : '',
    options: q.options,
    studentAnswer: q.studentAnswer || '',
    // 红笔订正内容：与原始作答分开存储，不参与判分
    correctionText: typeof q.correctionText === 'string' ? q.correctionText.trim() : '',
    correctAnswer: q.correctAnswer || '',
    // 契约 §2.1：参考答案的来源（印在卷上 / 手写 / AI 推导），前端据此提示核对
    answerSource: normalizeAnswerSource(q.answerSource),
    isCorrect,
    score,
    maxScore: normalized.maxScore,
    scoreRate,
    verdict,
    scorePoints: normalized.scorePoints,
    // true = 模型未给出评分（既无得分点也无分数）→ 前端显示「评分未完成」，不可记 0 分
    gradingFailed: normalized.gradingFailed,
    // 契约 §2.1：评分状态（解析用，不改动 v1 字段语义）
    gradingStatus,
    explanation: q.explanation || '',
    tags: q.tags,
    confidence: typeof q.confidence === 'number' ? q.confidence : 0.5,
    // 契约 §2.1：单批模式本身就是「这一题自己认出来的」置信度
    studentConfidence: typeof q.confidence === 'number' ? q.confidence : null,
    // reviewed 的语义是「是否已进入复习流程」，不再被 AI 的未判定结果占用
    reviewed: q.reviewed ?? true,
    // 契约 §2.3：题号的结构化视图（Normalized 为 null 表示题号没认出来）
    questionNumber: typeof q.questionNumber === 'string' ? q.questionNumber : null,
    questionNumberRaw: numbering.raw,
    questionNumberNormalized: numbering.normalized,
    mainNumber: numbering.main,
    subQuestionPath: numbering.sub,
  }
}

/**
 * 解答题评分缺失时重试一次（2026-12-05 从 handler 抽出）。
 *
 * 实测模型偶发漏输出 scorePoints，重试可挽回绝大多数情况。
 * 返回**更好**的题目数组（评分缺失数确实下降时），否则返回 null——
 * 调用方保留首轮结果，失败或未改善都不影响已识别内容。
 *
 * 两条约束别动：
 *   - 重试输出同样是**不可信**模型输出，必须重新过 validateScanQuestions。
 *     直接 buildQuestions 会把越界/缺失字段原样灌进响应，绕过首轮契约校验。
 *   - 替换题目集合时，收敛计数（truncated/dropped）与 recognitionStatus
 *     必须跟着重算，否则响应里会出现「题目换了但状态还是旧的」。
 */
async function retryFailedGrading({
  messages, signal, scanWarnings, normalized, buildQuestions, failedGrading,
}) {
  if (failedGrading === 0 || signal.aborted) return null

  console.warn(`[/ai/wrong-answer] ${failedGrading} 道解答题未给出评分，重试一次…`)
  try {
    const retryContent = await callDeepSeek(messages, { ...normalizeRequestOptions('wrong-answer'), signal })
    const retryMatch = retryContent.match(/\{[\s\S]*\}/)
    if (!retryMatch) return null

    const retryParsed = JSON.parse(retryMatch[0])
    const retryCheck = (retryParsed && Array.isArray(retryParsed.questions))
      ? validateScanQuestions(retryParsed.questions)
      : { ok: false, code: 'AI_OUTPUT_INVALID', message: '重试结果缺少 questions 数组', warnings: { truncated: 0, dropped: 0 } }
    if (!retryCheck.ok) {
      console.warn(`[/ai/wrong-answer] 重试输出校验未通过 code=${retryCheck.code}，保留首轮已校验结果`)
      return null
    }

    const retryQuestions = buildQuestions({ questions: retryCheck.questions })
    const retryFailed = retryQuestions.filter(q => q.gradingFailed).length
    if (retryFailed >= failedGrading) {
      console.warn('[/ai/wrong-answer] 重试未改善，保留首次结果')
      return null
    }

    scanWarnings.truncated = retryCheck.warnings.truncated
    scanWarnings.dropped = retryCheck.warnings.dropped
    normalized.recognitionStatus = (scanWarnings.truncated > 0 || scanWarnings.dropped > 0)
      ? 'partial'
      : 'completed'
    console.log(`[/ai/wrong-answer] 重试成功：评分缺失由 ${failedGrading} 降至 ${retryFailed}`)
    return retryQuestions
  } catch (retryErr) {
    console.warn('[/ai/wrong-answer] 重试失败，保留首次结果：', safeErrorSummary(retryErr))
    return null
  }
}

router.post('/ai/wrong-answer', async (req, res) => {
  const check = readFields(req.body, {
    images: { type: 'array', label: '试卷图片', required: true, minLength: 1, missingMessage: '请至少上传一张试卷图片' },
    subject: { type: 'string', label: '科目', required: true, missingMessage: '请选择科目' },
  })
  if (!check.ok) return sendFieldError(res, check)
  const { images, subject } = check.values
  const signal = requestSignal(req, res)
  const startedAt = Date.now()
  // ST-SEC-003：图片张数 / MIME 白名单 / 单张与批次解码大小硬上限
  const imageCheck = validateImages(images)
  if (!imageCheck.ok) {
    return res.status(imageCheck.status).json({ error: imageCheck.message, code: imageCheck.code })
  }

  try {
    const systemPrompt = SCAN_SYSTEM_PROMPT

    // 构建多模态 User Message
    const userContent = [
      { type: 'text', text: `请识别以下试卷图片中的所有题目。科目：${subject.trim()}。

逐题输出，每题包含：题型(choice/fill/essay)、题目原文、**阅读材料原文 passageText（有材料时逐字转录，同一材料覆盖的每道题都要带全）**、选项（选择题）、学生答案、正确答案及其来源标记 answerSource、正误判断、解析（≤150字）、2-5个知识点标签、置信度(0-1)。

解答题同样要给出逐点评分（scorePoints + score），不要因为「可能不准」而留空或只写评语。
reviewed 字段交给前端与用户决定，你不必为它操心：只按你在图上看到的事实作答。` },
      ...images.map(base64 => ({
        type: 'image_url',
        image_url: { url: base64 },
      })),
    ]

    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent },
    ]

    console.log(`[/ai/wrong-answer] 开始识别：${images.length} 张图片`)
    const content = await callDeepSeekWithDedupe(messages, {
      ...normalizeRequestOptions("wrong-answer"),
      signal,
    })

    // 解析 JSON 响应
    let parsed
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/)
      if (!jsonMatch) throw new Error('AI 返回格式错误：未找到 JSON')
      parsed = JSON.parse(jsonMatch[0])
    } catch (parseErr) {
      console.error('[/ai/wrong-answer] JSON 解析失败:', safeErrorSummary(parseErr))
      invalidateCachedResponse(messages)
      return res.status(502).json({
        error: 'AI 返回格式异常，请重试',
        code: 'AI_OUTPUT_INVALID',
      })
    }

    // 字段校验
    if (!parsed || !Array.isArray(parsed.questions)) {
      invalidateCachedResponse(messages)
      return res.status(502).json({
        error: 'AI 返回数据格式无效：缺少 questions 数组',
        code: 'AI_OUTPUT_INVALID',
      })
    }

    // 批次号必须在使用之前声明（下面的扫描日志与 normalized 都要用它）
    const batchId = 'batch_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

    // 契约 v2 §2.5：逐题类型/枚举/页码/上限校验（越界就地收敛并记账，不抛异常、不 500）
    const scanCheck = validateScanQuestions(parsed.questions)
    if (!scanCheck.ok) {
      console.warn(`[/ai/wrong-answer] batchId=${batchId} 输出校验未通过 code=${scanCheck.code}`)
      invalidateCachedResponse(messages)
      return res.status(502).json({ error: scanCheck.message, code: scanCheck.code })
    }
    if (scanCheck.warnings.truncated || scanCheck.warnings.dropped) {
      console.warn(`[/ai/wrong-answer] batchId=${batchId} 输出已收敛：截断 ${scanCheck.warnings.truncated} 题、丢弃 ${scanCheck.warnings.dropped} 题`)
    }
    // 截断与丢弃都必须进状态：截断 = 卷子上有题被模型输出上限挤掉了，
    // 只按「丢弃」判 completed 会让「少识别了题」显示成「识别完成」（缺口 P2-4）。
    const scanWarnings = {
      truncated: scanCheck.warnings.truncated,
      dropped: scanCheck.warnings.dropped,
    }
    const normalized = {
      batchId,
      recognitionStatus: (scanWarnings.truncated > 0 || scanWarnings.dropped > 0) ? 'partial' : 'completed',
      questions: scanCheck.questions,
    }

    // 校验并补全每道题（抽成函数，以便评分失败时重试复用）
    const buildQuestions = (parsedObj) => parsedObj.questions.map((q, idx) => buildScanQuestion(q, idx, batchId))

    let questions = buildQuestions(normalized)

    // 解答题评分缺失时重试一次（实测模型偶发漏输出 scorePoints；重试可挽回绝大多数情况）
    questions = await retryFailedGrading({
      messages, signal, scanWarnings, normalized,
      buildQuestions, failedGrading: questions.filter(q => q.gradingFailed).length,
    }) || questions

    const correctCount = questions.filter(q => q.isCorrect).length
    const partialCount = questions.filter(q => q.verdict === 'partial').length
    const gradingFailedCount = questions.filter(q => q.gradingFailed).length
    const wrongCount = questions.filter(q => q.isCorrect === false).length
    const recognitionStatus = questions.length > 0 ? normalized.recognitionStatus : 'failed'

    // 契约 v2 §2.7：结构化日志（耗时/阶段/题数/prompt 版本），不记图片与题干内容
    console.log(`[/ai/wrong-answer] batchId=${batchId} stage=scan_done promptVersion=${SCAN_PROMPT_VERSION} elapsedMs=${Date.now() - startedAt} questions=${questions.length} correct=${correctCount} partial=${partialCount} wrong=${wrongCount}${gradingFailedCount ? ` gradingFailed=${gradingFailedCount}` : ''} recognitionStatus=${recognitionStatus}`)

    res.json({
      success: true,
      data: {
        schemaVersion: 2,
        promptVersion: SCAN_PROMPT_VERSION,
        batchId,
        recognitionStatus,
        // 收敛原因显式回传：前端/日志能区分「完整识别」与「被上限截断」，
        // 而不是只看到一个笼统的 partial
        recognitionWarnings: {
          truncated: scanWarnings.truncated,
          dropped: scanWarnings.dropped,
        },
        totalQuestions: questions.length,
        correctCount,
        wrongCount,
        questions,
      },
    })
  } catch (err) {
    console.error(`[/ai/wrong-answer] stage=scan_failed elapsedMs=${Date.now() - startedAt} code=${err.code || 'INTERNAL'}`, safeErrorSummary(err))
    if (sendBusyIfNeeded(res, err)) return
    // 超时处理（契约 §2.8：超时也必须带稳定 code，前端才能区分「超时」与「服务异常」）
    if (err.message?.includes('timeout') || err.message?.includes('超时')) {
      return res.status(504).json({
        error: 'AI 识别超时，请减少图片数量后重试（建议每次不超过 5 张）',
        code: 'AI_TIMEOUT',
      })
    }
    res.status(500).json({ error: clientSafeMessage(err, '错题识别失败，请稍后重试') })
  }
})

// ==================== 手动录入单题核验（文本，无图片） ====================
// 与拍照识别对齐：判对错 + 生成解析 + 知识点标签 + 核验学生填写的「正确答案」本身
// ==================== 答题卡 + 原卷：分轮识别后按题号对应 ====================
/**
 * 为什么单独开一条路由，而不是让模型同时看两类图片：
 * 把原卷与答题卡混在一批图里，模型会分不清「哪段是印在题目上的文字、哪段是学生写上去的」
 * ——题干里混进学生的错答、或把印刷体答案当成学生作答，是这类识别最典型的错法。
 * 因此这里物理隔离：第一轮只喂原卷（出题目与参考答案），第二轮只喂答题卡（出学生作答），
 * 再由服务端按题号把两边锚定在一起。
 */
const { PAIRED_SHEET_PROMPT, PAIRED_ORIGIN_PROMPT } = require('../../prompts/paired.js')

// 题号规范化与「作答 ↔ 题目」对应已抽到 utils/questionMatch.js（契约 v2 §2.3）：
// 旧实现只支持阿拉伯数字、每个题号只 `.find` 一条作答，遇到「十二」「12(1)/12(2)」
// 「3 与 3(2) 同卷」会漏配或抢配。契约要求的能力（中文数字、小题兜底、冲突给候选）
// 都放进纯函数模块并单独测试，这里只消费它的结果。

/**
 * 第二轮：只喂答题卡，拿学生作答（2026-12-05 从 handler 抽出）。
 *
 * 抽出的原因：`/ai/wrong-answer-paired` 的 handler 原本 423 行、复杂度 69
 * （lint 实测超阈值），其中这一段边界最清晰——输入只有图片/科目/signal，
 * 输出只有作答数组 + 是否失败，不依赖第一轮的任何中间状态。
 *
 * 语义原样保留：
 *   - 作答轮失败**不丢整轮题目**：题目仍可入库，只是全部标成「答题卡缺答」等人补
 *   - 但 signal 已 abort 时必须抛出（客户端已断开，不该继续往下走）
 *   - 契约 §2.5 字段规则：题号非字符串置空、页码非正整数置 null、
 *     confidence 越界置 null（**不猜**，学生侧置信度宁可为空也不能编）
 *   - 输出无法解析时 invalidateCachedResponse，防止坏响应留在缓存里
 */
async function readSheetAnswers({ sheetImages, subject, signal }) {
  const sheetMessages = [
    { role: 'system', content: PAIRED_SHEET_PROMPT },
    {
      role: 'user',
      content: [
        { type: 'text', text: `请识别以下答题卡图片上的全部手写作答及对应题号。科目：${subject.trim()}。注意：只输出学生的作答，不要输出题目原文或参考答案。` },
        ...sheetImages.map(base64 => ({ type: 'image_url', image_url: { url: base64 } })),
      ],
    },
  ]

  console.log(`[/ai/wrong-answer-paired] 第二轮：答题卡 ${sheetImages.length} 张`)
  let answers = []
  let failed = false
  try {
    const sheetContent = await callDeepSeekWithDedupe(sheetMessages, {
      ...normalizeRequestOptions('wrong-answer-paired'),
      signal,
    })
    const sheetParsed = extractJSON(sheetContent)
    if (sheetParsed && Array.isArray(sheetParsed.answers)) {
      answers = sheetParsed.answers.map(a => ({
        questionNumber: a.questionNumber == null ? '' : String(a.questionNumber).trim(),
        studentAnswer: typeof a.studentAnswer === 'string' ? a.studentAnswer : '',
        correctionText: typeof a.correctionText === 'string' ? a.correctionText.trim() : '',
        pageNumber: Number.isInteger(a.pageNumber) && a.pageNumber > 0 ? a.pageNumber : null,
        confidence: typeof a.confidence === 'number' && Number.isFinite(a.confidence)
          && a.confidence >= 0 && a.confidence <= 1
          ? a.confidence
          : null,
        note: typeof a.note === 'string' ? a.note : '',
      }))
    } else {
      failed = true
      invalidateCachedResponse(sheetMessages)
      console.warn('[/ai/wrong-answer-paired] 答题卡轮输出无法解析')
    }
  } catch (sheetErr) {
    if (signal.aborted) throw sheetErr
    failed = true
    console.warn('[/ai/wrong-answer-paired] 答题卡轮失败：', safeErrorSummary(sheetErr))
  }
  return { answers, failed }
}

/**
 * 结构补全重试（契约 §2.2）——2026-12-05 从 handler 抽出。
 *
 * 抽出的原因：`/ai/wrong-answer-paired` 的 handler 原本 423 行、复杂度 69。
 * 这一段自包含：输入只有题目数组 / 原卷 messages / batchId / signal，
 * 副作用是就地补全 questions 的 referencePoints。
 *
 * 语义原样保留（这些是踩过坑才定下的）：
 *   - 重试判据是「解答题缺少参考要点」，不是「评分缺失」——配对模式不评分
 *   - **禁止**写回任何判分字段（isCorrect/score/scoreRate/verdict/
 *     scorePoints/gradingFailed）。旧实现正是在这里 Object.assign 把
 *     「待人工核对」变成了「已判定」，凭空造出对错结论
 *   - 查找键必须用 parseQuestionNumber(...).normalized（会把「十二」读成「12」
 *     并保留小题路径）；若用 normalizeQuestionNumber，「十二」两边永远对不上，
 *     补全重试会静默失效
 *   - 重试补进来的权重同样要合法：非法就跳过这一题，不静默等分
 *   - 失败保留首次结果，不影响已识别内容
 */
async function retryReferencePoints({ questions, originMessages, batchId, signal }) {
  const referencePending = questions.filter(q => q.questionType === 'essay'
    && normalizeReferencePoints(q.referencePoints).length === 0).length
  if (referencePending === 0 || signal.aborted) return

  console.warn(`[/ai/wrong-answer-paired] batchId=${batchId} ${referencePending} 道解答题缺少参考要点，重试一次原卷轮…`)
  try {
    const retryContent = await callDeepSeek(originMessages, {
      ...normalizeRequestOptions('wrong-answer-paired'),
      signal,
    })
    const retryParsed = extractJSON(retryContent)
    if (!retryParsed || !Array.isArray(retryParsed.questions)) return

    const retryByNumber = new Map()
    for (const q of retryParsed.questions) {
      const key = parseQuestionNumber(q && q.questionNumber).normalized
      if (key) retryByNumber.set(key, q)
    }
    let recovered = 0
    for (const question of questions) {
      if (question.questionType !== 'essay' || question.referencePoints.length > 0) continue
      const key = question.questionNumberNormalized
      const retry = key ? retryByNumber.get(key) : null
      if (!retry) continue
      if (collectInvalidReferenceWeights([retry]).length > 0) {
        console.warn(`[/ai/wrong-answer-paired] batchId=${batchId} 重试要点权重非法，跳过题号 ${question.questionNumber || question.index}`)
        continue
      }
      const points = normalizeReferencePoints(retry.scorePoints)
      if (points.length === 0) continue
      // 只补参考要点与参考答案来源，判分字段一律不动
      question.referencePoints = points
      if (!question.correctAnswer && typeof retry.correctAnswer === 'string') {
        question.correctAnswer = retry.correctAnswer
      }
      if (retry.answerSource != null) {
        question.answerSource = normalizeAnswerSource(retry.answerSource)
      }
      recovered += 1
    }
    logScan(batchId, 'reference_retry_done', { promptVersion: SCAN_PROMPT_VERSION, recovered, pending: referencePending - recovered })
    if (recovered > 0) {
      console.log(`[/ai/wrong-answer-paired] 参考要点补全成功：${recovered} / ${referencePending} 道`)
    } else {
      console.warn('[/ai/wrong-answer-paired] 参考要点重试未改善，保留首次结果')
    }
  } catch (retryErr) {
    console.warn('[/ai/wrong-answer-paired] 参考要点重试失败，保留首次结果：', safeErrorSummary(retryErr))
  }
}

/**
 * 配对模式第一轮（原卷轮）的题目构造（2026-12-05 从 handler 抽出）。
 *
 * 与单批模式的 buildScanQuestion 的关键区别：**这一轮还看不到答题卡**，
 * 所以判分相关字段全部是「未判定」而不是「判错」：
 *   - isCorrect / score / scoreRate / verdict 一律 null，**不是 false / 0**。
 *     false 会让前端当成「学生做错了」直接选中入库，凭空造出错题；
 *     契约 §2.1 进一步要求 score 必须是 null（不是 0）——
 *     「还没评分」和「得了 0 分」在错题本里是完全不同的两件事。
 *   - gradingStatus 'not_requested'、gradingFailed false（配对模式不评分，不是评分失败）。
 *   - matchStatus 'missing_answer'：作答要等第二轮配上来。
 *   - 契约 §2.4：原卷轮的置信度只填 originConfidence，绝不落到 studentConfidence。
 */
function buildPairedQuestion(q, idx, batchId) {
  const questionType = q.questionType
  const numbering = parseQuestionNumber(q.questionNumber)
  return {
    // 契约 §2.1：稳定题目 ID（配对模式的题号可能为 null，索引是唯一可靠的锚）
    questionId: `${batchId}-q-${idx + 1}`,
    index: q.index || idx + 1,
    questionNumber: q.questionNumber,
    questionNumberRaw: numbering.raw,
    questionNumberNormalized: numbering.normalized,
    mainNumber: numbering.main,
    subQuestionPath: numbering.sub,
    pageNumber: q.pageNumber,
    questionType,
    questionText: q.questionText,
    passageText: typeof q.passageText === 'string' ? q.passageText.trim() : '',
    options: q.options,
    studentAnswer: '',
    correctionText: '',
    studentConfidence: null,
    studentNote: '',
    answerPageNumber: null,
    correctAnswer: q.correctAnswer,
    answerSource: normalizeAnswerSource(q.answerSource),
    isCorrect: null,
    score: null,
    maxScore: finiteScoreOr(
      q.maxScore,
      questionType === 'essay' ? DEFAULT_ESSAY_MAX : DEFAULT_SIMPLE_MAX
    ),
    scoreRate: null,
    verdict: null,
    scorePoints: [],
    gradingFailed: false,
    gradingStatus: 'not_requested',
    // 参考要点原样保留（含权重），前端复核时按 point/weight 显示，不参与判分
    referencePoints: normalizeReferencePoints(q.scorePoints),
    explanation: q.explanation,
    tags: q.tags,
    confidence: typeof q.confidence === 'number' ? q.confidence : 0.5,
    // 契约 §2.4：原卷轮的置信度只能填 originConfidence，绝不落到 studentConfidence
    originConfidence: typeof q.confidence === 'number' ? q.confidence : null,
    matchStatus: 'missing_answer',
    matchMethod: 'none',
    matchNote: '',
    matchCandidates: [],
    reviewed: true,
    _source: 'original',
  }
}

/**
 * 对应：以题号为锚，把作答贴到题目上（契约 §2.3）——2026-12-05 从 handler 抽出。
 *
 * 就地改写 questions 的匹配字段，返回「已被消费掉的作答对象」集合，
 * 供 collectUnmatchedAnswers 判断哪些作答没归属。
 *
 * 三条语义别动：
 *   - used 按**作答对象**记账，不是按题号字符串——同一题号可能有多条作答，
 *     用题号记账会把多出来的那条静默丢掉。
 *   - §2.3 规则⑤：同一题号出现多条作答时**不自动选定**，只把候选放进
 *     matchCandidates 交给人工在复核界面选。自动填第一条会造成「悄悄配错」，
 *     比老实留空危险得多。
 *   - sheetFailed（答题卡轮失败）时所有题目强制 missing_answer/none，
 *     并给出可操作的 matchNote（请手动补填），而不是沿用匹配结果。
 */
function attachAnswersToQuestions({ questions, sheetAnswers, sheetFailed }) {
  const used = new Set()
  // 原卷里所有精确题号（规范化后）：主号兜底时用来避开「别的题已经点名的作答」
  const exactQuestionNumbers = new Set(
    questions.map(q => q.questionNumberNormalized).filter(Boolean)
  )
  for (const question of questions) {
    const otherExactNumbers = new Set(exactQuestionNumbers)
    otherExactNumbers.delete(question.questionNumberNormalized)
    // 契约 §2.3：中文数字（十二→12）、小题兜底（12 ↔ 12(1)）、
    // 同号多条作答（3 与 3(2) 不互相抢配）都在这个纯函数里判定
    const { answer, matchStatus, matchMethod, matchNote, candidates } =
      matchAnswerToQuestion(question, sheetAnswers, used, otherExactNumbers)
    if (answer && matchStatus !== 'conflict') {
      question.studentAnswer = answer.studentAnswer
      question.correctionText = answer.correctionText
      question.answerPageNumber = answer.pageNumber
      // 契约 §2.4：作答侧的质量提示只能来自答题卡轮
      question.studentConfidence = typeof answer.confidence === 'number' ? answer.confidence : null
      question.studentNote = typeof answer.note === 'string' ? answer.note : ''
      // 作答侧自己对这条记录的说明（看不清题号等）也要留给前端
      if (answer.note && !matchNote) question.matchNote = answer.note
    }
    question.matchStatus = sheetFailed ? 'missing_answer' : matchStatus
    question.matchMethod = sheetFailed ? 'none' : matchMethod
    question.matchCandidates = sheetFailed ? [] : toMatchCandidates(candidates)
    if (sheetFailed) {
      question.matchNote = '答题卡识别失败，请手动补填这道题的作答'
    } else if (!question.matchNote) {
      question.matchNote = matchNote
    }
  }
  return used
}

/**
 * 收集没能归属到任何题目的作答（2026-12-05 从 handler 抽出）。
 *
 * **凡是没被任何题目消费掉的作答都要露面，绝不静默丢弃**——静默丢弃会让
 * 用户以为「答题卡上的这条作答不存在」，实际是模型识别出来了但没配上。
 *
 * 三种未归属原因分开说清，用户才知道该补什么：
 *   冲突（本题已标 conflict） / 同号多答已被别的题占用 / 原卷里没这个题号。
 */
function collectUnmatchedAnswers({ questions, sheetAnswers, used }) {
  const originMainNumbers = new Set(
    questions.map(q => mainQuestionNumber(q.questionNumber)).filter(Boolean)
  )
  // 已被标成「冲突」的题号：这些题的作答没有自动归属，剩余那条要如实说明原因
  const conflictNumbers = new Set(
    questions
      .filter(q => q.matchStatus === 'conflict' && q.questionNumberNormalized)
      .map(q => q.questionNumberNormalized)
  )
  const unmatchedAnswers = []
  for (const answer of sheetAnswers) {
    if (used.has(answer) || !answer.studentAnswer) continue
    unmatchedAnswers.push({
      questionNumber: answer.questionNumber || null,
      studentAnswer: answer.studentAnswer,
      correctionText: answer.correctionText,
      pageNumber: answer.pageNumber,
      reason: describeUnmatchedReason(answer, { originMainNumbers, conflictNumbers }),
    })
  }
  return unmatchedAnswers
}

/** 未归属原因：按「冲突 → 同号被占 → 原卷没有 → 题号看不清」四种情况给出可操作说明。 */
function describeUnmatchedReason(answer, { originMainNumbers, conflictNumbers }) {
  if (!answer.questionNumber) return '这张作答旁看不清题号，无法确定是第几题'
  if (conflictNumbers.has(parseQuestionNumber(answer.questionNumber).normalized)) {
    return '答题卡上同一题号有多条作答，本题已标为冲突，请在复核界面选择正确的一条'
  }
  if (originMainNumbers.has(mainQuestionNumber(answer.questionNumber))) {
    return '答题卡上同一题号的多条作答已被其他题目对应，这条没有归属'
  }
  return '原卷里没有这个题号（原卷可能没拍全）'
}

/**
 * 配对模式的两批图片校验（2026-12-05 从 handler 抽出）。
 * 通过返回 null，否则返回 { status, body } 供调用方直接 res.status().json()。
 *
 * 两道「合计」闸别去掉，它们各自对应一个踩过的坑：
 *   - 张数合计：两批各自合法，但上游一轮只看一批；5+5 张会把单次请求拖到必然超时。
 *   - 解码字节合计（契约 v2 §2.6 / SC-09）：旧实现只按单组校验，
 *     两组各自 11MB（都合法）加起来 22MB 仍被放行，上游必然超时。
 */
function validatePairedImages(originImages, sheetImages) {
  const originCheck = validateImages(originImages)
  if (!originCheck.ok) {
    return { status: originCheck.status, body: { error: `原卷图片：${originCheck.message}`, code: originCheck.code } }
  }
  const sheetCheck = validateImages(sheetImages)
  if (!sheetCheck.ok) {
    return { status: sheetCheck.status, body: { error: `答题卡图片：${sheetCheck.message}`, code: sheetCheck.code } }
  }
  if (originImages.length + sheetImages.length > LIMITS.images.maxCount) {
    return {
      status: 400,
      body: {
        error: `原卷与答题卡合计最多 ${LIMITS.images.maxCount} 张（当前 ${originImages.length + sheetImages.length} 张）`,
        code: 'TOO_MANY_IMAGES',
      },
    }
  }
  const totalDecodedBytes = originCheck.totalDecodedBytes + sheetCheck.totalDecodedBytes
  if (totalDecodedBytes > LIMITS.images.maxDecodedBytesTotal) {
    const limitMb = (LIMITS.images.maxDecodedBytesTotal / (1024 * 1024)).toFixed(0)
    return {
      status: 413,
      body: {
        error: `原卷与答题卡解码后合计 ${(totalDecodedBytes / (1024 * 1024)).toFixed(1)}MB，超过 ${limitMb}MB 上限。请压缩图片或减少张数后重试`,
        code: 'IMAGES_TOO_LARGE_TOTAL',
      },
    }
  }
  return null
}

router.post('/ai/wrong-answer-paired', async (req, res) => {
  const check = readFields(req.body, {
    originImages: { type: 'array', label: '原卷图片', required: true, minLength: 1, missingMessage: '请至少上传一张原卷图片' },
    sheetImages: { type: 'array', label: '答题卡图片', required: true, minLength: 1, missingMessage: '请至少上传一张答题卡图片' },
    subject: { type: 'string', label: '科目', required: true, missingMessage: '请选择科目' },
  })
  if (!check.ok) return sendFieldError(res, check)
  const { originImages, sheetImages, subject } = check.values
  const signal = requestSignal(req, res)
  const startedAt = Date.now()
  let batchIdForLog = 'paired_pending'

  const imageProblem = validatePairedImages(originImages, sheetImages)
  if (imageProblem) {
    return res.status(imageProblem.status).json(imageProblem.body)
  }

  try {
    const batchId = 'paired_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    batchIdForLog = batchId

    // ── 第一轮：只喂原卷，拿题目与参考答案 ──────────────────────────
    const originMessages = [
      { role: 'system', content: PAIRED_ORIGIN_PROMPT },
      {
        role: 'user',
        content: [
          { type: 'text', text: `请识别以下原卷图片中的全部题目（含题号）。科目：${subject.trim()}。注意：只需要题目本身与参考答案，不要输出任何学生作答。` },
          ...originImages.map(base64 => ({ type: 'image_url', image_url: { url: base64 } })),
        ],
      },
    ]

    console.log(`[/ai/wrong-answer-paired] 第一轮：原卷 ${originImages.length} 张`)
    const originContent = await callDeepSeekWithDedupe(originMessages, {
      ...normalizeRequestOptions('wrong-answer-paired'),
      signal,
    })

    const originParsed = extractJSON(originContent)
    if (!originParsed || !Array.isArray(originParsed.questions)) {
      console.error('[/ai/wrong-answer-paired] 原卷轮输出无法解析')
      invalidateCachedResponse(originMessages)
      return res.status(502).json({
        error: 'AI 返回格式异常，请重试',
        code: 'AI_OUTPUT_INVALID',
      })
    }
    if (originParsed.questions.length === 0) {
      invalidateCachedResponse(originMessages)
      return res.status(502).json({
        error: '原卷上没有识别到题目。请确认「原卷」放的是印有题目的试卷照片，题目拍全、题号拍清楚后重试',
        code: 'ORIGIN_NO_QUESTIONS',
      })
    }

    // 契约 v2 §2.2：原卷轮的得分点是「参考答案的要点」，不是学生的得失分证据。
    // 旧实现把它整包丢进 normalizeGrading，grading.js 的 normalizeScorePoints 会把
    // 没有 hit 字段的参考要点一律判成 'miss'，于是整题变成 scoreRate:0 / verdict:'weak'
    // ——等于把「参考答案」当成「学生全没答到」。这里改成只保留 {point, weight} 参考要点。
    const scanCheck = validateScanQuestions(originParsed.questions)
    if (!scanCheck.ok) {
      console.error(`[/ai/wrong-answer-paired] batchId=${batchId} 原卷轮输出校验未通过 code=${scanCheck.code}`)
      invalidateCachedResponse(originMessages)
      return res.status(502).json({ error: scanCheck.message, code: scanCheck.code })
    }
    if (scanCheck.warnings.truncated || scanCheck.warnings.dropped) {
      console.warn(`[/ai/wrong-answer-paired] batchId=${batchId} 原卷轮输出已收敛：截断 ${scanCheck.warnings.truncated} 题、丢弃 ${scanCheck.warnings.dropped} 题`)
    }
    if (scanCheck.questions.length === 0) {
      invalidateCachedResponse(originMessages)
      return res.status(502).json({
        error: '原卷上没有识别到题目。请确认「原卷」放的是印有题目的试卷照片，题目拍全、题号拍清楚后重试',
        code: 'ORIGIN_NO_QUESTIONS',
      })
    }
    const originDropped = scanCheck.warnings.dropped
    // 截断同样是「卷子上的题没全识别」，必须进 recognitionStatus（与单卷模式同一规则）
    const originTruncated = scanCheck.warnings.truncated

    // 参考要点权重必须是正数：0/负数的「占比」无法解释，静默等分回填等于替模型改答案，
    // 这里直接以稳定错误码拒绝，让调用方/用户看到上游输出有问题（缺口反馈 5）。
    const invalidReferenceWeights = collectInvalidReferenceWeights(scanCheck.questions)
    if (invalidReferenceWeights.length > 0) {
      const detail = invalidReferenceWeights
        .map(e => `第${e.questionNumber || e.index}题第${e.pointIndex}个要点权重=${JSON.stringify(e.weight)}`)
        .join('；')
      console.warn(`[/ai/wrong-answer-paired] batchId=${batchId} 参考要点权重非法：${detail}`)
      invalidateCachedResponse(originMessages)
      return res.status(502).json({
        error: `原卷参考要点权重必须是正数，AI 输出了非正数（${detail}），请重试`,
        code: 'REFERENCE_WEIGHT_INVALID',
      })
    }

    const questions = scanCheck.questions.map((q, idx) => buildPairedQuestion(q, idx, batchId))

    // ── 第二轮：只喂答题卡，拿学生作答 ──────────────────────────────
    const { answers: sheetAnswers, failed: sheetFailed } = await readSheetAnswers({ sheetImages, subject, signal })

    // ── 对应：以题号为锚，把作答贴到题目上（契约 §2.3）──────────────
    const used = attachAnswersToQuestions({ questions, sheetAnswers, sheetFailed })
    const unmatchedAnswers = collectUnmatchedAnswers({ questions, sheetAnswers, used })

    // ── 结构补全重试（契约 §2.2）──────────────────────────────────
    await retryReferencePoints({ questions, originMessages, batchId, signal })

    // 判分说明：配对模式只保证「题目 ↔ 作答」的对应关系，判分留给人工核对。
    // 因此所有题目的 isCorrect/score/scoreRate/verdict 恒为 null、scorePoints 恒为空，
    // 且**重试之后依然如此**——绝不把还没评分的题记成 0 分或「已做对」。

    const matchedCount = questions.filter(q => q.matchStatus === 'matched').length
    const missingAnswerCount = questions.filter(q => q.matchStatus === 'missing_answer').length
    const unmatchedNumberCount = questions.filter(q => q.matchStatus === 'unmatched_number').length
    const candidateCount = questions.filter(q => q.matchStatus === 'candidate').length
    const conflictCount = questions.filter(q => q.matchStatus === 'conflict').length
    // v1 字段：配对模式下恒为 0（本模式不评分）；保留字段名以免旧前端读不到
    const gradingFailedCount = questions.filter(q => q.gradingFailed).length
    const recognitionStatus = questions.length === 0 || originDropped === originParsed.questions.length
      ? 'failed'
      : (originDropped > 0 || originTruncated > 0 || sheetFailed ? 'partial' : 'completed')

    // 契约 §2.7：结构化日志（耗时/阶段/题数/prompt 版本），不记图片与题干内容
    logScan(batchId, 'scan_done', {
      promptVersion: SCAN_PROMPT_VERSION,
      elapsedMs: Date.now() - startedAt,
      originImages: originImages.length,
      sheetImages: sheetImages.length,
      questions: questions.length,
      matched: matchedCount,
      candidate: candidateCount,
      conflict: conflictCount,
      missingAnswer: missingAnswerCount,
      unmatchedNumber: unmatchedNumberCount,
      unmatchedAnswer: unmatchedAnswers.length,
      sheetFailed,
      recognitionStatus,
    })

    res.json({
      success: true,
      data: {
        schemaVersion: 2,
        promptVersion: SCAN_PROMPT_VERSION,
        batchId,
        mode: 'answer_sheet',
        recognitionStatus,
        // 与上面的 recognitionStatus 同源：截断/丢弃计数就是决定 partial 的那两个变量，
        // 前端不靠猜也能说清「少识别了几题、为什么少」（与单卷接口字段对齐）。
        recognitionWarnings: {
          truncated: originTruncated,
          dropped: originDropped,
        },
        totalQuestions: questions.length,
        matchedCount,
        candidateCount,
        conflictCount,
        missingAnswerCount,
        unmatchedNumberCount,
        unmatchedAnswerCount: unmatchedAnswers.length,
        gradingFailedCount,
        sheetFailed,
        originImageCount: originImages.length,
        sheetImageCount: sheetImages.length,
        questions,
        unmatchedAnswers,
      },
    })
  } catch (err) {
    logScan(batchIdForLog, 'scan_failed', { elapsedMs: Date.now() - startedAt, code: err.code || 'INTERNAL' })
    console.error('[/ai/wrong-answer-paired] 请求失败:', safeErrorSummary(err))
    if (sendBusyIfNeeded(res, err)) return
    if (err.message?.includes('timeout') || err.message?.includes('超时')) {
      return res.status(504).json({
        error: 'AI 识别超时。请减少图片数量后重试（原卷与答题卡合计建议不超过 5 张）',
        code: 'AI_TIMEOUT',
      })
    }
    res.status(500).json({ error: clientSafeMessage(err, '答题卡识别失败，请稍后重试') })
  }
})

module.exports = router
