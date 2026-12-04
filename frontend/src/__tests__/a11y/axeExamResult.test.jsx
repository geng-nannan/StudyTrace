/**
 * ST-P1-05：axe 自动检查 — ExamResult 页（试卷结果）。
 *
 * 验收：critical + serious = 0。
 * 限制：jsdom 无布局与颜色计算，color-contrast 在 jsdom 下不产出结论。
 *
 * 本页用 useParams 取试卷 id，路由必须带参数、store 里要有对应试卷。
 */
import React from 'react'
import { describe, it, afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { mockDataRef, baseStore, renderPage, expectNoSeriousAxe } from './a11yHarness.jsx'
import { runAxe } from './axeHelper.js'
import Page from '../../pages/ExamResult.jsx'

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
  answers: { 'q-1': 'A' },
  score: 4,
  totalScore: 4,
  gradedResults: [{ questionId: 'q-1', isCorrect: true, score: 4, points: 4 }],
  status: 'graded',
  generatedAt: new Date().toISOString(),
  startedAt: new Date().toISOString(),
  completedAt: new Date().toISOString(),
  gradedAt: new Date().toISOString(),
  timeSpent: 120,
  sourceConfig: { wrongAnswerIds: [], questionCount: 1, difficulty: 'medium' },
}

describe('axe：ExamResult', () => {
  it('试卷结果页（已批改）没有 critical/serious 问题', { timeout: 30000 }, async () => {
    mockDataRef.current = baseStore({
      examPapers: [PAPER],
      getExamPaperById: (id) => (id === PAPER.id ? PAPER : null),
    })
    const { container } = renderPage(<Page />, '/exam-papers/ep-1/result')
    const result = await runAxe(container)
    expectNoSeriousAxe(result, 'ExamResult')
  })
})
