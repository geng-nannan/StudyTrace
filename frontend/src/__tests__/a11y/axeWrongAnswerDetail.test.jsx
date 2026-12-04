/**
 * ST-P1-05：axe 自动检查 — WrongAnswerDetail 页（错题详情）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论。
 *
 * 本页用 useParams 取错题 id，store 里要有对应错题（wrongAnswers.find）。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/WrongAnswerDetail.jsx'

afterEach(() => { cleanup() })

const WRONG_ANSWER = {
  id: 'wa-1',
  subject: '生物',
  questionType: 'choice',
  question: '光合作用的产物是什么？',
  options: ['葡萄糖和氧气', '二氧化碳和水', '只有葡萄糖', '只有氧气'],
  studentAnswer: 'B',
  correctAnswer: 'A',
  explanation: '光合作用把二氧化碳和水转化为葡萄糖和氧气。',
  knowledgePointIds: ['kp-1'],
  isCorrect: false,
  reviewed: false,
  graduated: false,
  mastered: false,
  createdAt: new Date().toISOString(),
}

describe('axe：WrongAnswerDetail', () => {
  it('错题详情页没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      wrongAnswers: [WRONG_ANSWER],
      graphNodes: [{ id: 'kp-1', label: '光合作用' }],
    })
    const { container } = renderPage(<Page />, '/wrong-answers/wa-1')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'WrongAnswerDetail')
  })
})
