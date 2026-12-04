/**
 * ST-P1-05：axe 自动检查 — Flashcards 页（闪卡列表 + 编辑表单）。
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
import Page from '../../pages/Flashcards.jsx'

afterEach(() => { cleanup() })

describe('axe：Flashcards', () => {
  it('闪卡列表（空态）没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/flashcards')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Flashcards')
  })

  it('有闪卡数据时没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      flashcards: [{
        id: 'fc-1',
        front: '光合作用的产物是什么？',
        back: '葡萄糖和氧气',
        noteId: null,
        tags: [],
        state: 'new',
        nextReviewDate: new Date().toISOString(),
        starred: false,
        knowledgePointIds: [],
        createdAt: new Date().toISOString(),
      }],
    })
    const { container } = renderPage(<Page />, '/flashcards')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Flashcards')
  })
})
