/**
 * ST-P1-05：axe 自动检查 — ExamPapers 页（试卷列表）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/ExamPapers.jsx'

afterEach(() => { cleanup() })

describe('axe：ExamPapers', () => {
  it('试卷列表（空态）没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore()
    const { container } = renderPage(<Page />, '/exam-papers')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'ExamPapers')
  })

  it('有试卷时没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      examPapers: [{
        id: 'ep-1',
        title: '生物第三章测验',
        subject: '生物',
        questions: [],
        status: 'generated',
        createdAt: new Date().toISOString(),
      }],
    })
    const { container } = renderPage(<Page />, '/exam-papers')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'ExamPapers')
  })
})
