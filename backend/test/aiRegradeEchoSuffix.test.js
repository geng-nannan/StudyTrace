/**
 * aiRegradeEchoSuffix — 模型回显分值时 regrade 仍必须对齐（ST-P0-02 / 真实上游回归）
 *
 * 真实上游实测（DeepSeek，非推测）：
 *   pointList 拼成「1. 移项得到 2x = 8（2 分）」，system prompt 又要求
 *   「文本必须原样返回」，于是模型回的 point 字段是：
 *     ["移项得到 2x = 8（2 分）","两边除以 2（1 分）","得出 x = 4（1 分）"]
 *   而基准清单里存的是不带后缀的原文。旧对齐键只去掉空白 → 全不相等 →
 *   三条判定全落成 miss、score=0、isCorrect=false，即便学生答得完全正确。
 *
 * 本文件钉住：
 *   1) 尾部「（N 分）」/「(N 分)」/「N分」/「N points」等分值回显必须被剥掉再比对；
 *   2) 序号前缀「1. 」「1、」「(1)」「1)」同样要被剥掉；
 *   3) 两者叠加也要能对上；
 *   4) **不是模糊匹配**：剥完仍只有唯一匹配才采纳，歧义/缺项继续保持保守。
 *
 * 桩：require.cache 替换 axios，按轮次排队喂入上游响应，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const fs = require('fs')
const os = require('os')
const path = require('path')

const axiosCalls = []
let providerQueue = ['{"scorePoints":[]}']

const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    const content = providerQueue.length > 1 ? providerQueue.shift() : providerQueue[0]
    return { data: { model: 'deepseek-flash', choices: [{ message: { content } }], usage: {} } }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

process.env.DEEPSEEK_API_KEY = 'test-key-dummy-echo'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy-echo-2'
process.env.AI_UPSTREAM_MAX_RETRIES = '0'
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-echo-')),
  'local'
)

const aiRouter = require('../src/routes/ai.js')
const { normalizePointKey } = require('../src/routes/ai/grading.js')

let uniq = 0
const tag = () => `ST-P0-02-ECHO-${++uniq}-${Date.now()}`

async function withServer(fn) {
  const app = express()
  app.use(express.json({ limit: '2mb' }))
  app.use('/api', aiRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

function post(base, p, body) {
  return fetch(base + p, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** 三轮同构 */
const rounds = obj => [JSON.stringify(obj), JSON.stringify(obj), JSON.stringify(obj)]

// 真实请求里的三点清单（满分 4：2 + 1 + 1）
const BASE_POINTS = [
  { point: '移项得到 2x = 8', weight: 2 },
  { point: '两边除以 2', weight: 1 },
  { point: '得出 x = 4', weight: 1 },
]

function regrade(base, over = {}) {
  return post(base, '/api/ai/regrade', {
    subject: '数学',
    questionType: 'essay',
    questionText: `解方程：2x - 3 = 5 ${tag()}`,
    studentAnswer: '移项得到 2x = 8，两边除以 2，得出 x = 4',
    correctAnswer: '移项得到 2x = 8，两边除以 2，得出 x = 4',
    scorePoints: BASE_POINTS,
    maxScore: 4,
    ...over,
  })
}

function reset(queue) {
  axiosCalls.length = 0
  providerQueue = queue
}

const byPoint = (points, text) => {
  const found = points.find(p => p.point === text)
  assert.ok(found, `响应里缺少得分点「${text}」：${JSON.stringify(points.map(p => p.point))}`)
  return found
}

// ── 归一化函数本身的真值表（真实回显形态） ────────────────────────

test('normalizePointKey 剥掉尾部「（N 分）」——真实上游回显的形态', () => {
  assert.equal(normalizePointKey('移项得到 2x = 8（2 分）'), normalizePointKey('移项得到 2x = 8'))
  assert.equal(normalizePointKey('两边除以 2（1 分）'), normalizePointKey('两边除以 2'))
  assert.equal(normalizePointKey('得出 x = 4（1 分）'), normalizePointKey('得出 x = 4'))
})

test('normalizePointKey 剥掉半角括号 / 无括号 / 英文分值变体', () => {
  const plain = normalizePointKey('写出面积公式')
  for (const echo of [
    '写出面积公式(2分)',
    '写出面积公式（2 分）',
    '写出面积公式 (2 分)',
    '写出面积公式 2分',
    '写出面积公式（2 分）',
    '写出面积公式(2 points)',
    '写出面积公式 2 points',
    '写出面积公式（2point）',
  ]) {
    assert.equal(normalizePointKey(echo), plain, `「${echo}」应归一化成与原文一致`)
  }
})

test('normalizePointKey 剥掉序号前缀 1. / 1、 / (1) / 1)', () => {
  const plain = normalizePointKey('写出面积公式')
  for (const echo of ['1. 写出面积公式', '1、写出面积公式', '(1)写出面积公式', '(1) 写出面积公式', '1)写出面积公式', '第1步 写出面积公式']) {
    assert.equal(normalizePointKey(echo), plain, `「${echo}」应去掉序号前缀`)
  }
})

test('normalizePointKey 剥掉「序号 + 分值」叠加', () => {
  assert.equal(normalizePointKey('1. 移项得到 2x = 8（2 分）'), normalizePointKey('移项得到 2x = 8'))
  assert.equal(normalizePointKey('(2) 两边除以 2 (1分)'), normalizePointKey('两边除以 2'))
})

test('normalizePointKey 不吞掉正文内容：分值字样出现在句中时保持差异', () => {
  // 只剥**尾部**的分值标注；正文里描述分值的得分点不能被改写成一个通用键
  const a = normalizePointKey('说明每步扣 2 分的原因')
  const b = normalizePointKey('说明每步扣 3 分的原因')
  assert.notEqual(a, b, '正文中的分值描述必须保持可区分，不得被当成尾部标注剥光')
})

// ── 端到端：真实回显形态下必须对齐 ───────────────────────────────

test('模型回显带「（N 分）」后缀（真实上游形态）：三点全 hit，score=4，isCorrect=true', async () => {
  reset(rounds({
    scorePoints: [
      { point: '移项得到 2x = 8（2 分）', hit: 'hit', confident: true, evidence: '移项得到 2x = 8' },
      { point: '两边除以 2（1 分）', hit: 'hit', confident: true, evidence: '两边除以 2' },
      { point: '得出 x = 4（1 分）', hit: 'hit', confident: true, evidence: '得出 x = 4' },
    ],
  }))

  await withServer(async (base) => {
    const res = await regrade(base)
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    const points = body.data.scorePoints

    assert.equal(points.length, 3)
    for (const name of ['移项得到 2x = 8', '两边除以 2', '得出 x = 4']) {
      const p = byPoint(points, name)
      assert.equal(p.hit, 'hit', `「${name}」应判 hit（模型回显带了分值后缀，仍须对上）`)
      assert.equal(p.confident, true)
      assert.equal(p.alignNote, undefined, '能唯一对上就不该留 alignNote')
    }
    assert.equal(body.data.score, 4)
    assert.equal(body.data.maxScore, 4)
    assert.equal(body.data.isCorrect, true)
    assert.equal(body.data.unanimousPoints, 3)
    assert.equal(body.data.rounds, 3)
    assert.equal(body.data.verdict, 'full')
  })
})

test('模型回显带序号前缀「1. 」：同样要对上', async () => {
  reset(rounds({
    scorePoints: [
      { point: '1. 两边除以 2', hit: 'hit', confident: true, evidence: '两边除以 2' },
      { point: '2. 得出 x = 4', hit: 'hit', confident: true, evidence: 'x = 4' },
      { point: '3. 移项得到 2x = 8', hit: 'hit', confident: true, evidence: '2x = 8' },
    ],
  }))

  await withServer(async (base) => {
    const body = await (await regrade(base)).json()
    const points = body.data.scorePoints
    assert.equal(byPoint(points, '移项得到 2x = 8').hit, 'hit')
    assert.equal(byPoint(points, '两边除以 2').hit, 'hit')
    assert.equal(byPoint(points, '得出 x = 4').hit, 'hit')
    assert.equal(body.data.score, 4)
    assert.equal(body.data.isCorrect, true)
  })
})

test('序号前缀 + 分值后缀同时存在：仍然对上', async () => {
  reset(rounds({
    scorePoints: [
      { point: '(1) 得出 x = 4 (1分)', hit: 'hit', confident: true, evidence: 'x = 4' },
      { point: '(2) 移项得到 2x = 8 (2分)', hit: 'hit', confident: true, evidence: '2x = 8' },
      { point: '(3) 两边除以 2 (1分)', hit: 'hit', confident: true, evidence: '两边除以 2' },
    ],
  }))

  await withServer(async (base) => {
    const body = await (await regrade(base)).json()
    const points = body.data.scorePoints
    assert.equal(byPoint(points, '移项得到 2x = 8').hit, 'hit')
    assert.equal(byPoint(points, '两边除以 2').hit, 'hit')
    assert.equal(byPoint(points, '得出 x = 4').hit, 'hit')
    assert.equal(body.data.score, 4)
  })
})

test('回显只对了一部分：对上的是 hit，没对上的仍然标需复核（不猜）', async () => {
  reset(rounds({
    scorePoints: [
      { point: '移项得到 2x = 8（2 分）', hit: 'hit', confident: true, evidence: '2x = 8' },
      { point: '两边除以 2（1 分）', hit: 'miss', confident: true, evidence: '' },
      // 「得出 x = 4」这条模型完全没回
    ],
  }))

  await withServer(async (base) => {
    const body = await (await regrade(base)).json()
    const points = body.data.scorePoints
    assert.equal(byPoint(points, '移项得到 2x = 8').hit, 'hit')
    assert.equal(byPoint(points, '两边除以 2').hit, 'miss')
    const missing = byPoint(points, '得出 x = 4')
    assert.equal(missing.confident, false, '缺项必须标需复核')
    assert.ok(missing.alignNote)
    assert.equal(missing.hit, 'miss')
    assert.equal(body.data.score, 2)
  })
})

// ── 不许放宽成模糊匹配 ───────────────────────────────────────────

test('剥掉尾部标注后两条得分点撞成同一键（歧义）：仍然不猜，继续保守', async () => {
  reset(rounds({
    scorePoints: [
      { point: '写出结论（2 分）', hit: 'hit', confident: true, evidence: '结论甲' },
      { point: '写出结论(2分)', hit: 'miss', confident: true, evidence: '' },
      { point: '写出理由（1 分）', hit: 'hit', confident: true, evidence: '因为…' },
    ],
  }))

  await withServer(async (base) => {
    const body = await (await regrade(base, {
      scorePoints: [
        { point: '写出结论', weight: 2 },
        { point: '写出结论', weight: 2 },
        { point: '写出理由', weight: 1 },
      ],
      maxScore: 5,
    })).json()
    const points = body.data.scorePoints
    assert.equal(byPoint(points, '写出理由').hit, 'hit')
    assert.equal(byPoint(points, '写出理由').confident, true)
    const dups = points.filter(p => p.point === '写出结论')
    assert.equal(dups.length, 2)
    for (const p of dups) {
      assert.equal(p.confident, false, '歧义点必须标需复核')
      assert.ok(p.alignNote)
    }
    assert.equal(dups.some(p => p.evidence === '结论甲'), false, '不得把一条的依据贴到另一条上')
  })
})

test('回显文本与基准语义不同但「看起来像」：不得近似匹配', async () => {
  reset(rounds({
    scorePoints: [
      { point: '移项得到 2x = 9（2 分）', hit: 'hit', confident: true, evidence: '2x = 9' },
      { point: '两边除以 3（1 分）', hit: 'hit', confident: true, evidence: '除以 3' },
      { point: '得出 x = 5（1 分）', hit: 'hit', confident: true, evidence: 'x = 5' },
    ],
  }))

  await withServer(async (base) => {
    const body = await (await regrade(base)).json()
    const points = body.data.scorePoints
    // 数字不同 = 不同的得分点，剥掉后缀也不能被认成同一个
    for (const name of ['移项得到 2x = 8', '两边除以 2', '得出 x = 4']) {
      const p = byPoint(points, name)
      assert.equal(p.confident, false, `「${name}」不得与近似文本匹配`)
      assert.equal(p.hit, 'miss')
    }
    assert.equal(body.data.score, 0)
  })
})
