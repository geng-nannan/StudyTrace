/**
 * ST-P1-05：axe 自动检查 — Planner 页（学习计划）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/Planner.jsx'

afterEach(() => { cleanup() })

describe('axe：Planner', () => {
  it('学习计划（空态）没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/planner')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Planner')
  })

  it('有计划任务时没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      studyTasks: [{
        id: 't-1',
        title: '复习光合作用',
        date: new Date().toISOString().slice(0, 10),
        status: 'pending',
        priority: 'high',
        createdAt: new Date().toISOString(),
      }],
    })
    const { container } = renderPage(<Page />, '/planner')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Planner')
  })
})
