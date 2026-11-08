/**
 * scanValidation — 模型输出的逐题校验与收敛（SC-09 / A01 / A11）
 *
 * 模型输出是**不可信输入**：类型、枚举、页码、数量都可能越界。
 * 这一层的纪律是「就地收敛并记账」而不是抛异常——一次扫描不能因为
 * 一道题的 confidence 是 7 就整批 500。
 *
 * 最要紧的一条：`isCorrect: null` 必须原样保留为「未判定」，
 * **绝不能变成 false**。false 意味着「学生做错了」，会被直接收进错题本。
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  validateScanQuestions,
  validateScanQuestion,
  VALID_QUESTION_TYPES,
  VALID_ANSWER_SOURCES,
  DEFAULT_MAX_COUNT,
} = require('../src/utils/scanValidation.js')

const q = (over = {}) => ({ questionText: '题干', correctAnswer: '参考答案', ...over })

// ── A01：判定三态 ─────────────────────────────────────────────────

test('isCorrect 只有布尔值被接受：null/缺失一律保持「未判定」', () => {
  // 这是整条链路的根：null 若被写成 false，没核对过的题就成了「做错」
  assert.equal(validateScanQuestion(q({ isCorrect: null }), 0).question.isCorrect, undefined)
  assert.equal(validateScanQuestion(q({}), 0).question.isCorrect, undefined)
  assert.equal(validateScanQuestion(q({ isCorrect: 'false' }), 0).question.isCorrect, undefined,
    '字符串 "false" 不是布尔，不能当判定')
  assert.equal(validateScanQuestion(q({ isCorrect: 0 }), 0).question.isCorrect, undefined)
  // 真正的判定要原样保留
  assert.equal(validateScanQuestion(q({ isCorrect: true }), 0).question.isCorrect, true)
  assert.equal(validateScanQuestion(q({ isCorrect: false }), 0).question.isCorrect, false)
})

test('score 非有限数一律置 undefined，不拿 0 冒充「零分」', () => {
  assert.equal(validateScanQuestion(q({ score: null }), 0).question.score, undefined)
  assert.equal(validateScanQuestion(q({ score: NaN }), 0).question.score, undefined)
  assert.equal(validateScanQuestion(q({ score: Infinity }), 0).question.score, undefined)
  assert.equal(validateScanQuestion(q({ score: '3' }), 0).question.score, undefined,
    '字符串分数不受信任')
  assert.equal(validateScanQuestion(q({ score: 0 }), 0).question.score, 0, '0 分是合法的真实分数')
})

// ── 枚举与类型收敛 ────────────────────────────────────────────────

test('questionType 不在枚举内时回落为 choice 并记账', () => {
  const bad = validateScanQuestion(q({ questionType: '判断题' }), 0)
  assert.equal(bad.question.questionType, 'choice')
  assert.ok(bad.warnings.some(w => /questionType/.test(w)))

  const empty = validateScanQuestion(q({ questionType: '' }), 0)
  assert.equal(empty.question.questionType, 'choice')
  assert.equal(empty.warnings.length, 0, '空类型是模型的正常缺省，不必报警')

  for (const type of VALID_QUESTION_TYPES) {
    assert.equal(validateScanQuestion(q({ questionType: type }), 0).question.questionType, type)
  }
})

test('confidence 越界置 null 不猜值', () => {
  assert.equal(validateScanQuestion(q({ confidence: 7 }), 0).question.confidence, null)
  assert.equal(validateScanQuestion(q({ confidence: -1 }), 0).question.confidence, null)
  assert.equal(validateScanQuestion(q({ confidence: 'high' }), 0).question.confidence, null)
  assert.equal(validateScanQuestion(q({ confidence: 0.4 }), 0).question.confidence, 0.4)
  assert.equal(validateScanQuestion(q({ confidence: 0 }), 0).question.confidence, 0)
  assert.equal(validateScanQuestion(q({ confidence: 1 }), 0).question.confidence, 1)
})

test('pageNumber 必须是正整数，否则置 null', () => {
  assert.equal(validateScanQuestion(q({ pageNumber: 0 }), 0).question.pageNumber, null)
  assert.equal(validateScanQuestion(q({ pageNumber: -3 }), 0).question.pageNumber, null)
  assert.equal(validateScanQuestion(q({ pageNumber: 1.5 }), 0).question.pageNumber, null)
  assert.equal(validateScanQuestion(q({ pageNumber: '2' }), 0).question.pageNumber, null)
  assert.equal(validateScanQuestion(q({ pageNumber: 3 }), 0).question.pageNumber, 3)
  // 作答侧页码同样收敛
  assert.equal(validateScanQuestion(q({ answerPageNumber: 0 }), 0).question.answerPageNumber, null)
})

test('maxScore 支持「4分」这类写法，非正数置 null', () => {
  assert.equal(validateScanQuestion(q({ maxScore: '4分' }), 0).question.maxScore, 4)
  assert.equal(validateScanQuestion(q({ maxScore: '满分4分' }), 0).question.maxScore, 4)
  assert.equal(validateScanQuestion(q({ maxScore: 0 }), 0).question.maxScore, null)
  assert.equal(validateScanQuestion(q({ maxScore: -5 }), 0).question.maxScore, null)
  assert.equal(validateScanQuestion(q({ maxScore: null }), 0).question.maxScore, null)
})

test('options/tags 收敛为数组，超量截断', () => {
  const noOptions = validateScanQuestion(q({ options: 'A.B.C' }), 0)
  assert.deepEqual(noOptions.question.options, [])

  const many = validateScanQuestion(q({ options: Array.from({ length: 30 }, (_, i) => `选项${i}`) }), 0)
  assert.equal(many.question.options.length, 10, '选项超量要截断')
})

test('reviewed 只在显式布尔时才采信（最终值仍由前端按 intent 决定）', () => {
  assert.equal(validateScanQuestion(q({ reviewed: false }), 0).question.reviewed, false)
  assert.equal(validateScanQuestion(q({ reviewed: true }), 0).question.reviewed, true)
  assert.equal(validateScanQuestion(q({ reviewed: 'yes' }), 0).question.reviewed, true)
})

test('scorePoints / referencePoints 原样透传（不在校验层解释权重）', () => {
  const points = [{ point: '写出公式', weight: 2 }, { point: '代入正确', weight: 1 }]
  assert.deepEqual(validateScanQuestion(q({ scorePoints: points }), 0).question.scorePoints, points)
  assert.deepEqual(validateScanQuestion(q({ referencePoints: points }), 0).question.referencePoints, points)
  assert.equal(validateScanQuestion(q({ scorePoints: 'nope' }), 0).question.scorePoints, undefined)
})

// ── 批级：截断、丢弃、整体失败 ────────────────────────────────────

test('questions 不是数组 → ok:false + AI_OUTPUT_INVALID', () => {
  for (const bad of [null, undefined, 'nope', {}, 42]) {
    const r = validateScanQuestions(bad)
    assert.equal(r.ok, false, `${JSON.stringify(bad)} 应判失败`)
    assert.equal(r.code, 'AI_OUTPUT_INVALID')
  }
})

test('空题（题干与参考答案都空）被丢弃并记账，其余保留', () => {
  const r = validateScanQuestions([q(), { questionText: '', correctAnswer: '' }, q({ questionText: '第二题' })])
  assert.equal(r.ok, true)
  assert.equal(r.questions.length, 2)
  assert.equal(r.warnings.dropped, 1)
})

test('整批全部不可用 → ok:false（避免把「0 题」当成功返回）', () => {
  const r = validateScanQuestions([{ questionText: '', correctAnswer: '' }])
  assert.equal(r.ok, false)
  assert.equal(r.code, 'AI_OUTPUT_INVALID')
  assert.equal(r.warnings.dropped, 1)
})

test('空数组是合法的「这轮没有题目」，由调用方决定怎么处理', () => {
  const r = validateScanQuestions([])
  assert.equal(r.ok, true)
  assert.deepEqual(r.questions, [])
  assert.equal(r.warnings.dropped, 0)
})

test('超过 maxCount 截断并记账（默认上限 60）', () => {
  assert.equal(DEFAULT_MAX_COUNT, 60)
  const many = Array.from({ length: 70 }, (_, i) => q({ questionText: `第 ${i} 题` }))
  const r = validateScanQuestions(many)
  assert.equal(r.questions.length, 60)
  assert.equal(r.warnings.truncated, 10)

  const custom = validateScanQuestions(many, { maxCount: 5 })
  assert.equal(custom.questions.length, 5)
  assert.equal(custom.warnings.truncated, 65)
})

test('超长文本被截断而不是整批失败', () => {
  const huge = validateScanQuestions([q({ questionText: 'x'.repeat(20000) })])
  assert.equal(huge.ok, true)
  assert.equal(huge.questions.length, 1)
  assert.ok(huge.questions[0].questionText.length <= 8000)
})

test('非对象条目被安全丢弃，不抛异常', () => {
  const r = validateScanQuestions([null, undefined, 'abc', 7, q()])
  assert.equal(r.ok, true)
  assert.equal(r.questions.length, 1)
  assert.equal(r.warnings.dropped, 4)
})

test('isCorrect:null 走完批级校验后仍是「未判定」', () => {
  // 端到端钉死 A01：批级校验不得把 null 洗成 false
  const r = validateScanQuestions([q({ isCorrect: null })])
  assert.equal(r.ok, true)
  assert.equal(r.questions[0].isCorrect, undefined)
  assert.notEqual(r.questions[0].isCorrect, false)
})

// ── 契约 §1/§7：answerSource 必须穿透白名单 ──────────────────────

test('answerSource 的三个枚举值原样保留', () => {
  // 这个字段决定前端提示不提示「AI 推导答案，请核对」。
  // 白名单曾经漏掉它：paper_printed 被静默降级成 ai_derived，
  // 「印在卷子上的权威答案」和「模型自己算的」就再也分不开了。
  for (const value of VALID_ANSWER_SOURCES) {
    assert.equal(validateScanQuestion(q({ answerSource: value }), 0).question.answerSource, value)
  }
})

test('answerSource 非法值置为 undefined 并记账，不原样透传', () => {
  const bad = validateScanQuestion(q({ answerSource: 'printed' }), 0)
  assert.equal(bad.question.answerSource, undefined)
  assert.ok(bad.warnings.some(w => w.includes('answerSource')), '非法枚举必须留痕')

  // 缺失/空串是「模型没给」，属于正常情况，不该刷告警
  assert.equal(validateScanQuestion(q({}), 0).question.answerSource, undefined)
  assert.equal(validateScanQuestion(q({ answerSource: '' }), 0).warnings.length, 0)
})
// ── ST-P0-01：passageText 必须穿透校验层 ─────────────────────────

test('passageText 逐字透传：换行、标点、文言文与英文都不丢', () => {
  // 校验层曾经根本没有这个字段：扫描路由里的
  // typeof q.passageText === 'string' 恒为假，阅读材料恒被写成空串。
  const passage = '予观夫巴陵胜状，在洞庭一湖。\n\n"衔远山，吞长江；浩浩汤汤，横无际涯。"\n\nThe passage above (from Fan Zhongyan) reads: “Xian Yuan Shan, Tun Chang Jiang” — 12 words.'
  const out = validateScanQuestion(q({ passageText: passage }), 0)
  assert.equal(out.question.passageText, passage, '材料原文必须逐字保留（含换行与中英标点）')
})

test('无材料的题目 passageText 恒为空串，绝不复制题干凑数', () => {
  const missing = validateScanQuestion(q({}), 0)
  assert.equal(missing.question.passageText, '')
  const blank = validateScanQuestion(q({ passageText: '   \n  ' }), 0)
  assert.equal(blank.question.passageText, '', '纯空白材料按「没有材料」处理')
  // 关键：材料为空时不能拿 questionText 顶上
  assert.notEqual(missing.question.passageText, missing.question.questionText)
  assert.equal(missing.question.passageText, '')
})

test('passageText 非文本值一律收敛为空串，不抛异常（与题干同一套 coerceText 规则）', () => {
  for (const value of [null, undefined, {}, [], true, false]) {
    const out = validateScanQuestion(q({ passageText: value }), 0)
    assert.equal(out.question.passageText, '', `passageText=${JSON.stringify(value)} 应收敛为空串`)
  }
  // 数字与题干同规：有限数字收敛成字符串（模型偶尔把材料写成数字段落）
  assert.equal(validateScanQuestion(q({ passageText: 2024 }), 0).question.passageText, '2024')
})

test('passageText 沿用 MAX_TEXT_CHARS 限额，超长截断而不是整批失败', () => {
  const long = '甲'.repeat(8000 + 500)
  const batch = validateScanQuestions([q({ passageText: long })])
  assert.equal(batch.ok, true)
  assert.equal(batch.questions[0].passageText.length, 8000, '限额必须与题干一致，不得为材料单独放宽')
})

test('批级校验后材料仍在（空材料题不会因材料为空被丢弃）', () => {
  const batch = validateScanQuestions([
    q({ questionText: '阅读下面材料，回答问题', passageText: '材料原文\n第二段' }),
    q({ questionText: '第二题', passageText: '' }),
  ])
  assert.equal(batch.ok, true)
  assert.equal(batch.questions.length, 2)
  assert.equal(batch.questions[0].passageText, '材料原文\n第二段')
  assert.equal(batch.questions[1].passageText, '')
})
