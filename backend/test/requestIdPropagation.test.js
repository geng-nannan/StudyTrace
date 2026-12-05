/**
 * requestId 贯穿守卫（2026-12-05，阶段三）
 *
 * 为什么需要：`req.id` 早就存在（index.js 的请求 ID 中间件），但它只进了
 * 统一错误中间件的日志与响应体——业务代码里的 123 处 console 完全不知道它。
 * 于是「用户报了个错」和「日志里哪一行」之间没有可靠连接。
 *
 * 2026-12-05 接上：index.js 用 AsyncLocalStorage 绑定 requestId，
 * logger 自动带上；响应头回传 X-Request-Id，前端报错可直接报出。
 *
 * 本文件用源码静态断言 + 行为断言双保险：
 *   - 静态：index.js 必须真的调用 runWithRequestId 与 setHeader
 *   - 行为：并发请求的 requestId 不串号（这是 AsyncLocalStorage 的核心价值）
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { runWithRequestId, getRequestId, createLogger, setLogLevel } = require('../src/utils/logger.js')

const indexSource = fs.readFileSync(path.resolve(__dirname, '../src/index.js'), 'utf8')

test('index.js 的请求 ID 中间件用 runWithRequestId 绑定（不是模块级单值）', () => {
  assert.ok(
    /runWithRequestId\(\s*req\.id/.test(indexSource),
    'index.js 应调用 runWithRequestId(req.id, next) —— 否则 logger 拿不到 requestId'
  )
  assert.equal(
    /require\(['"]\.\/utils\/logger\.js['"]\)/.test(indexSource),
    true,
    'index.js 应引入 utils/logger.js'
  )
})

test('index.js 回传 X-Request-Id 响应头', () => {
  assert.ok(
    /res\.setHeader\(\s*['"]X-Request-Id['"]/.test(indexSource),
    '应回传 X-Request-Id —— 前端报错时可直接报出，不必翻日志猜'
  )
})

test('logger 不得用模块级单值存 requestId（并发会串号）', () => {
  const loggerSource = fs.readFileSync(path.resolve(__dirname, '../src/utils/logger.js'), 'utf8')
  assert.ok(
    /AsyncLocalStorage/.test(loggerSource),
    'logger 应用 AsyncLocalStorage 存 requestId'
  )
  assert.equal(
    /let\s+currentRequestId\s*=/.test(loggerSource),
    false,
    '不得用模块级 let currentRequestId —— 并发请求会串号，串号比没有 id 更糟'
  )
})

test('并发请求的 requestId 互不串号', async () => {
  const captured = []
  const origLog = console.log
  console.log = (line) => captured.push(line)
  try {
    setLogLevel('info')
    const log = createLogger('probe')
    const run = (id) => runWithRequestId(id, async () => {
      log.info('第一步 ' + id)
      await new Promise((r) => setTimeout(r, 10))
      log.info('第二步 ' + id)
      assert.equal(getRequestId(), id, '异步上下文内 getRequestId 应返回自己的 id')
    })
    await Promise.all([run('req-A'), run('req-B'), run('req-C')])
  } finally {
    console.log = origLog
  }

  assert.equal(captured.length, 6)
  for (const line of captured) {
    const rid = line.match(/\[(req-[ABC])\]/)?.[1]
    const msgId = line.match(/第[一二]步 (req-[ABC])/)?.[1]
    assert.ok(rid, `日志应带 requestId：${line}`)
    assert.equal(rid, msgId, `requestId 串号：${line}`)
  }
})

test('不在请求上下文里时 getRequestId 返回 null（不抛错）', () => {
  assert.equal(getRequestId(), null)
})
