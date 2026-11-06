/**
 * aiWrongAnswerPaired — 「答题卡 + 原卷」双来源识别的核心不变量
 *
 * 这条路线的全部意义在于**物理隔离两轮输入**：
 *   第一轮只喂原卷 → 出题目与参考答案；
 *   第二轮只喂答题卡 → 出学生作答；
 *   服务端按题号把两边锚定。
 * 一旦哪一轮混进了对方的图片，模型就会把学生的作答当成题干文字、
 * 或把印刷体答案当学生答案——这正是单批识别最典型的错法，也是本文件要钉死的回归点。
 *
 * axios 用 require.cache 桩替换，绝不产生真实网络请求；上游响应按轮次排队喂入。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const axiosCalls = []
/** 上游响应队列：第 N 次调用取第 N 条；队列空时复用最后一条 */
let providerQueue = ['{"questions":[]}']

const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    const content = providerQueue.length > 1 ? providerQueue.shift() : providerQueue[0]
    return {
      data: {
        model: 'deepseek-flash',
        choices: [{ message: { content } }],
        usage: {},
      },
    }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

// 必须在 require index.js 之前设置：dotenv 不覆盖已存在的环境变量
process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy'

// 令牌文件改指临时目录：测试不读取真实配对令牌（C-02）
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-paired-')),
  'local'
)

const app = require('../src/index.js')
const { loadOrCreateLocalToken } = require('../src/middleware/auth.js')
const { LIMITS } = require('../src/utils/aiLimits.js')

const TOKEN = loadOrCreateLocalToken()
const MB = 1024 * 1024

/** 生成恰好 decodedBytes 字节的合法 PNG data URL */
function pngDataUrl(decodedBytes, seed = 7) {
  return `data:image/png;base64,${Buffer.alloc(decodedBytes, seed).toString('base64')}`
}

/** 把一条上游 JSON 响应压成单行内容 */
function upstream(obj) {
  return JSON.stringify(obj)
}

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

function post(base, path_, body, { auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (auth) headers.Authorization = `Bearer ${TOKEN}`
  return fetch(base + path_, { method: 'POST', headers, body: JSON.stringify(body) })
}

function scanPaired(base, { originImages, sheetImages, subject = '数学', ...rest } = {}) {
  const payload = { subject }
  if (originImages) payload.originImages = originImages
  if (sheetImages) payload.sheetImages = sheetImages
  return post(base, '/api/ai/wrong-answer-paired', payload, rest)
}

function reset({ queue, calls = true } = {}) {
  if (calls) axiosCalls.length = 0
  if (queue) providerQueue = queue
}

/** 某一轮请求里携带的图片 data URL 列表 */
function imagesInCall(call) {
  const content = call?.body?.messages?.[1]?.content
  if (!Array.isArray(content)) return []
  return content.filter((part) => part.type === 'image_url').map((part) => part.image_url.url)
}

/* ── 认证前置 ──────────────────────────────────────────────────── */

test('未带令牌的配对识别请求返回 401（认证仍前置，不触发上游）', async () => {
  reset({ queue: [upstream({ questions: [] })] })
  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
      auth: false,
    })
    assert.equal(res.status, 401)
    assert.equal((await res.json()).code, 'AUTH_REQUIRED')
  })
  assert.equal(axiosCalls.length, 0, '未认证请求不得触达上游')
})

/* ── 两轮隔离：本功能的核心不变量 ─────────────────────────────── */

test('两轮各看一类图：第一轮只有原卷、第二轮只有答题卡，且题目与作答各来自对应轮', async () => {
  const originImages = [pngDataUrl(2048, 1), pngDataUrl(2048, 2)]
  const sheetImages = [pngDataUrl(2048, 3)]
  reset({
    queue: [
      upstream({
        questions: [{
          index: 1,
          questionNumber: '1',
          pageNumber: 1,
          questionType: 'choice',
          questionText: '下列说法正确的是（ ）',
          options: ['A. 甲', 'B. 乙', 'C. 丙', 'D. 丁'],
          correctAnswer: 'B',
          maxScore: 2,
          explanation: '略',
          tags: ['测试'],
          confidence: 0.9,
        }],
      }),
      upstream({
        answers: [{
          questionNumber: '1',
          pageNumber: 1,
          studentAnswer: 'C',
          correctionText: '红笔改为 B',
          note: '',
          confidence: 0.88,
        }],
      }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, { originImages, sheetImages })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    assert.equal(body.success, true)

    const [q] = body.data.questions
    // 题干只可能来自第一轮、作答只可能来自第二轮
    assert.equal(q.questionText, '下列说法正确的是（ ）')
    assert.deepEqual(q.options, ['A. 甲', 'B. 乙', 'C. 丙', 'D. 丁'])
    assert.equal(q.correctAnswer, 'B')
    assert.equal(q.studentAnswer, 'C')
    assert.equal(q.correctionText, '红笔改为 B')
    assert.equal(q.questionNumber, '1')
    assert.equal(q.pageNumber, 1)
    assert.equal(q._source, 'original')
    assert.equal(q.matchStatus, 'matched')
    assert.equal(body.data.mode, 'answer_sheet')
    assert.equal(body.data.matchedCount, 1)
  })

  assert.equal(axiosCalls.length, 2, '两轮各一次上游调用')
  // 第一轮：只喂原卷。若答题卡图混进来，这个断言立刻失败
  const firstRound = imagesInCall(axiosCalls[0])
  assert.equal(firstRound.length, originImages.length)
  assert.deepEqual(firstRound, originImages)
  // 第二轮：只喂答题卡
  const secondRound = imagesInCall(axiosCalls[1])
  assert.equal(secondRound.length, sheetImages.length)
  assert.deepEqual(secondRound, sheetImages)
  // 交叉检查：两轮的图片集合没有任何交集
  for (const url of secondRound) {
    assert.ok(!firstRound.includes(url), '第二轮不得再次携带原卷图片')
  }
})

test('两轮提示词各自禁止对方的内容：原卷轮明说不要学生作答、答题卡轮明说不要题目原文', async () => {
  reset({
    queue: [
      upstream({ questions: [{ index: 1, questionNumber: '1', questionType: 'choice', questionText: '题干', options: ['A. x'], correctAnswer: 'A' }] }),
      upstream({ answers: [{ questionNumber: '1', studentAnswer: 'B' }] }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    assert.equal(res.status, 200)
  })

  const originSystem = axiosCalls[0].body.messages[0].content
  const sheetSystem = axiosCalls[1].body.messages[0].content
  assert.match(originSystem, /不要输出学生的作答/)
  assert.match(sheetSystem, /只读作答，不读题目|不要输出题目原文/)
  // 两轮的输出契约不同：原卷轮要 questions，答题卡轮要 answers
  assert.match(originSystem, /"questions"/)
  assert.match(sheetSystem, /"answers"/)
})

/* ── 题号对应 ─────────────────────────────────────────────────── */

test('题号规范化后对应：全角/「第12题」/多空题号都能配到原卷题目', async () => {
  reset({
    queue: [
      upstream({
        questions: [
          { index: 1, questionNumber: '12', questionType: 'fill', questionText: '填一填', correctAnswer: '甲乙', maxScore: 4 },
          { index: 2, questionNumber: '13', questionType: 'fill', questionText: '再填一填', correctAnswer: '丙', maxScore: 2 },
        ],
      }),
      upstream({
        answers: [
          { questionNumber: '第 12 题', studentAnswer: '甲', pageNumber: 1 },
          { questionNumber: '１３', studentAnswer: '丙丁', pageNumber: 1 },
        ],
      }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))

    const [q12, q13] = body.data.questions
    assert.equal(q12.matchStatus, 'matched')
    assert.equal(q12.studentAnswer, '甲')
    assert.equal(q13.matchStatus, 'matched')
    assert.equal(q13.studentAnswer, '丙丁')
    assert.equal(body.data.matchedCount, 2)
    assert.equal(body.data.unmatchedAnswers.length, 0)
  })
})

test('多空题：原卷 "12" 与答题卡 "12(1)"、原卷 "3(2)" 与答题卡 "3" 都要对上（小题兜底标 candidate 不标 matched）', async () => {
  reset({
    queue: [
      upstream({
        questions: [
          { index: 1, questionNumber: '12', questionType: 'fill', questionText: '填空大题', correctAnswer: '甲乙', maxScore: 4 },
          { index: 2, questionNumber: '3(2)', questionType: 'fill', questionText: '第 3 题第 (2) 问', correctAnswer: '丙', maxScore: 2 },
        ],
      }),
      upstream({
        answers: [
          { questionNumber: '12(1)', studentAnswer: '甲', pageNumber: 1 },
          { questionNumber: '3', studentAnswer: '丙丁', pageNumber: 1 },
        ],
      }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))

    const [q12, q3] = body.data.questions
    // 契约 §2.3 规则③：主号相同但小题号对不上，属「小题兜底」，
    // 只能标 candidate（可能对应）而不能标 matched——「能对上」不等于「确实是同一题」
    assert.equal(q12.matchStatus, 'candidate', '原卷 12 与答题卡 12(1) 属小题兜底，只能标「可能对应」')
    assert.equal(q12.matchMethod, 'sub_question_fallback')
    assert.equal(q12.studentAnswer, '甲')
    assert.equal(q12.answerPageNumber, 1)
    assert.equal(q3.matchStatus, 'candidate', '原卷 3(2) 与答题卡 3 属小题兜底，只能标「可能对应」')
    assert.equal(q3.matchMethod, 'sub_question_fallback')
    assert.equal(q3.studentAnswer, '丙丁')
    assert.equal(body.data.matchedCount, 0, '兜底不算精确匹配')
    assert.equal(body.data.candidateCount, 2)
    assert.equal(body.data.missingAnswerCount, 0)
    assert.equal(body.data.unmatchedAnswers.length, 0)
  })
})

test('主号兜底不许抢别的题点名的作答：原卷同时有 "3(2)" 与 "3"、答题卡只有 "3" 时必须配给第 3 题', async () => {
  reset({
    queue: [
      upstream({
        questions: [
          // "3(2)" 排在前面，主号兜底若贪婪就会把题号为 "3" 的作答抢过来
          { index: 1, questionNumber: '3(2)', questionType: 'fill', questionText: '第 3 题第 (2) 问', correctAnswer: '丙', maxScore: 2 },
          { index: 2, questionNumber: '3', questionType: 'fill', questionText: '第 3 题', correctAnswer: '丁', maxScore: 3 },
        ],
      }),
      upstream({
        answers: [
          { questionNumber: '3', studentAnswer: '丁', pageNumber: 2 },
        ],
      }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))

    const [q32, q3] = body.data.questions
    assert.equal(q3.matchStatus, 'matched', '题号 3 的作答必须配给题干 "3"，不能被 "3(2)" 抢走')
    assert.equal(q3.studentAnswer, '丁')
    assert.equal(q3.answerPageNumber, 2)
    assert.equal(q32.matchStatus, 'missing_answer', '"3(2)" 抢不到作答时应老实标缺答，而不是凭空拿别人的答案')
    assert.equal(q32.studentAnswer, '', '"3(2)" 抢不到作答时应老实留空，而不是凭空拿别人的答案')
    assert.equal(body.data.matchedCount, 1)
    assert.equal(body.data.missingAnswerCount, 1)
    // 这条作答已被第 3 题消费，不该再算成孤儿
    assert.equal(body.data.unmatchedAnswers.length, 0)
  })
})

test('主号不同绝不能互相冒充：原卷 "12" 不认答题卡的 "1(2)"', async () => {
  reset({
    queue: [
      upstream({
        questions: [{ index: 1, questionNumber: '12', questionType: 'fill', questionText: '第 12 题', correctAnswer: '甲' }],
      }),
      upstream({
        answers: [{ questionNumber: '1(2)', studentAnswer: '这是第 1 题第 (2) 问' }],
      }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))

    assert.equal(body.data.questions[0].matchStatus, 'missing_answer')
    assert.equal(body.data.questions[0].studentAnswer, '', '错位的作答绝不能贴到第 12 题上')
    assert.equal(body.data.unmatchedAnswers.length, 1)
    assert.equal(body.data.unmatchedAnswers[0].questionNumber, '1(2)')
  })
})

test('答题卡同一题号有多条作答：标为冲突且不自动选第一条，其余进 unmatchedAnswers 不静默丢弃', async () => {
  reset({
    queue: [
      upstream({
        questions: [{ index: 1, questionNumber: '5', questionType: 'fill', questionText: '第 5 题', correctAnswer: '甲' }],
      }),
      upstream({
        answers: [
          { questionNumber: '5', studentAnswer: '甲（先写的）', pageNumber: 1 },
          { questionNumber: '5', studentAnswer: '乙（划掉重写的）', pageNumber: 1 },
        ],
      }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))

    // 契约 §2.3 规则⑤：同号多条作答时**拒绝猜配**，只给候选交人工选择
    assert.equal(body.data.questions[0].matchStatus, 'conflict')
    assert.equal(body.data.questions[0].studentAnswer, '', '冲突时绝不自动填第一条作答')
    assert.equal(body.data.questions[0].matchMethod, 'exact')
    assert.equal(body.data.conflictCount, 1)
    assert.equal(body.data.questions[0].matchCandidates.length, 2, '两条作答都要作为候选给出')
    assert.deepEqual(
      body.data.questions[0].matchCandidates.map(c => c.studentAnswer).sort(),
      ['甲（先写的）', '乙（划掉重写的）'].sort()
    )
    assert.equal(body.data.unmatchedAnswerCount, 1, '多出来的那条作答必须出现在计数里')
    assert.equal(body.data.unmatchedAnswers.length, 1)
    assert.equal(body.data.unmatchedAnswers[0].studentAnswer, '乙（划掉重写的）')
    assert.match(body.data.unmatchedAnswers[0].reason, /多条作答/)
  })
})

test('答题卡上找不到题号的作答绝不静默丢弃，而是进 unmatchedAnswers', async () => {
  reset({
    queue: [
      upstream({
        questions: [{ index: 1, questionNumber: '1', questionType: 'choice', questionText: '题干', options: ['A. x'], correctAnswer: 'A' }],
      }),
      upstream({
        answers: [
          { questionNumber: '1', studentAnswer: 'A' },
          { questionNumber: '99', studentAnswer: '学生写了但原卷没这题', pageNumber: 2 },
        ],
      }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))

    assert.equal(body.data.questions[0].matchStatus, 'matched')
    assert.equal(body.data.unmatchedAnswers.length, 1)
    const [orphan] = body.data.unmatchedAnswers
    assert.equal(orphan.questionNumber, '99')
    assert.equal(orphan.studentAnswer, '学生写了但原卷没这题')
    assert.match(orphan.reason, /原卷/)
    assert.equal(body.data.unmatchedAnswerCount, 1)
  })
})

test('原卷有题、答题卡没作答 → missing_answer（不记 0 分，也不当成未识别）', async () => {
  reset({
    queue: [
      upstream({
        questions: [{ index: 1, questionNumber: '7', questionType: 'essay', questionText: '解答题', correctAnswer: '要点', maxScore: 8, scorePoints: [{ point: '列式', weight: 4 }, { point: '求解', weight: 4 }] }],
      }),
      upstream({ answers: [{ questionNumber: '8', studentAnswer: '别的题的答案' }] }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    const [q] = body.data.questions
    assert.equal(q.matchStatus, 'missing_answer')
    assert.equal(q.studentAnswer, '')
    assert.match(String(q.matchNote), /答题卡/)
    assert.equal(body.data.missingAnswerCount, 1)
  })
})

test('题号看不清时标 unmatched_number，不瞎猜一个题号把答案贴错地方', async () => {
  reset({
    queue: [
      upstream({
        questions: [{ index: 1, questionNumber: null, questionType: 'choice', questionText: '题号被裁掉的题', options: ['A. x'], correctAnswer: 'A' }],
      }),
      upstream({ answers: [{ questionNumber: '3', studentAnswer: '某人的作答' }] }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    const [q] = body.data.questions
    assert.equal(q.matchStatus, 'unmatched_number')
    assert.equal(q.studentAnswer, '', '题号不可用时不得套用任何作答')
    assert.match(String(q.matchNote), /题号/)
    assert.equal(body.data.unmatchedNumberCount, 1)
  })
})

/* ── 降级与失败路径 ───────────────────────────────────────────── */

test('原卷轮没识别到题目 → 502 ORIGIN_NO_QUESTIONS，且不发起第二轮', async () => {
  reset({ queue: [upstream({ questions: [] })] })
  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    assert.equal(res.status, 502)
    const body = await res.json()
    assert.equal(body.code, 'ORIGIN_NO_QUESTIONS')
    assert.match(body.error, /原卷/)
  })
  assert.equal(axiosCalls.length, 1, '原卷没题就不该浪费一次答题卡识别')
})

test('答题卡轮失败 → 题目仍然返回，全部标成「答题卡缺答」等人工补填', async () => {
  reset({
    queue: [
      upstream({
        questions: [{ index: 1, questionNumber: '1', questionType: 'fill', questionText: '填空', correctAnswer: '甲', maxScore: 2 }],
      }),
      'not-json-at-all',
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, '作答轮失败不应丢掉整轮题目')
    assert.equal(body.data.sheetFailed, true)
    const [q] = body.data.questions
    assert.equal(q.questionText, '填空')
    assert.equal(q.matchStatus, 'missing_answer')
    assert.match(String(q.matchNote), /答题卡识别失败/)
  })
})

/* ── 限额：与单批识别同一套硬上限 ─────────────────────────────── */

test('原卷与答题卡合计超过 5 张 → 400 TOO_MANY_IMAGES', async () => {
  reset({})
  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024), pngDataUrl(1024), pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024), pngDataUrl(1024), pngDataUrl(1024)],
    })
    assert.equal(res.status, 400)
    const body = await res.json()
    assert.equal(body.code, 'TOO_MANY_IMAGES')
    assert.match(body.error, new RegExp(String(LIMITS.images.maxCount)))
  })
  assert.equal(axiosCalls.length, 0)
})

test('缺少任一批图片 → 400 并在提示里指名是哪一批', async () => {
  reset({})
  await withServer(async (base) => {
    const noSheet = await scanPaired(base, { originImages: [pngDataUrl(1024)] })
    assert.equal(noSheet.status, 400)
    assert.match((await noSheet.json()).error, /答题卡/)

    const noOrigin = await scanPaired(base, { sheetImages: [pngDataUrl(1024)] })
    assert.equal(noOrigin.status, 400)
    assert.match((await noOrigin.json()).error, /原卷/)
  })
  assert.equal(axiosCalls.length, 0)
})

test('单张原卷超过 4MB → 由 validateImages 裁决（错误信息标明批次）', async () => {
  reset({})
  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(LIMITS.images.maxDecodedBytesPerImage + 1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    assert.equal(res.status, 413)
    const body = await res.json()
    assert.match(body.error, /原卷图片/)
  })
  assert.equal(axiosCalls.length, 0)
})

test('合法大图不再被 64KB 字段上限或 body parser 拦：1MB 原卷可进入上游', async () => {
  reset({
    queue: [
      upstream({ questions: [{ index: 1, questionNumber: '1', questionType: 'choice', questionText: '题干', options: ['A. x'], correctAnswer: 'A' }] }),
      upstream({ answers: [{ questionNumber: '1', studentAnswer: 'B' }] }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1 * MB, 11)],
      sheetImages: [pngDataUrl(1 * MB, 22)],
    })
    const body = await res.json()
    assert.notEqual(res.status, 413, `合法大图不应是 413：${JSON.stringify(body)}`)
    assert.equal(res.status, 200, JSON.stringify(body))
  })
  assert.equal(axiosCalls.length, 2, '两批合法大图都必须真的进入上游调用')
})

/* ── 输出卫生 ─────────────────────────────────────────────────── */

test('上游返回畸形内容时不回显原文，也不写进错误日志', async () => {
  const sentinel = 'PAIRED_PROVIDER_SENTINEL'
  reset({ queue: [`not-json ${sentinel}`] })

  const logged = []
  const originalError = console.error
  console.error = (...args) => logged.push(args.map(String).join(' '))
  try {
    await withServer(async (base) => {
      const res = await scanPaired(base, {
        originImages: [pngDataUrl(1024)],
        sheetImages: [pngDataUrl(1024)],
      })
      const body = await res.json()
      assert.equal(res.status, 502)
      assert.equal(body.code, 'AI_OUTPUT_INVALID')
      assert.doesNotMatch(JSON.stringify(body), new RegExp(sentinel))
    })
  } finally {
    console.error = originalError
  }
  assert.doesNotMatch(logged.join('\n'), new RegExp(sentinel))
})
