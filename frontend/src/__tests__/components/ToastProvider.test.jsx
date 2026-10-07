/**
 * ToastProvider — 通知类型覆盖测试
 *
 * 背景：ScanModal / WrongAnswers / WrongAnswerDetail / Notes 会调用 toast.warning，
 * 但 Provider 只暴露了 success/error/info，调用即抛 TypeError。
 * 这里锁定四类通知的 API 契约与渲染行为。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { ToastProvider, useToast } from '../../components/ToastProvider.jsx'

function Trigger({ type }) {
  const toast = useToast()
  return <button onClick={() => toast[type]('提示内容')}>触发</button>
}

describe('ToastProvider', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    act(() => { vi.advanceTimersByTime(5000) }) // 让自动消失的定时器跑完，避免跨用例的 act 警告
    vi.useRealTimers()
  })

  it('warning 提示可渲染且不抛异常', () => {
    const { container } = render(<ToastProvider><Trigger type="warning" /></ToastProvider>)

    fireEvent.click(screen.getByRole('button', { name: '触发' }))

    expect(screen.getByText('提示内容')).toBeInTheDocument()
    // 与 error 视觉区分：使用独立的 warning 样式
    expect(container.querySelector('.toast-warning-item')).not.toBeNull()
    expect(container.querySelector('.toast-error-item')).toBeNull()
  })

  it('useToast 暴露 success / error / info / warning / dismiss', () => {
    let api = null
    function Capture() { api = useToast(); return null }
    render(<ToastProvider><Capture /></ToastProvider>)

    for (const method of ['success', 'error', 'info', 'warning', 'dismiss']) {
      expect(typeof api[method]).toBe('function')
    }
  })
})
