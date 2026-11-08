/**
 * ST-P1-05：axe 自动检查 — 扫描弹窗（ScanModal）。
 *
 * 扫描弹窗是三级里最重的交互面（拖拽上传、模式切换、关闭确认），
 * 也是唯一会在主流程里挡路的弹窗，单独覆盖。
 */
import React from 'react'
import { describe, it, afterEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import ScanModal from '../../components/wronganswer/ScanModal.jsx'

vi.mock('browser-image-compression', () => ({
  default: vi.fn((file) => Promise.resolve(file)),
}))

afterEach(() => { cleanup() })

describe('axe：扫描弹窗', () => {
  it('初始状态没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      scanningStatus: { isScanning: false, progress: '', lastResult: null, error: null },
    })
    const { container } = renderPage(
      <ScanModal open onClose={() => {}} onComplete={() => {}} />,
      '/wrong-answers'
    )
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'ScanModal')
  })

  it('识别结果确认面板没有 critical/serious 问题', { timeout: 30000 }, async () => {
    const { default: ResultReviewPanel } = await import('../../components/wronganswer/ResultReviewPanel.jsx')
    mockDataRef.current = baseStore()
    const { container } = renderPage(
      <ResultReviewPanel
        scanResult={{
          subject: '数学',
          questions: [
            { questionType: 'choice', questionText: '1+1=?', options: ['A. 1', 'B. 2'], correctAnswer: 'B', studentAnswer: 'A', isCorrect: false },
          ],
        }}
        onSave={() => {}}
        onClose={() => {}}
      />,
      '/wrong-answers'
    )
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'ResultReviewPanel')
  })
})
