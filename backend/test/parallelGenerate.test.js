/**
 * parallelGenerate — 多 Key 并行生成的合并、回退与去重
 *
 * 对应 src/lib/deepseek.js 的 parallelGenerateGraph / parallelGenerateFlashcards。
 * 这一段此前没有任何测试：2026-11-28 实测 lib/deepseek.js 行覆盖 63.9%，
 * 未覆盖区间正是这两个函数。
 *
 * 做法：用 require.cache 把 axios 换成桩，不发真实请求；Key 数量由环境变量决定，
 * 而全局 keyPool 在模块加载时构建，所以每个用例都用 loadWithKeys(n) 重新加载
 * 一份干净的 deepseek 模块（node --test 每个文件独占一个进程，不会影响别的测试）。
 *
 * 这里固化的是「当前行为」，改实现时对应的用例会先红：
 * - 单 Key：不并行，直接返回 null，且不发任何请求；
 * - 三 Key / 双 Key：各路并发发出、各用不同的 Key；图谱节点 id 统一重排、连线去重；
 * - 任一路上游失败：整体回退，返回 null（调用方据此改走单 Key 生成）；
 * - 解析失败：图谱至少两路（三 Key）/ 一路（双 Key）有效才合并，否则回退到单结果或 null；
 * - 闪卡：三 Key 时按空行分段三等份，去重后不足 6 张返回 null；
 *   「上游没给（[]）」与「解析失败」目前落到同一个 null（待追踪缺陷 D-T3）。
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parallelBranchBudget } = require('../src/utils/aiPolicy.js')

const axiosId = require.resolve('axios')
const deepseekPath = require.resolve('../src/lib/deepseek.js')

// 当前用例的上游行为：onPost(url, body, config) => Promise<{ data }>
let onPost = async () => { throw new Error('本用例没有注入上游响应') }
const calls = []
let inFlight = 0
let maxInFlight = 0
const axiosStub = {
  post: async (url, body, config) => {
    calls.push({ url, body, config })
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    try {
      // 各路都停一小拍，才能可靠地断言「真的并发」而不是顺序执行
      await new Promise((resolve) => setTimeout(resolve, 15))
      return await onPost(url, body, config)
    } finally {
      inFlight--
    }
  },
  isAxiosError: () => false,
  get: async () => ({ data: {} }),
}
require.cache[axiosId] = { id: axiosId, filename: axiosId, loaded: true, exports: axiosStub }

process.env.AI_UPSTREAM_MAX_RETRIES = '0' // 上游失败不重试：回退用例不必等退避

const KEY_ENV = ['DEEPSEEK_API_KEY', 'DEEPSEEK_API_KEY_2', 'DEEPSEEK_API_KEY_3', 'DEEPSEEK_API_KEY_4']

/** 用 n 个测试 Key 重新加载 deepseek 模块（得到全新的 keyPool 与信号量） */
function loadWithKeys(n) {
  KEY_ENV.forEach((name, i) => {
    if (i < n) process.env[name] = `sk-test-${i + 1}`
    else delete process.env[name]
  })
  delete require.cache[deepseekPath]
  return require(deepseekPath)
}

/**
 * 每个用例开始前调用：清空调用记录，静音模块里的过程日志，
 * 并把 console.warn 收进返回的数组供断言（t.mock 会在用例结束后自动还原）。
 */
function setup(t) {
  calls.length = 0
  inFlight = 0
  maxInFlight = 0
  const warns = []
  t.mock.method(console, 'log', () => {})
  t.mock.method(console, 'error', () => {})
  t.mock.method(console, 'warn', (...args) => warns.push(args.join(' ')))
  return warns
}

const reply = (content) => async () => ({ data: { model: 'deepseek-flash', choices: [{ message: { content } }] } })
const fenced = (value) => '```json\n' + JSON.stringify(value) + '\n```'
const upstreamError = () => async () => {
  const err = new Error('upstream 500')
  err.response = { status: 500 }
  throw err
}

/** 按提示词内容把请求路由到各路：rules = [[正则, 响应函数], ...] */
function route(rules) {
  return (url, body) => {
    const text = body.messages.map((m) => m.content).join('\n')
    const hit = rules.find(([pattern]) => pattern.test(text))
    if (!hit) throw new Error('没有匹配的分支：' + text.slice(0, 40))
    return hit[1](url, body)
  }
}

// ---------- 图谱夹具 ----------
const G1 = { nodes: [{ id: 'a1', label: '基础一', group: 1 }, { id: 'a2', label: '基础二', group: 1 }], links: [{ source: 'a1', target: 'a2', value: 2 }] }
const G2 = { nodes: [{ id: 'b1', label: '进阶一', group: 2 }], links: [{ source: 'b1', target: 'b9', value: 3 }] }
const G3 = { nodes: [{ id: 'c1', label: '高阶一', group: 3 }, { id: 'c2', label: '高阶二', group: 3 }], links: [{ source: 'c1', target: 'c2' }, { source: 'c1', target: 'c2', value: 5 }] }
const GA = { nodes: [{ id: 'a1', label: '甲一', group: 1 }, { id: 'a2', label: '甲二', group: 1 }], links: [{ source: 'a1', target: 'a2', value: 2 }, { source: 'a2', target: 'a1', value: 4 }] }
const GB = { nodes: [{ id: 'b1', label: '乙一', group: 3 }], links: [{ source: 'b1', target: 'a1', value: 1 }, { source: 'b1', target: 'a1', value: 9 }] }

const ROUTE_3WAY = (r1, r2, r3) => route([
  [/基础知识点（group=1）/, r1],
  [/中等难度知识点（group=2）/, r2],
  [/高级或应用层面的知识点（group=3 或 4）/, r3],
])
const ROUTE_2WAY = (r1, r2) => route([
  [/基础到中级难度知识点/, r1],
  [/高级或应用层面的知识点/, r2],
])

// ---------- 闪卡夹具 ----------
const card = (front, back = '答案') => ({ front, back })
const para = (tag) => `${tag}：这是一段足够长的笔记内容，用来确保它会被当作独立段落参与三等份切分。`
const NOTE_4_PARAS = [para('P1'), para('P2'), para('P3'), para('P4')].join('\n\n')
const CARDS_FIRST_HALF = [card('F1'), card('F2'), card('F3'), card('F4')]

// ==================== 单 Key ====================
test('单 Key：图谱与闪卡都不并行，返回 null 且不发任何请求', async (t) => {
  setup(t)
  const { parallelGenerateGraph, parallelGenerateFlashcards } = loadWithKeys(1)

  assert.equal(await parallelGenerateGraph('二次函数'), null)
  assert.equal(await parallelGenerateFlashcards('笔记', NOTE_4_PARAS), null)
  assert.equal(calls.length, 0)
})

// ==================== 三 Key 图谱 ====================
test('三 Key 图谱：三路并发、各用一个 Key，节点重排 id、连线去重并补默认 value', async (t) => {
  setup(t)
  const { parallelGenerateGraph } = loadWithKeys(3)
  onPost = ROUTE_3WAY(reply(fenced(G1)), reply(fenced(G2)), reply(fenced(G3)))

  const result = await parallelGenerateGraph('二次函数')

  assert.deepEqual(result.nodes.map((n) => [n.id, n.label]), [
    ['1', '基础一'], ['2', '基础二'], ['3', '进阶一'], ['4', '高阶一'], ['5', '高阶二'],
  ])
  assert.deepEqual(result.links, [
    { source: '1', target: '2', value: 2 },
    { source: '3', target: 'b9', value: 3 }, // 指向未知节点的连线保留原 id
    { source: '4', target: '5', value: 2 },  // 重复连线只留第一条，缺 value 时补 2
  ])
  assert.ok(result.nodes.every((n) => !('_origId' in n)), '合并用的临时字段 _origId 不得残留')

  assert.equal(calls.length, 3)
  assert.equal(maxInFlight, 3, '三路应同时在途')
  const auths = calls.map((c) => c.config.headers.Authorization)
  assert.equal(new Set(auths).size, 3, '三路应各用不同的 Key')
  for (const c of calls) {
    assert.match(c.url, /\/chat\/completions$/)
    assert.equal(c.body.model, 'deepseek-flash')
    assert.equal(c.body.max_tokens, parallelBranchBudget('generate-graph', 3))
    assert.equal(c.body.messages.length, 2)
    assert.equal(c.config.maxRedirects, 0, '不跟随重定向，避免 Authorization 头被带去别处')
  }
})

test('三 Key 图谱：一路解析失败仍合并另外两路', async (t) => {
  setup(t)
  const { parallelGenerateGraph } = loadWithKeys(3)
  onPost = ROUTE_3WAY(reply(fenced(G1)), reply(fenced(G2)), reply('抱歉，我无法完成这个请求。'))

  const result = await parallelGenerateGraph('二次函数')

  assert.deepEqual(result.nodes.map((n) => n.label), ['基础一', '基础二', '进阶一'])
  assert.deepEqual(result.links, [{ source: '1', target: '2', value: 2 }, { source: '3', target: 'b9', value: 3 }])
})

test('三 Key 图谱：两路解析失败时回退到唯一有效的单结果（保留原 id）', async (t) => {
  const warns = setup(t)
  const { parallelGenerateGraph } = loadWithKeys(3)
  onPost = ROUTE_3WAY(reply('不是 JSON'), reply(fenced(G2)), reply(''))

  const result = await parallelGenerateGraph('二次函数')

  assert.deepEqual(result, { nodes: G2.nodes, links: G2.links })
  assert.ok(warns.some((line) => line.includes('子任务成功率不足，回退到单 Key')), '应留下回退告警')
})

test('三 Key 图谱：三路都解析失败返回 null', async (t) => {
  setup(t)
  const { parallelGenerateGraph } = loadWithKeys(3)
  onPost = ROUTE_3WAY(reply('x'), reply('y'), reply('z'))

  assert.equal(await parallelGenerateGraph('二次函数'), null)
})

test('三 Key 图谱：任一路上游报错时整体回退为 null', async (t) => {
  const warns = setup(t)
  const { parallelGenerateGraph } = loadWithKeys(3)
  onPost = ROUTE_3WAY(reply(fenced(G1)), upstreamError(), reply(fenced(G3)))

  assert.equal(await parallelGenerateGraph('二次函数'), null)
  assert.ok(warns.some((line) => line.includes('并行生成失败，回退到单 Key 模式')), '应留下回退告警')
})

// ==================== 双 Key 图谱 ====================
test('双 Key 图谱：两路合并，跨路连线按新 id 重映射，重复连线只留第一条', async (t) => {
  setup(t)
  const { parallelGenerateGraph } = loadWithKeys(2)
  onPost = ROUTE_2WAY(reply(JSON.stringify(GA)), reply(JSON.stringify(GB)))

  const result = await parallelGenerateGraph('二次函数')

  assert.deepEqual(result.nodes.map((n) => [n.id, n.label]), [['1', '甲一'], ['2', '甲二'], ['3', '乙一']])
  assert.deepEqual(result.links, [
    { source: '1', target: '2', value: 2 },
    { source: '2', target: '1', value: 4 },
    { source: '3', target: '1', value: 1 },
  ])
  assert.ok(result.nodes.every((n) => !('_origId' in n)))
  assert.equal(calls.length, 2)
  assert.equal(maxInFlight, 2)
  assert.equal(new Set(calls.map((c) => c.config.headers.Authorization)).size, 2)
  for (const c of calls) assert.equal(c.body.max_tokens, parallelBranchBudget('generate-graph', 2))
})

test('双 Key 图谱：一路解析失败时原样返回另一路（不做合并）', async (t) => {
  setup(t)
  const { parallelGenerateGraph } = loadWithKeys(2)
  onPost = ROUTE_2WAY(reply('写不出 JSON'), reply(JSON.stringify(GB)))

  assert.deepEqual(await parallelGenerateGraph('二次函数'), GB)
})

test('双 Key 图谱：任一路上游报错时回退为 null', async (t) => {
  setup(t)
  const { parallelGenerateGraph } = loadWithKeys(2)
  onPost = ROUTE_2WAY(upstreamError(), reply(JSON.stringify(GB)))

  assert.equal(await parallelGenerateGraph('二次函数'), null)
})

// ==================== 三 Key 闪卡 ====================
test('三 Key 闪卡：按空行分段三等份，空段不发请求；按正面去重、空正面丢弃', async (t) => {
  setup(t)
  const { parallelGenerateFlashcards } = loadWithKeys(3)
  onPost = route([
    [/P1：/, reply(JSON.stringify(CARDS_FIRST_HALF))],
    [/P3：/, reply(JSON.stringify([card(' F4 ', '重复卡'), card('   ', '空正面'), card('F5'), card('F6'), card('F7')]))],
  ])

  const result = await parallelGenerateFlashcards('笔记标题', NOTE_4_PARAS)

  assert.deepEqual(result.map((c) => c.front), ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7'])
  assert.equal(result.find((c) => c.front === 'F4').back, '答案', '重复卡（" F4 "）被丢弃，保留先出现的 F4')

  assert.equal(calls.length, 2, '第三份为空，不应发请求')
  assert.ok(calls[0].body.messages[1].content.includes('P1：') && calls[0].body.messages[1].content.includes('P2：'))
  assert.ok(calls[1].body.messages[1].content.includes('P3：') && calls[1].body.messages[1].content.includes('P4：'))
  assert.match(calls[0].body.messages[0].content, /前三分之一/)
  assert.match(calls[1].body.messages[0].content, /中间三分之一/)
  for (const c of calls) assert.equal(c.body.max_tokens, parallelBranchBudget('flashcards', 3))
})

test('三 Key 闪卡：去重后不足 6 张返回 null', async (t) => {
  setup(t)
  const { parallelGenerateFlashcards } = loadWithKeys(3)
  onPost = route([
    [/P1：/, reply(JSON.stringify([card('F1'), card('F2'), card('F3')]))],
    [/P3：/, reply(JSON.stringify([card('F4'), card('F5')]))],
  ])

  assert.equal(await parallelGenerateFlashcards('笔记标题', NOTE_4_PARAS), null)
})

test('三 Key 闪卡：没有够长的段落时不发请求，返回 null', async (t) => {
  setup(t)
  const { parallelGenerateFlashcards } = loadWithKeys(3)

  assert.equal(await parallelGenerateFlashcards('笔记标题', '太短'), null)
  assert.equal(calls.length, 0)
})

test('三 Key 闪卡：任一路上游报错时回退为 null', async (t) => {
  setup(t)
  const { parallelGenerateFlashcards } = loadWithKeys(3)
  onPost = route([
    [/P1：/, reply(JSON.stringify(CARDS_FIRST_HALF))],
    [/P3：/, upstreamError()],
  ])

  assert.equal(await parallelGenerateFlashcards('笔记标题', NOTE_4_PARAS), null)
})

// ==================== 双 Key 闪卡 ====================
test('双 Key 闪卡：两路合并去重，恰好 6 张算成功', async (t) => {
  setup(t)
  const { parallelGenerateFlashcards } = loadWithKeys(2)
  onPost = route([
    [/覆盖前半部分的内容/, reply(JSON.stringify(CARDS_FIRST_HALF))],
    [/覆盖后半部分的内容/, reply(JSON.stringify([card('F3', '重复'), card('F5'), card('F6')]))],
  ])

  const result = await parallelGenerateFlashcards('笔记标题', NOTE_4_PARAS)

  assert.deepEqual(result.map((c) => c.front), ['F1', 'F2', 'F3', 'F4', 'F5', 'F6'])
  assert.equal(calls.length, 2)
  for (const c of calls) assert.equal(c.body.max_tokens, parallelBranchBudget('flashcards', 2))
})

test('双 Key 闪卡：一路解析失败只剩 4 张，返回 null', async (t) => {
  setup(t)
  const { parallelGenerateFlashcards } = loadWithKeys(2)
  onPost = route([
    [/覆盖前半部分的内容/, reply(JSON.stringify(CARDS_FIRST_HALF))],
    [/覆盖后半部分的内容/, reply('这一路不是数组')],
  ])

  assert.equal(await parallelGenerateFlashcards('笔记标题', NOTE_4_PARAS), null)
})

test('D-T3 现状：「模型没给（[]）」与「解析失败」返回同一个 null，调用方无法区分', async (t) => {
  setup(t)
  const { parallelGenerateFlashcards } = loadWithKeys(2)
  const withSecondHalf = (second) => route([
    [/覆盖前半部分的内容/, reply(JSON.stringify(CARDS_FIRST_HALF))],
    [/覆盖后半部分的内容/, second],
  ])

  onPost = withSecondHalf(reply('[]'))
  const modelGaveNothing = await parallelGenerateFlashcards('笔记标题', NOTE_4_PARAS)
  onPost = withSecondHalf(reply('解析不了的内容'))
  const parseFailed = await parallelGenerateFlashcards('笔记标题', NOTE_4_PARAS)

  assert.equal(modelGaveNothing, null)
  assert.equal(parseFailed, null)
  // 修复 D-T3 时，把下面这条改成「两者可区分」的断言
  assert.equal(modelGaveNothing, parseFailed)
})

// ==================== 取消 ====================
test('信号已中止：不发起请求，两个函数都返回 null', async (t) => {
  setup(t)
  const { parallelGenerateGraph, parallelGenerateFlashcards } = loadWithKeys(3)
  const controller = new AbortController()
  controller.abort('client')

  assert.equal(await parallelGenerateGraph('二次函数', controller.signal), null)
  assert.equal(await parallelGenerateFlashcards('笔记标题', NOTE_4_PARAS, controller.signal), null)
  assert.equal(calls.length, 0)
})
