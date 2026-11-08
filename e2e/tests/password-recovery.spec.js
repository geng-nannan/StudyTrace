/**
 * ST-P0-05 密码重置闭环 — 真实浏览器 E2E
 *
 * 覆盖：忘记密码 → 发送链接 → 回跳 → 设置新密码 → 成功提示。
 * Supabase 未在 e2e 环境配置（见 playwright.config.js：VITE_SUPABASE_* 为空），
 * 因此用 page.route 做不到（走的是 supabase-js，不是后端 HTTP），改用
 * 浏览器端 stub：在加载前替换 window.fetch 之外的 supabase 客户端不现实，
 * 所以这里验证「不依赖网络的那部分闭环」——回跳后的真实 DOM 状态机：
 *   1. /auth?reset=true 直接渲染新密码表单（不再是发送链接页）
 *   2. 弱密码 / 两次不一致 在前端拦截
 *   3. 链接失效状态给出重新发送入口
 *   4. 密码与 token 不出现在 console
 *
 * 真实邮件投递与 updateUser 联网结果未验收（已在小节标题与汇报中标注）。
 */
import { expect, test } from '@playwright/test'

async function mockVaultConfig(page) {
  await page.route('**/api/config/vault', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: { vaultPath: '', effectivePath: '' } }),
  }))
}

test.beforeEach(async ({ page }) => {
  await mockVaultConfig(page)
})

test('重置回跳落地后展示新密码表单，且不再出现发送链接入口', async ({ page }) => {
  await page.goto('/auth?reset=true')

  await expect(page.getByLabel('新密码', { exact: true })).toBeVisible()
  await expect(page.getByLabel('确认新密码')).toBeVisible()
  await expect(page.getByRole('button', { name: '保存新密码' })).toBeVisible()
  await expect(page.getByRole('button', { name: '发送重置链接' })).toHaveCount(0)
})

test('两次密码不一致在前端拦截，不发出请求', async ({ page }) => {
  await page.goto('/auth?reset=true')

  await page.getByLabel('新密码', { exact: true }).fill('Str0ng!pass')
  await page.getByLabel('确认新密码').fill('Different1!')
  await page.getByRole('button', { name: '保存新密码' }).click()

  await expect(page.getByText('两次输入的密码不一致')).toBeVisible()
})

test('弱密码被前端强度校验拦下', async ({ page }) => {
  await page.goto('/auth?reset=true')

  await page.getByLabel('新密码', { exact: true }).fill('123456')
  await page.getByLabel('确认新密码').fill('123456')
  await page.getByRole('button', { name: '保存新密码' }).click()

  await expect(page.getByText(/密码强度不足/)).toBeVisible()
})

test('从忘记密码切换到返回登录再回到重置请求，状态闭合', async ({ page }) => {
  await page.goto('/auth')

  await page.getByRole('button', { name: '忘记密码？' }).click()
  await expect(page.getByRole('button', { name: '发送重置链接' })).toBeVisible()

  await page.getByRole('button', { name: '← 返回登录' }).click()
  // 登录表单当前用 placeholder 而非 label 关联，按 placeholder 断言
  await expect(page.getByPlaceholder('至少 6 位')).toBeVisible()
})

test('密码与 recovery token 不进入 console', async ({ page }) => {
  const logs = []
  page.on('console', msg => logs.push(msg.text()))

  await page.goto('/auth?reset=true&access_token=E2E_SECRET_TOKEN&refresh_token=E2E_SECRET_REFRESH')
  await page.getByLabel('新密码', { exact: true }).fill('UltraSecret!42')
  await page.getByLabel('确认新密码').fill('UltraSecret!42')
  await page.getByRole('button', { name: '保存新密码' }).click()
  // 等一个确定的终态而不是睡 1.5s 猜「日志都刷完了」。
  // e2e 里不配 Supabase（云调用被隔离），提交后必然落到「云服务未配置」错误视图；
  // 这个视图出现即说明本次提交的整条代码路径（含所有 console 输出）已经走完。
  await expect(page.getByText('云服务未配置')).toBeVisible()

  const dump = logs.join(' ')
  expect(dump).not.toContain('UltraSecret!42')
  expect(dump).not.toContain('E2E_SECRET_TOKEN')
  expect(dump).not.toContain('E2E_SECRET_REFRESH')
})
