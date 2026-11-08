/**
 * ST-P1-05：axe-core 自动可访问性检查的公共封装。
 *
 * 只包 axe.run + 结果整理，不做断言逻辑——不同页面允许的白名单不同，
 * 断言留在各自的测试里，避免「统一放水」。
 *
 * 用途区分：
 *  - `seriousViolations()` 只返回 critical/serious，页面测试用它断言为空。
 *  - moderate/minor 不阻塞，但要连同 id 一起打出来，防止悄悄累积。
 */
import axe from 'axe-core'

/** jsdom 里做不到的检查项：没有真实布局与颜色计算，跑出来全是误报 */
export const JSDOM_DISABLED_RULES = {
  'color-contrast': { enabled: false },
  'color-contrast-enhanced': { enabled: false },
  'landmark-one-main': { enabled: false },
  'region': { enabled: false },
  'page-has-heading-one': { enabled: false },
  'meta-viewport': { enabled: false },
  'bypass': { enabled: false },
}

/**
 * @param {HTMLElement} container
 * @param {Object} [options]
 * @param {Object} [options.rules] - 额外覆盖的规则开关
 * @returns {Promise<{critical: Array, serious: Array, moderate: Array, minor: Array, all: Array}>
 */
export async function runAxe(container, options = {}) {
  const results = await axe.run(container, {
    runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] },
    rules: { ...JSDOM_DISABLED_RULES, ...(options.rules || {}) },
  })

  const byImpact = { critical: [], serious: [], moderate: [], minor: [] }
  for (const violation of results.violations) {
    const impact = violation.impact || 'minor'
    const entry = {
      id: violation.id,
      impact,
      help: violation.help,
      nodes: violation.nodes.map(n => n.target.join(' ')),
    }
    ;(byImpact[impact] || byImpact.minor).push(entry)
  }

  return {
    ...byImpact,
    all: results.violations.map(v => ({ id: v.id, impact: v.impact })),
    incomplete: results.incomplete.map(v => v.id),
  }
}

/** 只保留 critical + serious（页面验收标准） */
export function seriousViolations(result) {
  return [...result.critical, ...result.serious]
}
