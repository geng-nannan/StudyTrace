/**
 * modelDrift — 上游 servedModel 与统一目标不一致时，探活必须明确失败（E-06 / G-06）
 *
 * 场景：Key 有效、服务可用，但上游实际路由到了另一个模型名（例如已退役的
 * deepseek-v4-flash-vision-exp）。此时仅回报 servedModel 而不判定，会让漂移静默通过。
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

const SERVED = 'deepseek-v4-flash-vision-exp'
const axiosCalls = []
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    return { data: { model: SERVED, choices: [{ message: { content: 'ok' } }] } }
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

test('?probe=1 发现上游模型漂移时返回失败状态与可操作提示', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ai/health?probe=1`)
    const body = await res.json()

    assert.equal(res.status, 503, '模型漂移不能让健康检查显示为正常')
    assert.equal(body.success, false)
    assert.equal(body.status, 'model_mismatch')
    assert.equal(body.model, 'deepseek-flash', '应回报本地配置的统一目标模型')
    assert.equal(body.servedModel, SERVED, '应回报上游实际服务的模型名')
    assert.match(body.hint, /DEEPSEEK_MODEL/, '应给出可操作的环境变量提示')
  })
})
