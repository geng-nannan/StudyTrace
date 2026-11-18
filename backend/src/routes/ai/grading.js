/**
 * 评分路由：逐题校核（verify-answer）与精确评分（regrade）。
 *
 * 注意：regrade 复用的策略名是 'verify-answer'（历史原因），不是 'regrade'。
 * 迁移时保持原样；若要新增专用策略，需同时在 utils/aiPolicy.js 定义条目。
 */
const express = require('express')
const router = express.Router()
const { requestSignal, callDeepSeek, callDeepSeekWithDedupe, invalidateCachedResponse } = require('../../lib/deepseek.js')
const { normalizeRequestOptions } = require('../../utils/aiPolicy.js')
const { clientSafeMessage, safeErrorSummary } = require('../../utils/errorResponse.js')
const { normalizeGrading } = require('../../utils/grading.js')
const { readFields, sendFieldError, sendBusyIfNeeded } = require('./shared.js')

// 尾部「分值标注」：模型被要求「原样返回」清单文本，而 pointList 里每行都拼了分值，
// 于是它回显成「移项得到 2x = 8（2 分）」。只认**行尾**的标注，正文里的「扣 2 分的原因」
// 不会被剥掉（否则不同得分点会被归一化成同一个键，等于制造歧义）。
const TRAILING_WEIGHT = new RegExp('[\\s\\u3000]*[（(\\[【]?[\\s\\u3000]*[0-9]+(?:\\.[0-9]+)?[\\s\\u3000]*(?:分|points?|点)[\\s\\u3000]*[）)\\]】]?[\\s\\u3000]*$', 'i')
// 行首序号：「1. 」「1、」「1)」「(1)」「【1】」「第1步」
const LEADING_ORDER = new RegExp('^[\\s\\u3000]*(?:[（(\\[【]\\s*[0-9]+\\s*[）)\\]】]|[0-9]+\\s*[.、．)）:：]|第\\s*[0-9一二三四五六七八九十]+\\s*步[:：]?)[\\s\\u3000]*')

/**
 * 得分点文本规范化：只用于**配对比对**，不改变任何对外文本。
 *
 * 剥掉的是「模型复述清单时的格式噪声」——序号前缀与尾部分值标注——
 * 剩下的正文必须逐字相等才算同一个得分点。**这不是模糊匹配**：
 * 不做编辑距离、不做包含判断，剥完仍只有唯一匹配才采纳。
 */
function normalizePointKey(text) {
  let out = String(text == null ? '' : text)
    .replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
  // 反复剥：序号 + 分值可能叠加，分值括号里也可能还有空格
  let previous = null
  while (previous !== out) {
    previous = out
    out = out.replace(LEADING_ORDER, '').replace(TRAILING_WEIGHT, '')
  }
  return out.replace(/\s+/g, '').trim()
}

/** 得分点的稳定标识（模型若能复述就优先用它，文本改写也不影响对齐） */
function pointIdentity(point) {
  for (const key of ['pointId', 'id']) {
    const value = point && point[key]
    if (typeof value === 'string' && value.trim()) return `id:${value.trim()}`
    if (typeof value === 'number' && Number.isFinite(value)) return `id:${value}`
  }
  return null
}

/**
 * 把一轮模型输出的逐点判定挂到基准得分点上（ST-P0-02）。
 *
 * 旧实现是 `v[idx]`——按数组索引硬套。模型只要换序/漏项/多项，
 * A 点的判定就会写进 B 点：总分可能碰巧不变，但「哪一点没答到」直接错掉。
 *
 * 对齐顺序：稳定标识 → 唯一文本（规范化后）→ 失败。
 * 失败/歧义一律不猜，交给调用方标「需复核」。
 *
 * @returns {Array<{status:'matched', verdict:object} | {status:'ambiguous'|'missing'|'conflict', note:string}>}
 */
function alignRoundVerdicts(basePoints, roundPoints) {
  const bases = basePoints.map((base, idx) => ({
    idx,
    id: pointIdentity(base),
    key: normalizePointKey(base.point),
  }))

  // 候选池：标识计数与文本计数都只用来判断「是否唯一」，不做任何模糊匹配
  const byId = new Map()
  const byKey = new Map()
  const push = (map, key, value) => {
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(value)
  }
  for (const verdict of roundPoints) {
    if (!verdict || typeof verdict !== 'object') continue
    const id = pointIdentity(verdict)
    if (id) push(byId, id, verdict)
    const key = normalizePointKey(verdict.point)
    if (key) push(byKey, key, verdict)
  }

  const baseIdCount = new Map()
  const baseKeyCount = new Map()
  for (const base of bases) {
    if (base.id) baseIdCount.set(base.id, (baseIdCount.get(base.id) || 0) + 1)
    if (base.key) baseKeyCount.set(base.key, (baseKeyCount.get(base.key) || 0) + 1)
  }

  // 本轮输出里是否出现过任何标识：决定「标识缺失」是「模型不写标识」还是「漏了这一条」
  const hasIdSignal = byId.size > 0
  const used = new Set()
  const claims = new Map() // verdict -> base idx[]
  const aligned = bases.map(base => {
    // 1) 稳定标识：基准标识唯一且本轮恰好一条同名判定才算数
    if (base.id && baseIdCount.get(base.id) === 1) {
      const candidates = byId.get(base.id) || []
      if (candidates.length === 1) {
        const verdict = candidates[0]
        if (!claims.has(verdict)) claims.set(verdict, [])
        claims.get(verdict).push(base.idx)
        used.add(verdict)
        return { status: 'matched', verdict }
      }
      if (candidates.length > 1) {
        return { status: 'ambiguous', note: '同一得分点标识在模型输出里出现了多次，无法确定以哪条为准' }
      }
      // 这个标识在模型输出里根本没出现（模型没有复述 pointId）——
      // 标注不到任何东西，继续走唯一文本匹配；真正的「标识在但缺这一条」
      // 由下面的 hasIdSignal 分支处理。
    }
    // 模型复述了**别的**标识，却唯独没复述这一条的：标识是更强的信号，
    // 不允许回落到文本（否则同一份输出里标识与文本两套口径会互相打架）。
    if (base.id && hasIdSignal && !byId.has(base.id)) {
      if (baseKeyCount.get(base.key) !== 1) {
        return { status: 'missing', note: '模型本轮没有返回这个得分点（其标识未出现在输出里）' }
      }
      const textCandidates = (byKey.get(base.key) || []).filter(v => !pointIdentity(v) && !used.has(v))
      if (textCandidates.length === 1) {
        const verdict = textCandidates[0]
        if (!claims.has(verdict)) claims.set(verdict, [])
        claims.get(verdict).push(base.idx)
        used.add(verdict)
        return { status: 'matched', verdict }
      }
      return { status: 'missing', note: '模型本轮没有返回这个得分点（其标识未出现在输出里）' }
    }
    // 2) 唯一文本
    if (!base.key) {
      return { status: 'missing', note: '该得分点文本为空，无法与模型输出对应' }
    }
    const candidates = (byKey.get(base.key) || []).filter(v => !used.has(v))
    if (candidates.length === 1 && baseKeyCount.get(base.key) === 1) {
      const verdict = candidates[0]
      if (!claims.has(verdict)) claims.set(verdict, [])
      claims.get(verdict).push(base.idx)
      used.add(verdict)
      return { status: 'matched', verdict }
    }
    if (baseKeyCount.get(base.key) > 1 || candidates.length > 1) {
      return {
        status: 'ambiguous',
        note: '得分点文本重复，模型输出无法唯一对应到这一条（不按顺序猜）',
      }
    }
    return { status: 'missing', note: '模型本轮没有判定这个得分点' }
  })

  // 同一条判定被多个基准点认领 → 谁都不能算「确定」
  for (const [verdict, idxs] of claims) {
    if (idxs.length < 2) continue
    for (const idx of idxs) {
      aligned[idx] = {
        status: 'conflict',
        note: '同一条模型判定被多个得分点认领，无法确定归属',
        verdict,
      }
    }
  }
  return aligned
}

router.post('/ai/verify-answer', async (req, res) => {
  // 参数校验：字段类型先过关，再组装提示词（ST-AUD-006：
  // 畸形字段在这里立即 400，不得逃逸成 unhandledRejection）
  const check = readFields(req.body, {
    subject: { type: 'string', label: '科目' },
    questionType: { type: 'string', label: '题型', default: 'choice' },
    questionText: { type: 'string', label: '题目内容', required: true, missingMessage: '缺少题目内容' },
    passageText: { type: 'string', label: '材料原文' },
    options: { type: 'array', label: '选项', default: [] },
    studentAnswer: { type: 'string', label: '学生作答' },
    correctAnswer: { type: 'string', label: '正确答案', required: true, missingMessage: '缺少正确答案' },
  })
  if (!check.ok) return sendFieldError(res, check)
  const { subject, questionType, questionText, passageText, options, studentAnswer, correctAnswer } = check.values
  const signal = requestSignal(req, res)

  const typeLabel = { choice: '选择题', fill: '填空题', essay: '解答题' }[questionType] || '题目'
  const optionsText = Array.isArray(options) && options.length > 0
    ? `\n选项：\n${options.map(o => `- ${o}`).join('\n')}`
    : ''

  const systemPrompt = `你是一个初中错题校核助手。学生会手动录入一道错题，请核验它并输出结构化结果。

## 核验任务

1. **answerVerified**：判断学生填写的「正确答案」本身是否正确、完整
   - true：正确（含等价的等价写法、单位完整）
   - false：明显错误或与题目矛盾
   - 若为 false，在 answerNote 中给出你认为的正确结果；若无法确定，answerVerified 置 false 且 answerNote 说明存疑原因
   - answerVerified 为 true 时，answerNote 返回空字符串

2. **isCorrect**：学生作答与正确答案是否一致
   - 选择题：严格比对选项字母（忽略大小写与空格）
   - 填空题：忽略大小写、空格与等价的数学写法
   - 解答题：评估主要思路与最终结果，若学生答案不完整 → false
   - 学生未填写作答（空字符串）→ isCorrect 置 false，解析中提示未作答

3. **explanation**：解析，≤150 字，直指错误原因 + 正确解法，语气亲切，适合初中生阅读

4. **tags**：2-5 个学科知识点标签，使用通用教材术语，每个 ≤8 字

5. **errorType**：错因归类，只能是 concept（概念）、calculation（计算）、reading（审题）、forgetting（遗忘）之一

6. **confidence**：0-1，本次核验的置信度（题目信息不足或解答题主观性强时给较低值）

## 输出格式（严格 JSON，无任何额外文字）

{
  "answerVerified": true,
  "answerNote": "",
  "isCorrect": false,
  "explanation": "解析文字",
  "tags": ["标签1", "标签2"],
  "errorType": "calculation",
  "confidence": 0.9
}`

  const messages = [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `科目：${(subject || '未指定').trim()}
题型：${typeLabel}
${passageText && String(passageText).trim() ? `阅读材料（作答依据，不是题目的一部分）：\n${String(passageText).trim()}\n` : ''}题目：${String(questionText).trim()}${optionsText}
学生的作答：${studentAnswer && String(studentAnswer).trim() ? String(studentAnswer).trim() : '（未填写）'}
学生填写的正确答案：${String(correctAnswer).trim()}

请核验并输出 JSON。`,
    },
  ]

  try {
    const content = await callDeepSeekWithDedupe(messages, { ...normalizeRequestOptions('verify-answer'), signal })
    const jsonMatch = content.match(/\{[\s\S]*\}/)
    // 解析失败属于「上游输出无效」：先把这条请求的缓存删掉，
    // 否则用户原样重试会命中同一份坏内容，必然再失败。
    let parsed = null
    if (jsonMatch) {
      try { parsed = JSON.parse(jsonMatch[0]) } catch { parsed = null }
    }
    if (!parsed) {
      // 保持既有契约：该端点无效输出仍回 500（既有测试锁定），只补缓存失效
      invalidateCachedResponse(messages)
      return res.status(500).json({ error: 'AI 核验失败，请稍后重试', code: 'AI_OUTPUT_INVALID' })
    }

    // 归一化：字段缺失时给出安全默认值，避免前端拿到 undefined
    const result = {
      answerVerified: parsed.answerVerified === true,
      answerNote: typeof parsed.answerNote === 'string' ? parsed.answerNote : '',
      isCorrect: parsed.isCorrect === true,
      explanation: typeof parsed.explanation === 'string' ? parsed.explanation : '',
      tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 5) : [],
      errorType: ['concept', 'calculation', 'reading', 'forgetting'].includes(parsed.errorType)
        ? parsed.errorType
        : null,
      confidence: typeof parsed.confidence === 'number'
        ? Math.min(1, Math.max(0, parsed.confidence))
        : 0.5,
    }

    console.log(`[/ai/verify-answer] 核验完成：isCorrect=${result.isCorrect}, answerVerified=${result.answerVerified}`)
    res.json({ success: true, result })
  } catch (err) {
    console.error('[/ai/verify-answer]', safeErrorSummary(err))
    if (sendBusyIfNeeded(res, err)) return
    if (err.message?.includes('timeout') || err.message?.includes('超时')) {
      return res.status(504).json({ error: 'AI 核验超时，请稍后重试' })
    }
    res.status(500).json({ error: clientSafeMessage(err, 'AI 核验失败，请稍后重试') })
  }
})

// ==================== 精确评分（多轮投票，仅解答题） ====================
// 用于"重要题目"场景：同一道题跑多轮逐点判定，逐点取多数票。
// 额外收获：多轮是否一致本身就是最客观的把握度指标（比模型自评可靠）。
router.post('/ai/regrade', async (req, res) => {
  // 参数校验：得分点必须是「对象数组」，且每个元素自带文本/分值类型（ST-AUD-006：
  // scorePoints: [null] 这类畸形入参在这里立即 400，不再抛 TypeError 逃逸）
  const check = readFields(req.body, {
    subject: { type: 'string', label: '科目' },
    questionText: { type: 'string', label: '题目内容', required: true, missingMessage: '缺少题目内容' },
    passageText: { type: 'string', label: '材料原文' },
    studentAnswer: { type: 'string', label: '学生作答' },
    correctAnswer: { type: 'string', label: '参考答案' },
    scorePoints: {
      type: 'array',
      label: '得分点清单',
      required: true,
      minLength: 1,
      maxLength: 6,
      missingMessage: '缺少得分点清单（需先完成一次识别）',
      minMessage: '缺少得分点清单（需先完成一次识别）',
      maxMessage: '得分点过多，最多支持 6 个',
      items: {
        // 稳定标识（ST-P0-02）：readFields 只保留声明过的字段，不在这里声明
        // 就会被白名单静默丢掉，regrade 就只能靠文本猜对应关系。
        pointId: { type: 'string', label: '得分点标识', default: '' },
        point: { type: 'string', label: '得分点文本', default: '' },
        weight: { type: 'number', label: '得分点分值', min: 0, max: 1000, default: 1 },
      },
    },
    maxScore: { type: 'number', label: '满分', min: 0, max: 1000 },
  })
  if (!check.ok) return sendFieldError(res, check)
  const { subject, questionText, passageText, studentAnswer, correctAnswer, scorePoints, maxScore } = check.values
  const signal = requestSignal(req, res)

  // 清单**不要**把分值拼进得分点文本：实测模型会严格「原样返回」，
  // 于是 point 字段回显成「移项得到 2x = 8（2 分）」，与基准文本不再相等。
  // 分值单独放在行尾的「[N 分]」里，并在 prompt 里点名 point 只要正文。
  const pointList = scorePoints
    .map((p, i) => `${i + 1}. ${String(p.point || '').trim()}  [${p.weight ?? 1} 分]`)
    .join('\n')

  const systemPrompt = `你是一个初中试卷评分助手。用户会给你一道题、学生的作答、参考答案，以及**已经确定好的得分点清单**。

## 你的任务
**只做逐点判定**：不得增删、合并、拆分或改写得分点。
清单每行的「[N 分]」是分值，**不属于得分点文本**：point 字段只回正文，原样返回正文，
不要带序号、不要带「[N 分]」或「（N 分）」这类分值标注。
清单里若带了序号/标识，请一并原样带回到每条判定里（服务端据此对齐，不靠顺序猜）。

对每个得分点判断学生是否答到：
- hit：学生答案的**大意**覆盖了该要点（允许同义表述、不必逐字），并引用最能代表该要点的学生原句作为 evidence
- miss：完全没有涉及该要点
- **不设部分分**（答到即得该点满分，未答到记 0）
- 不要因为学生表述不精炼、口语化、有错别字就判 miss
- 同时给出 confident 字段：true = 有把握；false = 判定处于边界

## 输出格式（严格 JSON，无任何额外文字）
{"scorePoints": [{"point": "原样返回的得分点文本", "hit": "hit", "confident": true, "evidence": "学生原句或空字符串"}]}`

  const userContent = `科目：${(subject || '未指定').trim()}
${passageText && String(passageText).trim() ? `阅读材料（作答与判分的依据）：\n${String(passageText).trim()}\n` : ''}题目：${String(questionText).trim()}
学生的作答：${studentAnswer && String(studentAnswer).trim() ? String(studentAnswer).trim() : '（未填写）'}
参考答案：${correctAnswer && String(correctAnswer).trim() ? String(correctAnswer).trim() : '（未提供）'}

得分点清单（请逐点判定，文本原样返回）：
${pointList}`

  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userContent },
  ]

  const ROUNDS = 3
  try {
    const verdicts = []
    for (let i = 0; i < ROUNDS; i++) {
      // 客户端断开/到点后不再发起后续轮次（ST-AUD-008）
      if (signal.aborted) {
        console.warn(`[/ai/regrade] 请求已取消，停在 ${i + 1}/${ROUNDS} 轮（不再调用上游）`)
        break
      }
      try {
        const content = await callDeepSeek(messages, { ...normalizeRequestOptions('verify-answer'), signal })
        const m = content.match(/\{[\s\S]*\}/)
        const parsed = m ? JSON.parse(m[0]) : null
        if (parsed && Array.isArray(parsed.scorePoints)) verdicts.push(parsed.scorePoints)
      } catch (roundErr) {
        if (signal.aborted) break // 取消：不当作「本轮失败」继续重试
        // 排队预算被拒：直接失败，不做 3 次无意义重试（否则会被误报成 502）
        if (roundErr.code === 'AI_BUSY') throw roundErr
        console.warn(`[/ai/regrade] 第 ${i + 1} 轮失败：`, safeErrorSummary(roundErr))
      }
    }

    if (verdicts.length === 0) {
      if (signal.aborted) {
        console.warn('[/ai/regrade] 请求已取消（客户端断开或超出截止时间），无有效轮次')
        return res.status(504).json({ error: '精确评分超时或客户端已断开，请重试' })
      }
      invalidateCachedResponse(messages)
      return res.status(502).json({ error: '精确评分失败，请稍后重试' })
    }

    // 逐点多数票（ST-P0-02）：每轮先把判定**对齐**到基准得分点，再投票。
    // 绝不按数组索引取值——模型换序/漏项/多项时，索引会把 A 点的判定写进 B 点。
    const alignedByRound = verdicts.map(round => alignRoundVerdicts(scorePoints, round))
    const merged = scorePoints.map((base, idx) => {
      const perRound = alignedByRound.map(round => round[idx] || { status: 'missing', note: '' })
      const votes = perRound
        .map(slot => (slot.status === 'matched' && ['hit', 'miss', 'partial'].includes(slot.verdict.hit))
          ? slot.verdict
          : null)
        .filter(Boolean)
      const hitVotes = votes.filter(v => v.hit === 'hit').length
      const hit = votes.length > 0 ? hitVotes * 2 > votes.length : false
      const unanimous = votes.length > 1 && votes.every(v => v.hit === votes[0].hit)
      // 取一条与最终判定一致的 evidence，避免出现"判 miss 却带依据"的矛盾
      const evidence = (votes.find(v => (v.hit === 'hit') === hit) || {}).evidence || ''
      // 对不上的轮次（歧义/缺项/抢配）一律不许静默：把说明原样带给前端，
      // 让用户知道这一点的判定需要人工复核。
      const alignNotes = perRound
        .map(slot => (slot.status === 'matched' ? '' : String(slot.note || '').trim()))
        .filter(Boolean)
      const alignNote = Array.from(new Set(alignNotes)).join('；')
      const aligned = alignNote === ''
      return {
        point: String(base.point || '').trim(),
        weight: Number(base.weight) || 1,
        hit: hit ? 'hit' : 'miss',
        // 多轮一致 → 有把握；有分歧或对齐不完整 → 不确定（客观标定，优于模型自评）
        confident: unanimous && aligned,
        evidence: typeof evidence === 'string' ? evidence.trim() : '',
        ...(aligned ? {} : { alignNote }),
      }
    })

    const grading = normalizeGrading({
      questionType: 'essay',
      maxScore: Number(maxScore) > 0 ? Number(maxScore) : (Number(scorePoints.reduce((s, p) => s + (Number(p.weight) || 1), 0)) || 4),
      scorePoints: merged,
    })

    const agreedPoints = merged.filter(p => p.confident).length
    console.log(`[/ai/regrade] 精确评分完成：${verdicts.length}/${ROUNDS} 轮有效，得分点一致 ${agreedPoints}/${merged.length}`)

    res.json({
      success: true,
      data: {
        scorePoints: grading.scorePoints,
        score: grading.score,
        maxScore: grading.maxScore,
        verdict: grading.verdict,
        isCorrect: grading.isCorrect,
        rounds: verdicts.length,
        roundsRequested: ROUNDS,
        unanimousPoints: agreedPoints,
      },
    })
  } catch (err) {
    console.error('[/ai/regrade]', safeErrorSummary(err))
    if (sendBusyIfNeeded(res, err)) return
    res.status(500).json({ error: clientSafeMessage(err, '精确评分失败，请稍后重试') })
  }
})

// ==================== 试卷生成 ====================

// 导出归一化器供测试直接钉真值表（路由本身仍是默认导出）
module.exports = router
module.exports.normalizePointKey = normalizePointKey
