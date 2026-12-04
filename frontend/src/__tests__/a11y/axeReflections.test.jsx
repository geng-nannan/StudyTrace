/**
 * ST-P1-05：axe 自动检查 — Reflections 页（反思日记）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/Reflections.jsx'

afterEach(() => { cleanup() })

describe('axe：Reflections', () => {
  it('反思列表（空态）没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/reflections')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Reflections')
  })

  it('有反思数据时没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      reflections: [{
        id: 'rf-1',
        type: 'daily',
        content: '今天复习了光合作用，产物的部分还是会混。',
        noteId: null,
        createdAt: new Date().toISOString(),
      }],
    })
    const { container } = renderPage(<Page />, '/reflections')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Reflections')
  })
})
