/**
 * ST-AUD-020 结果页验收 — 批改未完成（grading_error）的来源标记必须一路显示到界面
 *
 * 覆盖：
 * - grading_error 时显示「批改未完成，待人工复核」与重试批改入口
 * - 未确认的解答题参考分标为「未确认参考分」，且不显示「已自动回写错题」
 * - 批改成功的试卷：做错题目仍显示「已自动回写错题」
 * - 点击重试批改会重新调用 gradeExamPaper 并刷新页面数据
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import ExamResult from '../../pages/ExamResult.jsx'

// ─── 可变的 mock store ─────────────────────────────────────────
let mockStore = {}

vi.mock('../../store/useStore.js', () => ({
  default: (selector) => (selector ? selector(mockStore) : mockStore),
  useStore: (selector) => (selector ? selector(mockStore) : mockStore),
}))

vi.mock('../../components/exam/QuestionRenderer.jsx', () => ({
  default: () => <div data-testid="question-renderer" />,
}))

afterEach(() => { cleanup(); mockStore = {} })

function makeChoiceQuestion(index) {
  return {
    index,
    questionType: 'choice',
    questionText: `第${index}题：选择题`,
    options: ['A. 一', 'B. 二'],
    correctAnswer: 'A',
    tags: ['代数'],
    points: 10,
  }
}

function makeEssayQuestion(index) {
  return {
    index,
    questionType: 'essay',
    questionText: `第${index}题：解答题`,
    options: [],
    correctAnswer: '参考答案要点',
    tags: ['语文'],
    points: 20,
  }
}

const objectiveResult = {
  questionIndex: 1,
  questionType: 'choice',
  isCorrect: true,
  score: 10,
  studentAnswer: 'A',
  correctAnswer: 'A',
  aiFeedback: '',
  source: 'objective',
  confirmed: true,
}

const unconfirmedEssayResult = {
  questionIndex: 2,
  questionType: 'essay',
  isCorrect: false,
  score: 10,
  studentAnswer: '学生答案',
  correctAnswer: '参考答案要点',
  aiFeedback: 'AI 评分暂时不可用，默认给一半参考分（未确认，不计入学习记录）',
  isReferenceScore: true,
  confirmed: false,
  needsReview: true,
  source: 'ai_unavailable_estimate',
}

function makePaper(overrides = {}) {
  return {
    id: 'paper-1',
    name: '基础卷 - 综合',
    subject: '综合',
    status: 'grading_error',
    questions: [makeChoiceQuestion(1), makeEssayQuestion(2)],
    answers: { 1: 'A', 2: '学生答案' },
    totalScore: 30,
    score: 10,
    referenceScore: 20,
    timeSpent: 90,
    gradingError: { code: 'AI_UNAVAILABLE', message: 'AI 评分暂时不可用', at: '2026-09-26T00:00:00.000Z' },
    requiresReview: true,
    gradedResults: [objectiveResult, unconfirmedEssayResult],
    ...overrides,
  }
}

function mountPage(paper) {
  mockStore = {
    getExamPaperById: vi.fn(() => paper),
    loadExamPaperById: vi.fn(() => Promise.resolve(paper)),
    updateExamPaper: vi.fn(),
    gradeExamPaper: vi.fn(() => Promise.resolve({ success: false, status: 'grading_error' })),
  }
  return render(
    <MemoryRouter initialEntries={[`/exam-papers/${paper.id}/result`]}>
      <Routes>
        <Route path="/exam-papers/:id/result" element={<ExamResult />} />
      </Routes>
    </MemoryRouter>
  )
}

describe('ExamResult — 批改未完成（ST-AUD-020）', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('grading_error：显示待复核提示、重试入口，参考分标为未确认且不声称已回写错题', () => {
    mountPage(makePaper())

    expect(screen.getByText('批改未完成，待人工复核')).toBeTruthy()
    // 失败原因在顶部横幅与逐题反馈里各出现一次
    expect(screen.getAllByText(/AI 评分暂时不可用/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: '重试批改' })).toBeTruthy()
    // 来源标记同时出现在顶部横幅与逐题徽标上
    expect(screen.getAllByText('未确认参考分').length).toBe(2)
    // 未确认的估分不得显示「已自动回写错题」
    expect(screen.queryByText('已自动回写错题')).toBeNull()
  })

  it('graded：确认过的错题照旧显示「已自动回写错题」，不显示待复核提示', () => {
    mountPage(makePaper({
      status: 'graded',
      score: 30,
      referenceScore: null,
      gradingError: null,
      requiresReview: false,
      gradedResults: [
        { ...objectiveResult, isCorrect: false, score: 0, studentAnswer: 'B', confirmed: true },
        { ...unconfirmedEssayResult, confirmed: true, isReferenceScore: true, needsReview: false, score: 18 },
      ],
    }))

    expect(screen.queryByText('批改未完成，待人工复核')).toBeNull()
    // 两题都做错且都已确认 → 两处「已自动回写错题」
    expect(screen.getAllByText('已自动回写错题').length).toBe(2)
    expect(screen.queryByText('未确认参考分')).toBeNull()
  })

  it('点击重试批改会重新调用 gradeExamPaper 并刷新页面数据', async () => {
    const paper = makePaper()
    mountPage(paper)

    fireEvent.click(screen.getByRole('button', { name: '重试批改' }))

    await waitFor(() => {
      expect(mockStore.gradeExamPaper).toHaveBeenCalledWith('paper-1')
    })
    // 重试后重新从 store 读取试卷
    await waitFor(() => {
      expect(mockStore.getExamPaperById).toHaveBeenCalledWith('paper-1')
    })
  })
})
