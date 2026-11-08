/**
 * ST-P1-05：axe 自动检查 — Notes 页（笔记列表 + 编辑区）。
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
import Page from '../../pages/Notes.jsx'

afterEach(() => { cleanup() })

describe('axe：Notes', () => {
  it('笔记列表 + 编辑区没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/notes')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'Notes')
  })
})