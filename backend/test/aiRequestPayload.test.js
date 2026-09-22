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
