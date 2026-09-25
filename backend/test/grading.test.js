/**
 * grading — 解答题客观评分归一化单元测试
 *
 * 设计原则验证：宁可少给分不可多给；越界/缺失/不自洽的模型输出都要被修正成可信值。
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const {
  normalizeGrading,
  normalizeScorePoints,
  DEFAULT_ESSAY_MAX,
  FULL_THRESHOLD,
  PARTIAL_THRESHOLD,
} = require('../src/utils/grading.js')

test('解答题：正常评分按得分率分档', () => {
  assert.equal(normalizeGrading({ questionType: 'essay', score: 4, maxScore: 4 }).verdict, 'full')
  assert.equal(normalizeGrading({ questionType: 'essay', score: 3.5, maxScore: 4 }).verdict, 'full')   // 0.875
  assert.equal(normalizeGrading({ questionType: 'essay', score: 3, maxScore: 4 }).verdict, 'partial') // 0.75
  assert.equal(normalizeGrading({ questionType: 'essay', score: 2.4, maxScore: 4 }).verdict, 'partial') // 0.6 边界
  assert.equal(normalizeGrading({ questionType: 'essay', score: 2.3, maxScore: 4 }).verdict, 'weak')
  assert.equal(normalizeGrading({ questionType: 'essay', score: 0, maxScore: 4 }).verdict, 'weak')
})

test('解答题：isCorrect 以得分率阈值（0.6）判定，不再一律 false', () => {
  assert.equal(normalizeGrading({ questionType: 'essay', score: 3, maxScore: 4 }).isCorrect, true)
  assert.equal(normalizeGrading({ questionType: 'essay', score: 2, maxScore: 4 }).isCorrect, false)
  // 模型若给出矛盾的 isCorrect，以得分率覆盖
  assert.equal(normalizeGrading({ questionType: 'essay', score: 0, maxScore: 4, isCorrect: true }).isCorrect, false)
})

test('解答题：满分缺失时用默认值；分数缺失且无得分点 → 标记评分失败', () => {
  const a = normalizeGrading({ questionType: 'essay', score: 2 })
  assert.equal(a.maxScore, DEFAULT_ESSAY_MAX)
  assert.equal(a.verdict, 'weak')          // 2/4 = 0.5
  const b = normalizeGrading({ questionType: 'essay', isCorrect: true })
  assert.equal(b.gradingFailed, true, '无分数、无得分点 → 视为评分未完成')
  assert.equal(b.score, null)
})

test('得分被夹取到 [0, maxScore]（模型会给出越界值）', () => {
  const over = normalizeGrading({ questionType: 'essay', score: 9, maxScore: 4 })
  assert.equal(over.score, 4)
  assert.equal(over.verdict, 'full')
  const negative = normalizeGrading({ questionType: 'essay', score: -3, maxScore: 4 })
  assert.equal(negative.score, 0)
  assert.equal(negative.verdict, 'weak')
})

test('非法数值（字符串/NaN）不产生 NaN 评分', () => {
  const r = normalizeGrading({ questionType: 'essay', score: 'abc', maxScore: 'x' })
  assert.equal(r.gradingFailed, true, '非法分数且无得分点 → 评分未完成')
  assert.equal(r.score, null)
  assert.ok(Number.isFinite(r.maxScore))
  assert.equal(r.maxScore, DEFAULT_ESSAY_MAX)
})

test('选择/填空题非法数值归零而非 NaN，且不误判为评分失败', () => {
  const r = normalizeGrading({ questionType: 'choice', score: 'abc', isCorrect: false })
  assert.equal(r.gradingFailed, false)
  assert.equal(r.score, 0)
  assert.ok(Number.isFinite(r.scoreRate))
})

test('选择题/填空题：以字符匹配结果为准，不含得分点', () => {
  const right = normalizeGrading({ questionType: 'choice', isCorrect: true })
  assert.equal(right.verdict, 'full')
  assert.equal(right.score, 1)
  assert.equal(right.maxScore, 1)
  assert.deepEqual(right.scorePoints, [])

  const wrong = normalizeGrading({ questionType: 'choice', isCorrect: false })
  assert.equal(wrong.verdict, 'weak')
  assert.equal(wrong.score, 0)

  // 填空题即使模型给了离谱的分数，也按 isCorrect 归一到 1 分制
  const fill = normalizeGrading({ questionType: 'fill', isCorrect: true, score: 7, maxScore: 7 })
  assert.equal(fill.maxScore, 7)   // 模型显式给的满分予以尊重
  assert.equal(fill.score, 7)
})

test('得分点：无效项被过滤，非法 hit 按 miss 保守处理', () => {
  const pts = normalizeScorePoints([
    { point: '有效要点', weight: 2, hit: 'hit', evidence: '原句' },
    { point: '   ', weight: 2, hit: 'hit' },          // 空要点 → 过滤
    null,
    { point: '非法判定', weight: 2, hit: 'maybe' },    // 非法 hit → miss
  ], 4)
  assert.equal(pts.length, 2)
  assert.equal(pts[1].hit, 'miss')
  assert.equal(pts[0].evidence, '原句')
})

test('得分点：权重之和归一化到满分', () => {
  const pts = normalizeScorePoints([
    { point: 'A', weight: 3, hit: 'hit' },
    { point: 'B', weight: 1, hit: 'miss' },
  ], 4)
  const sum = pts.reduce((s, p) => s + p.weight, 0)
  assert.ok(Math.abs(sum - 4) < 0.05, `权重之和应约等于满分，实际 ${sum}`)
  assert.equal(pts[0].weight, 3)
  assert.equal(pts[1].weight, 1)
})

test('得分点：权重全缺失时平均分配，不超过满分', () => {
  const pts = normalizeScorePoints([
    { point: 'A', hit: 'hit' },
    { point: 'B', hit: 'miss' },
  ], 4)
  assert.equal(pts[0].weight, 2)
  assert.equal(pts[1].weight, 2)
})

test('得分点：数量上限 6 条，防止模型刷条目', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ point: `点${i}`, weight: 1, hit: 'hit' }))
  assert.equal(normalizeScorePoints(many, 4).length, 6)
})

test('得分缺失但给了得分点判定时，由得分点反算总分（不归零）', () => {
  const r = normalizeGrading({
    questionType: 'essay',
    maxScore: 4,
    scorePoints: [
      { point: '答到点', weight: 2, hit: 'hit' },
      { point: '部分点', weight: 2, hit: 'partial' },
    ],
  })
  assert.equal(r.score, 3, 'hit 记满分 + partial 记一半 = 3')
  assert.equal(r.verdict, 'partial')
  assert.equal(r.isCorrect, true)
})

test('得分点全 miss 时反算为 0 分', () => {
  const r = normalizeGrading({
    questionType: 'essay',
    maxScore: 4,
    scorePoints: [
      { point: 'A', weight: 2, hit: 'miss' },
      { point: 'B', weight: 2, hit: 'miss' },
    ],
  })
  assert.equal(r.score, 0)
  assert.equal(r.verdict, 'weak')
})

test('有得分点判定时总分由得分点反算，不采信模型给的总分', () => {
  const r = normalizeGrading({
    questionType: 'essay',
    maxScore: 4,
    score: 4,   // 模型报满分
    scorePoints: [
      { point: 'A', weight: 2, hit: 'partial' },   // 实得 1
      { point: 'B', weight: 2, hit: 'miss' },      // 实得 0
    ],
  })
  assert.equal(r.score, 1, '应反算为 1 分，否则界面会出现「明细 1 分、总分 4 分」的自相矛盾')
  assert.equal(r.verdict, 'weak')
})

test('评分失败判定：解答题既无得分点也无分数 → 标记 gradingFailed，score 为 null（不记 0 分）', () => {
  const r = normalizeGrading({ questionType: 'essay', maxScore: 4, isCorrect: true })
  assert.equal(r.gradingFailed, true)
  assert.equal(r.score, null, '不得把「没评上分」显示成 0 分')
  assert.equal(r.verdict, null)
  assert.equal(r.scoreRate, null)
  assert.deepEqual(r.scorePoints, [])
})

test('不误判为评分失败：只要有显式分数或得分点判定就正常出分', () => {
  // 有显式分数、无得分点
  const withScore = normalizeGrading({ questionType: 'essay', maxScore: 4, score: 2 })
  assert.equal(withScore.gradingFailed, false)
  assert.equal(withScore.score, 2)

  // 无分数、有得分点（含全 miss）
  const withPoints = normalizeGrading({
    questionType: 'essay', maxScore: 4,
    scorePoints: [{ point: 'A', weight: 4, hit: 'miss' }],
  })
  assert.equal(withPoints.gradingFailed, false)
  assert.equal(withPoints.score, 0, '明确判为 miss 时 0 分是真实结果，不是评分失败')
})

test('选择题/填空题不适用评分失败判定（以 isCorrect 为准）', () => {
  const r = normalizeGrading({ questionType: 'choice', isCorrect: false })
  assert.equal(r.gradingFailed, false)
  assert.equal(r.score, 0)
})

test('得分点保留模型自评的「不确定」标记（confident）', () => {
  const pts = normalizeScorePoints([
    { point: 'A', weight: 1, hit: 'hit' },
    { point: 'B', weight: 1, hit: 'miss', confident: false },
    { point: 'C', weight: 1, hit: 'hit', confident: true },
  ], 3)
  assert.equal(pts[0].confident, true, '缺省视为有把握（只在明确 false 时提示用户核对）')
  assert.equal(pts[1].confident, false)
  assert.equal(pts[2].confident, true)
})

test('阈值常量与文档一致', () => {
  assert.equal(FULL_THRESHOLD, 0.85)
  assert.equal(PARTIAL_THRESHOLD, 0.6)
})
