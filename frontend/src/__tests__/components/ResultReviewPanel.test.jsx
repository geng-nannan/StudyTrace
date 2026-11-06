/**
 * ResultReviewPanel — 复核面板契约测试（CONTRACT-v2 §5.2 / SC-01 / SC-06 / SC-07 / SC-10）
 *
 * 覆盖：三态判定（null 绝不自动变 false）、默认不勾选、两个保存按钮的集合语义、
 * 「全选」只选当前可见、异步保存失败不关面板且保留编辑、编辑后判分失效（A10）、
 * 题干置信度与作答置信度分离（SC-06）、以及无据数字已删除（SC-10）。
 * 断言落在 saveScanBatch 的实参上，而不是界面的措辞。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

const toastMock = {
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
}
vi.mock('../../components/ToastProvider.jsx', () => ({
  useToast: () => toastMock,
}))

const saveScanBatch = vi.fn(async () => ({ ok: true, savedIds: ['x'] }))
vi.mock('../../store/useStore.js', () => ({
  useStore: (selector) => selector({ saveScanBatch }),
}))

import ResultReviewPanel from '../../components/wronganswer/ResultReviewPanel.jsx'

function makeScanResult(questions, extra = {}) {
  return {
    batchId: 'batch-1',
    subject: '数学',
    totalQuestions: questions.length,
    questions,
    ...extra,
  }
}

const RIGHT = {
  questionId: 'batch-1-q-1',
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
  questionId: 'batch-1-q-2',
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

const PENDING = {
  questionId: 'batch-1-q-3',
  questionType: 'choice',
  questionText: '3+3=?',
  options: ['A.5', 'B.6'],
  studentAnswer: 'B',
  correctAnswer: 'B',
  // 配对模式的典型形态：AI 只读到题目与作答，没做判定
  isCorrect: null,
  score: null,
  maxScore: 5,
  verdict: null,
  gradingStatus: 'not_requested',
  tags: [],
}

/** 取第 n 题（0-based）的三态判定控件 */
function verdictGroup(index) {
  return within(screen.getByRole('group', { name: `第${index + 1}题判定` }))
}

function checkboxes() {
  return screen.getAllByRole('checkbox')
}

function clickButton(name) {
  fireEvent.click(screen.getByRole('button', { name }))
}

/** 取本次保存实际写入的题目文本 */
function savedTexts() {
  const lastCall = saveScanBatch.mock.calls[saveScanBatch.mock.calls.length - 1]
  return (lastCall?.[0]?.items || []).map(item => item.questionText)
}

function lastIntent() {
  const lastCall = saveScanBatch.mock.calls[saveScanBatch.mock.calls.length - 1]
  return lastCall?.[0]?.intent
}

describe('ResultReviewPanel 契约 §5.2', () => {
  beforeEach(() => {
    saveScanBatch.mockReset()
    saveScanBatch.mockImplementation(async ({ items }) => ({ ok: true, savedIds: items.map(i => i.id) }))
    Object.values(toastMock).forEach(fn => fn.mockClear())
  })

  describe('三态判定（SC-01 / A01）', () => {
    it('isCorrect === null 的题默认停在「待核对」，不会被当成答错', () => {
      render(<ResultReviewPanel scanResult={makeScanResult([PENDING])} onClose={() => {}} />)

      const group = verdictGroup(0)
      expect(group.getByRole('button', { name: '待核对' }).getAttribute('aria-pressed')).toBe('true')
      expect(group.getByRole('button', { name: '答对' }).getAttribute('aria-pressed')).toBe('false')
      expect(group.getByRole('button', { name: '答错' }).getAttribute('aria-pressed')).toBe('false')
    })

    it('点「答错」后该题判定为 false，点回「待核对」又回到 null', async () => {
      render(<ResultReviewPanel scanResult={makeScanResult([PENDING])} onClose={() => {}} />)

      fireEvent.click(verdictGroup(0).getByRole('button', { name: '答错' }))
      expect(verdictGroup(0).getByRole('button', { name: '答错' }).getAttribute('aria-pressed')).toBe('true')

      fireEvent.click(verdictGroup(0).getByRole('button', { name: '待核对' }))
      expect(verdictGroup(0).getByRole('button', { name: '待核对' }).getAttribute('aria-pressed')).toBe('true')

      // 落库时必须是 null 而不是 false
      fireEvent.click(checkboxes()[0])
      clickButton('保存待核对草稿')
      await waitFor(() => expect(saveScanBatch).toHaveBeenCalledTimes(1))
      const item = saveScanBatch.mock.calls[0][0].items[0]
      expect(item.isCorrect).toBeNull()
    })
  })

  describe('默认不勾选', () => {
    it('无论 AI 判对还是判错，默认都不勾选', () => {
      render(<ResultReviewPanel scanResult={makeScanResult([RIGHT, WRONG, PENDING])} onClose={() => {}} />)

      expect(checkboxes().map(b => b.checked)).toEqual([false, false, false])
      expect(screen.getByText('已选 0 题')).toBeInTheDocument()
    })
  })

  describe('两个保存按钮的集合语义', () => {
    it('「保存待核对草稿」保存所有勾选项，含 isCorrect === null 的题', async () => {
      render(<ResultReviewPanel scanResult={makeScanResult([WRONG, PENDING])} onClose={() => {}} />)

      checkboxes().forEach(box => fireEvent.click(box))
      clickButton('保存待核对草稿')

      await waitFor(() => expect(saveScanBatch).toHaveBeenCalledTimes(1))
      expect(lastIntent()).toBe('draft')
      expect(savedTexts()).toEqual(['2+2=?', '3+3=?'])
    })

    it('「加入已确认错题」只保存 isCorrect === false 且已勾选的题', async () => {
      render(<ResultReviewPanel scanResult={makeScanResult([RIGHT, WRONG, PENDING])} onClose={() => {}} />)

      // 手动把第三题判为答错并勾选，第一题答对也勾上
      fireEvent.click(verdictGroup(2).getByRole('button', { name: '答错' }))
      checkboxes().forEach(box => fireEvent.click(box))
      clickButton('加入已确认错题')

      await waitFor(() => expect(saveScanBatch).toHaveBeenCalledTimes(1))
      expect(lastIntent()).toBe('wrong_answer')
      expect(savedTexts()).toEqual(['2+2=?', '3+3=?'])
    })

    it('有题判为答错却没勾选时按钮禁用，并提示先逐题确认', () => {
      render(<ResultReviewPanel scanResult={makeScanResult([WRONG])} onClose={() => {}} />)

      expect(screen.getByRole('button', { name: '加入已确认错题' }).disabled).toBe(true)
      expect(screen.getByText(/已判定「答错」但没勾选/)).toBeInTheDocument()
    })

    it('没有任何已判答错的题时按钮禁用', () => {
      render(<ResultReviewPanel scanResult={makeScanResult([RIGHT, PENDING])} onClose={() => {}} />)

      expect(screen.getByRole('button', { name: '加入已确认错题' }).disabled).toBe(true)
    })

    it('一个都没勾选时「保存待核对草稿」禁用，不写入任何记录', () => {
      render(<ResultReviewPanel scanResult={makeScanResult([WRONG, PENDING])} onClose={() => {}} />)

      expect(screen.getByRole('button', { name: '保存待核对草稿' }).disabled).toBe(true)
      expect(saveScanBatch).not.toHaveBeenCalled()
    })

    it('「暂不保存」只关闭，不落库', () => {
      const onClose = vi.fn()
      render(<ResultReviewPanel scanResult={makeScanResult([WRONG])} onClose={onClose} />)

      clickButton('暂不保存')

      expect(onClose).toHaveBeenCalledTimes(1)
      expect(saveScanBatch).not.toHaveBeenCalled()
    })
  })

  describe('「全选」只选当前可见题', () => {
    it('筛到「待核对」后点全选，只勾上可见的那一道', () => {
      render(<ResultReviewPanel scanResult={makeScanResult([RIGHT, WRONG, PENDING])} onClose={() => {}} />)

      clickButton('待核对 1')
      clickButton('全选当前可见 (1)')

      // 切回「全部」才能看到三题：只有被筛出来的那道被勾上
      clickButton('全部 3')
      expect(checkboxes().map(b => b.checked)).toEqual([false, false, true])
    })
  })

  describe('异步保存反馈', () => {
    it('ok === true 才提示成功并回调 onSave', async () => {
      const onSave = vi.fn()
      render(<ResultReviewPanel scanResult={makeScanResult([WRONG])} onSave={onSave} onClose={() => {}} />)

      fireEvent.click(checkboxes()[0])
      clickButton('加入已确认错题')

      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
      expect(toastMock.success).toHaveBeenCalledWith('已加入 1 道错题')
      expect(toastMock.error).not.toHaveBeenCalled()
    })

    it('ok === false 时不关面板、不清空编辑，并保留重试入口', async () => {
      const onSave = vi.fn()
      const onClose = vi.fn()
      saveScanBatch.mockResolvedValueOnce({
        ok: false,
        savedIds: [],
        code: 'DB_WRITE_FAILED',
        error: '错题保存失败，本次未写入任何数据，请重试',
      })

      render(<ResultReviewPanel scanResult={makeScanResult([WRONG])} onSave={onSave} onClose={onClose} />)

      fireEvent.click(checkboxes()[0])
      clickButton('加入已确认错题')

      await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith('错题保存失败，本次未写入任何数据，请重试'))
      expect(onClose).not.toHaveBeenCalled()
      expect(onSave).not.toHaveBeenCalled()
      // 勾选状态保留 → 可以直接重试
      expect(checkboxes()[0].checked).toBe(true)
      expect(screen.getByRole('button', { name: '加入已确认错题' }).disabled).toBe(false)

      // 重试成功
      clickButton('加入已确认错题')
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
    })

    it('保存中禁用按钮并显示进行中，避免重复提交', async () => {
      let resolveSave
      saveScanBatch.mockImplementationOnce(() => new Promise((resolve) => { resolveSave = resolve }))

      render(<ResultReviewPanel scanResult={makeScanResult([WRONG])} onClose={() => {}} />)
      fireEvent.click(checkboxes()[0])
      clickButton('加入已确认错题')

      const busyButton = await screen.findByRole('button', { name: '保存中...' })
      expect(busyButton.disabled).toBe(true)
      expect(screen.getByRole('button', { name: '保存待核对草稿' }).disabled).toBe(true)
      expect(saveScanBatch).toHaveBeenCalledTimes(1)

      resolveSave({ ok: true, savedIds: ['batch-1-q-2'] })
      await waitFor(() => expect(screen.queryByRole('button', { name: '保存中...' })).toBeNull())
    })
  })

  describe('编辑后判分失效（SC-07 / A10）', () => {
    it('改了学生作答：评分清空、判定回落到待核对，落库时不再带旧分数', async () => {
      render(<ResultReviewPanel scanResult={makeScanResult([WRONG])} onClose={() => {}} />)

      fireEvent.click(screen.getByRole('button', { name: /编辑/ }))
      fireEvent.change(screen.getByDisplayValue('A'), { target: { value: 'C' } })

      // 判定回到「待核对」
      expect(verdictGroup(0).getByRole('button', { name: '待核对' }).getAttribute('aria-pressed')).toBe('true')

      fireEvent.click(checkboxes()[0])
      clickButton('保存待核对草稿')
      await waitFor(() => expect(saveScanBatch).toHaveBeenCalledTimes(1))

      const item = saveScanBatch.mock.calls[0][0].items[0]
      expect(item.studentAnswer).toBe('C')
      expect(item.isCorrect).toBeNull()
      expect(item.score).toBeNull()
      expect(item.scoreRate).toBeNull()
      expect(item.verdict).toBeNull()
      expect(item.scorePoints).toEqual([])
      expect(item.gradingStatus).toBe('invalidated')
    })

    it('解答题改动后不再展示原来的分数，而是标出评分已作废', () => {
      const ESSAY = {
        questionId: 'e-1',
        questionType: 'essay',
        questionText: '证明勾股定理',
        studentAnswer: '因为 a²+b²=c²',
        correctAnswer: '略',
        isCorrect: true,
        score: 4,
        maxScore: 4,
        scoreRate: 1,
        verdict: 'full',
        scorePoints: [{ point: '写出勾股定理', weight: 2, hit: 'hit' }],
        gradingStatus: 'completed',
      }
      render(<ResultReviewPanel scanResult={makeScanResult([ESSAY])} onClose={() => {}} />)

      expect(screen.getByText('4/4 分')).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: /编辑/ }))
      fireEvent.change(screen.getByDisplayValue('因为 a²+b²=c²'), { target: { value: '因为 a+b=c' } })

      expect(screen.queryByText('4/4 分')).toBeNull()
      expect(screen.getByText('⟲ 评分已作废')).toBeInTheDocument()
      expect(verdictGroup(0).getByRole('button', { name: '待核对' }).getAttribute('aria-pressed')).toBe('true')
    })
  })

  describe('质量提示分离（SC-06）', () => {
    it('题干置信度与作答置信度分开显示，作答低置信单独提示', () => {
      const MIXED = {
        ...PENDING,
        originConfidence: 0.95,
        confidence: 0.95,
        studentConfidence: 0.3,
        studentNote: '第二个字被手指挡住',
      }
      render(<ResultReviewPanel scanResult={makeScanResult([MIXED])} onClose={() => {}} />)

      expect(screen.getByText('题干置信度')).toBeInTheDocument()
      expect(screen.getByText('作答置信度')).toBeInTheDocument()
      // 95% 的题干把握不得掩盖 30% 的作答把握
      expect(screen.getByText('95%')).toBeInTheDocument()
      expect(screen.getByText('30%')).toBeInTheDocument()
      expect(screen.getByText(/你的作答本身可能没认准/)).toBeInTheDocument()
      expect(screen.getByText(/第二个字被手指挡住/)).toBeInTheDocument()
    })

    it('作答置信度未知时直说未知，不拿题干的置信度顶上', () => {
      render(<ResultReviewPanel scanResult={makeScanResult([{ ...RIGHT, originConfidence: 0.9, confidence: 0.9 }])} onClose={() => {}} />)

      expect(screen.getByText('未知（没拍到或没认出来）')).toBeInTheDocument()
    })
  })

  describe('无据数字已删除（SC-10）', () => {
    it('提示语里不再出现「约 95% 准确」这类无法复现的数字', () => {
      render(<ResultReviewPanel scanResult={makeScanResult([RIGHT])} onClose={() => {}} />)

      expect(screen.queryByText(/95%/)).toBeNull()
      expect(screen.getByText(/AI 认手写字时偶尔会认错字/)).toBeInTheDocument()
    })
  })
})
