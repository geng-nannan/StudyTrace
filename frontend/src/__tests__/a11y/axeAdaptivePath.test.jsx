/**
 * ST-P1-05：axe 自动检查 — AdaptivePath 页（知识结构 / 学习路径图谱）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论；
 * D3 画布节点键盘不可遍历是 docs/A11Y.md §3 已登记的已知问题，
 * 本页 axe 只覆盖 DOM 层（画布外的列表与面板）。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/AdaptivePath.jsx'

afterEach(() => { cleanup() })

describe('axe：AdaptivePath', () => {
  it('知识结构页（空态）没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/adaptive-path')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'AdaptivePath')
  })

  it('有知识点图谱时没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      graphNodes: [
        { id: 'kp-1', label: '光合作用', mastery: 0.9 },
        { id: 'kp-2', label: '呼吸作用', mastery: 0.4 },
      ],
      graphLinks: [{ id: 'l-1', source: 'kp-1', target: 'kp-2' }],
      bktParams: { 'kp-1': { nodeId: 'kp-1', pL: 0.9 }, 'kp-2': { nodeId: 'kp-2', pL: 0.4 } },
    })
    const { container } = renderPage(<Page />, '/adaptive-path')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'AdaptivePath')
  })
})
