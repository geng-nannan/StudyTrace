/**
 * ST-P1-04 移动端导航可达性与无横向溢出 — 真实浏览器 E2E
 *
 * 覆盖计划书四条验收中的三条可机器验证部分：
 *  1. 320 / 375 / 768 宽度下核心页面无 document 级横向溢出；
 *  2. 窄屏能通过「更多」面板到达设置/分析/备份/帮助与二级学习页；
 *  3. 桌面与移动同名入口显示名一致。
 *
 * 未覆盖：真实触屏设备、iOS Safari 安全区、屏幕阅读器人工走查（标未验证）。
 */
import { expect, test } from '@playwright/test'
import { gotoStable } from './navigation.js'
import { skipIfNoTabTraversal } from './engineCapabilities.js'

const VIEWPORTS = [
  { name: 'iPhone SE 320', width: 320, height: 568 },
  { name: 'iPhone SE2 375', width: 375, height: 667 },
  { name: 'iPad 768', width: 768, height: 1024 },
]

const PAGES = ['/dashboard', '/notes', '/wrong-answers', '/settings', '/analytics']

async function mockVaultConfig(page) {
  await page.route('**/api/config/vault', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: { vaultPath: '', effectivePath: '' } }),
  }))
}

/** 文档级横向溢出：scrollWidth 明显超过 clientWidth */
async function hasHorizontalOverflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement
    const overflow = doc.scrollWidth - doc.clientWidth
    // 容忍 1px 的亚像素舍入
    return overflow > 1
  })
}

test.beforeEach(async ({ page }) => {
  await mockVaultConfig(page)
})

for (const viewport of VIEWPORTS) {
  test(`${viewport.name}: 核心页面无横向溢出`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })

    for (const path of PAGES) {
      // 同上：等 URL 稳定的终态，避免与应用重定向竞争
      await gotoStable(page, path)

      const root = page.locator('body')
      await expect(root).toBeVisible()
      expect(await hasHorizontalOverflow(page), `${path} 在 ${viewport.width}px 下出现横向溢出`).toBe(false)
    }
  })
}

test('窄屏「更多」面板可达设置/分析/备份/帮助与二级学习页', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/dashboard')

  const mobileNav = page.getByRole('navigation', { name: '移动端主导航' })
  await expect(mobileNav).toBeVisible()

  await mobileNav.getByRole('button', { name: '更多' }).click()
  const panel = page.getByRole('dialog', { name: '更多' })
  await expect(panel).toBeVisible()

  for (const path of ['/settings', '/analytics', '/reflections', '/review', '/exam-papers', '/planner', '/adaptive-path']) {
    await expect(panel.locator(`a[href="${path}"]`)).toHaveCount(1)
  }
  await expect(panel.getByRole('button', { name: '导出备份' })).toBeVisible()
  await expect(panel.getByRole('button', { name: '导入备份' })).toBeVisible()
  await expect(panel.getByRole('button', { name: /帮助/ })).toBeVisible()

  // 面板本身不得把页面撑出横向溢出
  expect(await hasHorizontalOverflow(page)).toBe(false)

  // 点进去真的能到达
  await panel.locator('a[href="/settings"]').click()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(panel).toHaveCount(0)
})

test('窄屏底部栏不再把「费曼学习」截断成「费曼」', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/dashboard')

  const mobileNav = page.getByRole('navigation', { name: '移动端主导航' })
  await expect(mobileNav.getByRole('link', { name: '费曼学习' })).toBeVisible()
  await expect(mobileNav.getByRole('link', { name: '学习反思' })).toHaveCount(0) // 反思在「更多」里
})

test('子路由仍高亮父级入口', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/wrong-answers')

  const mobileNav = page.getByRole('navigation', { name: '移动端主导航' })
  const link = mobileNav.getByRole('link', { name: '错题库' })
  await expect(link).toHaveAttribute('aria-current', 'page')
})

test('桌面端不渲染移动端底部栏（避免与侧边栏重复入口）', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.goto('/dashboard')

  await expect(page.getByRole('navigation', { name: '移动端主导航' })).toBeHidden()
  await expect(page.getByRole('navigation', { name: '主导航' })).toBeVisible()
})

// ==================== ST-P1-04b 账户区 ====================

test('移动端「更多」面板显示账户区并可进入登录', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/dashboard')

  const mobileNav = page.getByRole('navigation', { name: '移动端主导航' })
  await mobileNav.getByRole('button', { name: '更多' }).click()

  const panel = page.getByRole('dialog', { name: '更多' })
  await expect(panel).toBeVisible()

  const account = panel.getByRole('region', { name: '账户' })
  await expect(account).toBeVisible()
  // 未配置 Supabase 的本地模式下应显示「本地模式」
  await expect(account.getByText('本地模式')).toBeVisible()

  await account.getByRole('button', { name: '登录' }).click()
  await expect(page).toHaveURL(/\/auth$/)
  await expect(panel).toHaveCount(0)
})

test('账户区键盘可达：Tab 进入、Esc 关闭后焦点回到「更多」', async ({ page, browserName }) => {
  if (skipIfNoTabTraversal(browserName)) return
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/dashboard')

  const moreBtn = page.getByRole('navigation', { name: '移动端主导航' }).getByRole('button', { name: '更多' })
  await moreBtn.focus()
  await moreBtn.press('Enter')

  const panel = page.getByRole('dialog', { name: '更多' })
  await expect(panel).toBeVisible()

  // Tab 能走到面板内的账户区按钮（键盘可达）
  const loginBtn = panel.getByRole('region', { name: '账户' }).getByRole('button', { name: '登录' })
  let reached = false
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab')
    if (await loginBtn.evaluate((el) => el === document.activeElement).catch(() => false)) {
      reached = true
      break
    }
  }
  expect(reached, 'Tab 键无法到达账户区登录按钮').toBe(true)

  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(moreBtn).toBeFocused()
})

test('未登录时账户区不出现退出入口（与已登录互斥）', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await page.goto('/dashboard')

  await page.getByRole('navigation', { name: '移动端主导航' }).getByRole('button', { name: '更多' }).click()
  const account = page.getByRole('dialog', { name: '更多' }).getByRole('region', { name: '账户' })

  // 本地模式（e2e 未配置 Supabase）：有登录入口，没有退出入口
  await expect(account.getByRole('button', { name: '登录' })).toBeVisible()
  await expect(account.getByRole('button', { name: /退出/ })).toHaveCount(0)
  // 账户区保持紧凑：不含导航链接，不复制设置页
  await expect(account.getByRole('link')).toHaveCount(0)
})
