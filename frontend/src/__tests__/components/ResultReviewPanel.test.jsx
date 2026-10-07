/**
 * ResultReviewPanel — 错题复核面板保存语义测试（G-01 / E-01）
 *
 * 覆盖：默认选中策略、取消勾选、全选、仅错误题、全对题、零选择，
 * 以及"保存数量 = 真实写入数量"。
 * 断言落在 addWrongAnswer 的实参上，而不是界面文案。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const toastMock = {
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
}
vi.mock('../../components/ToastProvider.jsx', () => ({
  useToast: () => toastMock,
}))

const addWrongAnswer = vi.fn((record) => ({ id: `rec-${record.questionText}`, ...record }))
vi.mock('../../store/useStore.js', () => ({
  useStore: (selector) => selector({ addWrongAnswer }),
}))

import ResultReviewPanel from '../../components/wronganswer/ResultReviewPanel.jsx'

/** 构造扫描结果：默认策略是「只勾选错题」 */
function makeScanResult(questions) {
  return {
    batchId: 'batch-1',
    subject: '数学',
    totalQuestions: questions.length,
    questions,
  }
}

const RIGHT = {
  questionType: 'choice',
  questionText: '1+1=?',
  options: ['A.1', 'B.2'],
  studentAnswer: 'B',
  correctAnswer: 'B',
  isCorrect: true,
  score: 5,
  maxScore: 5,
  explanation: '基础运算',
  tags: [],
}

const WRONG = {
  questionType: 'choice',
  questionText: '2+2=?',
  options: ['A.3', 'B.4'],
  studentAnswer: 'A',
  correctAnswer: 'B',
  isCorrect: false,
  score: 0,
  maxScore: 5,
  explanation: '基础运算',
  tags: [],
}

const WRONG2 = {
  ...WRONG,
  questionText: '3+3=?',
  studentAnswer: 'A',
  correctAnswer: 'B',
}

/** 取本次保存实际写入的题目文本 */
function savedTexts() {
  return addWrongAnswer.mock.calls.map(([record]) => record.questionText)
}

function clickButton(name) {
  fireEvent.click(screen.getByRole('button', { name }))
}

describe('ResultReviewPanel 保存语义（E-01）', () => {
  beforeEach(() => {
    addWrongAnswer.mockClear()
    Object.values(toastMock).forEach(fn => fn.mockClear())
  })

  it('默认只勾选错题：答对的题不进入保存集合', () => {
    render(<ResultReviewPanel scanResult={makeScanResult([RIGHT, WRONG])} onClose={() => {}} />)

    const boxes = screen.getAllByRole('checkbox')
    expect(boxes[0].checked).toBe(false) // 答对 → 默认不选
    expect(boxes[1].checked).toBe(true)  // 答错 → 默认选中

    clickButton(/仅加入错误题目/)
    expect(savedTexts()).toEqual(['2+2=?'])
  })

  it('取消勾选后，该题不会进入「仅加入错误题目」的保存集合', () => {
    render(<ResultReviewPanel scanResult={makeScanResult([WRONG, WRONG2])} onClose={() => {}} />)

    fireEvent.click(screen.getAllByRole('checkbox')[0]) // 取消第一道错题
    clickButton(/仅加入错误题目/)

    expect(savedTexts()).toEqual(['3+3=?'])
  })

  it('「全部加入错题库」只保存已勾选的题目', () => {
    render(<ResultReviewPanel scanResult={makeScanResult([RIGHT, WRONG, WRONG2])} onClose={() => {}} />)

    clickButton(/全选/)                                  // 三题全选
    fireEvent.click(screen.getAllByRole('checkbox')[0])  // 再取消答对的那道
    clickButton(/全部加入错题库/)

    expect(savedTexts()).toEqual(['2+2=?', '3+3=?'])
  })

  it('全部取消勾选后：两个保存按钮都禁用', () => {
    render(<ResultReviewPanel scanResult={makeScanResult([WRONG, WRONG2])} onClose={() => {}} />)

    screen.getAllByRole('checkbox').forEach(box => fireEvent.click(box))

    expect(screen.getByRole('button', { name: /全部加入错题库/ }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: /仅加入错误题目/ }).disabled).toBe(true)
  })

  it('全对题（零选择）时按钮禁用，不写入任何记录', () => {
    render(<ResultReviewPanel scanResult={makeScanResult([RIGHT])} onClose={() => {}} />)

    expect(screen.getByRole('button', { name: /全部加入错题库/ }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: /仅加入错误题目/ }).disabled).toBe(true)
    expect(addWrongAnswer).not.toHaveBeenCalled()
  })

  it('提示数量等于真实写入数量（写入失败的不计入）', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    addWrongAnswer
      .mockImplementationOnce(() => { throw new Error('写入失败') })
      .mockImplementationOnce((record) => ({ id: 'rec-2', ...record }))

    render(<ResultReviewPanel scanResult={makeScanResult([WRONG, WRONG2])} onClose={() => {}} />)
    clickButton(/仅加入错误题目/)

    expect(addWrongAnswer).toHaveBeenCalledTimes(2)
    expect(toastMock.success).toHaveBeenCalledWith('已保存 1 道错题')
    errorSpy.mockRestore()
  })

  it('「全选」后再保存：勾选状态与写入内容一致', () => {
    render(<ResultReviewPanel scanResult={makeScanResult([RIGHT, WRONG])} onClose={() => {}} />)

    clickButton(/全选/)
    clickButton(/全部加入错题库/)

    expect(savedTexts()).toEqual(['1+1=?', '2+2=?'])
  })
})
