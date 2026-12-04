/**
 * ST-P1-05：axe 自动检查 — ClickEffectsDemo 页（点击效果演示，DEV-only）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/ClickEffectsDemo.jsx'

afterEach(() => { cleanup() })

describe('axe：ClickEffectsDemo', () => {
  it('点击效果演示页没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/click-effects-demo')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'ClickEffectsDemo')
  })
})
