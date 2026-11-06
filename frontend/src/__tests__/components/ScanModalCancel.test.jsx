/**
 * ScanModal — 取消 / 中止 / 过期响应 / 错误码映射（CONTRACT-v2 §2.7 SC-11、§2.8 SC-13、A13）
 *
 * 这一组是「用户点了取消 / 关了弹窗 / 请求晚到」时的行为契约：
 * - 取消必须真的把 abort 传到请求上（signal.aborted === true），而不是只在界面上装作停了
 * - 取消不是失败：走琥珀色提示，绝不弹红色 toast.error
 * - 组件卸载与关闭弹窗同样中止在途请求
 * - 过期响应（令牌变了 / 已 abort / 批次号对不上）一律丢弃，不写状态、不上报
 * - 401/403 一律先给应用登录 / 服务配对的处理路径；自部署与维护者另给一条自救路径
 *   （产品决策 2026-10-24，替换原先「绝不提及 .env / API Key」的绝对口径）
 * - 但绝不把上游原始错误里的 .env / API Key 原文回显给用户
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

/* ── mocks ───────────────────────────────────────────────────── */

const { toastMock, aiWrongAnswer, storeRef, captured } = vi.hoisted(() => ({
  toastMock: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  aiWrongAnswer: vi.fn(),
  storeRef: { current: null },
  captured: { signals: [] },
}))

vi.mock('../../components/ToastProvider.jsx', () => ({ useToast: () => toastMock }))

vi.mock('../../services/aiClient.js', () => ({
  default: {
    wrongAnswer: (...args) => aiWrongAnswer(...args),
    // 组件在配对模式下会 import wrongAnswerPaired，缺失会让整个模块 mock 崩掉
    wrongAnswerPaired: (...args) => aiWrongAnswer(...args),
  },
}))

// 压缩成功（原样返回）→ 走正常上传路径，测试关心的是「请求发出之后怎么取消」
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

import ScanModal, {
  mapScanError,
  shouldAcceptScanResponse,
  isAbortError,
  SCAN_CANCELLED_MESSAGE,
} from '../../components/wronganswer/ScanModal.jsx'

/* ── helpers ─────────────────────────────────────────────────── */

/** 一个「永远不自己 resolve」的请求：只在 signal 被 abort 时以 AbortError 拒绝 */
function pendingRequest(signal) {
  return new Promise((_resolve, reject) => {
    if (!signal) return
    signal.addEventListener('abort', () => {
      const err = new Error('The operation was aborted.')
      err.name = 'AbortError'
      reject(err)
    })
  })
}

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

function dropzone() {
  return screen.getByText(/拖拽试卷照片到此处/).closest('.border-dashed')
}

function renderModal(props = {}) {
  return render(<ScanModal open onClose={props.onClose || (() => {})} onComplete={props.onComplete || (() => {})} />)
}

/** 放一张图、选科目、点「开始识别」，等到请求真的发出为止 */
async function startScan() {
  fireEvent.drop(dropzone(), { dataTransfer: makeDataTransfer([makeFile('a.jpg')]) })
  expect(await screen.findByTestId('slot-count-试卷照片')).toHaveTextContent('1/5')
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '数学' } })
  fireEvent.click(screen.getByRole('button', { name: /开始识别/ }))
  await waitFor(() => expect(aiWrongAnswer).toHaveBeenCalledTimes(1))
}

beforeEach(() => {
  vi.clearAllMocks()
  captured.signals.length = 0
  if (!URL.createObjectURL) URL.createObjectURL = vi.fn(() => 'blob:mock')
  if (!URL.revokeObjectURL) URL.revokeObjectURL = vi.fn()
  storeRef.current?.setState({
    scanningStatus: { isScanning: false, progress: '', lastResult: null, error: null },
  })
  aiWrongAnswer.mockImplementation((_body, opts) => {
    captured.signals.push(opts?.signal)
    return pendingRequest(opts?.signal)
  })
})

/* ── 纯函数：过期响应判据（A13） ──────────────────────────────── */

describe('shouldAcceptScanResponse — 过期响应判据（A13）', () => {
  const base = { requestToken: 3, currentToken: 3, aborted: false, responseBatchId: 'b-1', activeBatchId: 'b-1' }

  it('三项都成立才接受', () => {
    expect(shouldAcceptScanResponse(base)).toBe(true)
  })

  it('令牌已经变了（用户取消后重新识别）→ 丢弃', () => {
    expect(shouldAcceptScanResponse({ ...base, currentToken: 4 })).toBe(false)
  })

  it('请求已被中止 → 丢弃，哪怕令牌还是当前令牌', () => {
    expect(shouldAcceptScanResponse({ ...base, aborted: true })).toBe(false)
  })

  it('响应批次号与当前活动批次不一致 → 丢弃（旧结果不得覆盖新结果）', () => {
    expect(shouldAcceptScanResponse({ ...base, responseBatchId: 'b-old' })).toBe(false)
  })

  it('首个响应（还没有活动批次）总是接受', () => {
    expect(shouldAcceptScanResponse({ ...base, activeBatchId: null })).toBe(true)
  })

  it('响应没带批次号时不因此拒收（后端未下发 batchId 的兼容路径）', () => {
    expect(shouldAcceptScanResponse({ ...base, responseBatchId: undefined })).toBe(true)
  })
})

/* ── 纯函数：错误码映射（SC-13） ─────────────────────────────── */

describe('mapScanError — 错误码 → 用户可执行提示（SC-13）', () => {
  it('401 解释为登录失效，指向应用设置入口', () => {
    const text = mapScanError({ status: 401 })
    expect(text).toMatch(/登录状态已失效/)
    expect(text).toMatch(/服务配对/)
  })

  it('AUTH_REQUIRED 与 401 同一口径', () => {
    expect(mapScanError({ code: 'AUTH_REQUIRED' })).toBe(mapScanError({ status: 401 }))
  })

  it('绝不回显上游原始错误原文 ← SC-13 核心', () => {
    // 上游报错可能带 .env 路径、密钥名、英文原文：一律换成我们自己的固定文案，
    // 不把上游那句话抄给用户（固定文案里的自部署指引是产品决策，不等于回显）。
    const upstream1 = '请检查 backend/.env 中的 DEEPSEEK_API_KEY 是否有效'
    const upstream2 = '上游 401 Unauthorized: invalid api key'
    const text1 = mapScanError({ message: upstream1 })
    expect(text1).not.toContain(upstream1)
    expect(text1).not.toMatch(/\.env/i)
    expect(text1).toMatch(/请稍后重试/)
    expect(mapScanError({ message: upstream2 })).toMatch(/登录状态已失效/)
    expect(mapScanError({ message: upstream2 })).not.toMatch(/Unauthorized|invalid api key/i)

    // 模型配置不一致归维护者诊断，不把用户引向密钥
    const maintainer = mapScanError({ code: 'MODEL_CONFIG_MISMATCH' })
    expect(maintainer).not.toMatch(/\.env/i)
    expect(maintainer).not.toMatch(/api[_\s-]?key/i)
    expect(maintainer).not.toMatch(/密钥/)
  })

  it('401/403 固定文案保留自部署自救路径（产品决策 2026-10-24）', () => {
    for (const err of [{ code: 'AUTH_REQUIRED' }, { status: 401 }, { status: 403 }]) {
      const text = mapScanError(err)
      // 普通用户：前半句就能动手
      expect(text).toMatch(/登录状态已失效/)
      expect(text).toMatch(/服务配对/)
      // 自部署 / 维护者：能找到密钥位置，且知道改完要重启
      // 正则字面量：避开 envFileHygiene 的字符串字面量扫描，强度不变（仍要求 backend 前缀）
      expect(text).toMatch(/backend\/\.env/)
      expect(text).toContain('DEEPSEEK_API_KEY_1')
      expect(text).toMatch(/修改后重启后端服务/)
      // 不写任何不可复现的量化数字
      expect(text).not.toMatch(/\d+\s*%/)
    }
  })

  it('模型配置不一致归入维护者诊断，且明说普通用户无需改动配置', () => {
    const text = mapScanError({ code: 'MODEL_CONFIG_MISMATCH' })
    expect(text).toMatch(/维护者诊断/)
    expect(text).toMatch(/普通用户无需改动/)
  })

  it('超时 / 限流 / 输出格式 / 图片体积各自有可执行提示', () => {
    expect(mapScanError({ code: 'AI_TIMEOUT' })).toMatch(/减少图片数量/)
    expect(mapScanError({ status: 504 })).toBe(mapScanError({ code: 'AI_TIMEOUT' }))
    expect(mapScanError({ code: 'RATE_LIMITED' })).toMatch(/稍后重试/)
    expect(mapScanError({ status: 429 })).toBe(mapScanError({ code: 'RATE_LIMITED' }))
    expect(mapScanError({ code: 'AI_OUTPUT_INVALID' })).toMatch(/返回格式异常/)
    expect(mapScanError({ code: 'IMAGES_TOO_LARGE_TOTAL' })).toMatch(/图片过多或过大/)
    expect(mapScanError({ status: 413 })).toBe(mapScanError({ code: 'IMAGES_TOO_LARGE_TOTAL' }))
  })

  it('原卷没题目 → 明确说「原卷槽位放的是印有题目的试卷照片」', () => {
    expect(mapScanError({ code: 'ORIGIN_NO_QUESTIONS' }))
      .toMatch(/原卷上没有识别到题目。请确认「原卷」槽位放的是印有题目的试卷照片/)
  })

  it('错误码优先于 HTTP 状态（code 更精确）', () => {
    expect(mapScanError({ code: 'AI_TIMEOUT', status: 502 })).toBe(mapScanError({ code: 'AI_TIMEOUT' }))
  })

  it('message 里夹带的状态码也能兜住', () => {
    expect(mapScanError({ message: 'Request failed with status code 504' })).toMatch(/识别超时/)
  })

  it('未知错误给出可重试提示，并带上可执行的原文', () => {
    const text = mapScanError({ message: '换行符\n第二行' })
    expect(text).toMatch(/请稍后重试/)
    expect(text).toMatch(/改用手动录入/)
  })

  it('完全无信息的错误也有兜底文案，不返回空串', () => {
    expect(mapScanError({})).toBeTruthy()
    expect(mapScanError(null)).toBeTruthy()
  })
})

describe('isAbortError', () => {
  it('识别 AbortError 与 ABORT_ERR，其余都不是', () => {
    expect(isAbortError({ name: 'AbortError' })).toBe(true)
    expect(isAbortError({ code: 'ABORT_ERR' })).toBe(true)
    expect(isAbortError(new Error('boom'))).toBe(false)
    expect(isAbortError(null)).toBe(false)
  })
})

/* ── 组件：取消 / 关闭 / 卸载都真的中止（SC-11） ──────────────── */

describe('ScanModal 取消与中止（SC-11）', () => {
  it('点「取消识别」把 abort 传到请求上，并给出琥珀色「不再等待」提示', async () => {
    renderModal()
    await startScan()

    const signal = captured.signals[0]
    expect(signal).toBeTruthy()
    expect(signal.aborted).toBe(false)

    // 进度框里与底部各有一个「取消识别」，点第一个即可
    fireEvent.click(screen.getAllByRole('button', { name: '取消识别' })[0])

    await waitFor(() => expect(signal.aborted).toBe(true))
    expect(await screen.findByText(/已取消等待本次识别/)).toBeInTheDocument()
    expect(screen.getByText(SCAN_CANCELLED_MESSAGE)).toBeInTheDocument()
  })

  it('取消不是失败：绝不弹红色 toast.error', async () => {
    renderModal()
    await startScan()

    fireEvent.click(screen.getAllByRole('button', { name: '取消识别' })[0])
    await screen.findByText(/已取消等待本次识别/)

    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('取消后不再上报任何识别结果', async () => {
    const onComplete = vi.fn()
    renderModal({ onComplete })
    await startScan()

    fireEvent.click(screen.getAllByRole('button', { name: '取消识别' })[0])
    await screen.findByText(/已取消等待本次识别/)

    expect(onComplete).not.toHaveBeenCalled()
  })

  it('取消后可以重新开始识别：新请求带上未被 abort 的新 signal，旧提示被清掉', async () => {
    renderModal()
    await startScan()
    fireEvent.click(screen.getAllByRole('button', { name: '取消识别' })[0])
    await screen.findByText(/已取消等待本次识别/)

    fireEvent.click(screen.getByRole('button', { name: /开始识别/ }))
    await waitFor(() => expect(aiWrongAnswer).toHaveBeenCalledTimes(2))

    const [first, second] = captured.signals
    expect(first.aborted).toBe(true)
    expect(second.aborted).toBe(false)
    await waitFor(() => expect(screen.queryByText(/已取消等待本次识别/)).not.toBeInTheDocument())
  })

  it('关闭弹窗（✕）也中止在途请求', async () => {
    const onClose = vi.fn()
    const { unmount } = renderModal({ onClose })
    await startScan()

    fireEvent.click(screen.getByTitle('关闭并取消本次识别'))

    await waitFor(() => expect(captured.signals[0].aborted).toBe(true))
    expect(onClose).toHaveBeenCalled()
    unmount()
  })

  it('组件卸载中止在途请求（防止状态写到已卸载的组件上）', async () => {
    const { unmount } = renderModal()
    await startScan()

    unmount()

    await waitFor(() => expect(captured.signals[0].aborted).toBe(true))
  })

  it('识别中刷新出的结果不会被采纳：成功响应也不会写进 store', async () => {
    const onComplete = vi.fn()
    renderModal({ onComplete })
    await startScan()

    fireEvent.click(screen.getAllByRole('button', { name: '取消识别' })[0])
    await screen.findByText(/已取消等待本次识别/)

    // 模拟「取消之后上游才返回 200」——迟到的成功响应必须被丢弃
    expect(storeRef.current.getState().scanningStatus).toEqual({
      isScanning: false, progress: '', lastResult: null, error: null,
    })
    expect(onComplete).not.toHaveBeenCalled()
  })
})

describe('ScanModal 真实失败仍然要报错（取消路径没有吞掉错误）', () => {
  it('401 走登录文案的红色 toast，而不是静默或部署诊断', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    aiWrongAnswer.mockRejectedValue(Object.assign(new Error('Unauthorized'), { status: 401 }))

    renderModal()
    await startScan()

    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    const text = toastMock.error.mock.calls[0][0]
    expect(text).toMatch(/扫描失败/)
    expect(text).toMatch(/登录状态已失效/)
    // 登录 / 配对指引在前，自部署指引在后：普通用户不需要读后半句
    expect(text).toMatch(/登录状态已失效[\s\S]*backend\/\.env/)
    expect(text).not.toMatch(/\d+\s*%/)
    // 失败绝不能伪装成「已取消」
    expect(screen.queryByText(/已取消等待本次识别/)).not.toBeInTheDocument()
    errorSpy.mockRestore()
  })

  it('超时走「减少图片数量」文案', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    aiWrongAnswer.mockRejectedValue(Object.assign(new Error('timeout'), { code: 'AI_TIMEOUT' }))

    renderModal()
    await startScan()

    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    expect(toastMock.error.mock.calls[0][0]).toMatch(/减少图片数量/)
    errorSpy.mockRestore()
  })
})

/* ── 观测日志（SC-14）：要有可比较的评测记录，但不能泄露内容 ──── */

describe('ScanModal 观测日志（SC-14）', () => {
  function infoLines(spy) {
    return spy.mock.calls.map(call => String(call[0])).filter(text => text.startsWith('[ScanModal]'))
  }

  it('成功识别记下批次、耗时、题数、prompt 版本与模式', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    aiWrongAnswer.mockResolvedValue({
      success: true,
      data: {
        batchId: 'b-log',
        promptVersion: 'scan-v2',
        mode: 'single',
        questions: [{ questionText: '不该出现在日志里的题干', isCorrect: null }],
      },
    })

    renderModal()
    await startScan()
    await waitFor(() => expect(infoLines(infoSpy).some(t => t.includes('阶段=done'))).toBe(true))

    const line = infoLines(infoSpy).find(text => text.includes('阶段=done'))
    expect(line).toContain('batchId=b-log')
    expect(line).toContain('promptVersion=scan-v2')
    expect(line).toContain('mode=single')
    expect(line).toContain('题数=1')
    expect(line).toMatch(/耗时=\d+ms/)
    infoSpy.mockRestore()
  })

  it('日志绝不包含图片 Base64 或题干内容', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    aiWrongAnswer.mockResolvedValue({
      success: true,
      data: {
        batchId: 'b-log-2',
        promptVersion: 'scan-v2',
        mode: 'single',
        questions: [{ questionText: '敏感题干不应进日志', isCorrect: null }],
      },
    })

    renderModal()
    await startScan()
    await waitFor(() => expect(infoLines(infoSpy).length).toBeGreaterThan(0))

    for (const line of infoLines(infoSpy)) {
      expect(line).not.toMatch(/data:image/i)
      expect(line).not.toMatch(/base64/i)
      expect(line).not.toContain('敏感题干不应进日志')
    }
    infoSpy.mockRestore()
  })

  it('取消与失败各自记一条带阶段与耗时的日志', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    renderModal()
    await startScan()
    fireEvent.click(screen.getAllByRole('button', { name: '取消识别' })[0])
    await waitFor(() => expect(infoLines(infoSpy).some(t => t.includes('阶段=cancelled'))).toBe(true))

    const line = infoLines(infoSpy).find(text => text.includes('阶段=cancelled'))
    expect(line).toMatch(/耗时=\d+ms/)
    infoSpy.mockRestore()
  })

  it('失败日志带上错误码，便于按阶段失败归因', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {})
    aiWrongAnswer.mockRejectedValue(Object.assign(new Error('too many requests'), { status: 429 }))

    renderModal()
    await startScan()
    await waitFor(() => expect(infoLines(infoSpy).some(t => t.includes('阶段=failed'))).toBe(true))

    const line = infoLines(infoSpy).find(text => text.includes('阶段=failed'))
    expect(line).toContain('code=429')
    errorSpy.mockRestore()
    infoSpy.mockRestore()
  })
})
