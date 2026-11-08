/**
 * aiRegradePointAlignment — 精确评分（regrade）的得分点对齐不变量（ST-P0-02）
 *
 * regrade 跑三轮、逐点取多数票。旧实现按**数组索引**把模型返回的判定贴到基准得分点上：
 *   votes = verdicts.map(v => v[idx])
 * 模型只要把得分点顺序调换、漏掉一条或重复一条，A 点的判定就会被写进 B 点——
 * 总分可能碰巧不变，但「哪一点没答到」直接错掉，用户据此复习等于被带偏。
 *
 * 本文件钉住：
 *   1) 首选稳定标识（pointId / id / index），模型换序也能对上；
 *   2) 无标识时用**唯一**文本匹配（规范化空白与全半角）；
 *   3) 歧义（同一文本出现多次）或无法匹配 → 该点标 `confident:false` 并留 alignNote，
 *      绝不按索引静默套用；
 *   4) 三轮投票与「多轮一致 = 有把握」的语义保持不变。
 *
 * 桩：require.cache 替换 axios，按轮次排队喂入上游响应，绝不产生真实网络请求。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')

const axiosCalls = []
/** 第 N 次调用取第 N 条；队列空时复用最后一条 */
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

// 每个用例带唯一题干：AI 响应有 10 分钟缓存，复用旧请求体会命中缓存而不发上游
let uniq = 0
const tag = () => `ST-P0-02-${++uniq}-${Date.now()}`

// KeyPool 在模块加载时读环境变量（dotenv 不覆盖已存在的值）：没有 Key 时
// acquire 会排队干等到超时，用例全部变成「所有 0 个 Key 均繁忙」。
process.env.DEEPSEEK_API_KEY = 'test-key-dummy-p0a'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy-p0a2'
process.env.AI_UPSTREAM_MAX_RETRIES = '0'

const aiRouter = require('../src/routes/ai.js')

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

function post(base, path, body) {
  return fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** 三轮同构：同一份模型输出连喂 3 次 */
const rounds = obj => [JSON.stringify(obj), JSON.stringify(obj), JSON.stringify(obj)]

const BASE_POINTS = [
  { point: '写出面积公式', weight: 2 },
  { point: '代入数值计算', weight: 1 },
  { point: '得出正确结果并带单位', weight: 1 },
]

function regrade(base, over = {}) {
  return post(base, '/api/ai/regrade', {
    subject: '数学',
    questionText: `求三角形面积 ${tag()}`,
    studentAnswer: '底乘高除以二，3×4÷2=6 平方厘米',
    correctAnswer: '底乘高除以二，得 6 平方厘米',
    scorePoints: BASE_POINTS,
    maxScore: 4,
    ...over,
  })
}

function reset({ queue }) {
  axiosCalls.length = 0
  if (queue) providerQueue = queue
}

/** 按得分点文本取回判定结果（响应顺序就是基准顺序） */
function byPoint(points, text) {
  const found = points.find(p => p.point === text)
  assert.ok(found, `响应里缺少得分点「${text}」：${JSON.stringify(points.map(p => p.point))}`)
  return found
}

// ── 回归点 1：模型乱序 ─────────────────────────────────────────────

test('模型把得分点顺序调换：每点判定仍按文本对回自己的点（不得按索引套用）', async () => {
  // 基准顺序：公式 / 代入 / 结果；模型倒着返回，且三点的判定各不相同
  reset({
    queue: rounds({
      scorePoints: [
        { point: '得出正确结果并带单位', hit: 'miss', confident: true, evidence: '' },
        { point: '代入数值计算', hit: 'hit', confident: true, evidence: '3×4÷2' },
        { point: '写出面积公式', hit: 'hit', confident: true, evidence: '底乘高除以二' },
      ],
    }),
  })

  await withServer(async (base) => {
    const res = await regrade(base)
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    const points = body.data.scorePoints

    assert.equal(points.length, 3)
    assert.equal(byPoint(points, '写出面积公式').hit, 'hit')
    assert.equal(byPoint(points, '代入数值计算').hit, 'hit')
    assert.equal(byPoint(points, '得出正确结果并带单位').hit, 'miss',
      '按索引套用会把「结果」点的 miss 写成「公式」点的判定')
    // 响应顺序跟随基准得分点顺序，便于前端逐点比对
    assert.deepEqual(points.map(p => p.point), BASE_POINTS.map(p => p.point))
    // 2 + 1 分命中 = 3 分
    assert.equal(body.data.score, 3)
    assert.equal(body.data.unanimousPoints, 3)
  })
})

test('三轮各自乱序：只要文本能唯一对上，投票结果与顺序无关', async () => {
  const hit = (point, evidence) => ({ point, hit: 'hit', confident: true, evidence })
  const miss = point => ({ point, hit: 'miss', confident: true, evidence: '' })
  reset({
    queue: [
      JSON.stringify({ scorePoints: [hit('写出面积公式', '公式'), hit('代入数值计算', '代入'), miss('得出正确结果并带单位')] }),
      JSON.stringify({ scorePoints: [miss('得出正确结果并带单位'), hit('写出面积公式', '公式'), hit('代入数值计算', '代入')] }),
      JSON.stringify({ scorePoints: [hit('代入数值计算', '代入'), miss('得出正确结果并带单位'), hit('写出面积公式', '公式')] }),
    ],
  })

  await withServer(async (base) => {
    const body = await (await regrade(base)).json()
    const points = body.data.scorePoints
    assert.equal(byPoint(points, '写出面积公式').hit, 'hit')
    assert.equal(byPoint(points, '代入数值计算').hit, 'hit')
    assert.equal(byPoint(points, '得出正确结果并带单位').hit, 'miss')
    assert.equal(body.data.rounds, 3)
    assert.equal(body.data.unanimousPoints, 3, '三轮对每一点的判定一致 → 全部有把握')
    assert.equal(body.data.score, 3)
  })
})

// ── 回归点 2：稳定标识优先 ──────────────────────────────────────────

test('模型给出稳定 pointId 时以标识为准，文本被改写也不影响对齐', async () => {
  reset({
    queue: rounds({
      scorePoints: [
        // 模型擅自改写了文本（补冒号 / 截断），但标识稳定 → 以标识为准
        { pointId: 'p3', point: '得出正确结果并带', hit: 'miss', confident: true },
        { pointId: 'p1', point: '写出面积公式：', hit: 'hit', confident: true, evidence: '底×高÷2' },
        { pointId: 'p2', point: '代入数值', hit: 'hit', confident: true, evidence: '3×4÷2' },
      ],
    }),
  })

  await withServer(async (base) => {
    const body = await (await regrade(base, {
      scorePoints: [
        { pointId: 'p1', point: '写出面积公式', weight: 2 },
        { pointId: 'p2', point: '代入数值计算', weight: 1 },
        { pointId: 'p3', point: '得出正确结果并带单位', weight: 1 },
      ],
    })).json()

    const points = body.data.scorePoints
    assert.equal(byPoint(points, '写出面积公式').hit, 'hit')
    assert.equal(byPoint(points, '代入数值计算').hit, 'hit')
    assert.equal(byPoint(points, '得出正确结果并带单位').hit, 'miss')
    assert.equal(body.data.score, 3)
  })
})

// ── 回归点 3：重复 / 歧义 ────────────────────────────────────────────

test('基准里两个得分点文本相同：模型给同文本多条判定时不得猜，必须标需复核', async () => {
  const dupBase = [
    { point: '写出结论', weight: 2 },
    { point: '写出结论', weight: 2 },
    { point: '写出理由', weight: 1 },
  ]
  reset({
    queue: rounds({
      scorePoints: [
        { point: '写出理由', hit: 'hit', confident: true, evidence: '因为…' },
        { point: '写出结论', hit: 'hit', confident: true, evidence: '结论甲' },
        { point: '写出结论', hit: 'miss', confident: true, evidence: '' },
      ],
    }),
  })

  await withServer(async (base) => {
    const res = await regrade(base, { scorePoints: dupBase, maxScore: 5 })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    const points = body.data.scorePoints
    assert.equal(points.length, 3)
    // 「写出理由」唯一，可以确定
    assert.equal(byPoint(points, '写出理由').hit, 'hit')
    // 两条同文本的「写出结论」无法确定哪条是哪个 → 都必须标为需复核，且不得按索引硬套
    const dups = points.filter(p => p.point === '写出结论')
    assert.equal(dups.length, 2)
    for (const p of dups) {
      assert.equal(p.confident, false, '歧义得分点必须标为需复核，不得静默按索引套用')
      assert.ok(p.alignNote && p.alignNote.length > 0, '歧义点必须留下可见的对齐说明')
    }
    // 判定没有凭空产生：歧义点的 evidence 不得来自「另一条同名点」
    assert.equal(dups.some(p => p.evidence === '结论甲'), false,
      '不得把一条同名点的依据贴到另一条上')
  })
})

test('模型返回重复条目（同一点判两次且结论相反）：该点必须标需复核而不是任选一条', async () => {
  reset({
    queue: rounds({
      scorePoints: [
        { point: '写出面积公式', hit: 'hit', confident: true, evidence: '底×高÷2' },
        { point: '写出面积公式', hit: 'miss', confident: true },
        { point: '代入数值计算', hit: 'hit', confident: true, evidence: '3×4÷2' },
        { point: '得出正确结果并带单位', hit: 'hit', confident: true, evidence: '6 平方厘米' },
      ],
    }),
  })

  await withServer(async (base) => {
    const body = await (await regrade(base)).json()
    const points = body.data.scorePoints
    assert.equal(points.length, 3, '重复条目不得让得分点变多')
    const formula = byPoint(points, '写出面积公式')
    assert.equal(formula.confident, false, '同一点收到相反判定 → 必须标为需复核')
    assert.ok(formula.alignNote, '必须留下可见的对齐说明')
    // 其余两点不受牵连
    assert.equal(byPoint(points, '代入数值计算').hit, 'hit')
    assert.equal(byPoint(points, '代入数值计算').confident, true)
    assert.equal(byPoint(points, '得出正确结果并带单位').hit, 'hit')
    assert.equal(byPoint(points, '得出正确结果并带单位').confident, true)
  })
})

// ── 回归点 4：缺项 / 额外项 / 空项 ───────────────────────────────────

test('模型漏掉某个得分点：该点标需复核且不得继承别人的判定', async () => {
  reset({
    queue: rounds({
      scorePoints: [
        // 缺「代入数值计算」
        { point: '写出面积公式', hit: 'hit', confident: true, evidence: '底×高÷2' },
        { point: '得出正确结果并带单位', hit: 'miss', confident: true },
      ],
    }),
  })

  await withServer(async (base) => {
    const body = await (await regrade(base)).json()
    const points = body.data.scorePoints
    assert.equal(points.length, 3, '缺项不得让得分点变少')
    const missing = byPoint(points, '代入数值计算')
    assert.equal(missing.confident, false, '没拿到判定的点必须标需复核')
    assert.ok(missing.alignNote)
    assert.equal(missing.hit, 'miss', '缺项在 hit 上保守记 miss（不给分），但必须带需复核标记')
    assert.equal(byPoint(points, '写出面积公式').hit, 'hit')
    assert.equal(byPoint(points, '得出正确结果并带单位').hit, 'miss')
    assert.equal(body.data.unanimousPoints, 2)
  })
})

test('模型多给了清单外的得分点：不得挤掉或错配到任何基准点', async () => {
  reset({
    queue: rounds({
      scorePoints: [
        { point: '写出面积公式', hit: 'miss', confident: true },
        { point: '代入数值计算', hit: 'hit', confident: true, evidence: '3×4÷2' },
        { point: '得出正确结果并带单位', hit: 'hit', confident: true, evidence: '6 平方厘米' },
        { point: '卷面整洁', hit: 'miss', confident: true },
      ],
    }),
  })

  await withServer(async (base) => {
    const body = await (await regrade(base)).json()
    const points = body.data.scorePoints
    assert.equal(points.length, 3, '清单外的点不得进入结果')
    assert.deepEqual(points.map(p => p.point), BASE_POINTS.map(p => p.point))
    assert.equal(byPoint(points, '写出面积公式').hit, 'miss')
    assert.equal(byPoint(points, '代入数值计算').hit, 'hit')
    assert.equal(byPoint(points, '得出正确结果并带单位').hit, 'hit')
    assert.equal(body.data.score, 2)
  })
})

test('文本对不上的得分点：不得靠空串或近似文本匹配，必须标需复核且保守不计分', async () => {
  reset({
    queue: rounds({
      scorePoints: [
        // 模型返回的文本全是改写过的（且没有一条与基准完全相同）
        { point: '写出面积公式并化简', hit: 'hit', confident: true, evidence: '底×高÷2' },
        { point: '代入数值计算', hit: 'hit', confident: true, evidence: '3×4÷2' },
      ],
    }),
  })

  await withServer(async (base) => {
    const body = await (await regrade(base, {
      scorePoints: [
        { point: '写出面积公式', weight: 3 },
        { point: '得出正确结果并带单位', weight: 1 },
      ],
      maxScore: 4,
    })).json()
    const points = body.data.scorePoints
    assert.equal(points.length, 2, '基准有几条就要回来几条')
    const unmatched = byPoint(points, '写出面积公式')
    assert.equal(unmatched.confident, false, '无法唯一对上的点必须标需复核')
    assert.ok(unmatched.alignNote, '必须留下可见的对齐说明')
    assert.equal(unmatched.hit, 'miss', '无法对上的点保守不计分（绝不拿近似文本硬套）')
    assert.equal(byPoint(points, '得出正确结果并带单位').confident, false, '模型漏判的点同样标需复核')
    assert.equal(body.data.score, 0)
  })
})

// ── 回归点 5：原有语义不许被改掉 ────────────────────────────────────

test('三轮判定不一致 → confident:false（多轮一致才是有把握），且保留多数票', async () => {
  const p = (a, b, c) => [
    JSON.stringify({ scorePoints: [{ point: '写出面积公式', hit: a, confident: true, evidence: 'e1' }] }),
    JSON.stringify({ scorePoints: [{ point: '写出面积公式', hit: b, confident: true, evidence: 'e2' }] }),
    JSON.stringify({ scorePoints: [{ point: '写出面积公式', hit: c, confident: true, evidence: 'e3' }] }),
  ]
  reset({ queue: p('hit', 'hit', 'miss') })

  await withServer(async (base) => {
    const body = await (await regrade(base, { scorePoints: [{ point: '写出面积公式', weight: 4 }], maxScore: 4 })).json()
    const point = body.data.scorePoints[0]
    assert.equal(point.hit, 'hit', '2:1 多数票 → hit')
    assert.equal(point.confident, false, '三轮不一致 → 不确定')
    assert.equal(body.data.unanimousPoints, 0)
    assert.equal(body.data.score, 4)
  })
})

test('三轮全部失败 → 502（不得凭空给出得分点结果）', async () => {
  reset({ queue: ['not json at all'] })
  await withServer(async (base) => {
    const res = await regrade(base)
    assert.equal(res.status, 502)
    const body = await res.json()
    assert.equal(body.success, undefined)
    assert.ok(body.error)
  })
})
