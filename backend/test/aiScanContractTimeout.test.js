/**
 * aiScanContractTimeout — 上游超时契约（从 aiScanContract 拆出）
 *
 * 为什么单独一个文件：`/api/ai/wrong-answer` 挂在 heavyLimiter 上（60s / 20 次），
 * 同一进程里的计数不清零。本用例要的是**最后一次**请求的超时行为，
 * 只要同文件里前置用例把窗口打满，它就只能拿到 429 而不是 504。
 * 拆成独立进程既不会互相污染限流窗口，也不会让桩失败把 KeyPool 打进冷却
 * 去拖慢同文件的其他用例。
 *
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const axiosCalls = []
let providerQueue = ['{"questions":[]}']
let failMode = null

const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    if (failMode === 'timeout') {
      const err = new Error('timeout of 60000ms exceeded')
      err.code = 'ECONNABORTED'
      throw err
    }
    const content = providerQueue.length > 1 ? providerQueue.shift() : providerQueue[0]
    return { data: { model: 'deepseek-flash', choices: [{ message: { content } }], usage: {} } }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

process.env.DEEPSEEK_API_KEY = 'test-key-dummy-a'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy-b'
process.env.AI_UPSTREAM_MAX_RETRIES = '0'
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-scancontract-timeout-')),
  'local'
)

const app = require('../src/index.js')
const { loadOrCreateLocalToken } = require('../src/middleware/auth.js')
const TOKEN = loadOrCreateLocalToken()

function pngDataUrl(decodedBytes, seed = 7) {
  return `data:image/png;base64,${Buffer.alloc(decodedBytes, seed).toString('base64')}`
}
const upstream = obj => JSON.stringify(obj)

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

function post(base, path_, body, { auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (auth) headers.Authorization = `Bearer ${TOKEN}`
  return fetch(base + path_, { method: 'POST', headers, body: JSON.stringify(body) })
}

const scanSingle = (base, images, subject = '数学') =>
  post(base, '/api/ai/wrong-answer', { subject, images })

test('上游超时 → 504 AI_TIMEOUT，且不泄露上游原文', async () => {
  providerQueue = [upstream({ questions: [] })]
  failMode = 'timeout'
  await withServer(async (base) => {
    const res = await scanSingle(base, [pngDataUrl(1024)])
    assert.equal(res.status, 504)
    const body = await res.json()
    assert.equal(body.code, 'AI_TIMEOUT', '超时必须有稳定 code，前端才能区分超时与服务异常')
    assert.equal(/timeout of 60000ms|ECONNABORTED/.test(JSON.stringify(body)), false,
      '不得把上游原始错误文本透给用户')
  })
})
