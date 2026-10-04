/**
 * aiRequestPayload — 上游请求体断言（ST-PLAN-20260922：模型统一 + thinking 策略）
 *
 * 用 require.cache 桩替换 axios：只记录发往上游的请求体，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

const axiosCalls = []
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    return {
      data: {
        model: 'deepseek-flash',
        choices: [{ message: { content: '{"cards":[],"questions":[]}' } }],
        usage: {},
      },
    }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

// ai.js 在模块加载时读取 Key（dotenv 不覆盖已存在的环境变量，这里给占位值即可）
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

function post(base, path, body) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('结构化端点 /ai/flashcards：关闭 thinking 且使用统一模型', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    await post(base, '/api/ai/flashcards', { noteTitle: '测试', noteContent: '三角形面积公式' })
    assert.equal(axiosCalls.length, 1, '应恰好向上游发起一次请求')
    const { url, body } = axiosCalls[0]
    assert.equal(url.endsWith('/chat/completions'), true)
    assert.equal(body.model, 'deepseek-flash', '模型应统一为 deepseek-flash')
    assert.deepEqual(body.thinking, { type: 'disabled' }, '结构化端点应显式关闭 thinking')
  })
})

test('生成类端点 /ai/quiz：不携带 thinking 参数（保留服务端默认）', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    await post(base, '/api/ai/quiz', { question: '什么是勾股定理？' })
    assert.equal(axiosCalls.length, 1)
    const { body } = axiosCalls[0]
    assert.equal(body.model, 'deepseek-flash')
    assert.equal('thinking' in body, false, '自由文本端点不应显式传 thinking')
  })
})

test('视觉端点 /ai/wrong-answer：不再覆盖 vision 模型，走统一模型', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    await post(base, '/api/ai/wrong-answer', { subject: '数学', images: [PNG_DATA_URL] })
    assert.equal(axiosCalls.length, 1, '应恰好向上游发起一次请求')
    const { body } = axiosCalls[0]
    assert.equal(body.model, 'deepseek-flash', '视觉链路应使用统一模型，而非独立 vision 模型')
    const userContent = body.messages[1].content
    assert.equal(Array.isArray(userContent), true, '多模态请求应为 content 数组')
    assert.equal(userContent.some((part) => part.type === 'image_url'), true, '应包含 image_url 片段')
    assert.deepEqual(body.thinking, { type: 'disabled' }, '错题识别为结构化输出，应关闭 thinking')
  })
})

// ─── E-06：全业务入口的模型统一覆盖 ─────────────────────────────

/**
 * 逐个业务入口断言上游请求体统一使用 deepseek-flash（含图像消息）。
 * 这是覆盖性回归守卫：任何新端点漏配统一模型都会在这里暴露。
 */
/** 每个用例带唯一标记：AI 响应有 10 分钟缓存，复用旧请求体会命中缓存而不发上游 */
const M = 'E06-模型统一覆盖'

const BUSINESS_ENDPOINTS = [
  { path: '/api/ai/quiz', body: { question: `什么是勾股定理？${M}`, context: '', mode: 'explain' } },
  { path: '/api/ai/generate-graph', body: { topic: `力学 ${M}` } },
  { path: '/api/ai/flashcards', body: { noteTitle: '测试', noteContent: `三角形面积公式 ${M}` } },
  { path: '/api/ai/mindmap', body: { noteTitle: '测试', noteContent: `三角形面积公式 ${M}` } },
  { path: '/api/ai/feynman-review', body: { concept: `导数 ${M}`, explanation: '描述变化率', iteration: 0, knownGaps: [] } },
  { path: '/api/ai/wrong-answer', body: { subject: '数学', images: [PNG_DATA_URL], batchTag: M } },
  {
    path: '/api/ai/verify-answer',
    body: { subject: '数学', questionText: `1+1=? ${M}`, studentAnswer: '2', correctAnswer: '2', questionType: 'choice', options: [] },
  },
  {
    path: '/api/ai/regrade',
    body: {
      subject: '数学', questionText: `求三角形面积 ${M}`, studentAnswer: '底乘高', correctAnswer: '底乘高除以二',
      scorePoints: [{ point: '写出公式', weight: 2 }], maxScore: 4,
    },
  },
  {
    path: '/api/ai/generate-exam',
    body: { paperType: 'basic', subject: '数学', questionCount: 5, wrongAnswers: [], knowledgePoints: [], examName: `测试卷 ${M}` },
  },
  { path: '/api/ai/grade-exam', body: { questions: [{ index: 1, questionText: `1+1=? ${M}`, answer: '2', maxScore: 5 }], answers: ['2'] } },
  { path: '/api/ai/weekly-insight', body: { studyData: { reviewCount: 1, tag: M }, weekStart: '2026-09-20' } },
]

test('所有业务 AI 入口的上游请求都使用统一模型 deepseek-flash', async () => {
  for (const { path, body } of BUSINESS_ENDPOINTS) {
    axiosCalls.length = 0
    await withServer(async (base) => { await post(base, path, body) })

    assert.ok(axiosCalls.length >= 1, `${path} 应至少发起一次上游请求`)
    for (const call of axiosCalls) {
      assert.equal(call.body.model, 'deepseek-flash', `${path} 的上游请求模型必须统一`)
    }
  }
})
