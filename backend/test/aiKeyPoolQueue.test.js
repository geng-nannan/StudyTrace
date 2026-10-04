/**
 * aiKeyPoolQueue — KeyPool 排队队列必须受同一份 AI_MAX_QUEUE 约束（ST-AUD-007）
 *
 * 现状问题：KeyPool.waitQueue 无长度上限，AI_MAX_QUEUE=0（不允许排队）时
 * 请求仍会排进 KeyPool 队列并挂满 120s，与全局预算语义不一致。
 *
 * 本文件把全局并发放开（AI_MAX_CONCURRENT=4）但把队列压到 0，
 * 让请求走到 KeyPool 这一层：唯一 Key 被占用时，后来者必须立即被拒。
 *
 * axios 用 require.cache 桩替换。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

process.env.AI_MAX_CONCURRENT = '4' // 全局名额充足：确保被拒的原因是 KeyPool 排队
process.env.AI_MAX_QUEUE = '0' // 不允许排队
process.env.AI_UPSTREAM_MAX_RETRIES = '0'
process.env.DEEPSEEK_API_KEY = 'test-key-dummy' // 只有 1 个 Key

const ANSWER_TEXT = 'KeyPool 排队语义-上游正文'
const axiosCalls = []
let blocking = false
let pendingGates = []
const waitGate = () => new Promise((resolve) => pendingGates.push(resolve))
function releaseAll() {
  blocking = false
  const list = pendingGates
  pendingGates = []
  for (const resolve of list) resolve()
}

const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    if (blocking) await waitGate()
    return { data: { model: 'deepseek-flash', choices: [{ message: { content: ANSWER_TEXT } }] } }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

const aiRouter = require('../src/routes/ai.js')

async function withServer(fn) {
  const app = express()
  app.use(express.json())
  app.use('/api', aiRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    blocking = false
    releaseAll()
    await new Promise((resolve) => server.close(resolve))
  }
}

function post(base, path, body, timeoutMs = 4000) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(predicate, { timeoutMs = 2000 } = {}) {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('等待条件超时')
    await delay(5)
  }
}

async function statusOf(promise) {
  try {
    return (await promise).status
  } catch (err) {
    return `无响应（${err.name}）`
  }
}

test('唯一 Key 被占用且 AI_MAX_QUEUE=0 时，后来者立即被拒而不是排队等待', async () => {
  blocking = true
  axiosCalls.length = 0
  await withServer(async (base) => {
    const holder = post(base, '/api/ai/quiz', { question: `KeyPool-holder-${Date.now()}` })
    await until(() => axiosCalls.length === 1) // 唯一 Key 已被占用

    const queuedStatus = await statusOf(post(base, '/api/ai/quiz', { question: `KeyPool-queued-${Date.now()}` }, 1200))
    assert.equal(queuedStatus, 429, '队列预算为 0 时不得排进 KeyPool 队列挂 120s')

    releaseAll()
    const holderRes = await holder
    assert.equal(holderRes.status, 200)
  })
})

test('Key 释放后后续请求恢复正常', async () => {
  blocking = false
  releaseAll()
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await post(base, '/api/ai/quiz', { question: `KeyPool-after-${Date.now()}` })
    assert.equal(res.status, 200)
    assert.equal((await res.json()).answer, ANSWER_TEXT)
  })
})
