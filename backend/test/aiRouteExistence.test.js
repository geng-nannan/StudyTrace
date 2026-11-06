/**
 * AI 路由清单守卫
 *
 * 拆分 ai.js（单文件 → 门面 + routes/ai/*.js）时最容易犯的错不是报错，而是
 * 「某个子路由忘了挂」——应用照常启动，测试照常绿，直到用户点到那个功能才 404。
 * organize-note / classify-notes 就是这类：既有测试对它们零覆盖。
 *
 * 这里直接读 Express Router 的注册表（不发起 HTTP、不触达上游），把 15 条路由钉死。
 * 新增端点时请同步本清单——这是有意的：新增必须显式确认，不能靠「反正能跑」。
 */
const test = require('node:test')
const assert = require('node:assert/strict')

const router = require('../src/routes/ai.js')

const EXPECTED = [
  'GET /ai/health',
  'POST /ai/classify-notes',
  'POST /ai/feynman-review',
  'POST /ai/flashcards',
  'POST /ai/generate-exam',
  'POST /ai/generate-graph',
  'POST /ai/grade-exam',
  'POST /ai/mindmap',
  'POST /ai/organize-note',
  'POST /ai/quiz',
  'POST /ai/regrade',
  'POST /ai/verify-answer',
  'POST /ai/weekly-insight',
  'POST /ai/wrong-answer',
  'POST /ai/wrong-answer-paired',
]

function registeredRoutes() {
  const out = []
  // 子路由通过 router.use(subRouter) 挂载：这类 layer 没有 .route，需要递归进去。
  // 子路由内部注册的是绝对路径（/ai/xxx），所以无需拼接前缀。
  const walk = (stack) => {
    for (const layer of stack || []) {
      if (layer.route) {
        out.push(`${Object.keys(layer.route.methods)[0].toUpperCase()} ${layer.route.path}`)
      } else if (layer.handle && Array.isArray(layer.handle.stack)) {
        walk(layer.handle.stack)
      }
    }
  }
  walk(router.stack)
  return out.sort()
}

test('门面导出的 Router 挂全了 15 条 AI 路由', () => {
  assert.deepEqual(registeredRoutes(), EXPECTED)
})

test('门面仍向测试暴露两个考试校验函数', () => {
  assert.equal(typeof router.validateGeneratedExamQuestions, 'function')
  assert.equal(typeof router.validateGradedExamResults, 'function')
})
