/**
 * Playwright 引擎能力检测（跨浏览器验收 ST-REL-08）
 *
 * 事实（2026-11-08 本机实测，见 docs/CROSS-BROWSER-2026-11-08.md）：
 * Playwright 打包的 WebKit 在**任何页面**上都无法用 keyboard.press('Tab') 把焦点
 * 从一个按钮移到下一个：
 *   setContent('<button id=a>A</button><button id=b>B</button><button id=c>C</button>')
 *   聚焦 a 后连按 3 次 Tab：
 *     chromium → ["b","c","BODY"]
 *     firefox  → ["b","c","c"]
 *     webkit   → ["BODY","BODY","BODY"]
 * 这不是本应用的可访问性缺陷，而是该引擎构建在无头环境下的 Tab 遍历限制
 * （真机 Safari 的 Tab 走查需要在 macOS 上人工验证，见报告「未验证项」）。
 *
 * 因此「用 Tab 走查键盘可达性」的用例必须显式声明引擎前提：
 * 不支持 Tab 遍历的引擎上标记为**跳过并注明原因**，而不是：
 *   - 放宽断言让它「通过」（会把真实缺陷一起放过）
 *   - 靠改 timeout 硬撑（推不出焦点）
 * 支持该能力的引擎上这些用例照常严格断言。
 */
import { test } from '@playwright/test'

/** 该引擎的 keyboard.press('Tab') 能否在元素间推进焦点 */
export const ENGINE_HAS_TAB_TRAVERSAL = {
  chromium: true,
  firefox: true,
  webkit: false,
}

/**
 * 在「键盘 Tab 走查」类用例内部调用：引擎不具备 Tab 遍历能力时跳过并写明原因。
 * 返回 true 表示「已跳过，用例应立即 return」。
 */
export function skipIfNoTabTraversal(browserName) {
  if (ENGINE_HAS_TAB_TRAVERSAL[browserName]) return false
  test.skip(
    true,
    `Playwright ${browserName} 无法用 Tab 在元素间推进焦点（引擎限制，非应用缺陷）；` +
      '真机 Safari 键盘走查需人工验证，见 docs/CROSS-BROWSER-2026-11-08.md',
  )
  return true
}
