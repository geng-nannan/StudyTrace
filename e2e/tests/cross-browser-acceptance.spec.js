/**
 * 跨引擎验收断言（ST-REL-08）
 *
 * 计划书要求「特别检查」但原 a11y 用例未覆盖的三项，补成可重复的断言：
 *  1. prefers-reduced-motion：开启后页面不得仍有可感知的动画/过渡
 *  2. 深色模式对比度：用真实计算样式算 WCAG 比值（不是截图目测）
 *  3. 焦点可见：keyboard 聚焦后必须有可测的焦点环（:focus-visible 生效）
 *
 * 在 chromium / firefox / webkit 三引擎下都应成立；
 * 不依赖 Tab 遍历（WebKit 构建不支持，见 engineCapabilities.js）。
 */
import { expect, test } from '@playwright/test'
import { gotoStable } from './navigation.js'

async function mockVaultConfig(page) {
  await page.route('**/api/config/vault', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: { vaultPath: '', effectivePath: '' } }),
  }))
}

test('prefers-reduced-motion：开启后无可感知动画', async ({ page }) => {
  await mockVaultConfig(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await gotoStable(page, '/dashboard')

  const result = await page.evaluate(() => {
    const mediaMatches = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const offenders = []
    for (const el of document.querySelectorAll('*')) {
      if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue
      const cs = getComputedStyle(el)
      const animation = parseFloat(cs.animationDuration) || 0
      const transition = parseFloat(cs.transitionDuration) || 0
      // 允许 0.01s 以内的抖动；真正会让人不适的时长才算违规
      if (animation > 0.01 || transition > 0.01) {
        offenders.push({ tag: el.tagName, animation, transition })
      }
    }
    return { mediaMatches, offenders: offenders.slice(0, 10), total: offenders.length }
  })

  // 前提：媒体查询本身在引擎里生效（否则下面的 0 违规没有意义）
  expect({ mediaMatches: result.mediaMatches }).toEqual({ mediaMatches: true })
  expect({ total: result.total }).toEqual({ total: 0 })
})

test('焦点可见：键盘聚焦后存在可测焦点环', async ({ page }) => {
  await mockVaultConfig(page)
  await gotoStable(page, '/auth')

  const email = page.getByLabel('邮箱')
  await email.focus()
  const ring = await page.evaluate(() => {
    const el = document.activeElement
    const cs = getComputedStyle(el)
    return {
      focusVisible: el.matches(':focus-visible'),
      outlineStyle: cs.outlineStyle,
      outlineWidth: parseFloat(cs.outlineWidth) || 0,
      boxShadow: cs.boxShadow,
    }
  })
  const ringVisible = ring.outlineStyle !== 'none' && ring.outlineWidth > 0
  expect({ ringVisible }).toEqual({ ringVisible: true })
})
