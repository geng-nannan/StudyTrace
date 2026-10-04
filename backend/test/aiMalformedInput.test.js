/**
 * aiMalformedInput — 畸形入参必须在业务 try 之前被拦成 400（ST-AUD-006）
 *
 * 现状问题：路由在业务 try 之外对字段做 .trim() / 属性读取，
 *   - verify-answer: `(subject || '未指定').trim()`（subject = {} → TypeError）
 *   - regrade:       `String(p.point || '').trim()`（scorePoints = [null] → TypeError）
 * Express 4 不会把 async handler 的 rejected promise 交给错误中间件，
 * 所以这类畸形入参既不会 400、也不会 500，而是逃逸成 unhandledRejection，
 * 请求一直无响应（只有 180s connect-timeout 兜底）。
 *
 * 验收：畸形字段 → 立即 400；上游调用 0 次；进程无 unhandledRejection。
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

const unhandled = []
process.on('unhandledRejection', (reason) => {
  unhandled.push(reason)
})

const axiosCalls = []
const REGRADE_CONTENT = JSON.stringify({
  scorePoints: [
    { point: '移项正确', hit: 'hit', confident: true, evidence: 'x=1' },
    { point: '得出 x=1', hit: 'hit', confident: true, evidence: 'x=1' },
  ],
})
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    return { data: { model: 'deepseek-flash', choices: [{ message: { content: REGRADE_CONTENT } }] } }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy'

const aiRouter = require('../src/routes/ai.js')

const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

async function withServer(fn) {
  const app = express()
  app.use(express.json({ limit: '12mb' }))
  app.use('/api', aiRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

/** 每个请求自带 1.2s 上限：畸形请求若逃逸成「无响应」，测试快速失败而不是挂死 */
async function post(base, path, body) {
  try {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(1200),
    })
    return { status: res.status, body: await res.json() }
  } catch (err) {
    return { status: `无响应（${err.name}）`, body: null }
  }
}

const VERIFY_VALID = {
  subject: '数学',
  questionType: 'fill',
  questionText: '若 a+b=3, ab=2, 求 a²+b²',
  studentAnswer: '5',
  correctAnswer: '5',
}

const REGRADE_VALID = {
  subject: '数学',
  questionText: '解方程 x+1=2',
  studentAnswer: 'x=1',
  correctAnswer: 'x=1',
  scorePoints: [
    { point: '移项正确', weight: 2 },
    { point: '得出 x=1', weight: 2 },
  ],
  maxScore: 4,
}

/** [端点, 说明, body] —— 全部是「类型不对的字段」，不是合法输入 */
const MALFORMED_CASES = [
  ['/api/ai/verify-answer', 'subject 是对象', { ...VERIFY_VALID, subject: {} }],
  ['/api/ai/verify-answer', 'subject 是数组', { ...VERIFY_VALID, subject: ['数学'] }],
  ['/api/ai/verify-answer', 'questionText 是对象', { ...VERIFY_VALID, questionText: { text: '题' } }],
  ['/api/ai/verify-answer', 'correctAnswer 是数字', { ...VERIFY_VALID, correctAnswer: 5 }],
  ['/api/ai/regrade', 'scorePoints 含 null', { ...REGRADE_VALID, scorePoints: [null] }],
  ['/api/ai/regrade', 'scorePoints 含裸字符串', { ...REGRADE_VALID, scorePoints: ['移项正确'] }],
  ['/api/ai/regrade', '得分点文本是对象', { ...REGRADE_VALID, scorePoints: [{ point: { text: '移项' }, weight: 2 }] }],
  ['/api/ai/regrade', 'subject 是对象', { ...REGRADE_VALID, subject: {} }],
]

test('畸形入参 → 立即 400（不逃逸成无响应）', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    for (const [path, label, body] of MALFORMED_CASES) {
      const res = await post(base, path, body)
      assert.equal(res.status, 400, `${path} 的畸形入参（${label}）必须返回 400，实际 ${res.status}`)
      assert.equal(typeof res.body?.error, 'string', `${label}：应给出可读错误提示`)
    }
  })
  assert.equal(axiosCalls.length, 0, `畸形请求不得触达上游，实际调用 ${axiosCalls.length} 次`)
  assert.equal(unhandled.length, 0, `畸形请求不得产生 unhandledRejection：${unhandled.map(String).join(' | ')}`)
})

test('同一类畸形字段在其他 AI 端点上同样立即 400', async () => {
  axiosCalls.length = 0
  const cases = [
    ['/api/ai/quiz', { question: {} }],
    ['/api/ai/generate-graph', { topic: {} }],
    ['/api/ai/flashcards', { noteContent: {} }],
    ['/api/ai/mindmap', { noteContent: {} }],
    ['/api/ai/feynman-review', { concept: {}, explanation: 'x' }],
    ['/api/ai/wrong-answer', { subject: {}, images: [PNG_DATA_URL] }],
    ['/api/ai/generate-exam', { paperType: 'basic', subject: {} }],
  ]
  await withServer(async (base) => {
    for (const [path, body] of cases) {
      const res = await post(base, path, body)
      assert.equal(res.status, 400, `${path} 收到非字符串字段必须 400，实际 ${res.status}`)
    }
  })
  assert.equal(axiosCalls.length, 0, '畸形请求不得触达上游')
  assert.equal(unhandled.length, 0, '畸形请求不得产生 unhandledRejection')
})

test('合法入参不受影响：verify-answer 与 regrade 正常返回', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const verify = await post(base, '/api/ai/verify-answer', { ...VERIFY_VALID, questionText: '合法入参回归-verify' })
    assert.equal(verify.status, 200, '合法核验请求应成功')
    assert.equal(verify.body.success, true)

    const regrade = await post(base, '/api/ai/regrade', { ...REGRADE_VALID, questionText: '合法入参回归-regrade' })
    assert.equal(regrade.status, 200, '合法精确评分请求应成功')
    assert.equal(regrade.body.success, true)
  })
  assert.equal(unhandled.length, 0, '合法请求不得产生 unhandledRejection')
})
