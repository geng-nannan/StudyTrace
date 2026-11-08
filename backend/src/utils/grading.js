/**
 * 解答题客观评分归一化（AI 客观评分机制）
 *
 * 把模型返回的原始评分字段，归一化成可信赖、可核对、不会越界的结果：
 * - 满分缺失时按题型给默认值（解答题 4 分；选择/填空 1 分）
 * - 得分强制夹取到 [0, 满分]（模型偶尔会给出 4.5/4 这类越界值）
 * - 解答题按得分率分档：full ≥0.85、partial ≥0.6、weak <0.6
 * - 得分点权重之和归一化到满分（模型给的分值可能不自洽）
 * - 得分点判定只接受 hit / partial / miss 三态，其余按 miss 处理（保守）
 *
 * 设计原则：**宁可少给分，不可多给**——缺依据的判定一律保守处理，
 * 避免"同情性给分"污染错题本的学习价值。
 */

const DEFAULT_ESSAY_MAX = 4
const DEFAULT_SIMPLE_MAX = 1
const FULL_THRESHOLD = 0.85
const PARTIAL_THRESHOLD = 0.6
const MAX_POINTS = 6

const VALID_HITS = ['hit', 'partial', 'miss']

/** 归一化得分点：过滤无效项、统一权重口径、按得分率重算每点权重 */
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

  const weightSum = cleaned.reduce((sum, p) => sum + p.weight, 0)
  const round1 = n => Math.round(n * 10) / 10
  if (weightSum > 0) {
    return cleaned.map(p => ({ ...p, weight: round1((p.weight / weightSum) * maxScore) }))
  }
  // 权重全缺失时平均分配
  return cleaned.map(p => ({ ...p, weight: round1(maxScore / cleaned.length) }))
}

/** 由得分点判定反算总分：hit 记满分、partial 记一半、miss 记 0 */
function scoreFromPoints(points) {
  return points.reduce((sum, p) => {
    if (p.hit === 'hit') return sum + p.weight
    if (p.hit === 'partial') return sum + p.weight / 2
    return sum
  }, 0)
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

  const round1 = n => Math.round(n * 10) / 10
  const clamp = n => Math.min(Math.max(0, n), maxScore)

  // 得分点先归一化（权重口径），分数可据此反算
  const scorePoints = isEssay ? normalizeScorePoints(q.scorePoints, maxScore) : []

  const rawScore = Number(q.score)
  let score
  if (scorePoints.length > 0) {
    // 有逐点判定时，**一律由得分点反算**，不采信模型给的总分：
    // 实测模型的总分常与它自己的逐点判定不一致（如判定 H-H-H-P 却报 3 分），
    // 采信它会让界面出现「得分点核对显示 3.5 分的内容、总分却写 3 分」的矛盾。
    score = clamp(round1(scoreFromPoints(scorePoints)))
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

  // 解答题按得分率判定；选择/填空以字符匹配结果为准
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
  scoreFromPoints,
  DEFAULT_ESSAY_MAX,
  DEFAULT_SIMPLE_MAX,
  FULL_THRESHOLD,
  PARTIAL_THRESHOLD,
}
