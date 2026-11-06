/**
 * 题号解析与作答对应（错题扫描契约 v2 §2.3 / SC-04 / SC-05）
 *
 * 背景：「原卷 ↔ 答题卡」两轮识别靠**题号**锚定。旧实现只有一条 `.find`，
 * 遇到下面三种真实卷面结构就会出错：
 *   1. 模型把「十二」原样输出，规范化后与「12」不相等 → 整题被判「答题卡缺答」；
 *   2. 原卷 `12`（一道大题）对答题卡 `12(1)`/`12(2)`（两个空）→ 只配一条，其余静默丢失；
 *   3. 同一份卷子同时有 `3` 与 `3(2)` → 主号兜底会把 `3` 的作答抢给 `3(2)`。
 *
 * 对应规则（必须与契约 §2.3 的 6 条一致）：
 *   ① 精确匹配：主号与完整号都相等 → matched / exact；
 *   ② 中文数字：十二 → 12（支持 十 / 十X / X十 / X十Y），转换失败保留原值并在 matchNote 说明；
 *   ③ 小题兜底：只在当前题的主号下兜底 → candidate / sub_question_fallback，
 *      且不得抢走 otherExactNumbers 里已被其他题精确点名的作答；
 *   ④ 多小问：原卷 `12` 面对 `12(1)`/`12(2)`，第一条兜底成 matched，其余进 matchCandidates，
 *      **不得静默丢弃**；
 *   ⑤ 冲突：同一题号在答题卡上有 ≥2 条作答且都被同一题消费 → conflict + 全部候选，不自动选一条；
 *   ⑥ 非字符串 / null / '' → { raw:'', normalized:null, main:'', sub:null }。
 *
 * 纯函数模块：不读环境变量、不碰网络、不写日志，便于单测钉死。
 */

/** 全角 → 半角、去掉「第 / 题 / 、 / ．」与所有空白。**不剥括号**（§2.3 签名注释） */
function normalizeQuestionNumber(value) {
  return String(value == null ? '' : value)
    .trim()
    // 全角 ASCII（！-～）→ 半角
    .replace(/[\uff01-\uff5e]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    // 全角空格（U+3000）不在上面的区间里，单独处理；\s 只覆盖 ASCII 空白
    .replace(/\u3000/g, '')
    .replace(/第|题|、|．|\s/gi, '')
}

const CN_DIGITS = {
  零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5,
  六: 6, 七: 7, 八: 8, 九: 9,
}

/**
 * 中文数字 → 阿拉伯数字（契约 §2.3 规则 2）。
 * 支持：`十`→10、`十二`→12、`二十`→20、`二十三`→23、`一`→1。
 * 超出该语法（如 `一百二十三`、`十二三`）或含未知字符 → 返回 null，
 * 由调用方保留原值并说明，**不做字符串相似度猜测**。
 */
function chineseNumberToArabic(text) {
  if (typeof text !== 'string' || !text) return null
  if (/^\d+$/.test(text)) return String(Number(text))
  if (!/^[零一二两三四五六七八九十]+$/.test(text)) return null

  const tenIndex = text.indexOf('十')
  if (tenIndex === -1) {
    // 纯个位串（「一」「二」）：只接受单个数字字符，多位如「一二」语法不成立
    if (text.length !== 1) return null
    const digit = CN_DIGITS[text]
    return digit === undefined ? null : String(digit)
  }
  if (text.indexOf('十', tenIndex + 1) !== -1) return null // 「十十」不成立

  const head = text.slice(0, tenIndex)
  const tail = text.slice(tenIndex + 1)
  // 「十」本身读作 10（必须返回字符串：规范题号一律是字符串）
  if (!head && !tail) return '10'
  // 前导「十」（「十二」）隐含 1×10；「二十」的 head 才是「二」
  let tens = 1
  let ones = 0
  if (head) {
    if (head.length !== 1 || CN_DIGITS[head] === undefined || CN_DIGITS[head] === 0) return null
    tens = CN_DIGITS[head]
  }
  if (tail) {
    if (tail.length !== 1 || CN_DIGITS[tail] === undefined) return null
    ones = CN_DIGITS[tail]
  }
  return String(tens * 10 + ones)
}

/**
 * 规范化后的完整号。
 *
 * 与旧版 `normQuestionNumber` 的差别只有一处：补上中文数字转换。
 * 「十二」→「12」，「十二(1)」→「12(1)」。转换不了的部分**原样保留**
 * （例如「十二三」仍是「十二三」），并置 `converted:false`，由匹配层写进 matchNote。
 */
function parseQuestionNumber(value) {
  const raw = value == null ? '' : String(value).trim()
  const base = normalizeQuestionNumber(value)
  if (!base) {
    return { raw: raw || '', normalized: null, main: '', sub: null, converted: true }
  }

  // 主号段 = 首个连续的「阿拉伯数字或中文数字」串；后面可能紧跟 (1)(2) 小题
  const mainMatch = base.match(/^[0-9零一二两三四五六七八九十]+/)
  if (!mainMatch) {
    // 「(1)」这种没有主号的写法：结构解析不出主号，按契约返回 normalized=null
    return { raw: raw || '', normalized: null, main: '', sub: null, converted: true }
  }
  const rawMain = mainMatch[0]
  const main = chineseNumberToArabic(rawMain)
  if (main === null) {
    // 中文数字语法不成立：保留原值，标记未转换
    const restRaw = base.slice(rawMain.length)
    return {
      raw: raw || '',
      normalized: base,
      main: '',
      sub: extractSubPath(restRaw),
      converted: false,
    }
  }

  const rest = base.slice(rawMain.length)
  const sub = extractSubPath(rest)
  const normalized = sub === null ? main : `${main}(${sub.split('|').join(')(')})`
  return { raw: raw || '', normalized, main, sub, converted: true }
}

/** 从主号之后的部分取小题路径：'(1)'→'1'，'(1)(2)'→'1|2'，无括号→null */
function extractSubPath(rest) {
  if (typeof rest !== 'string' || !rest) return null
  const groups = []
  const re = /\(([0-9零一二两三四五六七八九十]+)\)/g
  let matched
  while ((matched = re.exec(rest)) !== null) {
    const part = chineseNumberToArabic(matched[1])
    groups.push(part === null ? matched[1] : part)
  }
  return groups.length > 0 ? groups.join('|') : null
}

/** 主号 = 首段连续数字（'12(1)'→'12'、'3-2'→'3'）；识别不出返回 '' */
function mainQuestionNumber(value) {
  return parseQuestionNumber(value).main
}

/** 小题路径（'12(1)'→'1'、'12(1)(2)'→'1|2'）；无括号或题号不可用返回 null */
function subQuestionPath(value) {
  return parseQuestionNumber(value).sub
}

/** 是否为「有主号、没有小题」的裸主号写法（原卷 '3' 这种） */
function hasSubPath(parsed) {
  return typeof parsed.sub === 'string' && parsed.sub !== ''
}

/**
 * @param {object} question 原卷题目（读 questionNumber）
 * @param {Array}  answers  答题卡作答数组（读 questionNumber）
 * @param {Set}    used     按**作答对象**记账的已消费集合（沿用 v1 语义）
 * @param {Set}    otherExactNumbers 原卷里**其他**题目的精确题号（规范化后），兜底时用来避让
 * @returns {{ answer, matchStatus, matchMethod, matchNote, candidates }}
 */
function matchAnswerToQuestion(question, answers, used, otherExactNumbers = new Set()) {
  const list = Array.isArray(answers) ? answers : []
  const consumed = used instanceof Set ? used : new Set()
  const parsed = parseQuestionNumber(question && question.questionNumber)
  const qMain = parsed.main
  const qSub = hasSubPath(parsed) ? parsed.sub : null

  if (!parsed.normalized || !qMain) {
    return {
      answer: null,
      matchStatus: 'unmatched_number',
      matchMethod: 'none',
      matchNote: '这道题的题号没认出来，无法确定答题卡上是哪一条作答',
      candidates: [],
    }
  }

  const converted = list.map(a => ({ a, p: parseQuestionNumber(a && a.questionNumber) }))
  const withSameMain = converted.filter(entry => entry.p.main && entry.p.main === qMain)

  // ① 精确匹配：主号与完整号都相等（'"12" ↔ "12"'、'"12(1)" ↔ "12(1)"'）
  // 注意 `.find` 拿到的是 `{a, p}` 包装体，必须取 `.a` 才是作答对象
  const exactEntry = (qSub === null
    ? withSameMain.find(entry => !consumed.has(entry.a) && !hasSubPath(entry.p))
    : withSameMain.find(entry => !consumed.has(entry.a) && entry.p.sub === qSub)) || null
  let answer = exactEntry ? exactEntry.a : null
  let matchMethod = answer ? 'exact' : 'none'

  // ③ 小题兜底：只在当前题的主号下兜底，且不得抢走别的题已精确点名的作答
  if (!answer) {
    const fallback = withSameMain.find(entry => !consumed.has(entry.a)
      && !otherExactNumbers.has(entry.p.normalized))
    if (fallback) {
      answer = fallback.a
      matchMethod = 'sub_question_fallback'
    }
  }

  if (!answer) {
    return {
      answer: null,
      matchStatus: 'missing_answer',
      matchMethod: 'none',
      matchNote: '答题卡上没找到这个题号的作答',
      candidates: [],
    }
  }

  // ⑤ 冲突判定：同一规范化题号在答题卡上有 ≥2 条作答、且都被这道题消费 → 不自动选定。
  // 注意必须带 `p.normalized` 存在性判断：题号认不出来的作答（normalized 为 null）
  // 不能和本题混成一堆，否则一条「看不清题号」的作答会把整题误报成冲突。
  // 「锚定题号」：精确匹配用本题题号；小题兜底时用**被选中那条作答**的题号——
  // 兜底选中 12(1) 后，若答题卡上有两条 12(1)，那依然是同号重复，必须判冲突。
  const anchorNumber = matchMethod === 'sub_question_fallback'
    ? parseQuestionNumber(answer && answer.questionNumber).normalized
    : parsed.normalized
  const sameNumber = converted
    .filter(entry => entry.p.normalized && entry.p.normalized === anchorNumber)
    .map(entry => entry.a)
  const duplicateExtras = sameNumber.filter(a => a !== answer && !consumed.has(a))

  // 小题兜底时，同一大题下的其余作答也必须露面：原卷只有 12、答题卡是 12(1)/12(2)，
  // 只回 ["甲"] 会让复核界面看不到「乙」，用户就永远不知道还有一条候选可校。
  // 注意「同大题不同小问」不是冲突——冲突只由上面的同号重复（duplicateExtras）触发，
  // 否则 12 会被误标成 conflict，把一条正常的兜底对应变成「无法确定」。
  const fallbackExtras = matchMethod === 'sub_question_fallback'
    ? withSameMain
      .filter(entry => !consumed.has(entry.a)
        && entry.a !== answer
        && !otherExactNumbers.has(entry.p.normalized))
      .map(entry => entry.a)
    : []

  consumed.add(answer)
  const candidates = matchMethod === 'sub_question_fallback'
    ? [answer, ...fallbackExtras]
    : [answer, ...duplicateExtras]

  if (duplicateExtras.length > 0) {
    // 冲突的候选只列同号重复的那几条：把同大题别的小问混进来会让「选哪条」这件事失真
    const conflictCandidates = [answer, ...duplicateExtras]
    return {
      answer,
      matchStatus: 'conflict',
      matchMethod,
      matchNote: `答题卡上题号 ${parsed.normalized} 有 ${conflictCandidates.length} 条作答，无法确定哪一条是本题的作答，请人工选择`,
      candidates: conflictCandidates,
    }
  }

  const numberingNote = parsed.converted ? '' : `题号「${parsed.raw}」不是可识别的数字写法，已按原文保留`
  const note = matchMethod === 'sub_question_fallback'
    ? (numberingNote
        ? `${numberingNote}；题号写法与原卷不完全一致，按同一大题的小题兜底对应，请核对`
        : '题号写法与原卷不完全一致，已按同一大题的小题兜底对应，请核对')
    : numberingNote

  return {
    answer,
    matchStatus: matchMethod === 'sub_question_fallback' ? 'candidate' : 'matched',
    matchMethod,
    matchNote: note,
    candidates,
  }
}

/**
 * 把匹配结果里的候选作答摊平成对外字段（契约 §2.1 matchCandidates）。
 * 只回传作答侧的质量提示，绝不回落到原卷轮的值（§2.4）。
 */
function toMatchCandidates(candidates) {
  if (!Array.isArray(candidates)) return []
  return candidates.map(a => ({
    questionNumber: a && a.questionNumber ? a.questionNumber : null,
    studentAnswer: a && typeof a.studentAnswer === 'string' ? a.studentAnswer : '',
    pageNumber: a && Number.isInteger(a.pageNumber) && a.pageNumber > 0 ? a.pageNumber : null,
    confidence: a && typeof a.confidence === 'number' && Number.isFinite(a.confidence)
      && a.confidence >= 0 && a.confidence <= 1
      ? a.confidence
      : null,
    note: a && typeof a.note === 'string' ? a.note : '',
  }))
}

module.exports = {
  normalizeQuestionNumber,
  mainQuestionNumber,
  subQuestionPath,
  parseQuestionNumber,
  matchAnswerToQuestion,
  toMatchCandidates,
  chineseNumberToArabic,
}
