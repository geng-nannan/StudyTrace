/**
 * modelRoutingInvariant — 模型路由是请求级不变量，环境变量只能用于诊断（C-01）
 *
 * 背景：DEEPSEEK_MODEL 曾直接决定上游请求体里的 model。误设 deepseek-chat 时，
 * 11 个业务入口会真的路由到 deepseek-chat；健康检查只是告警，拦不住。
 *
 * 本文件在 require 之前把 DEEPSEEK_MODEL 设为非目标值，断言上游仍只收到 deepseek-flash。
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

process.env.DEEPSEEK_MODEL = 'deepseek-chat' // 误设：非统一目标
process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy'

/** 上游行为可切换；node --test 在同文件内按顺序执行，故不会互相污染 */
let upstreamMode = 'empty-model' // 'empty-model' | 'throw' | 'echo-chat'
const axiosCalls = []
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    if (upstreamMode === 'throw') throw new Error('upstream timeout')
    const model = upstreamMode === 'echo-chat' ? 'deepseek-chat' : undefined
    return { data: { model, choices: [{ message: { content: '{}' } }] } }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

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

const post = (base, path, body) =>
  fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

const M = 'C01-误配路由守卫'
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

test('误配 DEEPSEEK_MODEL 时，11 个业务入口的上游请求仍只发送 deepseek-flash', async () => {
  upstreamMode = 'echo-chat'
  for (const { path, body } of BUSINESS_ENDPOINTS) {
    axiosCalls.length = 0
    await withServer(async (base) => { await post(base, path, body) })

    assert.ok(axiosCalls.length >= 1, `${path} 应至少发起一次上游请求`)
    for (const call of axiosCalls) {
      assert.equal(call.body.model, 'deepseek-flash', `${path} 的上游请求模型必须固定为统一目标`)
      assert.notEqual(call.body.model, 'deepseek-chat', `${path} 不得因环境变量误设而改路由`)
    }
  }
})

test('上游未回报 servedModel 时判为未核验失败，不得报 success 或 modelMatch', async () => {
  upstreamMode = 'empty-model'
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ai/health?probe=1`)
    const body = await res.json()

    assert.equal(res.status, 503, '无法确认模型一致时不得返回成功')
    assert.equal(body.success, false)
    assert.equal(body.status, 'model_unverified')
    assert.notEqual(body.modelMatch, true, '未探测到 servedModel 时不得声称模型一致')
    assert.match(body.hint, /DEEPSEEK_MODEL/)
  })
})

test('探测抛错时判为未核验失败，不得报 success 或 modelMatch', async () => {
  upstreamMode = 'throw'
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ai/health?probe=1`)
    const body = await res.json()

    assert.equal(res.status, 503)
    assert.equal(body.success, false)
    assert.equal(body.status, 'model_unverified')
    assert.notEqual(body.modelMatch, true)
  })
})

// ⚠️ 顺序约束：本用例会让服务端缓存 servedModel（TTL 10 分钟），因此必须排在
// 上面两个「未核验」用例之后——否则缓存命中会掩盖未核验路径。
test('探测请求本身也发送 deepseek-flash，且以硬性目标为判定基准', async () => {
  upstreamMode = 'echo-chat' // 环境变量与上游同为 deepseek-chat
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ai/health?probe=1`)
    const body = await res.json()

    const probeCall = axiosCalls.find((c) => c.url.endsWith('/chat/completions'))
    assert.ok(probeCall, '探测应向上游发起一次请求')
    assert.equal(probeCall.body.model, 'deepseek-flash', '探测请求必须指向硬性目标')

    // 上游实际服务 deepseek-chat：即便环境变量也写成 deepseek-chat，仍须判为不一致
    assert.equal(res.status, 503)
    assert.equal(body.success, false)
    assert.equal(body.status, 'model_mismatch')
    assert.equal(body.modelMatch, false)
    assert.equal(body.servedModel, 'deepseek-chat')
    assert.equal(body.model, 'deepseek-flash', 'model 应是实际请求模型（硬性目标）')
    assert.equal(body.configuredModel, 'deepseek-chat', '同时如实回报环境变量配置值用于诊断')
  })
})
