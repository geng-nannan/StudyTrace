/**
 * ST-P1-05：axe 自动检查 — ExamTake 页（作答试卷）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论。
 *
 * 本页用 useParams 取试卷 id，所以路由必须带参数、store 里要有对应试卷。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/ExamTake.jsx'

afterEach(() => { cleanup() })

const PAPER = {
  id: 'ep-1',
  examId: null,
  name: '生物第三章测验',
  paperType: 'basic',
  subject: '生物',
  questions: [
    {
      id: 'q-1',
      type: 'choice',
      stem: '光合作用的产物是什么？',
      options: ['葡萄糖和氧气', '二氧化碳和水', '只有葡萄糖', '只有氧气'],
      answer: 'A',
      points: 4,
      knowledgePointIds: [],
    },
  ],
  answers: {},
  score: null,
  totalScore: 4,
  gradedResults: [],
  status: 'generated',
  generatedAt: new Date().toISOString(),
  startedAt: null,
  completedAt: null,
  gradedAt: null,
  timeSpent: null,
  sourceConfig: { wrongAnswerIds: [], questionCount: 1, difficulty: 'medium' },
}

describe('axe：ExamTake', () => {
  it('试卷作答页没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      examPapers: [PAPER],
      getExamPaperById: (id) => (id === PAPER.id ? PAPER : null),
    })
    const { container } = renderPage(<Page />, '/exam-papers/ep-1/take')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'ExamTake')
  })
})
