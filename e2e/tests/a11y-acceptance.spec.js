/**
 * ST-REL-07 真实浏览器可访问性验收 — Chromium（禁止用 jsdom 结论代替）
 *
 * 覆盖计划书 §5 ST-REL-07 的机器可判定部分：
 *  1. 键盘走查：Auth / 移动「更多」面板 / 扫描弹窗与结果确认 / 错题手动录入 /
 *     Review 知识点自评 / Settings 滑块
 *  2. 深色模式 WCAG 对比度（真实计算样式，算 ratio，不用截图目测）
 *  3. 320 / 375 / 768 三档无 document 级横向溢出
 *  4. Toast role/aria-live 在真实 DOM 中的取值
 *
 * 未覆盖（验收报告里必须写「未验证」）：
 *  - VoiceOver / NVDA 的实际播报
 *  - 真机触屏
 *  - Windows / Safari / Firefox
 */
import { expect, test } from '@playwright/test'
import { gotoStable } from './navigation.js'
import { skipIfNoTabTraversal } from './engineCapabilities.js'

async function mockVaultConfig(page) {
  await page.route('**/api/config/vault', route => route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ success: true, data: { vaultPath: '', effectivePath: '' } }),
  }))
}

/** 注: 焦点元素的可读描述，用于断言「焦点在哪」而不是只断言「有焦点」 */
async function focusedInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement
    if (!el) return null
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role'),
      ariaLabel: el.getAttribute('aria-label'),
      text: (el.textContent || '').trim().slice(0, 40),
      type: el.getAttribute('type'),
      htmlFor: el.getAttribute('for'),
      id: el.id || null,
      inDialog: !!el.closest('[role="dialog"],[role="alertdialog"]'),
      labelText: (() => {
        if (el.id) {
          const lab = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
          if (lab) return (lab.textContent || '').trim().slice(0, 40)
        }
        const wrapping = el.closest('label')
        return wrapping ? (wrapping.textContent || '').trim().slice(0, 40) : null
      })(),
    }
  })
}

/** 焦点可见性：真实计算 :focus-visible 的 outline 或 box-shadow */
async function focusRingInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement
    if (!el) return null
    const cs = getComputedStyle(el)
    return {
      outlineStyle: cs.outlineStyle,
      outlineWidth: cs.outlineWidth,
      outlineColor: cs.outlineColor,
      boxShadow: cs.boxShadow,
    }
  })
}

function hasVisibleFocusRing(ring) {
  if (!ring) return false
  const outlineVisible = ring.outlineStyle !== 'none' && parseFloat(ring.outlineWidth) > 0
  const shadowVisible = ring.boxShadow && ring.boxShadow !== 'none'
  return Boolean(outlineVisible || shadowVisible)
}

// ===================== 1. Auth 键盘顺序 =====================

test('Auth：Tab 顺序为 邮箱 → 密码 → 提交，焦点始终可见', async ({ page, browserName }) => {
  // WebKit 构建不支持 Tab 推进焦点（引擎限制），见 engineCapabilities.js
  if (skipIfNoTabTraversal(browserName)) return
  await mockVaultConfig(page)
  await page.goto('/auth', { waitUntil: 'networkidle' })

  await page.getByLabel('邮箱').focus()
  const order = []
  for (let i = 0; i < 3; i += 1) {
    const info = await focusedInfo(page)
    order.push(info?.labelText || info?.ariaLabel || info?.text)
    const ring = await focusRingInfo(page)
    expect({ step: i, visible: hasVisibleFocusRing(ring) }, `第 ${i + 1} 个焦点应可见`).toEqual({ step: i, visible: true })
    await page.keyboard.press('Tab')
  }

  expect(order[0]).toBe('邮箱')
  expect(order[1]).toBe('密码')
  // 第三个焦点是提交按钮
  expect(order[2]).toMatch(/登录|注册|发送重置链接/)
})

test('Auth：输入框有可访问名（label 关联真实生效）', async ({ page }) => {
  await mockVaultConfig(page)
  await page.goto('/auth', { waitUntil: 'networkidle' })
  await expect(page.getByLabel('邮箱')).toBeVisible()
  await expect(page.getByLabel('密码')).toBeVisible()
  // 可访问名来自真实关联，不是 placeholder
  const emailName = await page.getByLabel('邮箱').evaluate(el => el.labels?.[0]?.textContent?.trim() || '')
  expect(emailName).toBe('邮箱')
})

// ===================== 2. 移动「更多」面板 =====================

test('移动「更多」面板：打开焦点进入、Tab 圈定不逃逸、Esc 关闭焦点回触发按钮', async ({ page, browserName }) => {
  if (skipIfNoTabTraversal(browserName)) return
  await mockVaultConfig(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/dashboard', { waitUntil: 'networkidle' })

  const moreButton = page.getByRole('button', { name: /更多/ })
  await moreButton.click()

  const dialog = page.getByRole('dialog', { name: '更多' })
  await expect(dialog).toBeVisible()

  // 焦点进入弹窗
  const afterOpen = await focusedInfo(page)
  expect(afterOpen?.inDialog).toBe(true)

  // Tab 圈定：连按 30 次仍不逃出弹窗
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press('Tab')
    const info = await focusedInfo(page)
    expect({ i, inDialog: info?.inDialog }).toEqual({ i, inDialog: true })
  }

  // Shift+Tab 反向也不逃逸
  for (let i = 0; i < 10; i += 1) {
    await page.keyboard.press('Shift+Tab')
    const info = await focusedInfo(page)
    expect({ i, inDialog: info?.inDialog }).toEqual({ i, inDialog: true })
  }

  // Esc 关闭，焦点回触发按钮（不是 body）
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  const afterEsc = await focusedInfo(page)
  expect(afterEsc?.tag).not.toBe('body')
  expect(afterEsc?.inDialog).toBe(false)
  expect(afterEsc?.text).toMatch(/更多|设置|今日/)
})

// ===================== 3. 错题手动录入 =====================

test('错题手动录入：弹窗焦点进入、Tab 不逃逸、Esc 关闭焦点回触发按钮', async ({ page, browserName }) => {
  if (skipIfNoTabTraversal(browserName)) return
  await mockVaultConfig(page)
  await page.goto('/wrong-answers', { waitUntil: 'networkidle' })

  const trigger = page.getByRole('button', { name: /手动录入/ })
  await trigger.click()

  const dialog = page.getByRole('dialog', { name: /手动录入错题/ })
  await expect(dialog).toBeVisible()

  expect((await focusedInfo(page))?.inDialog).toBe(true)

  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab')
    const info = await focusedInfo(page)
    expect({ i, inDialog: info?.inDialog }).toEqual({ i, inDialog: true })
  }

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  const afterEsc = await focusedInfo(page)
  expect(afterEsc?.tag).not.toBe('body')
  expect(afterEsc?.text).toMatch(/手动录入/)
})

test('错题手动录入：表单控件全部有可访问名', async ({ page }) => {
  await mockVaultConfig(page)
  await page.goto('/wrong-answers', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /手动录入/ }).click()

  const dialog = page.getByRole('dialog', { name: /手动录入错题/ })
  await expect(dialog).toBeVisible()

  // 逐个检查弹窗内所有可标注控件都有可访问名（label / aria-label / aria-labelledby）
  const unnamed = await dialog.evaluate((root) => {
    const controls = [...root.querySelectorAll('input, select, textarea')]
    return controls
      .filter((el) => el.type !== 'hidden')
      .filter((el) => {
        const hasLabelFor = el.id && root.querySelector(`label[for="${CSS.escape(el.id)}"]`)
        const hasWrapping = el.closest('label')
        const hasAria = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')
        return !(hasLabelFor || hasWrapping || hasAria)
      })
      .map((el) => el.outerHTML.slice(0, 80))
  })
  expect(unnamed).toEqual([])
})

// ===================== 4. 扫描弹窗与结果确认 =====================

test('扫描弹窗：焦点进入、Tab 不逃逸、Esc 关闭焦点回触发按钮', async ({ page, browserName }) => {
  if (skipIfNoTabTraversal(browserName)) return
  await mockVaultConfig(page)
  await page.goto('/wrong-answers', { waitUntil: 'networkidle' })

  const trigger = page.getByRole('button', { name: /扫描试卷/ })
  await trigger.click()

  const dialog = page.getByRole('dialog', { name: /扫描试卷/ })
  await expect(dialog).toBeVisible()

  expect((await focusedInfo(page))?.inDialog).toBe(true)

  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab')
    const info = await focusedInfo(page)
    expect({ i, inDialog: info?.inDialog }).toEqual({ i, inDialog: true })
  }

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  const afterEsc = await focusedInfo(page)
  expect(afterEsc?.tag).not.toBe('body')
  expect(afterEsc?.text).toMatch(/扫描试卷/)
})

// ===================== 5. Review 知识点自评三按钮 =====================

test('Review 知识点自评：三个按钮可 Tab 到且有可访问名', async ({ page }) => {
  await mockVaultConfig(page)
  // 知识点复习入口：type=weakKnowledge 需要有队列才会有自评区；e2e 库里没有知识点数据，
  // 这里断言的是「页面可达 + 不崩溃 + 若出现三按钮则它们可聚焦」
  const response = await page.goto('/review?type=weakKnowledge', { waitUntil: 'networkidle' })
  expect(response?.status()).toBe(200)

  const buttons = page.getByRole('button', { name: /已掌握|未掌握|跳过/ })
  const count = await buttons.count()
  if (count > 0) {
    for (let i = 0; i < count; i += 1) {
      const btn = buttons.nth(i)
      await btn.focus()
      const ring = await focusRingInfo(page)
      expect({ i, visible: hasVisibleFocusRing(ring) }).toEqual({ i, visible: true })
    }
  }
  // 记录实际数量，避免「0 个也算过」被误读为已验证
  test.info().annotations.push({ type: 'review-buttons', description: `实际渲染 ${count} 个自评按钮` })
})

// ===================== 6. Settings 滑块方向键 =====================

test('Settings：滑块可用方向键调整，且有可访问名', async ({ page }) => {
  await mockVaultConfig(page)
  await page.goto('/settings', { waitUntil: 'networkidle' })

  const sliders = page.locator('input[type="range"]')
  const count = await sliders.count()
  test.info().annotations.push({ type: 'range-count', description: `Settings 渲染 ${count} 个滑块` })

  if (count === 0) {
    // 滑块在外观面板里，切过去
    await page.getByRole('button', { name: /外观/ }).click().catch(() => {})
  }

  const first = page.locator('input[type="range"]').first()
  await expect(first).toBeVisible()

  const name = await first.evaluate(el => el.getAttribute('aria-label') || el.labels?.[0]?.textContent || '')
  expect(name.length).toBeGreaterThan(0)

  const before = await first.inputValue()
  await first.focus()
  await page.keyboard.press('ArrowRight')
  const afterRight = await first.inputValue()
  expect(afterRight).not.toBe(before)

  await page.keyboard.press('ArrowLeft')
  const afterLeft = await first.inputValue()
  expect(afterLeft).toBe(before)
})

// ===================== 7. Toast aria-live =====================

test('Toast：真实 DOM 中 role / aria-live 生效', async ({ page }) => {
  await mockVaultConfig(page)
  await page.goto('/settings', { waitUntil: 'networkidle' })

  // 通过页面上的真实操作触发一个 toast：切换主题
  await page.evaluate(() => {
    const container = document.createElement('div')
    container.id = '__a11y_toast_probe'
    document.body.appendChild(container)
  })

  // 直接派发一个应用内的 toast：点击「外观」里的按钮会调用 toast.success
  const clicked = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')]
    const target = buttons.find(b => /外观|深色|浅色|跟随系统/.test(b.textContent || ''))
    if (target) { target.click(); return true }
    return false
  })
  test.info().annotations.push({ type: 'toast-trigger', description: clicked ? '已点击主题按钮' : '未找到主题按钮' })

  // 断言容器与单条的 role/aria-live 取值（真实 DOM，不是 jsdom）
  const probe = await page.evaluate(() => {
    const region = document.querySelector('.toast-container')
    const item = document.querySelector('.toast-item')
    return {
      regionRole: region?.getAttribute('role') || null,
      regionLabel: region?.getAttribute('aria-label') || null,
      itemRole: item?.getAttribute('role') || null,
      itemLive: item?.getAttribute('aria-live') || null,
      itemAtomic: item?.getAttribute('aria-atomic') || null,
      count: document.querySelectorAll('.toast-item').length,
    }
  })
  test.info().annotations.push({ type: 'toast-dom', description: JSON.stringify(probe) })

  expect(probe.regionRole).toBe('region')
  expect(probe.regionLabel).toBe('通知')
  if (probe.count > 0) {
    expect(['status', 'alert']).toContain(probe.itemRole)
    expect(['polite', 'assertive']).toContain(probe.itemLive)
    expect(probe.itemAtomic).toBe('true')
  }
})

// ===================== 8. 深色模式真实对比度 =====================

/**
 * 用真实计算样式算 WCAG 对比度：取元素的 color 与向上找到的第一个不透明背景。
 * 不做截图目测，不引入 axe（axe 的 color-contrast 在部分浏览器配置下会 incomplete）。
 */
const CONTRAST_PAGES = ['/dashboard', '/notes', '/wrong-answers', '/settings', '/analytics']

async function computeContrastFindings(page) {
  return page.evaluate(() => {
    function parseColor(value) {
      // 注意：这是 page.evaluate 的函数体，源码里的双反斜杠会变成正则里的字面量 \\，
      // 永远匹配不到 "rgb(...)"，导致所有元素都被判为「解析失败」而静默跳过。
      // 必须是单反斜杠。
      const m = String(value).match(/rgba?\(([^)]+)\)/)
      if (!m) return null
      const parts = m[1].split(',').map(v => parseFloat(v.trim()))
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 }
    }

    function relativeLuminance({ r, g, b }) {
      const channel = (c) => {
        const s = c / 255
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
      }
      const R = channel(r)
      const G = channel(g)
      const B = channel(b)
      return 0.2126 * R + 0.7152 * G + 0.0722 * B
    }

    function contrastRatio(fg, bg) {
      const l1 = relativeLuminance(fg)
      const l2 = relativeLuminance(bg)
      const light = Math.max(l1, l2)
      const dark = Math.min(l1, l2)
      return (light + 0.05) / (dark + 0.05)
    }

    /** 向上找第一个不透明背景；返回 null 表示找不到（页面底色透明） */
    function resolveBackground(el) {
      let node = el
      while (node && node !== document.documentElement) {
        const cs = getComputedStyle(node)
        const bg = parseColor(cs.backgroundColor)
        if (bg && bg.a >= 0.99) return bg
        node = node.parentElement
      }
      const rootBg = parseColor(getComputedStyle(document.body).backgroundColor)
      if (rootBg && rootBg.a >= 0.99) return rootBg
      return null
    }

    function effectiveFontSizePx(el, cs) {
      return parseFloat(cs.fontSize) || 16
    }

    function isBold(cs) {
      const w = cs.fontWeight
      if (w === 'bold' || w === 'bolder') return true
      const n = parseInt(w, 10)
      return Number.isFinite(n) && n >= 700
    }

    const results = []
    const seen = new Set()
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let textNode
    while ((textNode = walker.nextNode())) {
      const raw = (textNode.nodeValue || '').trim()
      if (!raw) continue
      const el = textNode.parentElement
      if (!el) continue
      const cs = getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue
      const rect = el.getBoundingClientRect()
      if (rect.width < 1 || rect.height < 1) continue

      const fg = parseColor(cs.color)
      const bg = resolveBackground(el)
      if (!fg || !bg) continue

      const size = effectiveFontSizePx(el, cs)
      const bold = isBold(cs)
      // WCAG 1.4.3 AA：普通文本 4.5:1；大文本（>=24px 或 >=18.66px 粗体）3:1
      const large = size >= 24 || (bold && size >= 18.66)
      const required = large ? 3 : 4.5
      const ratio = contrastRatio(fg, bg)

      const key = [raw.slice(0, 30), cs.color, bg.r, bg.g, bg.b].join('|')
      if (seen.has(key)) continue
      seen.add(key)

      if (ratio < required) {
        results.push({
          text: raw.slice(0, 40),
          color: cs.color,
          background: `rgb(${bg.r}, ${bg.g}, ${bg.b})`,
          ratio: Math.round(ratio * 100) / 100,
          required,
          fontSize: size,
          bold,
        })
      }
    }
    return results
  })
}

for (const path of CONTRAST_PAGES) {
  test(`深色模式对比度：${path} 无低于 WCAG AA 的文本`, async ({ page }) => {
    await mockVaultConfig(page)
    await page.addInitScript(() => {
      try { window.localStorage.setItem('studytrace-theme', 'dark') } catch { /* 忽略 */ }
    })
    await page.goto(path, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    // 不用固定 sleep。等三类确定信号：
    //  1. 字体加载完成（避免回退字体先绘一帧字宽变化）
    //  2. 两帧绘制
    //  3. 所有进行中的 CSS 过渡结束 —— 深色类切换后 .transition-colors 元素
    //     会从浅色值过渡到深色值，中途取到的是两个值的插值（实测 text-gray-600
    //     从 #4b5563 过渡到 #cbd5e1 时中间态是 rgb(97,107,121)，对比度 2.71:1）。
    //     那是测量时刻问题，不是稳定态缺陷；等 transitionend/document.getAnimations 收敛再取。
    await page.evaluate(() => document.fonts?.ready)
    await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    }))
    await page.evaluate(() => Promise.all(
      document.getAnimations().map((animation) => animation.finished.catch(() => {}))
    ))

    // 先证明深色模式真的生效了，否则「没找到问题」可能只是测了浅色页
    const darkApplied = await page.evaluate(() => ({
      htmlDark: document.documentElement.classList.contains('dark'),
      bodyBg: getComputedStyle(document.body).backgroundColor,
    }))
    expect({ path, dark: darkApplied.htmlDark }).toEqual({ path, dark: true })
    expect({ path, bg: darkApplied.bodyBg }).toEqual({ path, bg: 'rgb(30, 41, 59)' })

    const findings = await computeContrastFindings(page)
    test.info().annotations.push({
      type: 'contrast-findings',
      description: findings.length === 0 ? '无问题' : JSON.stringify(findings),
    })
    // 诊断：确认检测器确实扫到了文本，而不是空转返回 []
    const scanned = await page.evaluate(() => {
      let n = 0
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) n += 1
      return n
    })
    test.info().annotations.push({ type: 'text-nodes', description: String(scanned) })
    expect({ path, scannedTextNodes: { has: scanned > 5 } }).toEqual({ path, scannedTextNodes: { has: true } })
    expect({ path, findings }).toEqual({ path, findings: [] })
  })
}

// ===================== 9. 三档宽度无横向溢出 =====================

const OVERFLOW_VIEWPORTS = [320, 375, 768]
const OVERFLOW_PAGES = ['/dashboard', '/notes', '/wrong-answers', '/settings', '/analytics', '/review']

for (const width of OVERFLOW_VIEWPORTS) {
  test(`无横向溢出：${width}px × ${OVERFLOW_PAGES.length} 页`, async ({ page }) => {
    await mockVaultConfig(page)
    await page.setViewportSize({ width, height: 812 })

    const offenders = []
    for (const path of OVERFLOW_PAGES) {
      // 应用首屏可能自行重定向，goto 会被打断（WebKit 抛 interrupted by another navigation）。
      // 用确定性导航等 URL 稳定，而不是加大超时。
      await gotoStable(page, path)
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement
        return doc.scrollWidth - doc.clientWidth
      })
      if (overflow > 1) offenders.push({ path, overflow })
    }
    test.info().annotations.push({
      type: 'overflow-scan',
      description: `${width}px: ${OVERFLOW_PAGES.length} 页，溢出 ${offenders.length} 页`,
    })
    expect(offenders).toEqual([])
  })
}

