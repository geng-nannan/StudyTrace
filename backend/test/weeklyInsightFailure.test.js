/**
 * weeklyInsightFailure — 上游失败不得返回看似成功的「AI 洞察」（C-03）
 *
 * 现状问题：上游超时/拒绝/异常响应时，接口返回 HTTP 200 + 固定兜底文案，
 * 调用方无法分辨这是模型输出还是本地文案。改为与仓库其余 AI 端点一致的
 * 非成功状态 + clientSafeMessage，由调用方显示失败与重试入口。
 *
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 * 用例顺序：成功的用例必须排在最前，避免前序失败把 Key 置入冷却影响后续。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
// 每个失败用例消耗一个 Key（失败即进入冷却）：4 个 Key 对应「1 次成功 + 3 次失败」
process.env.DEEPSEEK_API_KEY_2 = 'test-key-dummy-2'
process.env.DEEPSEEK_API_KEY_3 = 'test-key-dummy-3'
process.env.DEEPSEEK_API_KEY_4 = 'test-key-dummy-4'
// 关闭重试：否则最后一次 acquire 会排队等满 120s（见 ai.js 中注释）
process.env.AI_UPSTREAM_MAX_RETRIES = '0'

let upstreamMode = 'ok' // 'ok' | 'throw' | 'reject' | 'malformed'
const axiosStub = {
  post: async () => {
    if (upstreamMode === 'throw') throw new Error('timeout of 20000ms exceeded')
    if (upstreamMode === 'reject') {
      const err = new Error('Request failed with status code 500')
      err.response = { status: 500, data: { error: 'upstream boom' } }
      throw err
    }
    if (upstreamMode === 'malformed') return { data: {} } // 无 choices：非预期响应
    return {
      data: { model: 'deepseek-flash', choices: [{ message: { content: '本周洞察正文' } }] },
    }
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
    await new Promise((resolve) => server.close(resolve))
  }
}

const post = (base, body) =>
  fetch(`${base}/api/ai/weekly-insight`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

/** 兜底文案片段：任何失败场景都不得把它当洞察返回 */
const FALLBACK_SNIPPET = '本周数据尚在分析中'

function assertNotFakeInsight(body, label) {
  assert.equal(
    JSON.stringify(body).includes(FALLBACK_SNIPPET),
    false,
    `${label}：不得把本地兜底文案当作 AI 洞察返回`
  )
  assert.equal(body.success, undefined, `${label}：不得带上成功的语义`)
}

test('上游正常时返回模型生成的洞察', async () => {
  upstreamMode = 'ok'
  await withServer(async (base) => {
    const res = await post(base, { studyData: { reviewCount: 3, tag: 'C03-14' }, weekStart: '2026-09-14' })
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.insight, '本周洞察正文')
  })
})

test('上游超时 → 非成功状态 + 可读提示，不返回兜底文案', async () => {
  upstreamMode = 'throw'
  await withServer(async (base) => {
    const res = await post(base, { studyData: { reviewCount: 3, tag: 'C03-15' }, weekStart: '2026-09-15' })
    assert.equal(res.status, 500)
    const body = await res.json()
    assert.equal(typeof body.error, 'string')
    assert.ok(body.error.length > 0, '应给出可读的失败提示')
    assertNotFakeInsight(body, '上游超时')
  })
})

test('上游拒绝（HTTP 500） → 非成功状态，不泄露上游原文', async () => {
  upstreamMode = 'reject'
  await withServer(async (base) => {
    const res = await post(base, { studyData: { reviewCount: 3, tag: 'C03-16' }, weekStart: '2026-09-16' })
    assert.equal(res.status, 500)
    const body = await res.json()
    assert.equal(typeof body.error, 'string')
    assert.equal(JSON.stringify(body).includes('upstream boom'), false, '不得回显上游原始错误')
    assertNotFakeInsight(body, '上游拒绝')
  })
})

test('上游返回非预期响应（无 choices） → 非成功状态', async () => {
  upstreamMode = 'malformed'
  await withServer(async (base) => {
    const res = await post(base, { studyData: { reviewCount: 3, tag: 'C03-17' }, weekStart: '2026-09-17' })
    assert.equal(res.status, 500)
    const body = await res.json()
    assert.equal(typeof body.error, 'string')
    assertNotFakeInsight(body, '非预期响应')
  })
})
