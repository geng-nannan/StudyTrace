/**
 * ST-P1-05：axe 自动检查 — Feynman 页（费曼学习法）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/Feynman.jsx'

afterEach(() => { cleanup() })

describe('axe：Feynman', () => {
  it('费曼学习（空态）没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/feynman')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Feynman')
  })

  it('有费曼记录时没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      notes: [{ id: 'n-1', title: '光合作用', content: '产物是葡萄糖和氧气', createdAt: new Date().toISOString() }],
      feynmanSessions: [{
        id: 'fs-1',
        noteId: 'n-1',
        concept: '光合作用',
        explanation: '植物用光把二氧化碳和水变成葡萄糖和氧气',
        createdAt: new Date().toISOString(),
      }],
    })
    const { container } = renderPage(<Page />, '/feynman')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Feynman')
  })
})
