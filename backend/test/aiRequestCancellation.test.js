/**
 * aiRequestCancellation — 客户端断开/服务端截止时间必须真正停手（ST-AUD-008）
 *
 * 现状问题：Axios 只设 timeout、没有 AbortSignal；多轮循环不检查客户端是否断开，
 * 客户端早已退出，服务端仍把后续轮次全部跑完（白烧上游额度）。
 *
 * 验收：
 * 1. 客户端中断 → 后续轮次不再发起上游调用
 * 2. 另一个订阅同一去重请求的客户端不受影响（共享调用按订阅者管理取消）
 * 3. 统一截止时间到点 → 立刻失败，不挂到 180s，也不重试
 * 4. 取消/中断不泄漏并发许可
 *
 * axios 用 require.cache 桩替换，闸门精确控制上游何时返回。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

process.env.AI_MAX_CONCURRENT = '1' // 1 个名额：能验证排队项被撤销后许可不泄漏
process.env.AI_MAX_QUEUE = '5'
process.env.AI_UPSTREAM_MAX_RETRIES = '1'
// 统一截止时间收紧到 1.2s（生产默认 170s，小于 connect-timeout 的 180s）
process.env.AI_REQUEST_DEADLINE_MS = '1200'
process.env.DEEPSEEK_API_KEY = 'test-key-dummy'

const ANSWER_TEXT = '取消语义-上游正文'
const REGRADE_CONTENT = JSON.stringify({
  scorePoints: [
    { point: '移项正确', hit: 'hit', confident: true, evidence: 'x=1' },
    { point: '得出 x=1', hit: 'hit', confident: true, evidence: 'x=1' },
  ],
})
/** 按请求内容回不同形态的正文：regrade 要 JSON，quiz 要自由文本 */
function contentFor(body) {
  return JSON.stringify(body?.messages || []).includes('得分点') ? REGRADE_CONTENT : ANSWER_TEXT
}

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
    return { data: { model: 'deepseek-flash', choices: [{ message: { content: contentFor(body) } }] } }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

const aiRouter = require('../src/routes/ai.js')

async function withServer(fn) {
  const app = express()
  app.use(express.json({ limit: '12mb' }))
  app.use('/api', aiRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    blocking = false
    releaseAll()
    // 客户端中断会留下半关闭的 socket：不主动收掉的话 server.close 要等约 4s
    // （业务逻辑早已结束，纯属连接回收等待）
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
}

function post(base, path, body, { signal, timeoutMs = 6000 } = {}) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: signal || AbortSignal.timeout(timeoutMs),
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

const regradeBody = (tag) => ({
  subject: '数学',
  questionText: `取消语义用例-${tag}`,
  studentAnswer: 'x=1',
  correctAnswer: 'x=1',
  scorePoints: [
    { point: '移项正确', weight: 2 },
    { point: '得出 x=1', weight: 2 },
  ],
  maxScore: 4,
})

test('客户端中断后不再发起后续轮次', async () => {
  blocking = true
  axiosCalls.length = 0
  await withServer(async (base) => {
    const controller = new AbortController()
    const pending = post(base, '/api/ai/regrade', regradeBody('abort'), { signal: controller.signal })
    await until(() => axiosCalls.length === 1) // 第一轮已打到上游

    controller.abort()
    await assert.rejects(pending, '客户端侧应观察到中断')

    await delay(150) // 给服务端时间感知 socket 关闭
    releaseAll() // 放行第一轮的上游响应：若服务端没停手，会继续跑第 2、3 轮
    await delay(300)

    assert.equal(axiosCalls.length, 1, '客户端中断后不得再发起第 2、3 轮上游调用')
  })
})

test('另一个订阅同一去重请求的客户端不受影响', async () => {
  blocking = true
  axiosCalls.length = 0
  await withServer(async (base) => {
    const body = { question: `去重取消语义-${Date.now()}`, context: '' }
    const controller = new AbortController()
    const first = post(base, '/api/ai/quiz', body, { signal: controller.signal })
    await until(() => axiosCalls.length === 1)

    const second = post(base, '/api/ai/quiz', body)
    await delay(60) // 让第二个客户端挂到同一个在途请求上

    controller.abort()
    await assert.rejects(first, '先退出的客户端应观察到中断')
    releaseAll()

    const res = await second
    assert.equal(res.status, 200, '另一个订阅者不得被别人的中断牵连')
    assert.equal((await res.json()).answer, ANSWER_TEXT, '订阅者应拿到真实上游结果')
    assert.equal(axiosCalls.length, 1, '去重请求仍然只调用上游一次')
  })
})

test('排队中的请求被中断后不泄漏并发许可', async () => {
  blocking = true
  axiosCalls.length = 0
  await withServer(async (base) => {
    const holder = post(base, '/api/ai/regrade', regradeBody('holder'))
    await until(() => axiosCalls.length === 1) // 唯一许可被 holder 占住

    const controller = new AbortController()
    const queued = post(base, '/api/ai/quiz', { question: `排队中断-${Date.now()}` }, { signal: controller.signal })
    await delay(60) // 该请求此时排在许可队列里
    controller.abort()
    await assert.rejects(queued, '排队中的客户端中断应被观察到')

    releaseAll()
    const holderRes = await holder
    assert.equal(holderRes.status, 200, '占位请求应正常完成')

    const after = await post(base, '/api/ai/quiz', { question: `排队后许可回归-${Date.now()}` })
    assert.equal(after.status, 200, '被中断的排队项不得吞掉许可')
  })
})

test('到达统一截止时间即失败：不挂到 180s，也不重试', async () => {
  blocking = true // 上游永不返回：只有截止时间能结束这次请求
  axiosCalls.length = 0
  await withServer(async (base) => {
    const start = Date.now()
    const res = await post(base, '/api/ai/quiz', { question: `截止时间-${Date.now()}` })
    const elapsed = Date.now() - start

    assert.equal(res.status, 500, '超出统一截止时间应按失败返回')
    assert.ok(elapsed < 3000, `应在截止时间附近结束（实际 ${elapsed}ms）`)
    assert.equal(axiosCalls.length, 1, '取消后不得重试，也不得发起下一轮')
  })
  blocking = false
  releaseAll()
})
