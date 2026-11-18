/**
 * aiCacheInvalidation — 无效输出必须让该次请求的缓存失效（ST-P2-S1）
 *
 * 缺陷：缓存写入早于路由解析/校验，模型偶发返回不可解析内容时坏响应留在缓存，
 * 用户原样重试会命中同一份坏内容（10 分钟内必失败）。
 *
 * 本文件只断言四件事：
 *  A 坏 JSON → 502；同请求重试 → 上游被再调用一次（缓存已失效）
 *  B 合法响应 → 两次相同请求只打一次上游（缓存仍生效）
 *  C 含图片请求不读不写缓存（两次相同请求打两次上游）
 *  D exam 与 scan 各自成立（A 覆盖 exam，B 覆盖 scan 坏 JSON）
 *
 * 约束：不使用全量清缓存；只在同一份 messages 的 key 上删除。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
process.env.AI_UPSTREAM_MAX_RETRIES = '0'
process.env.AI_MAX_CONCURRENT = '4'
process.env.AI_MAX_QUEUE = '4'

const axiosCalls = []
let providerContent = ''
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    return { data: { model: 'deepseek-flash', choices: [{ message: { content: providerContent } }], usage: {} } }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

const aiRouter = require('../src/routes/ai.js')

async function withServer(fn) {
  const app = express()
  app.use(express.json({ limit: '12mb' }))
  app.use('/api', aiRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  try { await fn(base) } finally { await new Promise((r) => server.close(r)) }
}

async function post(base, path, body) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const text = await res.text()
  let json; try { json = JSON.parse(text) } catch { json = text }
  return { status: res.status, body: json }
}

/** 每次调用解码内容不同 → messages 不同 → 缓存 key 不同，避免用例互相干扰 */
function uniqueImage(tag) {
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from(String(tag)), Buffer.alloc(64, 7)]).toString('base64')
}

function examBody(tag) {
  return { paperType: 'basic', subject: '数学-' + tag, questionCount: 5 }
}

function validExamContent() {
  const questions = Array.from({ length: 5 }, (_, i) => ({
    index: i + 1,
    questionType: 'fill',
    questionText: '题 ' + (i + 1),
    correctAnswer: '答 ' + (i + 1),
    explanation: '解析 ' + (i + 1),
    tags: ['tag'],
    difficulty: 'easy',
    sourceType: 'new',
    points: 4,
  }))
  return JSON.stringify({ questions })
}

function validScanContent() {
  return JSON.stringify({
    questions: [{
      index: 1,
      questionType: 'choice',
      questionText: '扫描题',
      options: ['A', 'B'],
      correctAnswer: 'A',
      isCorrect: true,
      explanation: '解析',
      tags: ['tag'],
    }],
  })
}

test('A. exam 坏 JSON → 502；同请求重试再打一次上游（缓存已失效）', async () => {
  await withServer(async (base) => {
    providerContent = '这不是 JSON'
    const body = examBody('bad-json')
    const before = axiosCalls.length
    const first = await post(base, '/api/ai/generate-exam', body)
    assert.equal(first.status, 502, JSON.stringify(first.body))
    assert.equal(first.body.code, 'AI_OUTPUT_INVALID')
    const second = await post(base, '/api/ai/generate-exam', body)
    assert.equal(second.status, 502)
    assert.equal(axiosCalls.length - before, 2, '重试必须重新打上游，而不是命中坏缓存')
  })
})

test('B. exam 合法响应 → 两次相同请求只打一次上游（缓存仍生效）', async () => {
  await withServer(async (base) => {
    providerContent = validExamContent()
    const body = examBody('cache-hit')
    const before = axiosCalls.length
    const first = await post(base, '/api/ai/generate-exam', body)
    const second = await post(base, '/api/ai/generate-exam', body)
    assert.equal(first.status, 200, JSON.stringify(first.body))
    assert.equal(second.status, 200)
    assert.equal(axiosCalls.length - before, 1, '合法响应必须命中缓存')
  })
})

test('C. 含图片请求不读不写缓存：两次相同请求打两次上游', async () => {
  await withServer(async (base) => {
    providerContent = validScanContent()
    const body = { images: [uniqueImage('no-cache')], subject: '数学' }
    const before = axiosCalls.length
    const first = await post(base, '/api/ai/wrong-answer', body)
    const second = await post(base, '/api/ai/wrong-answer', body)
    assert.equal(first.status, 200, JSON.stringify(first.body))
    assert.equal(second.status, 200)
    assert.equal(axiosCalls.length - before, 2, '图片请求不得走缓存')
  })
})

test('D. scan 坏 JSON → 502；重试同样重新打上游', async () => {
  await withServer(async (base) => {
    providerContent = 'not-json'
    const body = { images: [uniqueImage('scan-bad')], subject: '数学' }
    const before = axiosCalls.length
    const first = await post(base, '/api/ai/wrong-answer', body)
    assert.equal(first.status, 502, JSON.stringify(first.body))
    assert.equal(first.body.code, 'AI_OUTPUT_INVALID')
    const second = await post(base, '/api/ai/wrong-answer', body)
    assert.equal(second.status, 502)
    assert.equal(axiosCalls.length - before, 2, 'scan 重试必须重新打上游')
  })
})