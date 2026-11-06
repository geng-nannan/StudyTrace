/**
 * weeklyInsightCache — 周报缓存必须按内容键控且受统一容量约束（二次验收 C-05）
 *
 * 原状：路由用 `wi-${weekStart}` 直接读写 aiCache。
 *  - 键里没有 studyData：同一周不同数据会拿到第一次的洞察（跨用户串用）；
 *  - 绕过 setCacheResponse：不受 TTL / 100 条 / 5MB 约束，weekStart 无限多样即无界增长。
 *
 * 现要求：走既有 callDeepSeekWithDedupe（完整 messages 的 SHA-256 键 + 统一容量策略），
 * 或完全不缓存；源码里不得再有按 weekStart 直读直写。
 *
 * axios 用 require.cache 桩替换，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const express = require('express')

process.env.DEEPSEEK_API_KEY = 'test-key-dummy'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy'
process.env.AI_UPSTREAM_MAX_RETRIES = '0'

const axiosCalls = []
const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    const ask = body.messages?.[1]?.content || ''
    return {
      data: {
        model: 'deepseek-flash',
        // 回显请求内容，便于断言「拿到的是本次请求对应的结果」
        choices: [{ message: { content: `insight:${String(ask).length}:${String(ask).slice(-12)}` } }],
      },
    }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

const aiRouter = require('../src/routes/ai.js')

async function withServer(fn) {
  const app = express()
  app.use(express.json())
  app.use('/api', aiRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

const askWeek = (base, weekStart, studyData) =>
  fetch(`${base}/api/ai/weekly-insight`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weekStart, studyData }),
  }).then((r) => r.json())

const WEEK = '2026-09-20'

test('同一 weekStart 但 studyData 不同的两次请求必须分别生成', async () => {
  await withServer(async (base) => {
    axiosCalls.length = 0
    const a = await askWeek(base, WEEK, { reviewCount: 11, tag: 'C05-A' })
    const b = await askWeek(base, WEEK, { reviewCount: 99, tag: 'C05-B' })

    assert.equal(axiosCalls.length, 2, '不同学习数据不得复用同一份缓存洞见')
    assert.notEqual(a.insight, b.insight, '两次结果应对应各自的请求内容')
  })
})

test('同一周内 studyData 更新后不得继续返回旧洞察', async () => {
  await withServer(async (base) => {
    axiosCalls.length = 0
    const before = await askWeek(base, WEEK, { reviewCount: 1, tag: 'C05-BEFORE' })
    const after = await askWeek(base, WEEK, { reviewCount: 1, tag: 'C05-BEFORE', extra: 'updated' })

    assert.equal(axiosCalls.length, 2, '数据更新后应重新生成')
    assert.notEqual(before.insight, after.insight)
  })
})

test('完全相同的请求仍命中缓存（键改成内容哈希，不是取消缓存）', async () => {
  await withServer(async (base) => {
    axiosCalls.length = 0
    const data = { reviewCount: 7, tag: 'C05-SAME' }
    const first = await askWeek(base, WEEK, data)
    const second = await askWeek(base, WEEK, data)

    assert.equal(axiosCalls.length, 1, '内容完全相同应复用缓存')
    assert.equal(first.insight, second.insight)
  })
})

test('缓存受统一容量约束：超过条数上限后最早的条目被淘汰', async () => {
  await withServer(async (base) => {
    // 统一策略上限 100 条（aiLimits.cacheMaxEntries）；先塞满再回头请求第一条
    const firstAsk = { tag: 'C05-EVICT-FIRST' }
    axiosCalls.length = 0
    await askWeek(base, WEEK, firstAsk)
    assert.equal(axiosCalls.length, 1)

    for (let i = 0; i < 101; i++) {
      await fetch(`${base}/api/ai/quiz`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: `容量测试 ${i}`, context: '', mode: 'explain' }),
      })
    }

    axiosCalls.length = 0
    await askWeek(base, WEEK, firstAsk)
    assert.equal(axiosCalls.length, 1, '超出上限后最早条目应被淘汰，而不是无界留在 Map 里')
  })
})

test('源码守卫：路由不得越过缓存 helper 直接操作 aiCache', () => {
  // 传输层拆分后缓存 helper 落在 src/lib/deepseek.js，路由层不应再出现 aiCache
  // 拆分后 ai 路由分散在门面与子模块中：动态枚举，避免只扫门面导致守卫空转
  const { readAiRouteSources } = require('./sourceScan.js')
  const targets = [...readAiRouteSources().map((file) => file.rel), 'src/lib/deepseek.js']
  const offenders = []

  for (const rel of targets) {
    const source = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8')
    const lines = source.split('\n')

    const helperStart = lines.findIndex((l) => l.includes('function getCachedResponse'))
    const helperEnd = lines.findIndex((l) => l.includes('async function callDeepSeekWithDedupe'))
    if (lines.some((l) => l.includes('aiCache.'))) {
      assert.ok(helperStart > 0 && helperEnd > helperStart, `${rel} 缓存 helper 结构变化，请更新本守卫`)
    }

    lines.forEach((line, i) => {
      if (!line.includes('aiCache.')) return
      if (i >= helperStart && i < helperEnd) return
      offenders.push(`${rel}:${i + 1}`)
    })

    assert.equal(/`wi-\$\{/.test(source), false, `${rel} 不得再用 weekStart 作为缓存键`)
  }

  assert.deepEqual(offenders, [], '以下位置绕过统一缓存策略直接读写 aiCache')
})
