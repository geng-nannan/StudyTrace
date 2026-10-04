/**
 * retryConfig — 重试次数配置的边界与失败路径（二次验收 N-06）
 *
 * 原状：`AI_UPSTREAM_MAX_RETRIES=-1` 会让重试循环一次都不执行，`lastError` 保持 null，
 * 最终 `throw null`；路由 catch 再读 `err.message` 就二次抛错，错误信息也不可控。
 *
 * 本文件把该变量设为负数，断言它被当作无效配置回退到默认（每个 Key 一次），
 * 因此第一次上游失败会被真正重试，而不是跳过整个循环。
 *
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

process.env.AI_UPSTREAM_MAX_RETRIES = '-1' // 无效配置：必须回退，不得跳过重试循环
process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
// 注意：DEEPSEEK_API_KEY_1 只是 key1 的别名，真正的第二个 Key 是 _2
process.env.DEEPSEEK_API_KEY_2 = 'test-key-dummy-2'

let upstreamCalls = 0
const axiosStub = {
  post: async () => {
    upstreamCalls++
    if (upstreamCalls === 1) throw new Error('第一次上游失败')
    return { data: { model: 'deepseek-flash', choices: [{ message: { content: '洞察正文' } }] } }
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

test('负数重试配置回退到默认：首次失败会被真正重试并成功', async () => {
  upstreamCalls = 0
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ai/weekly-insight`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studyData: { reviewCount: 5, tag: 'N06-RETRY' }, weekStart: '2026-09-21' }),
    })
    const body = await res.json()

    assert.equal(res.status, 200, '回退到默认重试后应能成功')
    assert.equal(body.insight, '洞察正文')
    assert.equal(upstreamCalls, 2, '应发生一次重试（默认每个 Key 一次）')
  })
})

// 说明：「上游持续失败」的响应契约由 weeklyInsightFailure.test.js 覆盖
// （该文件把重试设为 0，否则默认重试数总比 Key 数多一次，最后一次 acquire 会在
//  KeyPool 队列里等满 120s —— 冷却到期不会唤醒排队项）。此处只验证配置回退本身。
