/**
 * ScanModal — 「答题卡 + 原卷」配对模式（考试场景）
 *
 * 需求：原卷（印着题目）与答题卡（手写作答）是两类照片，必须分开拍、分开识别，
 * 再由后端按题号把「题目 ↔ 作答」对应起来。
 *
 * 这里守住四条不变量：
 *   1. 两类图片各有独立槽位与各自上限，合计仍受后端 maxCount=5 约束
 *   2. 两边都有图才能开始识别（缺一边时按钮不可用，不发必然失败的请求）
 *   3. 配对模式只调 wrongAnswerPaired，绝不退化成单批 wrongAnswer（那正是题目/答案混淆的根因）
 *   4. 原卷没识别到题目（ORIGIN_NO_QUESTIONS）要给可操作的中文提示
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/* ── mocks ───────────────────────────────────────────────────── */

const { toastMock, aiWrongAnswer, aiWrongAnswerPaired, storeRef } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  aiWrongAnswer: vi.fn(),
  aiWrongAnswerPaired: vi.fn(),
  storeRef: { current: null },
}))

vi.mock('../../components/ToastProvider.jsx', () => ({ useToast: () => toastMock }))

vi.mock('../../services/aiClient.js', () => ({
  default: {
    wrongAnswer: (...args) => aiWrongAnswer(...args),
    wrongAnswerPaired: (...args) => aiWrongAnswerPaired(...args),
  },
}))

// 压缩不再是本文件的关注点：原样返回即可
vi.mock('browser-image-compression', () => ({
  default: vi.fn(async (file) => file),
}))

vi.mock('../../store/useStore.js', async () => {
  const { create } = await import('zustand')
  const store = create((set) => ({
    scanningStatus: { isScanning: false, progress: '', lastResult: null, error: null },
    setScanningStatus: (patch) => set(state => ({ scanningStatus: { ...state.scanningStatus, ...patch } })),
  }))
  storeRef.current = store
  return { useStore: (selector) => store(selector) }
})

import ScanModal from '../../components/wronganswer/ScanModal.jsx'

/* ── helpers ─────────────────────────────────────────────────── */

const ORIGIN_TITLE = '① 原卷（题目）'
const SHEET_TITLE = '② 答题卡（你的作答）'
const START_BUTTON = /开始识别（原卷 \+ 答题卡）/

function makeFile(name, sizeBytes = 100 * 1024, type = 'image/jpeg') {
  return new File([new Uint8Array(sizeBytes)], name, { type })
}

function makeDataTransfer(files) {
  return {
    files,
    items: files.map(file => ({ kind: 'file', type: file.type, getAsFile: () => file })),
    types: ['Files'],
  }
}

function dropInto(slotTitle, files) {
  // 每个槽位自带一个拖拽区，标题即槽位名，先定位标题再找它所属的 dashed 区
  const zone = screen.getByText(slotTitle).closest('.rounded-xl').querySelector('.border-dashed')
  fireEvent.drop(zone, { dataTransfer: makeDataTransfer(files) })
}

function countOf(slotTitle) {
  return screen.getByTestId(`slot-count-${slotTitle}`)
}

function renderPaired() {
  render(<ScanModal open onClose={() => {}} onComplete={() => {}} />)
  // 默认是单张扫描，先切到「答题卡 + 原卷」；开始按钮的文案是「开始识别（原卷 + 答题卡）」，不会误选
  fireEvent.click(screen.getByRole('button', { name: /答题卡 \+ 原卷/ }))
}

function pickSubject() {
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '数学' } })
}

function startButton() {
  return screen.getByRole('button', { name: START_BUTTON })
}

/* ── tests ───────────────────────────────────────────────────── */

describe('ScanModal 答题卡 + 原卷模式', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    if (!URL.createObjectURL) URL.createObjectURL = vi.fn(() => 'blob:mock')
    if (!URL.revokeObjectURL) URL.revokeObjectURL = vi.fn()
    storeRef.current?.setState({
      scanningStatus: { isScanning: false, progress: '', lastResult: null, error: null },
    })
  })

  it('两个槽位分别给出拍摄指引，而不是混在一个拖拽区里', () => {
    renderPaired()

    expect(screen.getByText(ORIGIN_TITLE)).toBeInTheDocument()
    expect(screen.getByText(SHEET_TITLE)).toBeInTheDocument()
    // 原卷要拍全题干与题号；答题卡要让字迹占满画面
    expect(screen.getByText(/尽量拍全题干、别裁掉题号/)).toBeInTheDocument()
    expect(screen.getByText(/让字迹占满画面、拍正拍清楚/)).toBeInTheDocument()
  })

  it('只有原卷（或只有答题卡）时不能开始识别', async () => {
    renderPaired()
    pickSubject()

    expect(startButton()).toBeDisabled()

    dropInto(ORIGIN_TITLE, [makeFile('origin.jpg')])
    expect(await screen.findByTestId(`slot-count-${ORIGIN_TITLE}`)).toHaveTextContent('1/3')
    expect(startButton()).toBeDisabled()

    dropInto(SHEET_TITLE, [makeFile('sheet.jpg')])
    expect(await screen.findByTestId(`slot-count-${SHEET_TITLE}`)).toHaveTextContent('1/2')
    await waitFor(() => expect(startButton()).not.toBeDisabled())
  })

  it('两边各有图时只调 wrongAnswerPaired，且把两类图片分开传', async () => {
    aiWrongAnswerPaired.mockResolvedValue({
      success: true,
      data: { mode: 'answer_sheet', questions: [], batchId: 'b1' },
    })
    renderPaired()
    dropInto(ORIGIN_TITLE, [makeFile('origin.jpg')])
    dropInto(SHEET_TITLE, [makeFile('sheet.jpg')])
    pickSubject()

    await waitFor(() => expect(startButton()).not.toBeDisabled())
    fireEvent.click(startButton())

    await waitFor(() => expect(aiWrongAnswerPaired).toHaveBeenCalledTimes(1))
    const payload = aiWrongAnswerPaired.mock.calls[0][0]
    expect(payload.originImages).toHaveLength(1)
    expect(payload.sheetImages).toHaveLength(1)
    expect(payload.subject).toBe('数学')
    // 绝不能回退到「两类图片混在一批」的老路径
    expect(aiWrongAnswer).not.toHaveBeenCalled()
  })

  it('两个槽位各自的上限生效，且合计不超过 5 张', async () => {
    renderPaired()

    dropInto(ORIGIN_TITLE, [1, 2, 3].map(i => makeFile(`o${i}.jpg`)))
    dropInto(SHEET_TITLE, [1, 2].map(i => makeFile(`s${i}.jpg`)))
    expect(await screen.findByTestId(`slot-count-${ORIGIN_TITLE}`)).toHaveTextContent('3/3')
    expect(countOf(SHEET_TITLE)).toHaveTextContent('2/2')

    // 原卷第 4 张：超出本槽位上限制
    dropInto(ORIGIN_TITLE, [makeFile('o4.jpg')])
    expect(await screen.findByText(/「① 原卷（题目）」最多 3 张/)).toBeInTheDocument()
    expect(countOf(ORIGIN_TITLE)).toHaveTextContent('3/3')

    // 答题卡第 3 张：超出本槽位上限制，合计 5 张也不会被突破
    dropInto(SHEET_TITLE, [makeFile('s3.jpg')])
    expect(await screen.findByText(/「② 答题卡（你的作答）」最多 2 张/)).toBeInTheDocument()
    expect(countOf(SHEET_TITLE)).toHaveTextContent('2/2')
  })

  it('原卷没识别到题目时给可操作的中文提示，而不是把错误码甩给用户', async () => {
    const originEmpty = new Error('原卷上没有识别到题目')
    originEmpty.code = 'ORIGIN_NO_QUESTIONS'
    aiWrongAnswerPaired.mockRejectedValue(originEmpty)

    renderPaired()
    dropInto(ORIGIN_TITLE, [makeFile('origin.jpg')])
    dropInto(SHEET_TITLE, [makeFile('sheet.jpg')])
    pickSubject()

    await waitFor(() => expect(startButton()).not.toBeDisabled())
    fireEvent.click(startButton())

    expect(await screen.findByText(/原卷上没有识别到题目。请确认「原卷」槽位放的是印有题目的试卷照片/)).toBeInTheDocument()
  })
})
