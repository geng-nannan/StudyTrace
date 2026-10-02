const test = require('node:test')
const assert = require('node:assert/strict')

const { LIMITS, hashRequest, scanPayload, validateImages, AiSemaphore, readBoundedIntegerEnv } = require('../src/utils/aiLimits.js')

test('AI environment limits use safe defaults for invalid and excessive values', () => {
  const name = 'STUDYTRACE_TEST_AI_LIMIT'
  const previous = process.env[name]
  const originalWarn = console.warn
  const warnings = []
  console.warn = message => warnings.push(message)
  try {
    for (const raw of ['invalid', '4.5', '-1', '65', 'Infinity']) {
      process.env[name] = raw
      assert.equal(readBoundedIntegerEnv(name, 4, 1, 64), 4)
    }
    process.env[name] = '0'
    assert.equal(readBoundedIntegerEnv(name, 20, 0, 500), 0)
    process.env[name] = ' 04 '
    assert.equal(readBoundedIntegerEnv(name, 4, 1, 64), 4)
    assert.equal(warnings.length, 5)
  } finally {
    console.warn = originalWarn
    if (previous === undefined) delete process.env[name]
    else process.env[name] = previous
  }
})

test('hashRequest is deterministic and never exposes original content', () => {
  const messages = [{ role: 'user', content: 'SECRET-CONTENT-ABC' }]
  const h1 = hashRequest(messages)
  const h2 = hashRequest(messages)
  assert.equal(h1, h2)
  assert.match(h1, /^[0-9a-f]{64}$/)
  assert.equal(h1.includes('SECRET'), false)
  assert.notEqual(hashRequest([{ role: 'user', content: 'other' }]), h1)
})

test('scanPayload accepts normal payloads', () => {
  assert.deepEqual(scanPayload({ question: 'hello', tags: ['a', 'b'] }), { ok: true })
})

test('scanPayload rejects oversized string fields with 413', () => {
  const big = 'x'.repeat(LIMITS.maxStringLength + 1)
  const result = scanPayload({ question: big })
  assert.equal(result.ok, false)
  assert.equal(result.status, 413)
  assert.equal(result.code, 'PAYLOAD_TOO_LARGE')
})

test('scanPayload rejects arrays exceeding the item cap', () => {
  const arr = Array.from({ length: LIMITS.maxArrayLength + 1 }, (_, i) => `item-${i}`)
  const result = scanPayload({ items: arr })
  assert.equal(result.ok, false)
  assert.equal(result.status, 413)
})

test('scanPayload rejects payloads over the total byte cap', () => {
  const result = scanPayload(
    { data: 'y'.repeat(3 * 1024 * 1024) },
    { maxBytes: LIMITS.maxTotalJsonBytes }
  )
  assert.equal(result.ok, false)
  assert.equal(result.status, 413)
})

test('scanPayload rejects unserializable bodies', () => {
  const circular = {}
  circular.self = circular
  const result = scanPayload(circular)
  assert.equal(result.ok, false)
  assert.equal(result.status, 400)
})

test('scanPayload rejects overly deep nesting', () => {
  let node = { leaf: 1 }
  for (let i = 0; i < 20; i++) node = { nested: node }
  const result = scanPayload(node)
  assert.equal(result.ok, false)
  assert.equal(result.status, 413)
})

test('scanPayload exemptKeys 跳过指定键的 64KB 字段检查，其他端点保护不回退', () => {
  // 70KB 的合法 data URL：远超 64KB 字段上限，但远低于 4MB 图片上限
  const body = { subject: '数学', images: [`data:image/png;base64,${'A'.repeat(70 * 1024)}`] }

  const withoutExempt = scanPayload(body)
  assert.equal(withoutExempt.ok, false)
  assert.equal(withoutExempt.status, 413)
  assert.equal(withoutExempt.code, 'PAYLOAD_TOO_LARGE')

  assert.deepEqual(scanPayload(body, { exemptKeys: ['images'] }), { ok: true })
})

test('scanPayload exemptKeys 只豁免列出的键，其他字段仍受 64KB 上限约束', () => {
  const body = {
    images: [`data:image/png;base64,${'A'.repeat(70 * 1024)}`],
    note: 'x'.repeat(LIMITS.maxStringLength + 1),
  }
  const result = scanPayload(body, { exemptKeys: ['images'] })
  assert.equal(result.ok, false)
  assert.equal(result.status, 413)
})

test('scanPayload exemptKeys 不解除总字节上限（图片子树仍受 body 上限约束）', () => {
  const result = scanPayload(
    { images: [`data:image/png;base64,${'A'.repeat(3 * 1024 * 1024)}`] },
    { exemptKeys: ['images'], maxBytes: LIMITS.maxTotalJsonBytes }
  )
  assert.equal(result.ok, false)
  assert.equal(result.status, 413)
  assert.equal(result.code, 'PAYLOAD_TOO_LARGE')
})

test('scanPayload 提高 maxBytes 后放行大图请求体（错题识别层间对齐）', () => {
  const body = { images: [`data:image/png;base64,${'A'.repeat(3 * 1024 * 1024)}`] }

  assert.equal(scanPayload(body).ok, false, '默认 2MB 上限对普通端点仍然生效')
  assert.deepEqual(
    scanPayload(body, { maxBytes: LIMITS.maxTotalJsonBytesLarge, exemptKeys: ['images'] }),
    { ok: true }
  )
})

function dataUrl(mime, decodedBytes) {
  const buf = Buffer.alloc(decodedBytes, 7)
  return `data:${mime};base64,${buf.toString('base64')}`
}

test('validateImages accepts a small PNG data URL', () => {
  const result = validateImages([dataUrl('image/png', 1024)])
  assert.equal(result.ok, true)
  assert.equal(result.totalDecodedBytes, 1024)
})

test('validateImages rejects empty image lists with 400', () => {
  assert.equal(validateImages([]).status, 400)
  assert.equal(validateImages('not-array').status, 400)
})

test('validateImages rejects more than the allowed count with 413', () => {
  const images = Array.from({ length: LIMITS.images.maxCount + 1 }, () => dataUrl('image/png', 100))
  const result = validateImages(images)
  assert.equal(result.status, 413)
  assert.equal(result.code, 'TOO_MANY_IMAGES')
})

test('validateImages rejects non data-URL payloads with 415', () => {
  const result = validateImages(['raw-base64-without-prefix'])
  assert.equal(result.status, 415)
})

test('validateImages enforces the MIME allowlist', () => {
  const result = validateImages([dataUrl('image/gif', 100)])
  assert.equal(result.status, 415)
  assert.equal(result.code, 'IMAGE_MIME_NOT_ALLOWED')
})

test('validateImages rejects a single image over the decoded size cap with 413', () => {
  const result = validateImages([dataUrl('image/png', LIMITS.images.maxDecodedBytesPerImage + 1024)])
  assert.equal(result.ok, false)
  assert.equal(result.status, 413)
  assert.equal(result.code, 'IMAGE_TOO_LARGE')
})

test('AiSemaphore caps concurrency, queues up to maxQueue, rejects overflow with 429', async () => {
  const sem = new AiSemaphore({ maxConcurrent: 2, maxQueue: 1 })

  const first = await sem.tryAcquire()
  const second = await sem.tryAcquire()
  assert.equal(first.ok, true)
  assert.equal(second.ok, true)
  assert.deepEqual(sem.stats, { active: 2, queued: 0 })

  const thirdPromise = sem.tryAcquire() // 进队列
  assert.deepEqual(sem.stats, { active: 2, queued: 1 })

  const fourth = await sem.tryAcquire() // 队列已满
  assert.equal(fourth.ok, false)
  assert.equal(fourth.status, 429)

  second.release() // 名额移交给排队中的 third
  const third = await thirdPromise
  assert.equal(third.ok, true)
  assert.deepEqual(sem.stats, { active: 2, queued: 0 })

  first.release()
  third.release()
  assert.deepEqual(sem.stats, { active: 0, queued: 0 })
})
