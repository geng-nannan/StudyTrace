/**
 * 确定性导航（跨引擎验收 ST-REL-08）
 *
 * 背景：应用首屏可能自行重定向（未登录、路由兜底、会话恢复），而 page.goto 的
 * 'networkidle' 只能等到「当前这次导航」结束。若应用在 goto 期间发起第二次导航，
 * WebKit 会直接抛
 *   page.goto: Navigation to "…/notes" is interrupted by another navigation to "…/dashboard"
 * Chromium 多数情况下会吞掉这次中断，所以同一个用例只在 WebKit 上红——
 * 不是断言错，是「等什么」没定义清楚。
 *
 * 做法：先发起导航、允许被重定向打断，再显式等到 URL 稳定的终态。
 * 不加大超时、不加 retry、不放宽断言。
 */
export async function gotoStable(page, path) {
  await page.goto(path, { waitUntil: 'commit' }).catch((error) => {
    // 被应用自身重定向打断是预期情况：后续的 waitForURL 才是真正的就绪条件
    if (!/interrupted by another navigation/i.test(String(error && error.message))) throw error
  })
  // 等到 SPA 路由停在某个具体路径上（不是 about:blank），且文档已就绪
  await page.waitForURL(url => url.href.startsWith('http://127.0.0.1') && /\/(dashboard|notes|wrong-answers|settings|analytics|review|auth|favorites|flashcards|planner|reflections|feynman|exam-papers|adaptive-path)(\?|$|\/)/.test(url.pathname), {
    waitUntil: 'domcontentloaded',
  })
  await page.waitForLoadState('load').catch(() => {})
}
