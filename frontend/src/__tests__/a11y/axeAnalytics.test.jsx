/**
 * ST-P1-05：axe 自动检查 — Analytics 页（统计分析）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/Analytics.jsx'

afterEach(() => { cleanup() })

describe('axe：Analytics', () => {
  it('统计页（空数据）没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/analytics')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Analytics')
  })

  it('有学习数据时没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      notes: [{ id: 'n-1', title: '光合作用', content: '产物是葡萄糖和氧气', createdAt: new Date().toISOString() }],
      graphNodes: [{ id: 'kp-1', label: '光合作用', mastery: 0.9 }],
      streak: { current: 3, longest: 7 },
      studyDays: [{ date: new Date().toISOString().slice(0, 10), minutes: 30 }],
    })
    const { container } = renderPage(<Page />, '/analytics')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Analytics')
  })
})
