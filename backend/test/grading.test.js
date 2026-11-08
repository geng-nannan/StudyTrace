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
  assert.equal(normalizeGrading({ questionType: 'essay', score: 3.2, maxScore: 4 }).verdict, 'partial') // 0.8 边界
  assert.equal(normalizeGrading({ questionType: 'essay', score: 3.35, maxScore: 4 }).verdict, 'partial') // 0.8375（0.8~0.85 窄带内）
  assert.equal(normalizeGrading({ questionType: 'essay', score: 3.19, maxScore: 4 }).verdict, 'weak') // 0.7975
  // 旧的 60% 口径已作废：0.6 / 0.75 都落在 weak
  assert.equal(normalizeGrading({ questionType: 'essay', score: 2.4, maxScore: 4 }).verdict, 'weak') // 0.6
  assert.equal(normalizeGrading({ questionType: 'essay', score: 3, maxScore: 4 }).verdict, 'weak')   // 0.75
  assert.equal(normalizeGrading({ questionType: 'essay', score: 0, maxScore: 4 }).verdict, 'weak')
})

test('解答题：isCorrect 以得分率阈值（0.8）判定，不再一律 false', () => {
  assert.equal(normalizeGrading({ questionType: 'essay', score: 3.2, maxScore: 4 }).isCorrect, true)  // 0.8
  assert.equal(normalizeGrading({ questionType: 'essay', score: 3, maxScore: 4 }).isCorrect, false)   // 0.75
  assert.equal(normalizeGrading({ questionType: 'essay', score: 2.4, maxScore: 4 }).isCorrect, false) // 0.6，旧口径的边界不再算正确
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
  assert.equal(r.verdict, 'weak', '3/4 = 0.75 < 0.80，未达正确边界')
  assert.equal(r.isCorrect, false)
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
  assert.equal(PARTIAL_THRESHOLD, 0.8)
})


// ==================== ST-P0-03: 分数舍入与正误一致性 ====================

const near = (a, b) => Math.abs(a - b) < 1e-9
const weightSum = pts => pts.reduce((s, p) => s + p.weight, 0)

test('ST-P0-03 复现回归: 4 分题 3 个等权得分点全 hit 必须精确 4 分(不是 3.9)', () => {
  const r = normalizeGrading({
    questionType: 'essay',
    maxScore: 4,
    scorePoints: [
      { point: 'A', weight: 1, hit: 'hit' },
      { point: 'B', weight: 1, hit: 'hit' },
      { point: 'C', weight: 1, hit: 'hit' },
    ],
  })
  assert.equal(r.score, 4, '逐项四舍五入曾把 3 x 1.3 变成 3.9')
  assert.equal(r.verdict, 'full')
  assert.equal(r.isCorrect, true)
  assert.ok(near(weightSum(r.scorePoints), 4), '得分点权重之和必须精确等于满分')
})

test('ST-P0-03 4 分题 3 个等权得分点全 miss 必须精确 0 分', () => {
  const r = normalizeGrading({
    questionType: 'essay',
    maxScore: 4,
    scorePoints: [
      { point: 'A', weight: 1, hit: 'miss' },
      { point: 'B', weight: 1, hit: 'miss' },
      { point: 'C', weight: 1, hit: 'miss' },
    ],
  })
  assert.equal(r.score, 0)
  assert.equal(r.verdict, 'weak')
  assert.equal(r.isCorrect, false)
})

test('ST-P0-03 部分命中的分数之和精确等于得分点权重之和', () => {
  const patterns = [
    ['hit', 'partial', 'miss'],
    ['hit', 'hit', 'miss'],
    ['partial', 'partial', 'partial'],
    ['hit', 'partial', 'partial'],
  ]
  for (const hits of patterns) {
    const pts = hits.map((hit, i) => ({ point: 'P' + i, weight: 1, hit }))
    const r = normalizeGrading({ questionType: 'essay', maxScore: 4, scorePoints: pts })
    const exact = r.scorePoints.reduce((sum, p) => {
      if (p.hit === 'hit') return sum + p.weight
      if (p.hit === 'partial') return sum + p.weight / 2
      return sum
    }, 0)
    assert.ok(near(r.score, exact), hits.join(',') + ': 总分 ' + r.score + ' 应等于逐项合计 ' + exact)
    assert.ok(near(weightSum(r.scorePoints), 4), '权重之和必须精确等于满分')
  }
})

test('ST-P0-03 权重合计永不越界: 5 个等权得分点全 hit 仍为 4 分', () => {
  const pts = Array.from({ length: 5 }, (_, i) => ({ point: 'P' + i, weight: 1, hit: 'hit' }))
  const r = normalizeGrading({ questionType: 'essay', maxScore: 4, scorePoints: pts })
  assert.equal(r.scorePoints.length, 5, '得分点上限为 6, 5 条应全部保留')
  assert.ok(near(weightSum(r.scorePoints), 4), '权重之和应精确为 4, 实际 ' + weightSum(r.scorePoints))
  assert.equal(r.score, 4)
})

test('ST-P0-03 余数分配: 等权 3 点按最大余数法分到 1.4/1.3/1.3(合计精确)', () => {
  const pts = normalizeScorePoints([
    { point: 'A', weight: 1, hit: 'hit' },
    { point: 'B', weight: 1, hit: 'hit' },
    { point: 'C', weight: 1, hit: 'hit' },
  ], 4)
  const weights = pts.map(p => p.weight).sort((a, b) => b - a)
  assert.deepEqual(weights, [1.4, 1.3, 1.3])
  assert.ok(near(weightSum(pts), 4))
})

test('ST-P0-03 余数分配尊重原始比例: 3:1 权重在 4 分题上精确为 3/1', () => {
  const pts = normalizeScorePoints([
    { point: 'A', weight: 3, hit: 'hit' },
    { point: 'B', weight: 1, hit: 'hit' },
  ], 4)
  assert.deepEqual(pts.map(p => p.weight), [3, 1])
})

test('ST-P0-03 权重全缺失时平均分配且合计精确等于满分', () => {
  const pts = normalizeScorePoints([
    { point: 'A', hit: 'hit' },
    { point: 'B', hit: 'hit' },
    { point: 'C', hit: 'hit' },
  ], 4)
  assert.ok(near(weightSum(pts), 4), '合计应精确为 4')
  assert.equal(pts[0].weight, 1.4)
})

test('ST-P0-03 非法/负数/缺失权重不破坏合计精度', () => {
  const pts = normalizeScorePoints([
    { point: 'A', weight: -5, hit: 'hit' },
    { point: 'B', weight: 'abc', hit: 'hit' },
    { point: 'C', weight: 2, hit: 'miss' },
  ], 4)
  assert.ok(near(weightSum(pts), 4))
  assert.equal(pts[2].weight, 4)
})

test('ST-P0-03 4 分题各分值下合计都精确(1..6 条等权)', () => {
  for (let n = 1; n <= 6; n++) {
    const pts = Array.from({ length: n }, (_, i) => ({ point: 'P' + i, weight: 1, hit: 'hit' }))
    const r = normalizeGrading({ questionType: 'essay', maxScore: 4, scorePoints: pts })
    assert.ok(near(weightSum(r.scorePoints), 4), n + ' 条等权: 权重合计 ' + weightSum(r.scorePoints) + ' 应为 4')
    assert.equal(r.score, 4, n + ' 条全 hit 应为满分')
  }
})

test('ST-P0-03 小数满分(6.5 分)同样不漂移', () => {
  const pts = normalizeScorePoints([
    { point: 'A', weight: 1, hit: 'hit' },
    { point: 'B', weight: 1, hit: 'hit' },
    { point: 'C', weight: 1, hit: 'hit' },
  ], 6.5)
  assert.ok(near(weightSum(pts), 6.5), '合计应精确为 6.5, 实际 ' + weightSum(pts))
})


// ==================== task-8: 正确性边界统一 80% ====================
// 楠的决定：学习链路的「正确 / 掌握」边界 = 得分率 80%，不是考试及格线。
// 0.80~0.85 是部分掌握窄带：isCorrect 已为 true，verdict 仍是 partial。
// 若将来需要考试及格线，另设 isPassing，绝不复用 isCorrect，也不把 60% 混进 BKT。

const { isCorrectAt } = (() => {
  // 用小满分（20 分）构造精确的得分率，避免浮点误差影响边界判定
  const probe = (rate) => normalizeGrading({ questionType: 'essay', score: rate * 20, maxScore: 20 })
  return { isCorrectAt: probe }
})()

test('task-8 边界 0.79：低于 80% 不足部分掌握 → isCorrect=false、verdict=weak', () => {
  const r = isCorrectAt(0.79)
  assert.equal(r.scoreRate, 0.79)
  assert.equal(r.isCorrect, false, '0.79 不得判为正确')
  assert.equal(r.verdict, 'weak')
})

test('task-8 边界 0.80：恰好 80% 即达正确边界 → isCorrect=true、verdict=partial（部分掌握窄带）', () => {
  const r = isCorrectAt(0.8)
  assert.equal(r.scoreRate, 0.8)
  assert.equal(r.isCorrect, true, '0.80 必须判为正确（边界含等号）')
  assert.equal(r.verdict, 'partial', '0.80 仍在 0.80~0.85 的部分掌握窄带内')
})

test('task-8 边界 0.85：达到全对门槛 → isCorrect=true、verdict=full', () => {
  const r = isCorrectAt(0.85)
  assert.equal(r.scoreRate, 0.85)
  assert.equal(r.isCorrect, true)
  assert.equal(r.verdict, 'full', '0.85 起进入 full，窄带上界收缩，不改变 0.85 原值')
})

test('task-8 边界 0.84 / 0.86：分档在 0.85 处切换，isCorrect 恒为 true', () => {
  assert.equal(isCorrectAt(0.84).verdict, 'partial')
  assert.equal(isCorrectAt(0.84).isCorrect, true)
  assert.equal(isCorrectAt(0.86).verdict, 'full')
  assert.equal(isCorrectAt(0.86).isCorrect, true)
})

test('task-8 阈值常量：PARTIAL_THRESHOLD=0.8、FULL_THRESHOLD=0.85（窄带保留）', () => {
  assert.equal(PARTIAL_THRESHOLD, 0.8, '学习链路的正确边界是 80%')
  assert.equal(FULL_THRESHOLD, 0.85, '0.8~0.85 是部分掌握窄带，0.85 保留')
  assert.ok(PARTIAL_THRESHOLD < FULL_THRESHOLD, '窄带必须非空，否则 partial 档不可达')
})

test('task-8 60% 不再构成正确：0.6 得分率的解答题判为 weak', () => {
  const r = isCorrectAt(0.6)
  assert.equal(r.isCorrect, false, '60% 是旧的及格线口径，不得再当正确边界')
  assert.equal(r.verdict, 'weak')
})

test('task-8 宽度不等于考试及格线：任意满分的 80% 得分率都判正确', () => {
  for (const [score, maxScore] of [[8, 10], [16, 20], [3.2, 4], [40, 50], [6.4, 8]]) {
    const r = normalizeGrading({ questionType: 'essay', score, maxScore })
    assert.equal(r.isCorrect, true, score + '/' + maxScore + ' = 80% 应判正确')
  }
  for (const [score, maxScore] of [[7.9, 10], [15.9, 20], [3.19, 4]]) {
    const r = normalizeGrading({ questionType: 'essay', score, maxScore })
    assert.equal(r.isCorrect, false, score + '/' + maxScore + ' < 80% 不得判正确')
  }
})

test('task-8 得分点反算同样落在 80% 口径上', () => {
  // 5 个等权得分点、满分 10 分：命中 4 点 = 8 分 = 80% → 正确
  const four = normalizeGrading({
    questionType: 'essay',
    maxScore: 10,
    scorePoints: Array.from({ length: 5 }, (_, i) => ({ point: 'P' + i, weight: 1, hit: i < 4 ? 'hit' : 'miss' })),
  })
  assert.equal(four.score, 8)
  assert.equal(four.isCorrect, true)
  assert.equal(four.verdict, 'partial')
  // 命中 3 点 = 6 分 = 60% → 不正确（旧的 0.6 阈值会误判为正确）
  const three = normalizeGrading({
    questionType: 'essay',
    maxScore: 10,
    scorePoints: Array.from({ length: 5 }, (_, i) => ({ point: 'P' + i, weight: 1, hit: i < 3 ? 'hit' : 'miss' })),
  })
  assert.equal(three.score, 6)
  assert.equal(three.isCorrect, false, '60% 不得判为正确')
})
