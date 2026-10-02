/**
 * aiWrongAnswerImages — 错题识别图片链路的层间自洽
 * （ST-PLAN-20260923-PATCH P0-A / P0-B）
 *
 * 用真实 app（src/index.js）跑，覆盖三层：
 *   body parser（jsonLarge 20MB）→ aiInputGuard（豁免 images 的 64KB 字段上限）
 *   → validateImages（张数 / MIME / 单张 4MB / 批次 12MB）
 *
 * 核心验收：合法大图必须由 validateImages 放行并进入上游调用，
 * 而不是被 64KB 字段上限或 body parser 抢先 413；图片上限本身一个都未放宽。
 *
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const axiosCalls = []
let providerContent = '{"questions":[]}'
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    return {
      data: {
        model: 'deepseek-flash',
        choices: [{ message: { content: providerContent } }],
        usage: {},
      },
    }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

// 必须在 require index.js 之前设置：dotenv 不覆盖已存在的环境变量
process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy'

// 令牌文件改指临时目录：测试不读取真实配对令牌（C-02）
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-')),
  'local'
)

const app = require('../src/index.js')
const { loadOrCreateLocalToken } = require('../src/middleware/auth.js')
const { LIMITS } = require('../src/utils/aiLimits.js')

/** 由临时路径生成/读取，与 app 内部使用的是同一个令牌 */
const TOKEN = loadOrCreateLocalToken()

const MB = 1024 * 1024

/** 生成恰好 decodedBytes 字节的合法 PNG data URL */
function pngDataUrl(decodedBytes) {
  return `data:image/png;base64,${Buffer.alloc(decodedBytes, 7).toString('base64')}`
}

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

function post(base, path_, body, { auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (auth) headers.Authorization = `Bearer ${TOKEN}`
  return fetch(base + path_, { method: 'POST', headers, body: JSON.stringify(body) })
}

function scan(base, images, subject = '数学') {
  return post(base, '/api/ai/wrong-answer', { subject, images })
}

test('未带令牌的错题识别请求返回 401（认证仍前置）', async () => {
  await withServer(async (base) => {
    const res = await post(
      base,
      '/api/ai/wrong-answer',
      { subject: '数学', images: [pngDataUrl(1024)] },
      { auth: false }
    )
    assert.equal(res.status, 401)
    assert.equal((await res.json()).code, 'AUTH_REQUIRED')
  })
})

test('未认证的畸形大请求先返回 401，不触发 JSON 解析错误', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ai/wrong-answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"images": [',
    })
    assert.equal(res.status, 401)
    assert.equal((await res.json()).code, 'AUTH_REQUIRED')
  })
})

test('畸形上游输出不会回显到客户端或服务端错误日志', async () => {
  const sentinel = 'PRIVATE_PROVIDER_RESPONSE_SENTINEL'
  providerContent = `not-json ${sentinel}`
  const loggedErrors = []
  const originalError = console.error
  console.error = (...args) => loggedErrors.push(args.map(String).join(' '))

  try {
    await withServer(async (base) => {
      const res = await scan(base, [pngDataUrl(1024)])
      const body = await res.json()
      const serialized = JSON.stringify(body)

      assert.equal(res.status, 502)
      assert.equal(body.code, 'AI_OUTPUT_INVALID')
      assert.equal(body.raw, undefined)
      assert.equal(body.detail, undefined)
      assert.doesNotMatch(serialized, new RegExp(sentinel))
    })
  } finally {
    console.error = originalError
    providerContent = '{"questions":[]}'
  }

  assert.doesNotMatch(loggedErrors.join('\n'), new RegExp(sentinel))
})

test('P0-A：1MB 原图（base64 远超 64KB）不再被 413 拦，进入上游调用', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await scan(base, [pngDataUrl(1 * MB)])
    const body = await res.json()
    assert.notEqual(res.status, 413, `不应是 413，实际: ${JSON.stringify(body)}`)
    assert.equal(res.status, 200)
    assert.equal(axiosCalls.length, 1, '应恰好向上游发起一次请求')
  })
})

test('P0-A：3MB 原图（验收上界）进入上游调用，仍不触发 413', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await scan(base, [pngDataUrl(3 * MB)])
    const body = await res.json()
    assert.notEqual(res.status, 413, `不应是 413，实际: ${JSON.stringify(body)}`)
    assert.equal(res.status, 200)
    assert.equal(axiosCalls.length, 1)
  })
})

test('P0-A：单图超过 4MB 仍由 validateImages 以 IMAGE_TOO_LARGE 拒绝', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    const res = await scan(base, [pngDataUrl(LIMITS.images.maxDecodedBytesPerImage + 1024)])
    const body = await res.json()
    assert.equal(res.status, 413)
    assert.equal(body.code, 'IMAGE_TOO_LARGE', '应由图片校验裁决，而非笼统的 body 超限')
    assert.match(body.error, /MB 上限/)
    assert.equal(axiosCalls.length, 0, '被拒的请求不得触达上游')
  })
})

test('P0-A：超过 5 张仍由 validateImages 以 TOO_MANY_IMAGES 拒绝', async () => {
  await withServer(async (base) => {
    const images = Array.from({ length: LIMITS.images.maxCount + 1 }, () => pngDataUrl(1024))
    const res = await scan(base, images)
    assert.equal(res.status, 413)
    assert.equal((await res.json()).code, 'TOO_MANY_IMAGES')
  })
})

test('P0-B：批次总量超 12MB 但请求体 < 20MB 时，由 validateImages 裁决并给出中文图片提示', async () => {
  axiosCalls.length = 0
  await withServer(async (base) => {
    // 4 × 3.4MB = 13.6MB 解码 > 12MB 批次上限；请求体约 18.2MB（< parser 20MB）
    // 单张 3.4MB < 4MB，故只有批次总量这一条会被触发
    const images = Array.from({ length: 4 }, () => pngDataUrl(3.4 * MB))
    const res = await scan(base, images)
    const body = await res.json()

    assert.equal(res.status, 413)
    assert.equal(body.code, 'IMAGES_TOTAL_TOO_LARGE', '应被 validateImages 裁决，而不是 body parser')
    assert.notEqual(body.error, '请求内容过大，请缩减后重试', '不应落到 parser 的笼统报错')
    assert.match(body.error, /图片总大小|张数/, `错误信息应为中文图片提示，实际: ${body.error}`)
    assert.equal(axiosCalls.length, 0)
  })
})

test('其余 /api/ai 端点的 64KB 字段上限不回退', async () => {
  await withServer(async (base) => {
    const res = await post(base, '/api/ai/quiz', { question: 'x'.repeat(70 * 1024) })
    const body = await res.json()
    assert.equal(res.status, 413)
    assert.equal(body.code, 'PAYLOAD_TOO_LARGE')
  })
})
