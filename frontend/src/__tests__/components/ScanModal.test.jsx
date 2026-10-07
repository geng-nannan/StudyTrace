/**
 * ScanModal — 图片数量与体积约束测试（E-05 / G-05）
 *
 * 后端硬限制：≤5 张、单张解码 ≤4MB、批次 ≤12MB（backend/src/utils/aiLimits.js）。
 * 前端必须在上传前对齐，不能等后端 413 才失败，也不能发出必然失败的请求。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/* ── mocks ───────────────────────────────────────────────────── */

const { toastMock, aiWrongAnswer, storeRef } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  aiWrongAnswer: vi.fn(),
  storeRef: { current: null },
}))

vi.mock('../../components/ToastProvider.jsx', () => ({ useToast: () => toastMock }))

vi.mock('../../services/aiClient.js', () => ({
  default: { wrongAnswer: (...args) => aiWrongAnswer(...args) },
}))

// 压缩一律失败 → 组件回退到原图，正好用来验证「压缩失败但原图超限」的本地拦截
vi.mock('browser-image-compression', () => ({
  default: vi.fn(async () => { throw new Error('压缩失败') }),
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

const MB = 1024 * 1024

function makeFile(name, sizeBytes, type = 'image/jpeg') {
  return new File([new Uint8Array(sizeBytes)], name, { type })
}

function makeDataTransfer(files) {
  return {
    files,
    items: files.map(file => ({ kind: 'file', type: file.type, getAsFile: () => file })),
    types: ['Files'],
  }
}

function dropzone() {
  return screen.getByText(/拖拽试卷照片到此处/).closest('.border-dashed')
}

function renderModal() {
  return render(<ScanModal open onClose={() => {}} onComplete={() => {}} />)
}

/* ── tests ───────────────────────────────────────────────────── */

describe('ScanModal 图片约束', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // jsdom 未实现 object URL，缩略图生成需要它
    if (!URL.createObjectURL) URL.createObjectURL = vi.fn(() => 'blob:mock')
    if (!URL.revokeObjectURL) URL.revokeObjectURL = vi.fn()
    storeRef.current?.setState({
      scanningStatus: { isScanning: false, progress: '', lastResult: null, error: null },
    })
  })

  it('一次拖入 6 张时按上限拒绝并提示（与后端 maxCount=5 一致）', async () => {
    renderModal()
    const six = Array.from({ length: 6 }, (_, i) => makeFile(`p${i}.jpg`, 100 * 1024))

    fireEvent.drop(dropzone(), { dataTransfer: makeDataTransfer(six) })

    // react-dropzone 的 maxFiles 在单次拖入超限时会整体拒绝：明确提示，且不静默收下一部分
    expect(await screen.findByText(/最多 5 张，请分次选择/)).toBeInTheDocument()
    expect(screen.getByTestId('slot-count-试卷照片')).toHaveTextContent('0/5')
  })

  it('累计超过 5 张时提示，且保留已选中的图片', async () => {
    renderModal()
    fireEvent.drop(dropzone(), { dataTransfer: makeDataTransfer([makeFile('a.jpg', 100 * 1024)]) })
    expect(await screen.findByTestId('slot-count-试卷照片')).toHaveTextContent('1/5')

    fireEvent.drop(dropzone(), {
      dataTransfer: makeDataTransfer([1, 2, 3, 4, 5].map(i => makeFile(`b${i}.jpg`, 100 * 1024))),
    })

    expect(await screen.findByText(/最多 5 张（已选 1 张）/)).toBeInTheDocument()
    expect(screen.getByTestId('slot-count-试卷照片')).toHaveTextContent('1/5')
  })

  it('5 张可以正常进入识别流程', async () => {
    aiWrongAnswer.mockResolvedValue({ success: true, data: { questions: [], batchId: 'b1' } })
    renderModal()
    const five = Array.from({ length: 5 }, (_, i) => makeFile(`p${i}.jpg`, 100 * 1024))
    fireEvent.drop(dropzone(), { dataTransfer: makeDataTransfer(five) })
    expect(await screen.findByTestId('slot-count-试卷照片')).toHaveTextContent('5/5')

    fireEvent.change(screen.getByRole('combobox'), { target: { value: '数学' } })
    fireEvent.click(screen.getByRole('button', { name: /开始识别/ }))

    await waitFor(() => expect(aiWrongAnswer).toHaveBeenCalledTimes(1))
    expect(aiWrongAnswer.mock.calls[0][0].images).toHaveLength(5)
  })

  it('在选择图片处说明图片会经后端发送给 DeepSeek（可改用手动录入）', () => {
    renderModal()

    expect(screen.getByText(/DeepSeek/)).toBeInTheDocument()
    expect(screen.getByText(/手动录入/)).toBeInTheDocument()
  })

  it('压缩失败且原图超过单张 4MB 时在本地拦截，不发送请求', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    renderModal()
    fireEvent.drop(dropzone(), { dataTransfer: makeDataTransfer([makeFile('huge.jpg', 5 * MB)]) })
    expect(await screen.findByTestId('slot-count-试卷照片')).toHaveTextContent('1/5')

    fireEvent.change(screen.getByRole('combobox'), { target: { value: '数学' } })
    fireEvent.click(screen.getByRole('button', { name: /开始识别/ }))

    expect(await screen.findByText(/超过.*4MB/)).toBeInTheDocument()
    expect(aiWrongAnswer).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })
})
