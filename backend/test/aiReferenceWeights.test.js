/**
 * aiReferenceWeights — 原卷「参考要点权重」必须是正数（缺口反馈 5）
 *
 * 权重是分值占比：0 表示「这个要点不计分」，负数根本没有意义。
 * 旧实现让 0/负数原样通过，或在展示层静默改成等分权重——用户完全看不到
 * 上游输出有问题。这里钉两点：
 *   1) 非法权重 → 502 REFERENCE_WEIGHT_INVALID，明确点名题号与要点序号；
 *   2) 补全重试给出的非法权重 → 跳过该题，保留首轮结果，不静默等分顶替。
 *
 * 独立文件 = 独立进程 = 独立限流计数（heavyLimiter 20/min 是进程级共享的）。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

const axiosCalls = []
let providerQueue = ['{"questions":[]}']

const axiosStub = {
  post: async (url, body) => {
    axiosCalls.push({ url, body })
    const content = providerQueue.length > 1 ? providerQueue.shift() : providerQueue[0]
    return {
      data: { model: 'deepseek-flash', choices: [{ message: { content } }], usage: {} },
    }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
const axiosId = require.resolve('axios')
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

process.env.DEEPSEEK_API_KEY = 'test-key-dummy-a'
process.env.DEEPSEEK_API_KEY_1 = 'test-key-dummy-b'
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-weights-')),
  'local'
)

const app = require('../src/index.js')
const { loadOrCreateLocalToken } = require('../src/middleware/auth.js')

const TOKEN = loadOrCreateLocalToken()

function pngDataUrl(decodedBytes, seed = 7) {
  return `data:image/png;base64,${Buffer.alloc(decodedBytes, seed).toString('base64')}`
}

const upstream = obj => JSON.stringify(obj)

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

function scanPaired(base, { originImages, sheetImages, subject = '数学' } = {}) {
  return fetch(base + '/api/ai/wrong-answer-paired', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ subject, originImages, sheetImages }),
  })
}

function reset({ queue, calls = true } = {}) {
  if (calls) axiosCalls.length = 0
  if (queue) providerQueue = queue
}

test('原卷参考要点权重为 0 或负数 → 502 REFERENCE_WEIGHT_INVALID，不静默等分', async () => {
  reset({
    queue: [upstream({
      questions: [
        {
          index: 1, questionNumber: '9', questionType: 'essay',
          questionText: '证明题', correctAnswer: '略', maxScore: 6,
          scorePoints: [{ point: '第一步', weight: 0 }, { point: '第二步', weight: 6 }],
        },
        {
          index: 2, questionNumber: '10(2)', questionType: 'essay',
          questionText: '计算题', correctAnswer: '略', maxScore: 8,
          scorePoints: [{ point: '列式', weight: 8 }, { point: '结果', weight: -3 }],
        },
      ],
    })],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 502, JSON.stringify(body))
    assert.equal(body.code, 'REFERENCE_WEIGHT_INVALID')
    assert.match(body.error, /权重/)
    assert.match(body.error, /第9题第1个要点权重=0/, '错误必须点名 0 权重')
    assert.match(body.error, /第10\(2\)题第2个要点权重=-3/, '错误必须点名负数权重')
    assert.equal(axiosCalls.length, 1, '原卷轮校验失败后不得继续发答题卡轮')
  })
})

test('补全重试给出的权重非法 → 跳过该题，保留首轮结果而不是等分顶替', async () => {
  reset({
    queue: [
      upstream({
        questions: [{
          index: 1, questionNumber: '11', questionType: 'essay',
          questionText: '证明题', correctAnswer: '略', maxScore: 6,
        }],
      }),
      upstream({ answers: [{ questionNumber: '11', studentAnswer: '略写', pageNumber: 1 }] }),
      upstream({
        questions: [{
          index: 1, questionNumber: '11', questionType: 'essay',
          questionText: '证明题', correctAnswer: '略', maxScore: 6,
          scorePoints: [{ point: '错误要点', weight: 0 }],
        }],
      }),
    ],
  })

  await withServer(async (base) => {
    const res = await scanPaired(base, {
      originImages: [pngDataUrl(1024)],
      sheetImages: [pngDataUrl(1024)],
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    assert.equal(axiosCalls.length, 3, '应当真实发起一次补全重试')
    const q = body.data.questions[0]
    assert.deepEqual(q.referencePoints, [], '非法权重不得被等分回填成合法要点')
    assert.equal(q.isCorrect, null)
  })
})
