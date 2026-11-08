/**
 * ST-P1-05：axe 自动检查 — Settings 页（设置页外观面板）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论，
 * 对比度由真实浏览器检查覆盖（本任务标注「未验证」）。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/Settings.jsx'

afterEach(() => { cleanup() })

describe('axe：Settings', () => {
  it('设置页外观面板没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/settings')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Settings')
  })
})