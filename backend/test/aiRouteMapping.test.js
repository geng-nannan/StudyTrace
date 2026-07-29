/**
 * aiRouteMapping — 验证每个 AI 路由调用了正确的策略名称
 */
const { describe, it } = require('node:test')
const assert = require('node:assert')
const fs = require('fs')
const path = require('path')

const ROUTE_FILE = path.resolve(__dirname, '../src/routes/ai.js')
const source = fs.readFileSync(ROUTE_FILE, 'utf8')
const lines = source.split('\n')

describe('AI 路由 → 策略名称映射', () => {
  // 预期映射：router.post/path → 调用的策略名称
  const expected = [
    { route: "router.post('/ai/feynman-review'", policy: '"feynman-review"' },
    { route: "router.post('/ai/generate-exam'", policy: '"generate-exam"' },
    { route: "router.post('/ai/grade-exam'", policy: '"grade-exam"' },
  ]

  for (const { route, policy } of expected) {
    it(`路由 ${route} 调用 normalizeRequestOptions(${policy})`, () => {
      // 找到路由声明行号
      const routeIdx = lines.findIndex(l => l.trim().startsWith(route))
      assert.notStrictEqual(routeIdx, -1, `未找到路由声明: ${route}`)

      // 从路由声明向后查找第一个 normalizeRequestOptions 调用
      const searchStart = routeIdx + 1
      const handlerEnd = Math.min(routeIdx + 200, lines.length)
      const policyLine = lines.slice(searchStart, handlerEnd)
        .find(l => l.includes('normalizeRequestOptions'))

      assert.ok(policyLine, `路由 ${route} 后未找到 normalizeRequestOptions 调用`)
      assert.ok(
        policyLine.includes(policy),
        `期望 ${policy}，实际找到行: "${policyLine.trim()}"`
      )
    })
  }

  it('所有 normalizeRequestOptions 调用使用已定义的策略', () => {
    const definedPolicies = ['health', 'weekly-insight', 'assistant', 'quiz', 'feynman-review', 'grade-exam', 'flashcards', 'mindmap', 'wrong-answer', 'generate-graph', 'generate-exam', 'default']
    const re = /normalizeRequestOptions\(["']([^"']+)["']\)/g
    let match
    while ((match = re.exec(source)) !== null) {
      if (match[1] === 'default') {
        // callDeepSeek 中的 default 是合法的
        const lineIdx = source.slice(0, match.index).split('\n').length
        const line = lines[lineIdx - 1]
        if (!line.includes('callDeepSeek')) continue
      }
      // 跳过 callDeepSeek 内部的 default
      if (match[1] !== 'default') {
        assert.ok(
          definedPolicies.includes(match[1]),
          `未知策略名称 "${match[1]}" — 必须在 AI_POLICY 中定义`
        )
      }
    }
  })
})
