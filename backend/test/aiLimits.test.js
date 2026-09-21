const test = require('node:test')
const assert = require('node:assert/strict')

const { LIMITS, hashRequest, scanPayload, validateImages, AiSemaphore } = require('../src/utils/aiLimits.js')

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
