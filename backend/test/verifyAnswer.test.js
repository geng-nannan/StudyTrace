/**
 * verifyAnswer — 手动录入单题核验端点
 *
 * 覆盖：
 * - 参数校验（缺题目 / 缺正确答案 → 400，且不触达上游）
 * - 认证前置（无令牌 → 401）
 * - 正常核验：AI 返回结构化结果并归一化（字段缺失给安全默认值）
 * - 幂等去重与 thinking 关闭（走 verify-answer 策略）
 *
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

let nextContent = '{"answerVerified":true,"answerNote":"","isCorrect":false,"explanation":"解析","tags":["标签A"],"errorType":"calculation","confidence":0.9}'
const axiosCalls = []
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    return {
      data: {
        model: 'deepseek-flash',
        choices: [{ message: { content: nextContent } }],
        usage: {},
      },
    }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy'

// 令牌文件改指临时目录：测试不读取真实配对令牌（C-02）
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-')),
  'local'
)

const app = require('../src/index.js')
const { loadOrCreateLocalToken } = require('../src/middleware/auth.js')
const { AI_POLICY } = require('../src/utils/aiPolicy.js')

/** 由临时路径生成/读取，与 app 内部使用的是同一个令牌 */
const TOKEN = loadOrCreateLocalToken()

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

function post(base, body, { auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (auth) headers.Authorization = `Bearer ${TOKEN}`
  return fetch(`${base}/api/ai/verify-answer`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

const VALID_BODY = {
  subject: '数学',
  questionType: 'fill',
  questionText: '若 a+b=3, ab=2, 求 a²+b²',
  studentAnswer: '5',
  correctAnswer: '5',
}

test('策略存在且关闭 thinking（结构化输出）', () => {
  assert.ok(AI_POLICY['verify-answer'], '缺少 verify-answer 策略')
  assert.equal(AI_POLICY['verify-answer'].thinking, 'disabled')
})

test('未带令牌返回 401（认证仍前置）', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await post(base, VALID_BODY, { auth: false })
    assert.equal(res.status, 401)
    assert.equal((await res.json()).code, 'AUTH_REQUIRED')
    assert.equal(axiosCalls.length, 0, '未认证请求不得触达上游')
  })
})

test('缺少题目内容返回 400，且不触达上游', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await post(base, { ...VALID_BODY, questionText: '   ' })
    assert.equal(res.status, 400)
    assert.match((await res.json()).error, /题目/)
    assert.equal(axiosCalls.length, 0)
  })
})

test('缺少正确答案返回 400，且不触达上游', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await post(base, { ...VALID_BODY, correctAnswer: '' })
    assert.equal(res.status, 400)
    assert.match((await res.json()).error, /正确答案/)
    assert.equal(axiosCalls.length, 0)
  })
})

test('正常核验：返回归一化结果，且请求体进入上游一次', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await post(base, VALID_BODY)
    const body = await res.json()
    assert.equal(res.status, 200)
    assert.equal(body.success, true)
    assert.deepEqual(body.result, {
      answerVerified: true,
      answerNote: '',
      isCorrect: false,
      explanation: '解析',
      tags: ['标签A'],
      errorType: 'calculation',
      confidence: 0.9,
    })
    assert.equal(axiosCalls.length, 1, '应恰好调用上游一次')
    // thinking 由策略注入，且请求带上了学生作答与正确答案
    const sent = axiosCalls[0].body
    assert.deepEqual(sent.thinking, { type: 'disabled' })
    assert.equal(sent.model, 'deepseek-flash')
    assert.match(JSON.stringify(sent.messages), /a\+b=3/)
    assert.match(JSON.stringify(sent.messages), /5/)
  })
})

test('AI 返回字段缺失/越界时给出安全默认值', async () => {
  nextContent = '{"isCorrect":"yes","confidence":5,"tags":"not-array","errorType":"unknown"}'
  // 注意：callDeepSeekWithDedupe 按请求体 hash 去重+缓存，各用例题目必须唯一
  const body = { ...VALID_BODY, questionText: `${VALID_BODY.questionText}（越界用例）` }
  await withServer(async (base) => {
    const res = await post(base, body)
    const body2 = await res.json()
    assert.equal(res.status, 200)
    assert.equal(body2.result.isCorrect, false, '非 boolean 的 isCorrect 归为 false')
    assert.equal(body2.result.confidence, 1, 'confidence 应被夹到 [0,1]')
    assert.deepEqual(body2.result.tags, [], '非数组 tags 归为空数组')
    assert.equal(body2.result.errorType, null, '非法 errorType 归为 null')
    assert.equal(body2.result.answerVerified, false)
  })
  nextContent = '{"answerVerified":true,"answerNote":"","isCorrect":false,"explanation":"解析","tags":["标签A"],"errorType":"calculation","confidence":0.9}'
})

test('AI 返回非 JSON 时返回 500 且给出可读提示（不得泄露上游原文）', async () => {
  nextContent = '抱歉，我无法处理这个请求'
  const body = { ...VALID_BODY, questionText: `${VALID_BODY.questionText}（非 JSON 用例）` }
  await withServer(async (base) => {
    const res = await post(base, body)
    const resBody = await res.json()
    assert.equal(res.status, 500)
    assert.match(resBody.error, /AI 核验失败|格式错误/)
    assert.equal(JSON.stringify(resBody).includes('抱歉'), false, '不应回传上游原文')
  })
  nextContent = '{"answerVerified":true,"answerNote":"","isCorrect":false,"explanation":"解析","tags":["标签A"],"errorType":"calculation","confidence":0.9}'
})

test('核验端点受 64KB 字段上限约束（未豁免）', async () => {
  await withServer(async (base) => {
    const res = await post(base, { ...VALID_BODY, questionText: 'x'.repeat(70 * 1024) })
    const body = await res.json()
    assert.equal(res.status, 413)
    assert.equal(body.code, 'PAYLOAD_TOO_LARGE')
  })
})
