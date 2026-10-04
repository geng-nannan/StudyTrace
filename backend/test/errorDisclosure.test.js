/**
 * errorDisclosure — 非回环监听时必须使用安全错误策略（ST-AUD-021）
 *
 * 现状问题：index.js 统一错误中间件在非 production 下原样返回 err.message 与 stack，
 * errorResponse.clientSafeMessage 同样透传原始 message。默认只听回环时风险可控，
 * 但 STUDYTRACE_HOST 可显式扩大监听范围（0.0.0.0 / :: / 局域网 IP），
 * 此时堆栈与绝对路径会直接回给远端调用方。
 *
 * 策略（本轮选择）：调试细节只在「development + 回环监听」下保留；
 * 非 production 但监听非回环时，一律按生产策略脱敏，堆栈只进服务端日志。
 *
 * 说明：本文件用真实 app（require src/index.js）验证可经 HTTP 触达的解析错误，
 * 并用 index.js 导出的 createErrorHandler 验证 5xx（含绝对路径）分支。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

process.env.NODE_ENV = 'development'
process.env.STUDYTRACE_HOST = '0.0.0.0' // 显式扩大监听范围（非回环）
// 令牌文件改指临时目录：测试不读取真实配对令牌（C-02 守卫）
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-')),
  'local'
)

const app = require('../src/index.js')
const { loadOrCreateLocalToken } = require('../src/middleware/auth.js')
const { exposeErrorDetails, isLoopbackHost, stripAbsolutePaths, clientSafeMessage } = require('../src/utils/errorResponse.js')
const TOKEN = loadOrCreateLocalToken()

/** 一个绝不存在的服务端内部绝对路径（含中文目录名，覆盖非 ASCII 路径） */
const SECRET_PATH = '/Volumes/项目盘/StudyTrace/backend/私密笔记.md'

async function withApp(instance, fn) {
  const server = instance.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

/** 构造一个「内部错误」实例：消息带绝对路径、带堆栈 */
function internalError(path = SECRET_PATH) {
  const err = new Error(`ENOENT: no such file or directory, open '${path}'`)
  err.status = 500
  return err
}

function buildApp(host) {
  const instance = express()
  instance.use((req, _res, next) => {
    req.id = 'test-request-id'
    next()
  })
  instance.get('/boom', (_req, _res, next) => next(internalError()))
  instance.use(app.createErrorHandler(host))
  return instance
}

/** 错误中间件会把错误写进服务端日志；测试期间静音以保持输出可读 */
async function withSilencedErrorLog(fn) {
  const original = console.error
  console.error = () => {}
  try {
    return await fn()
  } finally {
    console.error = original
  }
}

test('非回环 + 非 production：4xx 错误响应不含堆栈', async () => {
  await withSilencedErrorLog(async () => {
    await withApp(app, async (base) => {
      const res = await fetch(`${base}/api/ai/quiz`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${TOKEN}`,
        },
        body: '{"question": ', // 故意畸形 JSON：直接进入统一错误中间件
      })
      assert.equal(res.status, 400, '畸形 JSON 应由 body parser 判为 400')
      const body = await res.json()
      assert.equal('stack' in body, false, '非回环监听不得回传堆栈')
      assert.equal(JSON.stringify(body).includes('/Volumes'), false, '不得回传绝对路径')
      assert.ok(body.requestId, '应保留 requestId 便于对日志')
    })
  })
})

test('非回环 + 非 production：5xx 错误响应不含堆栈与绝对路径', async () => {
  await withSilencedErrorLog(async () => {
    await withApp(buildApp('0.0.0.0'), async (base) => {
      const res = await fetch(`${base}/boom`)
      assert.equal(res.status, 500)
      const body = await res.json()
      assert.equal('stack' in body, false, '非回环监听不得回传堆栈')
      assert.equal(JSON.stringify(body).includes(SECRET_PATH), false, '不得回传绝对路径')
      assert.equal(JSON.stringify(body).includes('ENOENT'), false, '不得回传内部错误原文')
      assert.equal(body.error, '服务器内部错误，请稍后重试', '应返回稳定的通用提示')
      assert.ok(body.requestId, '应保留 requestId 便于对日志')
    })
  })
})

test('IPv6 通配/主机名绑定同样按非回环处理', async () => {
  assert.equal(isLoopbackHost('::'), false, ':: 是全部地址，不是回环')
  assert.equal(isLoopbackHost('0.0.0.0'), false)
  assert.equal(isLoopbackHost('192.168.1.10'), false)
  assert.equal(isLoopbackHost('127.0.0.1'), true)
  assert.equal(isLoopbackHost('localhost'), true)
  assert.equal(isLoopbackHost('::1'), true)
  assert.equal(exposeErrorDetails('0.0.0.0'), false)
  assert.equal(exposeErrorDetails('::'), false)
})

test('回环开发模式保留调试细节（本轮策略：仅回环调试）', async () => {
  await withSilencedErrorLog(async () => {
    await withApp(buildApp('127.0.0.1'), async (base) => {
      const res = await fetch(`${base}/boom`)
      const body = await res.json()
      assert.equal(res.status, 500)
      assert.equal(typeof body.stack, 'string', '回环 + development 保留堆栈便于本地排查')
      assert.match(body.error, /ENOENT/, '回环 + development 保留原始 message')
    })
  })
})

test('production 下即使回环也不回传堆栈', async () => {
  await withSilencedErrorLog(async () => {
    const previous = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    try {
      await withApp(buildApp('127.0.0.1'), async (base) => {
        const res = await fetch(`${base}/boom`)
        const body = await res.json()
        assert.equal('stack' in body, false)
        assert.equal(body.error, '服务器内部错误，请稍后重试')
      })
    } finally {
      process.env.NODE_ENV = previous
    }
  })
})

test('clientSafeMessage 与非回环监听共用同一套判定', () => {
  const previousHost = process.env.STUDYTRACE_HOST
  const previousEnv = process.env.NODE_ENV
  try {
    process.env.NODE_ENV = 'development'

    process.env.STUDYTRACE_HOST = '0.0.0.0'
    assert.equal(
      clientSafeMessage(internalError(), '错题识别失败，请稍后重试'),
      '错题识别失败，请稍后重试',
      '非回环监听下不得把内部 message 拼进对外响应'
    )

    process.env.STUDYTRACE_HOST = '127.0.0.1'
    assert.match(clientSafeMessage(internalError(), '错题识别失败，请稍后重试'), /ENOENT/, '回环开发模式保留调试细节')

    process.env.NODE_ENV = 'production'
    assert.equal(clientSafeMessage(internalError(), '错题识别失败，请稍后重试'), '错题识别失败，请稍后重试')
  } finally {
    process.env.STUDYTRACE_HOST = previousHost
    process.env.NODE_ENV = previousEnv
  }
})

test('stripAbsolutePaths 只清路径，不动正常文案', () => {
  assert.equal(stripAbsolutePaths(`ENOENT: open '${SECRET_PATH}'`).includes('/Volumes'), false)
  assert.equal(stripAbsolutePaths("open 'C:\\Users\\me\\secret.md'").includes('Users'), false)
  assert.equal(stripAbsolutePaths('请求超时，AI 服务响应时间过长，请稍后重试'), '请求超时，AI 服务响应时间过长，请稍后重试')
  assert.equal(stripAbsolutePaths('请求内容过大，请缩减后重试'), '请求内容过大，请缩减后重试')
  assert.equal(stripAbsolutePaths('得分点 0/1 判定不一致'), '得分点 0/1 判定不一致')
})
