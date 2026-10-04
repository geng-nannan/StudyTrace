const test = require('node:test')
const assert = require('node:assert/strict')

const { LIMITS, hashRequest, scanPayload, validateImages, AiSemaphore, guardOptionsForPath, normalizeBoundedInteger, readBoundedIntegerEnv, normalizeMaxRetries } = require('../src/utils/aiLimits.js')

test('AI numeric limits fall back safely for invalid or excessive environment values', () => {
  assert.equal(normalizeBoundedInteger('8', 4, 1, 64), 8)
  assert.equal(normalizeBoundedInteger('0', 20, 0, 500), 0)
  for (const raw of ['abc', '4.5', '-1', '65', 'Infinity']) {
    assert.equal(normalizeBoundedInteger(raw, 4, 1, 64), 4, `${raw} falls back instead of disabling limits`)
  }
  assert.equal(normalizeBoundedInteger(undefined, 120000, 1000, 600000), 120000)
})

test('AI environment limits reject invalid values and accept padded valid integers', () => {
  const name = 'STUDYTRACE_TEST_AI_LIMIT'
  const previous = process.env[name]
  const warnings = []
  const originalWarn = console.warn
  console.warn = message => warnings.push(message)
  try {
    process.env[name] = 'invalid'
    assert.equal(readBoundedIntegerEnv(name, 4, 1, 64), 4)
    assert.equal(warnings.length, 1)

    warnings.length = 0
    process.env[name] = ' 04 '
    assert.equal(readBoundedIntegerEnv(name, 4, 1, 64), 4)
    assert.equal(warnings.length, 0)
  } finally {
    console.warn = originalWarn
    if (previous === undefined) delete process.env[name]
    else process.env[name] = previous
  }
})

test('normalizeMaxRetries 只接受 >=0 的整数，其余回退默认值（N-06）', () => {
  assert.equal(normalizeMaxRetries('0', 3), 0, '0 是合法值：显式关闭重试')
  assert.equal(normalizeMaxRetries('2', 3), 2)
  assert.equal(normalizeMaxRetries(5, 3), 5, '数字同样接受')
  // 以下都会让重试循环不执行、lastError 保持 null，最终抛出 null → 必须回退
  assert.equal(normalizeMaxRetries('-1', 3), 3, '负值必须回退')
  assert.equal(normalizeMaxRetries('abc', 3), 3, '非数字必须回退')
  assert.equal(normalizeMaxRetries('', 3), 3, '空串必须回退')
  assert.equal(normalizeMaxRetries('   ', 3), 3, '空白必须回退')
  assert.equal(normalizeMaxRetries(undefined, 3), 3)
  assert.equal(normalizeMaxRetries(null, 3), 3)
  assert.equal(normalizeMaxRetries('1.9', 3), 3, '非整数必须回退，不静默取整')
  assert.equal(normalizeMaxRetries('Infinity', 3), 3)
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

// ─── E-04：/ai/flashcards 的 noteContent 专属字节预算 ─────────────

test('guardOptionsForPath：错题端点放宽请求体并豁免 images，普通端点无附加参数', () => {
  assert.deepEqual(guardOptionsForPath('/wrong-answer'), {
    maxBytes: LIMITS.maxTotalJsonBytesLarge,
    exemptKeys: ['images'],
  })
  assert.deepEqual(guardOptionsForPath('/quiz'), {})
})

test('guardOptionsForPath：/flashcards 给 noteContent 专属预算', () => {
  assert.deepEqual(guardOptionsForPath('/flashcards'), {
    stringLimits: { noteContent: LIMITS.flashcardNoteBytes },
  })
})

test('长中文笔记在 /ai/flashcards 通过（约 22,000 汉字，超过全局 64KB）', () => {
  const noteContent = '中'.repeat(22000) // 66,000 字节 UTF-8
  const body = { noteContent, noteTitle: '标题' }

  // 默认规则下会被 64KB 字段上限拒绝
  assert.equal(scanPayload(body).ok, false)

  assert.deepEqual(scanPayload(body, guardOptionsForPath('/flashcards')), { ok: true })
})

test('超过专属预算的 noteContent 仍以 413 拒绝', () => {
  const tooBig = '中'.repeat(Math.ceil(LIMITS.flashcardNoteBytes / 3) + 1)
  const result = scanPayload({ noteContent: tooBig }, guardOptionsForPath('/flashcards'))
  assert.equal(result.ok, false)
  assert.equal(result.status, 413)
  assert.equal(result.code, 'PAYLOAD_TOO_LARGE')
})

test('专属预算只作用于 noteContent，同端点其他字段仍是 64KB', () => {
  const result = scanPayload(
    { noteContent: '正常内容', noteTitle: 'x'.repeat(LIMITS.maxStringLength + 1) },
    guardOptionsForPath('/flashcards')
  )
  assert.equal(result.ok, false)
  assert.equal(result.status, 413)
})
