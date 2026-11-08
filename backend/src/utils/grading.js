/**
 * 解答题客观评分归一化（AI 客观评分机制）
 *
 * 把模型返回的原始评分字段，归一化成可信赖、可核对、不会越界的结果：
 * - 满分缺失时按题型给默认值（解答题 4 分；选择/填空 1 分）
 * - 得分强制夹取到 [0, 满分]（模型偶尔会给出 4.5/4 这类越界值）
 * - 解答题按得分率分档：full ≥0.85、partial 0.80~0.85、weak <0.80
 * - 得分点权重之和归一化到满分（模型给的分值可能不自洽）
 * - 得分点判定只接受 hit / partial / miss 三态，其余按 miss 处理（保守）
 *
 * 设计原则：**宁可少给分，不可多给**——缺依据的判定一律保守处理，
 * 避免"同情性给分"污染错题本的学习价值。
 */

const DEFAULT_ESSAY_MAX = 4
const DEFAULT_SIMPLE_MAX = 1
/**
 * 学习链路的「正确 / 掌握」边界 = 得分率 80%（楠的既定口径，不是考试及格线）。
 *
 * - isCorrect 与 partial 档都用它作唯一分界：得分率 ≥ 0.80 视为「学会」，
 *   会进入 BKT 掌握度更新与错题本判定。
 * - 考试及格线（如 60%）**不是**这个阈值的语义，绝不复用 isCorrect 表达；
 *   将来若需要「及格」判定，另设 isPassing（例如 scoreRate ≥ 0.6），两者互不影响。
 */
const PARTIAL_THRESHOLD = 0.8
/**
 * 「要点齐全」的上界。PARTIAL_THRESHOLD(0.80) ~ FULL_THRESHOLD(0.85) 是
 * 部分掌握窄带：此时 isCorrect 已为 true（学生已掌握该题），但 verdict 仍是
 * partial，用来提示「还有细节缺漏」。上界刻意保留 0.85，不随下界一起下降——
 * 它只影响展示用的分档颗粒度，不影响正确性判定。
 */
const FULL_THRESHOLD = 0.85
const MAX_POINTS = 6

const VALID_HITS = ['hit', 'partial', 'miss']

/** 权重分配的最小单位：0.1 分 */
const WEIGHT_UNIT = 0.1
/** 按 0.1 分为单位换算权重分值，抹掉浮点噪声 */
const toUnits = n => Math.round(n / WEIGHT_UNIT)
const fromUnits = units => Math.round(units * WEIGHT_UNIT * 1e6) / 1e6

/**
 * 按最大余数法把 `totalUnits` 个 0.1 分单位分配给 `shares` 中的各项。
 *
 * 为什么要余数分配：逐项 `round(weight/sum*maxScore)` 会让合计漂移——
 * 4 分题 3 个等权得分点每点被舍成 1.3，三点全 hit 只反算出 3.9 分；
 * 5 个等权点时合计又会超出满分（4.2）。这里先取整分配，再把剩下的单位
 * 按「余数大者优先」补足（余数相同按原顺序），保证各项之和**精确**等于应得总分。
 *
 * @param {number[]} shares 各项的相对份额（非负）
 * @param {number} totalUnits 待分配的单位总数（非负整数）
 * @returns {number[]} 与 shares 等长的单位分配结果，之和恒等于 totalUnits
 */
function allocateByLargestRemainder(shares, totalUnits) {
  const count = shares.length
  const units = new Array(count).fill(0)
  if (count === 0 || !Number.isFinite(totalUnits) || totalUnits <= 0) return units

  const total = shares.reduce((sum, s) => sum + (Number.isFinite(s) && s > 0 ? s : 0), 0)
  // 份额全为 0 时退化为平均分配，避免把分全给第一项
  const effective = total > 0 ? shares.map(s => (Number.isFinite(s) && s > 0 ? s : 0)) : new Array(count).fill(1)
  const effectiveTotal = total > 0 ? total : count

  const remainders = []
  for (let i = 0; i < count; i++) {
    const exact = (effective[i] / effectiveTotal) * totalUnits
    const base = Math.floor(exact)
    units[i] = base
    remainders.push({ index: i, remainder: exact - base })
  }

  let leftover = totalUnits - units.reduce((sum, u) => sum + u, 0)
  // 余数大者优先；余数相同按原顺序，保证结果稳定可复现
  remainders.sort((a, b) => (b.remainder - a.remainder) || (a.index - b.index))
  for (let i = 0; leftover > 0 && i < remainders.length; i++) {
    units[remainders[i].index] += 1
    leftover -= 1
  }
  // 份额全为 0 且单位少于项数时回退收尾（理论上不可达）
  for (let i = 0; leftover > 0; i = (i + 1) % count) {
    units[i] += 1
    leftover -= 1
  }
  return units
}

/**
 * 归一化得分点：过滤无效项、统一权重口径、按最大余数法把满分分给各点。
 * 保证 weight 之和精确等于满分，且单项不超过满分（除非满分本身可分单位少于项数）。
 */
function normalizeScorePoints(rawPoints, maxScore) {
  if (!Array.isArray(rawPoints)) return []
  const cleaned = rawPoints
    .filter(p => p && typeof p.point === 'string' && p.point.trim())
    .slice(0, MAX_POINTS)
    .map(p => ({
      point: p.point.trim(),
      weight: Number.isFinite(Number(p.weight)) && Number(p.weight) > 0 ? Number(p.weight) : 0,
      hit: VALID_HITS.includes(p.hit) ? p.hit : 'miss',
      evidence: typeof p.evidence === 'string' ? p.evidence.trim() : '',
      // 模型自评的把握程度：缺省视为有把握（只在明确 false 时提示用户核对）
      confident: p.confident !== false,
      // ST-P0-02：regrade 的对齐说明必须透到前端——否则「这一点需要人工复核」
      // 只剩一个 confident:false，用户不知道是因为多轮有分歧，还是因为模型
      // 换序/漏项导致根本对不上。字段可选，不影响其它调用方。
      ...(typeof p.alignNote === 'string' && p.alignNote.trim()
        ? { alignNote: p.alignNote.trim() }
        : {}),
    }))

  if (cleaned.length === 0) return []

  const totalUnits = Math.max(0, toUnits(Number.isFinite(maxScore) ? maxScore : 0))
  const weightSum = cleaned.reduce((sum, p) => sum + p.weight, 0)
  // 权重全缺失（或全非法）时按等权平均分配，与「平均分配」的原有语义一致
  const shares = weightSum > 0 ? cleaned.map(p => p.weight) : new Array(cleaned.length).fill(1)
  const units = allocateByLargestRemainder(shares, totalUnits)

  return cleaned.map((p, i) => ({ ...p, weight: fromUnits(Math.min(units[i], totalUnits)) }))
}

/** 计分精度：0.01 分。partial 折半后可能出现 0.05 这类尾巴，必须保留 */
const SCORE_UNIT = 0.01
const toCenti = n => Math.round(Number(n) / SCORE_UNIT)
const fromCenti = c => Math.round(c * SCORE_UNIT * 1e6) / 1e6

/**
 * 由得分点判定反算总分：hit 记满分、partial 记一半、miss 记 0。
 * 全程按 0.01 分的整数单位累加，避免 0.1 分累加出现 2.0999999 这类浮点漂移。
 */
function scoreFromPoints(points) {
  const centi = points.reduce((sum, p) => {
    if (p.hit === 'hit') return sum + toCenti(p.weight)
    if (p.hit === 'partial') return sum + toCenti(p.weight) / 2
    return sum
  }, 0)
  return fromCenti(centi)
}

/**
 * @param {object} q 模型返回的单题原始对象（至少含 questionType / isCorrect / score / maxScore）
 * @returns {{isCorrect: boolean, score: number, maxScore: number, scoreRate: number, verdict: 'full'|'partial'|'weak', scorePoints: Array}}
 */
function normalizeGrading(q = {}) {
  const isEssay = q.questionType === 'essay'

  const rawMax = Number(q.maxScore)
  const maxScore = Number.isFinite(rawMax) && rawMax > 0
    ? rawMax
    : (isEssay ? DEFAULT_ESSAY_MAX : DEFAULT_SIMPLE_MAX)

  const clamp = n => Math.min(Math.max(0, n), maxScore)

  // 得分点先归一化（权重口径），分数可据此反算
  const scorePoints = isEssay ? normalizeScorePoints(q.scorePoints, maxScore) : []

  const rawScore = Number(q.score)
  let score
  if (scorePoints.length > 0) {
    // 有逐点判定时，**一律由得分点反算**，不采信模型给的总分：
    // 实测模型的总分常与它自己的逐点判定不一致（如判定 H-H-H-P 却报 3 分），
    // 采信它会让界面出现「得分点核对显示 3.5 分的内容、总分却写 3 分」的矛盾。
    // 反算结果按 0.01 分收敛：partial 折半会产生 0.05 的尾巴，保留到分位，
    // 既不抹掉学生应得的部分分，也不会因浮点累加出现 2.0999999 这类值。
    score = clamp(fromCenti(toCenti(scoreFromPoints(scorePoints))))
  } else if (Number.isFinite(rawScore)) {
    score = clamp(rawScore)
  } else {
    score = q.isCorrect === true ? maxScore : 0
  }

  // 解答题既没给出得分点、也没给出分数 → 视为「评分未完成」。
  // 实测模型偶发漏输出 scorePoints（约 10 轮出现 1 次以下），
  // 此时绝不能记 0 分（会把"没评上分"误报成"学生全错"）。
  const gradingFailed = isEssay && scorePoints.length === 0 && !Number.isFinite(rawScore)

  const scoreRate = maxScore > 0 ? score / maxScore : 0

  // 解答题按得分率判定（≥80% 即正确）；选择/填空以字符匹配结果为准。
  // 注意：这是「学习掌握」语义，不是「考试及格」语义，不要拿 60% 来替代。
  const isCorrect = gradingFailed ? false : (isEssay ? scoreRate >= PARTIAL_THRESHOLD : q.isCorrect === true)

  const verdict = gradingFailed
    ? null
    : (isEssay
        ? (scoreRate >= FULL_THRESHOLD ? 'full' : scoreRate >= PARTIAL_THRESHOLD ? 'partial' : 'weak')
        : (isCorrect ? 'full' : 'weak'))

  return {
    isCorrect,
    score: gradingFailed ? null : score,
    maxScore,
    scoreRate: gradingFailed ? null : Math.round(scoreRate * 100) / 100,
    verdict,
    scorePoints,
    gradingFailed,
  }
}

module.exports = {
  normalizeGrading,
  normalizeScorePoints,
  allocateByLargestRemainder,
  scoreFromPoints,
  DEFAULT_ESSAY_MAX,
  DEFAULT_SIMPLE_MAX,
  FULL_THRESHOLD,
  PARTIAL_THRESHOLD,
}
