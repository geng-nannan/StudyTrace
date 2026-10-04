/**
 * modelConfig — DEEPSEEK_MODEL 被误设时的可操作诊断（E-06 / G-06）
 *
 * 用户要求所有 AI 功能统一走 deepseek-flash。若环境变量把模型指到别的名字，
 * 健康检查必须降级告警，而不是继续显示 status=ok 让人以为统一验收通过。
 * 本文件在 require 之前设置环境变量，因此必须与其他测试文件分开运行（node --test 每文件独立进程）。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

process.env.DEEPSEEK_MODEL = 'deepseek-chat' // 误设：非统一目标
process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy'

const axiosStub = {
  post: async () => ({ data: { model: 'deepseek-chat', choices: [{ message: { content: 'ok' } }] } }),
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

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

test('DEEPSEEK_MODEL 非统一目标时，探活给出降级告警与修复提示', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ai/health`)
    const body = await res.json()

    assert.notEqual(body.status, 'ok', '误设模型时不得显示为统一成功')
    assert.equal(body.status, 'degraded')
    assert.equal(body.model, 'deepseek-flash', 'model 是实际请求模型，恒为统一目标')
    assert.equal(body.configuredModel, 'deepseek-chat', '误设的环境变量值如实回报用于诊断')
    assert.equal(body.modelWarning.code, 'MODEL_CONFIG_MISMATCH')
    assert.match(body.modelWarning.hint, /DEEPSEEK_MODEL=deepseek-flash/)
  })
})
