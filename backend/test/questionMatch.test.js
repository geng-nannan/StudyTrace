/**
 * questionMatch — 「原卷题号 ↔ 答题卡作答」匹配的纯函数不变量（SC-04 / SC-05 / SC-06 / A07 / A08）
 *
 * 这一层是配对扫描的地基：题号认错或配错，后面所有「谁的作答」「谁对谁错」
 * 都是错的，而且错得**看不出来**——所以每条规则都在这里钉死。
 *
 * 三条产品纪律：
 *   1) 主号兜底只能标 candidate（可能对应），绝不能冒充 matched；
 *   2) 同号多条作答属冲突，**拒绝猜配**，只给候选交人工；
 *   3) 中文数字必须与阿拉伯数字等价（「十二」就是「12」），非法写法原样保留不猜。
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  normalizeQuestionNumber,
  mainQuestionNumber,
  subQuestionPath,
  parseQuestionNumber,
  matchAnswerToQuestion,
  toMatchCandidates,
  chineseNumberToArabic,
} = require('../src/utils/questionMatch.js')

/** 造一条作答 */
const ans = (questionNumber, studentAnswer = 'A', extra = {}) => ({
  questionNumber,
  studentAnswer,
  ...extra,
})

/**
 * 跑一次匹配。
 * @returns {{status,matchMethod,answer,candidates,used}}
 */
function match(questionNumber, answers, { used = new Set(), otherExactNumbers = [] } = {}) {
  const result = matchAnswerToQuestion(
    { questionNumber },
    answers,
    used,
    new Set(otherExactNumbers)
  )
  return {
    status: result.matchStatus,
    matchMethod: result.matchMethod,
    matchNote: result.matchNote,
    answer: result.answer,
    candidates: result.candidates,
    used,
  }
}

// ── 中文数字规范化（SC-05）─────────────────────────────────────────

test('中文数字与阿拉伯数字等价：「十二」必须读成 12 而不是 2', () => {
  // 回归点：「十」在头部时隐含 1×10。旧实现把 head 当空串算出 0×10+2=2，
  // 于是「十二」被读成第 2 题——错得静默且离谱。
  assert.equal(chineseNumberToArabic('十二'), '12')
  assert.equal(chineseNumberToArabic('二十'), '20')
  assert.equal(chineseNumberToArabic('二十三'), '23')
  assert.equal(chineseNumberToArabic('一'), '1')
  assert.equal(chineseNumberToArabic('九'), '9')
  // 「十」单独出现读作 10，且必须是字符串（规范题号一律字符串）
  assert.equal(chineseNumberToArabic('十'), '10')
  assert.equal(typeof chineseNumberToArabic('十'), 'string')
})

test('非法中文数字写法返回 null，绝不硬猜', () => {
  // 「十十」「一二」语法不成立；猜它们等于制造一个不存在的题号
  assert.equal(chineseNumberToArabic('十十'), null)
  assert.equal(chineseNumberToArabic('一二'), null)
  assert.equal(chineseNumberToArabic('零十'), null)
  assert.equal(chineseNumberToArabic('abc'), null)
  assert.equal(chineseNumberToArabic(''), null)
  assert.equal(chineseNumberToArabic(null), null)
})

test('parseQuestionNumber 拆出主号/小题路径并保留原文', () => {
  const plain = parseQuestionNumber('十二')
  assert.equal(plain.main, '12')
  assert.equal(plain.normalized, '12')
  assert.equal(plain.sub, null)
  assert.equal(plain.converted, true)

  const sub = parseQuestionNumber('十二(1)')
  assert.equal(sub.main, '12', '小题的主号仍是大题号')
  assert.equal(sub.normalized, '12(1)')
  assert.equal(sub.sub, '1', '小题路径要单独可读')
  assert.equal(sub.converted, true)

  const two = parseQuestionNumber('3(1)(2)')
  assert.equal(two.main, '3')
  assert.equal(two.sub, '1|2')
})

test('认不出题号时保留原文、不伪造数字', () => {
  const weird = parseQuestionNumber('看不清')
  assert.equal(weird.normalized, null, '认不出时 normalized 为 null，匹配层据此判 unmatched_number')
  assert.equal(weird.main, '')
  assert.equal(weird.raw, '看不清', '原文必须留给人工看')
  assert.equal(matchAnswerToQuestion({ questionNumber: '看不清' }, [], new Set(), new Set()).matchStatus,
    'unmatched_number')

  const invalid = parseQuestionNumber('十十')
  assert.equal(invalid.main, '', '非法中文数字不得产出主号')
})

test('normalizeQuestionNumber 做全角/前后缀归一（不含中文数字转换）', () => {
  assert.equal(normalizeQuestionNumber('第12题'), '12')
  assert.equal(normalizeQuestionNumber('１２'), '12', '全角数字要转半角')
  assert.equal(normalizeQuestionNumber(null), '')
  // 中文数字转换是 parseQuestionNumber 的职责。两个规范化器语义不同，
  // 混用会让「十二」与「12」在比较的两侧对不上（补全重试曾因此静默失效）。
  assert.equal(normalizeQuestionNumber('十二'), '十二')
  assert.equal(parseQuestionNumber('十二').normalized, '12')
  assert.equal(parseQuestionNumber('第12题').normalized, '12')
  assert.equal(parseQuestionNumber('１２').normalized, '12')
})

test('mainQuestionNumber / subQuestionPath 各自只回答一件事', () => {
  assert.equal(mainQuestionNumber('12(1)'), '12')
  assert.equal(subQuestionPath('12(1)'), '1')
  assert.equal(subQuestionPath('12'), null)
})

// ── 规则① 精确匹配 ────────────────────────────────────────────────

test('规则①：题号完全相同才算精确匹配（12 ↔ 12）', () => {
  const r = match('12', [ans('12', '甲')])
  assert.equal(r.status, 'matched')
  assert.equal(r.matchMethod, 'exact')
  assert.equal(r.answer.studentAnswer, '甲')
  // 回归点：旧实现这里 .find 返回的是 {a,p} 包装体而不是作答对象，
  // 导致「单题精确匹配」被判成 conflict、candidates 里混进包装体。
  assert.equal(r.answer.questionNumber, '12')
  assert.equal(typeof r.answer.studentAnswer, 'string')
  assert.equal(r.candidates.length, 1)
  assert.equal(r.used.size, 1, '被消费的必须是作答对象本身')
  assert.ok(r.used.has(r.answer))
})

test('规则①：小题号一致时才算精确（12(1) ↔ 12(1)）', () => {
  const r = match('12(1)', [ans('12(1)', '甲'), ans('12(2)', '乙')])
  assert.equal(r.status, 'matched')
  assert.equal(r.matchMethod, 'exact')
  assert.equal(r.answer.studentAnswer, '甲')
  assert.equal(r.candidates.length, 1, '同大题的另一小问不是本题的候选')
})

test('规则①：无小题的题不吃带小题的作答（3 不抢 3(2)）', () => {
  const r = match('3', [ans('3', '丙'), ans('3(2)', '丁')])
  assert.equal(r.status, 'matched')
  assert.equal(r.answer.studentAnswer, '丙')
  assert.equal(r.candidates.length, 1)
})

// ── 规则③ 小题兜底：只能 candidate ────────────────────────────────

test('规则③：小题兜底只标 candidate，绝不冒充 matched', () => {
  // 原卷只有大题号 12，答题卡上是 12(1)/12(2)：能对上，但不能断言是同一题
  const r = match('12', [ans('12(1)', '甲'), ans('12(2)', '乙')])
  assert.equal(r.status, 'candidate', '兜底只能提示「可能对应」')
  assert.equal(r.matchMethod, 'sub_question_fallback')
  assert.equal(r.answer.studentAnswer, '甲')
  assert.match(r.matchNote, /核对|可能|不完全一致/)
})

test('规则③：反向兜底（原卷 3(2)、答题卡只有 3）同样是 candidate', () => {
  const r = match('3(2)', [ans('3', '丙丁')])
  assert.equal(r.status, 'candidate')
  assert.equal(r.matchMethod, 'sub_question_fallback')
  assert.equal(r.answer.studentAnswer, '丙丁')
})

test('规则③：兜底不许抢别的题已精确点名的作答', () => {
  // 原卷里 12(1) 与 12 同时存在，12(1) 已经精确点名了答题卡上的 12(1)；
  // 这时第 12 题若再兜底把它抢走，就会造成「一题配两处、另一题缺答」。
  const r = match('12', [ans('12(1)', '甲')], { otherExactNumbers: ['12(1)'] })
  assert.equal(r.status, 'missing_answer', '抢不到就老实标缺答')
  assert.equal(r.answer, null)
  assert.equal(r.used.size, 0, '没配上就不能消费任何作答')
})

test('规则③：主号不同绝不互相冒充（12 不认 1(2)）', () => {
  const r = match('12', [ans('1(2)', '这是第 1 题第 (2) 问')])
  assert.equal(r.status, 'missing_answer')
  assert.equal(r.answer, null)
  assert.equal(r.used.size, 0)
})

// ── 规则⑤ 冲突：拒绝猜配 ──────────────────────────────────────────

test('规则⑤：同一题号多条作答标 conflict，且不自动选定第一条', () => {
  // 划掉重写会留下两条同号作答。自动取第一条是最危险的「悄悄配错」。
  const first = ans('5', '甲（先写的）')
  const second = ans('5', '乙（划掉重写的）')
  const r = match('5', [first, second])
  assert.equal(r.status, 'conflict')
  assert.equal(r.candidates.length, 2, '两条都要作为候选交给人工')
  assert.deepEqual(
    r.candidates.map(c => c.studentAnswer),
    ['甲（先写的）', '乙（划掉重写的）']
  )
  assert.match(r.matchNote, /多条作答|人工选择/)
})

test('规则⑤：不同题号的作答不会互相触发冲突', () => {
  const r = match('5', [ans('5', '甲'), ans('6', '乙')])
  assert.equal(r.status, 'matched')
  assert.equal(r.candidates.length, 1)
})

// ── 认不出/找不到 ─────────────────────────────────────────────────

test('题号认不出来 → unmatched_number，且不消费任何作答', () => {
  const r = match('看不清', [ans('12', '甲')])
  assert.equal(r.status, 'unmatched_number')
  assert.equal(r.answer, null)
  assert.equal(r.used.size, 0)
  assert.match(r.matchNote, /题号/)
})

test('答题卡上没有这个题号 → missing_answer', () => {
  const r = match('12', [ans('7', '甲')])
  assert.equal(r.status, 'missing_answer')
  assert.equal(r.answer, null)
})

test('已被消费的作答不再参与匹配（不重复配对同一题）', () => {
  // 必须复用同一个作答对象：消费集合是按对象身份记的
  const shared = ans('12', '甲')
  const first = match('12', [shared])
  assert.equal(first.status, 'matched')
  const second = match('12', [shared], { used: first.used })
  assert.equal(second.status, 'missing_answer', '同一条作答不能配给两道题')
})

test('questionNumber 为 null/undefined 时不崩、按认不出处理', () => {
  for (const value of [null, undefined, '', '   ']) {
    const r = match(value, [ans('12', '甲')])
    assert.equal(r.status, 'unmatched_number', `questionNumber=${JSON.stringify(value)} 应走 unmatched_number`)
  }
})

test('answers 不是数组时不抛异常', () => {
  const r = matchAnswerToQuestion({ questionNumber: '12' }, null, new Set(), new Set())
  assert.equal(r.matchStatus, 'missing_answer')
})

// ── toMatchCandidates：只给作答侧字段 ─────────────────────────────

test('toMatchCandidates 只回传作答侧质量提示，不回落原卷值', () => {
  const out = toMatchCandidates([
    { questionNumber: '12', studentAnswer: '甲', pageNumber: 2, confidence: 0.4, note: '字迹潦草' },
  ])
  assert.deepEqual(out, [{
    questionNumber: '12',
    studentAnswer: '甲',
    pageNumber: 2,
    confidence: 0.4,
    note: '字迹潦草',
  }])
  assert.equal(Object.prototype.hasOwnProperty.call(out[0], 'originConfidence'), false)
})

test('toMatchCandidates 对越界/缺失字段给 null 或空串，不猜值', () => {
  const out = toMatchCandidates([{ questionNumber: '12', studentAnswer: '甲', confidence: 7, pageNumber: 0 }])
  assert.equal(out[0].confidence, null)
  assert.equal(out[0].pageNumber, null)
  const empty = toMatchCandidates(null)
  assert.deepEqual(empty, [])
})

// ── 缺口反馈：小题兜底的候选必须收全同大题作答 ──────────────────────

test('规则③：小题兜底把同一大题的所有作答都列为候选（12 ↔ 12(1)/12(2)）', () => {
  // 回归点：旧实现只按「完整题号相等」收候选，12 的候选只剩 ["甲"]，
  // 复核界面看不到答题卡上还有一条 12(2)="乙" 可以人工改选。
  const r = match('12', [ans('12(1)', '甲'), ans('12(2)', '乙')])
  assert.equal(r.status, 'candidate', '同大题不同小问仍是兜底，不能升成 matched/conflict')
  assert.equal(r.matchMethod, 'sub_question_fallback')
  assert.equal(r.answer.studentAnswer, '甲')
  assert.equal(r.candidates.length, 2, '同大题的作答都要作为候选露面')
  assert.deepEqual(r.candidates.map(c => c.studentAnswer), ['甲', '乙'], '顺序：先命中的作答，再按答题卡原序')
  assert.deepEqual(r.candidates.map(c => c.questionNumber), ['12(1)', '12(2)'])
})

test('规则③：候选顺序跟随答题卡原序，先命中的那条排第一', () => {
  const r = match('12', [ans('12(2)', '乙'), ans('12(1)', '甲')])
  assert.equal(r.answer.studentAnswer, '乙')
  assert.deepEqual(r.candidates.map(c => c.studentAnswer), ['乙', '甲'])
})

test('规则③：已被别的题精确点名的作答不进兜底候选', () => {
  const r = match('12', [ans('12(1)', '甲')], { otherExactNumbers: ['12(1)'] })
  assert.equal(r.status, 'missing_answer')
  assert.deepEqual(r.candidates, [])
})

test('规则⑤：同大题不同小问不被误判成冲突（12 对 12(1)/12(2)）', () => {
  const r = match('12', [ans('12(1)', '甲'), ans('12(2)', '乙')])
  assert.notEqual(r.status, 'conflict', '不同小问是同一大题的不同作答，不是同号重复')
})

test('规则⑤：兜底遇到同号重复仍判冲突，候选只列重复的同号作答', () => {
  // 原卷只有 12；答题卡有 12(1) 两条 + 12(2) 一条 → 12(1) 自身重复属冲突
  const r = match('12', [ans('12(1)', '甲'), ans('12(1)', '乙'), ans('12(2)', '丙')])
  assert.equal(r.status, 'conflict')
  assert.deepEqual(r.candidates.map(c => c.studentAnswer), ['甲', '乙'])
})
