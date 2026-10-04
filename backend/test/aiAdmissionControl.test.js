/**
 * aiAdmissionControl — 并发/排队预算必须覆盖所有实际调用路径（ST-AUD-007）
 *
 * 现状问题：统一预算只在 callDeepSeekWithDedupe 里申请（ai.js:104-134），
 * 直接调 callDeepSeek 的路径全部绕过：regrade 多轮投票、错题评分重试、
 * 多 Key 并行分支、/api/ai/health?probe=1。
 * 本文件把预算压到最紧（AI_MAX_CONCURRENT=1、AI_MAX_QUEUE=0），
 * 断言绕过路径也会被拒（快速 429），而不是继续打上游。
 *
 * axios 用 require.cache 桩替换，并用「闸门」精确控制上游何时返回。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

// 预算压到最紧：1 个并发名额、0 队列 → 第二个并发调用必须立即被拒
process.env.AI_MAX_CONCURRENT = '1'
process.env.AI_MAX_QUEUE = '0'
// 关闭重试：调用次数可精确断言
process.env.AI_UPSTREAM_MAX_RETRIES = '0'
process.env.DEEPSEEK_API_KEY = 'test-key-dummy'

const axiosCalls = []
let blocking = false
let pendingGates = []
const waitGate = () => new Promise((resolve) => pendingGates.push(resolve))
/** 放行所有被闸门挡住的上游调用，并让后续调用不再阻塞 */
function releaseAll() {
  blocking = false
  const list = pendingGates
  pendingGates = []
  for (const resolve of list) resolve()
}

const REGRADE_CONTENT = JSON.stringify({
  scorePoints: [
    { point: '移项正确', hit: 'hit', confident: true, evidence: 'x=1' },
    { point: '得出 x=1', hit: 'hit', confident: true, evidence: 'x=1' },
  ],
})
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    if (blocking) await waitGate()
    return { data: { model: 'deepseek-flash', choices: [{ message: { content: REGRADE_CONTENT } }] } }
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

/** 取响应状态；请求无响应（超时/断开）时返回可读字符串，避免测试挂死 */
async function statusOf(promise) {
  try {
    return (await promise).status
  } catch (err) {
    return `无响应（${err.name}）`
  }
}

async function until(predicate, { timeoutMs = 2000 } = {}) {
  const start = Date.now()
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('等待条件超时')
    await delay(5)
  }
}

const regradeBody = (tag) => ({
  subject: '数学',
  questionText: `并发预算用例-${tag}`,
  studentAnswer: 'x=1',
  correctAnswer: 'x=1',
  scorePoints: [
    { point: '移项正确', weight: 2 },
    { point: '得出 x=1', weight: 2 },
  ],
  maxScore: 4,
})

test('并发预算覆盖 regrade：第二个并发请求快速 429 且不触达上游', async () => {
  blocking = true
  axiosCalls.length = 0
  await withServer(async (base) => {
    // A 占住唯一名额（第一轮打到上游后被闸门挡住）
    const first = post(base, '/api/ai/regrade', regradeBody('A'))
    await until(() => axiosCalls.length === 1)

    const blockedStatus = await statusOf(post(base, '/api/ai/regrade', regradeBody('B'), 1000))
    assert.equal(blockedStatus, 429, '预算已满时第二个请求必须快速 429')
    assert.equal(axiosCalls.length, 1, '被拒的请求不得触达上游')

    // 放行 A：多轮投票照旧跑完
    releaseAll()
    const firstRes = await first
    assert.equal(firstRes.status, 200)
    assert.equal(axiosCalls.length, 3, 'A 的三轮投票各自调用上游一次')
  })
})

test('多轮投票语义保留：3 轮各调用上游一次（不被去重也不被缓存）', async () => {
  blocking = false
  releaseAll()
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await post(base, '/api/ai/regrade', regradeBody('multi-round'))
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.data.rounds, 3, '应完成 3 轮投票')
    assert.equal(axiosCalls.length, 3, '多轮投票不得被合并成一次去重调用')
  })
})

test('去重请求共享同一份预算：AI_MAX_CONCURRENT=1 下两个相同请求都能成功', async () => {
  blocking = true
  axiosCalls.length = 0
  await withServer(async (base) => {
    const body = { question: `去重共享预算-${Date.now()}`, context: '' }
    const a = post(base, '/api/ai/quiz', body)
    await until(() => axiosCalls.length === 1)
    const b = post(base, '/api/ai/quiz', body)
    await delay(50) // 让 B 挂到同一个在途请求上
    releaseAll()

    const [ra, rb] = await Promise.all([a, b])
    assert.equal(ra.status, 200, '首个请求应成功')
    assert.equal(rb.status, 200, '去重订阅者不应因预算被拒（共享同一份许可）')
    assert.equal(axiosCalls.length, 1, '去重请求只调用上游一次')
  })
})

test('并发预算覆盖 /api/ai/health?probe=1：预算满时跳过上游探测', async () => {
  blocking = true
  axiosCalls.length = 0
  await withServer(async (base) => {
    const holder = post(base, '/api/ai/regrade', regradeBody('probe-holder'))
    await until(() => axiosCalls.length === 1)

    let probe = null
    try {
      const res = await fetch(`${base}/api/ai/health?probe=1`, { signal: AbortSignal.timeout(1500) })
      probe = { status: res.status, body: await res.json() }
    } catch (err) {
      probe = { status: `无响应（${err.name}）`, body: {} }
    }
    assert.equal(probe.status, 503, '预算已满时探测不得假装成功')
    assert.equal(probe.body.status, 'busy', '应显式区分「预算已满」与「模型未核验」')
    assert.equal(axiosCalls.length, 1, '预算已满时探测不得触达上游')

    releaseAll()
    await holder
  })
})

test('预算释放后仍可继续服务（许可不泄漏）', async () => {
  blocking = false
  releaseAll()
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await post(base, '/api/ai/quiz', { question: `许可回归-${Date.now()}` })
    assert.equal(res.status, 200, '前序被拒/取消的请求不得把许可泄漏掉')
  })
})
