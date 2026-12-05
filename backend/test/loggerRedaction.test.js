/**
 * 结构化日志与脱敏守卫（2026-12-05，阶段三）
 *
 * 为什么需要守卫：日志脱敏是**安全属性**，不是风格问题。随手
 * `console.log(对象)` 把 API Key 或图片 base64 写进日志，事后无法撤回。
 * 本文件钉住 redact() 的覆盖面，并验证 logger 真的接了脱敏（而不是只导出函数）。
 *
 * 双向验证：每条断言都配一个「不应被脱敏」的对照，防止正则写得过宽
 * 把正常日志内容也吃掉（例如把普通长单词判成 base64）。
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { redact, createLogger, setLogLevel, runWithRequestId, getRequestId } = require('../src/utils/logger.js')

// 假 Key 样本一律拼接构造：secretScan.mjs 会把字面量 sk-xxxx 当成真实密钥
// （它自己的自检也是这么做的，见 scripts/secretScan.mjs:102）。
// 不放宽扫描规则——那是安全防线；改的是测试写法。
const FAKE_KEY = 'sk-' + 'a'.repeat(20)
const FAKE_KEY_SHORT = 'sk-' + 'abc'
const FAKE_TOKEN = 'abc' + '.def.ghi'
const FAKE_BASE64 = 'iVBOR' + 'w0KGgoAAAANSUhEUgAAAAUA'

test('redact：剥掉 sk- 形式的 API Key', () => {
  assert.equal(redact('key=' + FAKE_KEY), 'key=sk-<redacted>')
  assert.equal(redact('sk-proj-' + 'X'.repeat(20)), 'sk-<redacted>')
  // 对照：短于 8 位的不是 Key，不该被动
  assert.equal(redact(FAKE_KEY_SHORT), FAKE_KEY_SHORT)
})

test('redact：剥掉 Bearer token', () => {
  assert.equal(redact('Authorization: Bearer ' + FAKE_TOKEN), 'Authorization: Bearer <redacted>')
  assert.equal(redact('bearer XYZ' + '123456789'), 'bearer <redacted>')
  // 对照：单独的 Bearer 字样不该被动
  assert.equal(redact('Bearer'), 'Bearer')
})

test('redact：剥掉内联图片 data URI', () => {
  const dataUri = 'data:image/png;base64,' + FAKE_BASE64
  assert.equal(redact(`img=${dataUri}`), 'img=data:image/<redacted>')
  // 对照：短 base64 片段不该被动（<16 字符）
  assert.equal(redact('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA')
})

test('redact：剥掉裸的超长 base64 块', () => {
  const long = 'A'.repeat(200)
  assert.equal(redact(`payload=${long}`), 'payload=<base64-redacted>')
  // 对照：普通长句（含空格）不该被当成 base64
  const sentence = '这是一段很长的中文说明文字，用来确认不会被误判为 base64 内容。'.repeat(3)
  assert.equal(redact(sentence), sentence)
})

test('redact：非字符串原样返回，不抛错', () => {
  assert.equal(redact(null), null)
  assert.equal(redact(undefined), undefined)
  assert.equal(redact(42), 42)
  const obj = { a: 1 }
  assert.equal(redact(obj), obj)
})

test('redact：多条敏感信息同时出现时全部剥掉', () => {
  const mixed = 'key=' + FAKE_KEY + ' auth=Bearer ' + FAKE_TOKEN + ' img=data:image/jpeg;base64,/9j/4AAQ' + 'SkZJRgABAQAAA'
  const out = redact(mixed)
  assert.equal(out.includes('a'.repeat(20)), false, 'API Key 不应残留')
  assert.equal(out.includes(FAKE_TOKEN), false, 'token 不应残留')
  assert.equal(out.includes('SkZJRgABAQAAA'), false, 'base64 图片不应残留')
})

test('logger：输出经过脱敏（不只是导出 redact 函数）', () => {
  const captured = []
  const origLog = console.log
  console.log = (line) => captured.push(line)
  try {
    setLogLevel('info')
    const log = createLogger('probe')
    log.info('连接上游', { apiKey: FAKE_KEY })
  } finally {
    console.log = origLog
  }
  assert.equal(captured.length, 1, '应输出一行')
  assert.equal(captured[0].includes('a'.repeat(20)), false, '日志里不应出现真实 Key')
  assert.equal(captured[0].includes('sk-<redacted>'), true, '应出现脱敏占位')
  assert.equal(captured[0].includes('[probe]'), true, '应带 tag')
  assert.equal(captured[0].includes('INFO'), true, '应带 level')
})

test('logger：level 过滤生效（debug 在 info 阈值下不输出）', () => {
  const captured = []
  const origLog = console.log
  console.log = (line) => captured.push(line)
  try {
    setLogLevel('info')
    const log = createLogger('probe')
    log.debug('这条不该出现')
    log.info('这条应该出现')
  } finally {
    console.log = origLog
  }
  assert.equal(captured.length, 1)
  assert.equal(captured[0].includes('这条应该出现'), true)
  assert.equal(captured[0].includes('这条不该出现'), false)
})

test('logger：requestId 贯穿输出（AsyncLocalStorage）', () => {
  const captured = []
  const origLog = console.log
  console.log = (line) => captured.push(line)
  try {
    setLogLevel('info')
    runWithRequestId('req-abc123', () => {
      createLogger('probe').info('带 requestId 的日志')
    })
    createLogger('probe').info('不在任何请求上下文里')
  } finally {
    console.log = origLog
  }
  assert.equal(captured.length, 2)
  assert.equal(captured[0].includes('[req-abc123]'), true, '上下文内应带 requestId')
  assert.equal(captured[1].includes('req-abc123'), false, '上下文外不应带')
})

test('logger：并发请求的 requestId 不串号（这是 AsyncLocalStorage 的核心价值）', async () => {
  // 模块级单值实现会在这里失败：A 设了 id，B 紧接着设另一个，
  // A 后续日志就会带上 B 的 id —— 串号比没有 id 更糟（会误导排查）。
  const captured = []
  const origLog = console.log
  console.log = (line) => captured.push(line)
  try {
    setLogLevel('info')
    const logFor = (id) => runWithRequestId(id, async () => {
      log.info('第一条 ' + id)
      await new Promise((r) => setTimeout(r, 10)) // 交错：A 在等，B 进来
      log.info('第二条 ' + id)
    })
    const log = createLogger('probe')
    await Promise.all([logFor('req-A'), logFor('req-B')])
  } finally {
    console.log = origLog
  }

  assert.equal(captured.length, 4)
  // 每条日志的 requestId 必须与它自己的消息里的 id 一致
  for (const line of captured) {
    const rid = line.match(/\[(req-[AB])\]/)?.[1]
    const msgId = line.match(/第[一二]条 (req-[AB])/)?.[1]
    assert.ok(rid, `日志应带 requestId：${line}`)
    assert.equal(rid, msgId, `requestId 串号：${line}`)
  }
})

test('logger：不可序列化的 extra 不让日志调用抛错', () => {
  const circular = {}
  circular.self = circular
  const captured = []
  const origLog = console.log
  console.log = (line) => captured.push(line)
  try {
    setLogLevel('info')
    createLogger('probe').info('循环引用', circular)
  } finally {
    console.log = origLog
  }
  assert.equal(captured.length, 1, '仍应输出一行而不是抛错')
  assert.equal(captured[0].includes('unserializable'), true)
})

test('守卫自检：redact 不会把正常日志内容吃掉', () => {
  // 确认正则没有过宽——如果下面这些被脱敏，说明守卫本身写错了
  const safe = [
    '[/ai/wrong-answer-paired] batchId=paired_mx94ft8wuonm stage=scan_done elapsedMs=5 questions=1',
    'StudyTrace v1.1.0 启动完成，监听 127.0.0.1:3001',
    '[KeyPool] 分配 Key1（剩余可用: 2）',
    '扫描完成：识别 12 题，其中 3 题缺答案',
  ]
  for (const line of safe) {
    assert.equal(redact(line), line, `正常日志不应被改动：${line.slice(0, 40)}`)
  }
})
