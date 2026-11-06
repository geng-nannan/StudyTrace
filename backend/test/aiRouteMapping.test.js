/**
 * aiRouteMapping — 验证每个 AI 路由调用了正确的策略名称
 *
 * 2026-11 起路由拆成 routes/ai.js（门面）+ routes/ai/*.js（子模块），
 * 因此改为「逐文件扫描」：先在某个文件里找到路由声明，再在该文件内向后找策略调用。
 * 不再写死单一文件路径，也不把多个文件拼成一份再找行号（跨文件边界会造成假匹配）。
 */
const { describe, it } = require('node:test')
const assert = require('node:assert')
const { readAiRouteSources } = require('./sourceScan.js')

const sources = readAiRouteSources()

/** 在所有 ai 路由文件中定位某条路由声明，返回 {file, index} */
function findRoute(route) {
  for (const file of sources) {
    const index = file.lines.findIndex((line) => line.trim().startsWith(route))
    if (index !== -1) return { file, index }
  }
  return null
}

describe('AI 路由 → 策略名称映射', () => {
  // 预期映射：router.post/path → 调用的策略名称
  const expected = [
    { route: "router.post('/ai/feynman-review'", policy: '"feynman-review"' },
    { route: "router.post('/ai/generate-exam'", policy: '"generate-exam"' },
    { route: "router.post('/ai/grade-exam'", policy: '"grade-exam"' },
  ]

  for (const { route, policy } of expected) {
    it(`路由 ${route} 调用 normalizeRequestOptions(${policy})`, () => {
      const hit = findRoute(route)
      assert.ok(hit, `未找到路由声明: ${route}（扫描 ${sources.length} 个文件）`)

      const { file, index } = hit
      // 从路由声明向后查找第一个 normalizeRequestOptions 调用（同一文件内）
      const handlerEnd = Math.min(index + 200, file.lines.length)
      const policyLine = file.lines
        .slice(index + 1, handlerEnd)
        .find((line) => line.includes('normalizeRequestOptions'))

      assert.ok(policyLine, `${file.rel}:${index + 1} 后未找到 normalizeRequestOptions 调用`)
      assert.ok(
        policyLine.includes(policy),
        `期望 ${policy}，实际找到行: "${policyLine.trim()}"`
      )
    })
  }

  it('所有 normalizeRequestOptions 调用使用已定义的策略', () => {
    // 动态读取策略表，避免新增端点时漏同步（历史教训：硬编码清单会漂移）
    const { AI_POLICY } = require('../src/utils/aiPolicy.js')
    const definedPolicies = Object.keys(AI_POLICY)
    const re = /normalizeRequestOptions\(["']([^"']+)["']\)/g

    for (const file of sources) {
      let match
      while ((match = re.exec(file.source)) !== null) {
        if (match[1] === 'default') continue // callDeepSeek 内部的 default 合法
        assert.ok(
          definedPolicies.includes(match[1]),
          `${file.rel} 出现未知策略名称 "${match[1]}" — 必须在 AI_POLICY 中定义`
        )
      }
    }
  })

  it('至少扫到门面与一个子模块（防止拆分后守卫空转）', () => {
    const fs = require('node:fs')
    const path = require('node:path')
    // 拆分前只有门面；一旦 routes/ai/ 出现，就必须真的扫到子模块，否则说明读取器退化了
    const hasSubmodules = fs.existsSync(path.join(__dirname, '..', 'src', 'routes', 'ai'))
    const min = hasSubmodules ? 2 : 1
    assert.ok(sources.length >= min, `应至少扫到 ${min} 个文件，实际 ${sources.length} 个`)
    for (const file of sources) {
      assert.ok(file.source.trim().length > 0, `${file.rel} 内容为空，守卫会静默通过`)
    }
  })
})
