/**
 * aiHealthProbe — /api/ai/health 的 servedModel 探测（ST-PLAN-20260922 Step 2.3）
 *
 * 常规探活零上游调用；仅显式 ?probe=1（管理员测试连接）时向上游取一次并缓存 10 分钟。
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

const axiosCalls = []
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    return { data: { model: 'deepseek-flash', choices: [{ message: { content: 'ok' } }] } }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy'

const aiRouter = require('../src/routes/ai.js')

async function withServer(fn) {
  const app = express()
  app.use('/api', aiRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test('常规探活不调用上游，返回本地配置的模型名', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ai/health`)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.status, 'ok')
    assert.equal(body.model, 'deepseek-flash')
    assert.equal(axiosCalls.length, 0, '常规探活不应调用上游')
  })
})

test('?probe=1 返回上游 servedModel，并在 10 分钟内命中缓存', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const first = await (await fetch(`${base}/api/ai/health?probe=1`)).json()
    assert.equal(first.servedModel, 'deepseek-flash')
    assert.equal(first.status, 'ok')
    assert.equal(first.modelMatch, true, '与统一目标一致时应显式标记 modelMatch')
    assert.equal(axiosCalls.length, 1, '首次探测应向上游发起一次请求')

    const second = await (await fetch(`${base}/api/ai/health?probe=1`)).json()
    assert.equal(second.servedModel, 'deepseek-flash')
    assert.equal(second.servedModelCached, true)
    assert.equal(axiosCalls.length, 1, '缓存期内不应重复探测')
  })
})
