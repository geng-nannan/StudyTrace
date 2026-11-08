/**
 * aiScanContract — 错题扫描契约 v2 的**端到端不变量**（SC-03 / SC-08 / SC-09 / SC-13 / SC-14 / A01 / A11）
 *
 * 这个文件只钉「无论模型输出什么，响应都不许违反」的几条：
 *   1) 未判定 ≠ 判错——isCorrect 为 null 时 score/scoreRate/verdict 必须一起为 null，
 *      绝不允许出现「对错未知但得 0 分」（A01）；
 *   2) 配对模式的「参考要点补全重试」只许补结构，**禁止写回任何判分字段**——旧实现
 *      正是在这里 Object.assign 出一个凭空的对错结论（SC-03）；
 *   3) 批次号/题号/上限校验必须真的生效，越界给稳定错误码而不是 500（A11）。
 *
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const axiosCalls = []
/** 上游响应队列：第 N 次调用取第 N 条；队列空时复用最后一条 */
let providerQueue = ['{"questions":[]}']
/** 置为 'timeout' 时桩直接抛超时，用来验证 AI_TIMEOUT 契约 */
let failMode = null

const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    if (failMode === 'timeout') {
      const err = new Error('timeout of 60000ms exceeded')
      err.code = 'ECONNABORTED'
      throw err
    }
    const content = providerQueue.length > 1 ? providerQueue.shift() : providerQueue[0]
    return { data: { model: 'deepseek-flash', choices: [{ message: { content } }], usage: {} } }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

// 两个 Key 必须是**不同**的假值：相同值会被 KeyPool 去重成单个 slot，
// 那个 slot 一旦进入冷却，后续用例就没有可轮换的 Key 了。
process.env.DEEPSEEK_API_KEY = 'test-key-dummy-a'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy-b'
// 上游重试设为 0：桩是即时失败，重试只会让 keyPool.acquire 排队等 120s，
// 既拖慢门禁又引入与断言无关的不确定性。单次尝试足以验证错误码契约。
process.env.AI_UPSTREAM_MAX_RETRIES = '0'
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-scancontract-')),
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

const upstream = obj => JSON.stringify(obj)

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

function post(base, path_, body, { auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (auth) headers.Authorization = `Bearer ${TOKEN}`
  return fetch(base + path_, { method: 'POST', headers, body: JSON.stringify(body) })
}

const scanSingle = (base, images, subject = '数学') =>
  post(base, '/api/ai/wrong-answer', { subject, images })

const scanPaired = (base, { originImages, sheetImages, subject = '数学' } = {}) =>
  post(base, '/api/ai/wrong-answer-paired', { subject, originImages, sheetImages })

function reset({ queue, calls = true } = {}) {
  if (calls) axiosCalls.length = 0
  if (queue) providerQueue = queue
  failMode = null
}

// ── A01：未判定必须是整体三态一致 ──────────────────────────────────

test('单卷：模型没给判定时，isCorrect/score/scoreRate/verdict 必须一起为空', async () => {
  reset({
    queue: [upstream({
      batchId: 'ignored',
      questions: [{
        index: 1,
        questionNumber: '1',
        questionType: 'choice',
        questionText: '下列说法正确的是',
        options: ['A. 甲', 'B. 乙'],
        studentAnswer: 'A',
        correctAnswer: 'B',
        // 故意不给 isCorrect / score：模型这一题没判定
      }],
    })],
  })

  await withServer(async (base) => {
    const res = await scanSingle(base, [pngDataUrl(1024)])
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))

    const q = body.data.questions[0]
    assert.equal(q.isCorrect, null, '没判定就是 null，不是 false')
    assert.equal(q.score, null, '没判定就不能给 0 分')
    assert.equal(q.scoreRate, null)
    assert.equal(q.verdict, null)
    assert.notEqual(q.isCorrect, false, 'A01：绝不能把未判定回填成「判错」')
    // 于是这道题不该被算进错题
    assert.equal(body.data.wrongCount, 0, '未判定的题不得计入 wrongCount')
    assert.equal(body.data.correctCount, 0)
  })
})

test('单卷：模型明确判错时才允许出现 false / 0 分', async () => {
  reset({
    queue: [upstream({
      questions: [{
        index: 1,
        questionNumber: '1',
        questionType: 'choice',
        questionText: '下列说法正确的是',
        correctAnswer: 'B',
        studentAnswer: 'A',
        isCorrect: false,
        score: 0,
        maxScore: 2,
      }],
    })],
  })

  await withServer(async (base) => {
    const res = await scanSingle(base, [pngDataUrl(1024)])
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    const q = body.data.questions[0]
    assert.equal(q.isCorrect, false)
    assert.equal(q.score, 0)
    assert.equal(body.data.wrongCount, 1)
  })
})

test('单卷：响应带 schemaVersion/promptVersion/稳定 questionId（SC-14 可追溯）', async () => {
  reset({
    queue: [upstream({
      questions: [{
        index: 1, questionNumber: '1', questionType: 'fill',
        questionText: '填空', correctAnswer: '甲', isCorrect: true,
      }],
    })],
  })

  await withServer(async (base) => {
    const body = await (await scanSingle(base, [pngDataUrl(1024)])).json()
    assert.equal(body.data.schemaVersion, 2)
    assert.equal(body.data.promptVersion, 'scan-v2')
    assert.match(body.data.batchId, /^batch_/)
    assert.equal(body.data.questions[0].questionId, `${body.data.batchId}-q-1`)
    assert.equal(body.data.recognitionStatus, 'completed')
  })
})

// ── SC-03：配对模式不评分 ─────────────────────────────────────────

test('配对：参考得分点不得被当成失分，判分字段必须整体为空', async () => {
  reset({
    queue: [
      upstream({
        questions: [{
          index: 1,
          questionNumber: '18',
          questionType: 'essay',
          questionText: '解方程',
          correctAnswer: 'x = 3',
          maxScore: 8,
          answerSource: 'paper_printed',
          // 原卷上印着的参考评分要点（旧实现把它当成了学生的失分点）
          scorePoints: [
            { point: '移项正确', weight: 2 },
            { point: '合并同类项', weight: 2 },
            { point: '得出 x = 3', weight: 4 },
          ],
        }],
      }),
      upstream({
        answers: [{ questionNumber: '18', studentAnswer: 'x = 3', pageNumber: 2, confidence: 0.9 }],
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

    const q = body.data.questions[0]
    // 核心回归：旧实现这里会输出 isCorrect:false? / score:0 / scoreRate:0 / verdict:'weak'
    assert.equal(q.isCorrect, null, '配对模式只看对应关系，不判对错')
    assert.equal(q.score, null, 'score 必须是 null 而不是 0')
    assert.equal(q.scoreRate, null)
    assert.equal(q.verdict, null)
    assert.deepEqual(q.scorePoints, [], 'scorePoints 是「学生得分点」，配对阶段必须为空')
    assert.equal(q.gradingStatus, 'not_requested')
    assert.equal(q.gradingFailed, false)
    assert.equal(body.data.gradingFailedCount, 0)

    // 参考要点要单独、完整地保留（含权重），供人工核对时对照
    assert.equal(q.referencePoints.length, 3)
    assert.deepEqual(q.referencePoints.map(p => p.weight), [2, 2, 4])
    assert.equal(q.referencePoints[0].point, '移项正确')
    assert.equal(q.answerSource, 'paper_printed', '参考答案来源必须如实标注')

    // 对应关系本身仍然成立
    assert.equal(q.matchStatus, 'matched')
    assert.equal(q.studentAnswer, 'x = 3')
    assert.equal(q.answerPageNumber, 2)
    assert.equal(q.studentConfidence, 0.9)
    assert.equal(body.data.matchedCount, 1)
    assert.equal(body.data.schemaVersion, 2)
    assert.equal(body.data.mode, 'answer_sheet')
  })
})

test('配对：参考要点补全重试只补结构，绝不写回判分字段（SC-03 回归）', async () => {
  reset({
    queue: [
      // 第一轮原卷：essay 但漏了 scorePoints → 触发补全重试
      upstream({
        questions: [{
          index: 1, questionNumber: '19', questionType: 'essay',
          questionText: '证明题', correctAnswer: '由勾股定理可得', maxScore: 6,
        }],
      }),
      // 第二轮答题卡
      upstream({ answers: [{ questionNumber: '19', studentAnswer: '因为 a²+b²=c²', pageNumber: 1 }] }),
      // 重试原卷轮：这次给了参考要点
      upstream({
        questions: [{
          index: 1, questionNumber: '19', questionType: 'essay',
          questionText: '证明题', correctAnswer: '由勾股定理可得', maxScore: 6,
          scorePoints: [{ point: '写出勾股定理', weight: 3 }, { point: '得出结论', weight: 3 }],
        }],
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

    const q = body.data.questions[0]
    assert.equal(q.referencePoints.length, 2, '重试应当把参考要点补上')
    assert.deepEqual(q.referencePoints.map(p => p.point), ['写出勾股定理', '得出结论'])

    // 关键：重试之后，判分字段必须**依然**是空的。
    // 旧实现用 Object.assign(question, { isCorrect: normalized.isCorrect, score, ... })
    // 把「待人工核对」变成了一个凭空的对错结论。
    assert.equal(q.isCorrect, null, '重试不得写回判定')
    assert.equal(q.score, null, '重试不得写回分数')
    assert.equal(q.scoreRate, null)
    assert.equal(q.verdict, null)
    assert.deepEqual(q.scorePoints, [])
    assert.equal(q.gradingStatus, 'not_requested')
    assert.equal(q.gradingFailed, false)
  })
})

test('配对：答题卡识别失败时不得编造作答，也不得因此判对错', async () => {
  reset({
    queue: [
      upstream({
        questions: [{ index: 1, questionNumber: '1', questionType: 'fill', questionText: '填空', correctAnswer: '甲' }],
      }),
      upstream({ answers: [] }),
    ],
  })

  await withServer(async (base) => {
    const body = await (await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })).json()

    const q = body.data.questions[0]
    assert.equal(q.studentAnswer, '')
    assert.equal(q.isCorrect, null)
    assert.equal(q.score, null)
    assert.equal(q.matchStatus, 'missing_answer')
  })
})

// ── SC-09：输出校验与上限 ────────────────────────────────────────

test('单卷：模型返回非 JSON 时给稳定错误码而不是 500', async () => {
  reset({ queue: ['这不是 JSON'] })
  await withServer(async (base) => {
    const res = await scanSingle(base, [pngDataUrl(1024)])
    assert.equal(res.status, 502)
    const body = await res.json()
    assert.equal(body.code, 'AI_OUTPUT_INVALID')
  })
})

test('单卷：questions 不是数组时给 AI_OUTPUT_INVALID', async () => {
  reset({ queue: [upstream({ questions: 'nope' })] })
  await withServer(async (base) => {
    const res = await scanSingle(base, [pngDataUrl(1024)])
    assert.equal(res.status, 502)
    assert.equal((await res.json()).code, 'AI_OUTPUT_INVALID')
  })
})

test('单卷：超过 60 题的输出被截断而不是整批失败', async () => {
  const many = Array.from({ length: 70 }, (_, i) => ({
    index: i + 1, questionNumber: String(i + 1), questionType: 'choice',
    questionText: `第 ${i + 1} 题`, correctAnswer: 'A', isCorrect: true,
  }))
  reset({ queue: [upstream({ questions: many })] })
  await withServer(async (base) => {
    const res = await scanSingle(base, [pngDataUrl(1024)])
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    assert.equal(body.data.questions.length, 60)
    assert.equal(body.data.totalQuestions, 60)
  })
})

test('配对：原卷与答题卡解码后合计超限 → 413 IMAGES_TOO_LARGE_TOTAL', async () => {
  reset({ queue: [upstream({ questions: [] })] })
  await withServer(async (base) => {
    // 每组 7MB：各自都在 12MB 的单组上限内，但合计 14MB 超过合并上限。
    // 尺寸上限受两个约束夹住：解码合计要 > 12MB，base64 后的 JSON body 又要 < express 的 20mb。
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(4 * MB, 1), pngDataUrl(3 * MB, 2)],
      sheetImages: [pngDataUrl(4 * MB, 3), pngDataUrl(3 * MB, 4)],
    })
    assert.equal(res.status, 413)
    const body = await res.json()
    assert.equal(body.code, 'IMAGES_TOO_LARGE_TOTAL')
    assert.match(body.error, /MB/)
    assert.equal(axiosCalls.length, 0, '超限必须在调用上游之前拦下，不能白花钱')
  })
})

test('单卷：图片张数超限 → TOO_MANY_IMAGES', async () => {
  reset({ queue: [upstream({ questions: [] })] })
  await withServer(async (base) => {
    const res = await scanSingle(base, Array.from({ length: LIMITS.images.maxCount + 1 }, () => pngDataUrl(1024)))
    assert.equal(res.status, 413)
    assert.equal((await res.json()).code, 'TOO_MANY_IMAGES')
    assert.equal(axiosCalls.length, 0)
  })
})

// ── SC-13 / A16：错误码契约 ──────────────────────────────────────

test('未认证 → 401 AUTH_REQUIRED（前端据此引导本机配对，而不是改密钥）', async () => {
  reset({ queue: [upstream({ questions: [] })] })
  await withServer(async (base) => {
    const res = await post(base, '/api/ai/wrong-answer', { subject: '数学', images: [pngDataUrl(1024)] }, { auth: false })
    assert.equal(res.status, 401)
    assert.equal((await res.json()).code, 'AUTH_REQUIRED')
  })
})

test('answerSource 必须穿透校验层（SC-05 回归：白名单曾把它整条丢掉）', async () => {
  const origin = {
    questions: [{
      index: 1, questionNumber: '3', questionType: 'essay',
      questionText: '计算', correctAnswer: 'x = 5', maxScore: 4,
      answerSource: 'paper_printed',
      scorePoints: [{ point: '步骤', weight: 4 }],
    }],
  }

  // 单卷：印在卷子上的参考答案不能被降级成「AI 推导」
  reset({ queue: [upstream(origin)] })
  await withServer(async (base) => {
    const body = await (await scanSingle(base, [pngDataUrl(1024)])).json()
    assert.equal(body.data.questions[0].answerSource, 'paper_printed')
  })

  // 配对：同一个字段同样要活着走到响应里
  reset({
    queue: [
      upstream(origin),
      upstream({ answers: [{ questionNumber: '3', studentAnswer: 'x=5' }] }),
    ],
  })
  await withServer(async (base) => {
    const body = await (await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })).json()
    assert.equal(body.data.questions[0].answerSource, 'paper_printed')
  })
})

test('answerSource 非法值 → 回落成 ai_derived 而不是原样透传', async () => {
  reset({
    queue: [upstream({
      questions: [{
        index: 1, questionNumber: '1', questionType: 'fill',
        questionText: '填空', correctAnswer: '甲', isCorrect: true,
        answerSource: 'printed',   // 不在枚举内的自造词
      }],
    })],
  })
  await withServer(async (base) => {
    const body = await (await scanSingle(base, [pngDataUrl(1024)])).json()
    assert.equal(body.data.questions[0].answerSource, 'ai_derived')
  })
})

// ── 结构性不变量 ─────────────────────────────────────────────────

test('配对：任何情况下响应都不出现「isCorrect:false 且 score:0」的组合', async () => {
  reset({
    queue: [
      upstream({
        questions: [
          { index: 1, questionNumber: '1', questionType: 'choice', questionText: '选择', correctAnswer: 'A', score: 0 },
          { index: 2, questionNumber: '2', questionType: 'essay', questionText: '解答', correctAnswer: '乙', score: 0, scorePoints: [{ point: 'p', weight: 1 }] },
        ],
      }),
      upstream({
        answers: [
          { questionNumber: '1', studentAnswer: 'B' },
          { questionNumber: '2', studentAnswer: '丙' },
        ],
      }),
    ],
  })

  await withServer(async (base) => {
    const body = await (await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })).json()

    for (const q of body.data.questions) {
      assert.equal(q.isCorrect, null, `${q.questionNumber} 不应带判定`)
      assert.equal(q.score, null, `${q.questionNumber} 不应带分数`)
      assert.equal(q.gradingStatus, 'not_requested')
      // 这是旧实现的核心错误组合，必须永不出现
      assert.equal(q.isCorrect === false && q.score === 0, false)
    }
  })
})

// ── 缺口反馈回归（后端 4 处必修 + 加严）──────────────────────────────

test('单卷：超量题目被截断时 recognitionStatus 必须是 partial，并回传 recognitionWarnings', async () => {
  const overflow = Array.from({ length: 61 }, (_, i) => ({
    index: i + 1,
    questionNumber: String(i + 1),
    questionType: 'fill',
    questionText: `第 ${i + 1} 题题干`,
    correctAnswer: '甲',
    isCorrect: true,
  }))
  reset({ queue: [upstream({ questions: overflow })] })

  await withServer(async (base) => {
    const res = await scanSingle(base, [pngDataUrl(1024)])
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    // 回归点：旧实现只看 dropped，把「第 61 题被上限挤掉」仍报成 completed
    assert.equal(body.data.questions.length, 60)
    assert.equal(body.data.recognitionStatus, 'partial', '被上限截断也是「少识别了题」，不能显示完成')
    assert.deepEqual(body.data.recognitionWarnings, { truncated: 1, dropped: 0 })
  })
})

test('单卷：评分重试输出未通过校验时保留首轮已校验结果，不把非法字段放进响应', async () => {
  reset({
    queue: [
      // 首轮：essay 但没有 scorePoints/score → 触发重试
      upstream({
        questions: [{
          index: 1,
          questionNumber: '7',
          questionType: 'essay',
          questionText: '第一轮题干（已校验）',
          correctAnswer: 'x = 1',
          maxScore: 6,
        }],
      }),
      // 重试：整批题目不可用（题干与参考答案都空）→ 批级校验失败
      upstream({ questions: [{ index: 1, questionNumber: '7', questionType: 'essay' }] }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanSingle(base, [pngDataUrl(1024)])
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    assert.equal(axiosCalls.length, 2, '评分缺失时应真实发起一次重试')
    const q = body.data.questions[0]
    // 回归点：旧实现直接 buildQuestions(重试 JSON)，越界/缺失字段绕过首轮校验进入响应
    assert.equal(q.questionText, '第一轮题干（已校验）', '重试校验失败时必须保留首轮已校验的题目')
    assert.equal(body.data.totalQuestions, 1)
    assert.equal(q.gradingFailed, true, '首轮评分缺失的事实仍要如实保留')
  })
})

test('配对：原卷超量被截断时 recognitionWarnings 与 partial 状态同源透出', async () => {
  const overflow = Array.from({ length: 61 }, (_, i) => ({
    index: i + 1,
    questionNumber: String(i + 1),
    questionType: 'fill',
    questionText: `原卷第 ${i + 1} 题`,
    correctAnswer: '甲',
  }))
  reset({
    queue: [
      upstream({ questions: overflow }),
      upstream({ answers: [{ questionNumber: '1', studentAnswer: '甲', pageNumber: 1 }] }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    // 回归点：配对接口旧实现只回 recognitionStatus，截断计数只写日志不透出
    assert.equal(body.data.questions.length, 60)
    assert.equal(body.data.recognitionStatus, 'partial')
    assert.deepEqual(body.data.recognitionWarnings, { truncated: 1, dropped: 0 })
  })
})

// ── ST-P0-01：passageText 必须穿过校验层走到响应里 ────────────────

const PASSAGE = '予观夫巴陵胜状，在洞庭一湖。\n「衔远山，吞长江；浩浩汤汤，横无际涯。」\n\nThe passage (from Fan Zhongyan) says: “Xian Yuan Shan, Tun Chang Jiang”.'

test('单卷：阅读材料原文必须原样出现在响应里（换行/标点不丢，且不复制题干）', async () => {
  reset({
    queue: [upstream({
      questions: [
        {
          index: 1, questionNumber: '1', questionType: 'essay',
          questionText: '概括本文景物特点。', passageText: PASSAGE,
          correctAnswer: '气象万千', maxScore: 4,
        },
        {
          index: 2, questionNumber: '2', questionType: 'fill',
          questionText: '2 + 2 = ?', correctAnswer: '4',
        },
      ],
    })],
  })

  await withServer(async (base) => {
    const body = await (await scanSingle(base, [pngDataUrl(1024)])).json()
    const [withPassage, withoutPassage] = body.data.questions
    assert.equal(withPassage.passageText, PASSAGE,
      '材料原文必须逐字保留：校验层曾丢掉该字段，响应里恒为空串')
    assert.notEqual(withPassage.passageText, withPassage.questionText, '不得拿题干冒充材料')
    assert.equal(withoutPassage.passageText, '', '无材料题目必须是空串')
  })
})

test('单卷：材料只有空白时收敛为空串，不落成题干', async () => {
  reset({
    queue: [upstream({
      questions: [{ index: 1, questionNumber: '1', questionType: 'fill', questionText: '填空题', passageText: '   \n ', correctAnswer: '甲' }],
    })],
  })
  await withServer(async (base) => {
    const body = await (await scanSingle(base, [pngDataUrl(1024)])).json()
    assert.equal(body.data.questions[0].passageText, '')
    assert.equal(body.data.questions[0].questionText, '填空题')
  })
})

test('配对：原卷轮的阅读材料同样必须保留到响应里（每条覆盖题目都带同一份材料）', async () => {
  reset({
    queue: [
      upstream({
        questions: [
          { index: 1, questionNumber: '1', questionType: 'essay', questionText: '概括景物特点。', passageText: PASSAGE, correctAnswer: '气象万千' },
          { index: 2, questionNumber: '2', questionType: 'essay', questionText: '分析作者情感。', passageText: PASSAGE, correctAnswer: '旷达' },
          { index: 3, questionNumber: '3', questionType: 'fill', questionText: '3 × 3 = ?', correctAnswer: '9' },
        ],
      }),
      upstream({ answers: [{ questionNumber: '1', studentAnswer: '气象万千' }] }),
    ],
  })

  await withServer(async (base) => {
    const body = await (await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })).json()
    const [q1, q2, q3] = body.data.questions
    assert.equal(q1.passageText, PASSAGE, '配对路径曾把材料写成空串（L507 恒为 falsy）')
    assert.equal(q2.passageText, PASSAGE, '同一材料覆盖的每道题都要带全')
    assert.equal(q3.passageText, '', '无材料题目必须是空串')
    assert.notEqual(q1.passageText, q1.questionText, '不得拿题干冒充材料')
  })
})
