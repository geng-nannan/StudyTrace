/**
 * ST-P1-05：Toast 必须能被屏幕阅读器播报，且错误不能只靠颜色区分。
 */
import React from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import { ToastProvider, useToast } from '../../components/ToastProvider.jsx'

afterEach(cleanup)

let api
function Probe() {
  api = useToast()
  return null
}

function renderToasts() {
  return render(<ToastProvider><Probe /></ToastProvider>)
}

describe('ToastProvider 可访问性', () => {
  it('容器是 aria-live 区域，成功/信息用 role=status', () => {
    renderToasts()
    act(() => { api.success('已保存') })
    const toast = screen.getByText('已保存').closest('.toast-item')
    expect(toast).not.toBeNull()
    expect(toast).toHaveAttribute('role', 'status')
    expect(toast.closest('[aria-live]')).not.toBeNull()
  })

  it('错误 Toast 用 role=alert，屏幕阅读器会打断播报', () => {
    renderToasts()
    act(() => { api.error('保存失败') })
    const toast = screen.getByText('保存失败').closest('.toast-item')
    expect(toast).toHaveAttribute('role', 'alert')
  })

  it('错误不只靠颜色：文本里带「错误」前缀', () => {
    renderToasts()
    act(() => { api.error('网络异常') })
    const toast = screen.getByText(/网络异常/).closest('.toast-item')
    expect(toast.textContent).toMatch(/错误|失败|异常/)
  })

  it('警告 Toast 带可读前缀，不靠琥珀色表达', () => {
    renderToasts()
    act(() => { api.warning('缓存可能过期') })
    const toast = screen.getByText(/缓存可能过期/).closest('.toast-item')
    expect(toast.getAttribute('role')).toBe('status')
    expect(toast.textContent).toMatch(/注意|警告/)
  })

  it('点击关闭时用可聚焦的关闭按钮而不是整块 div', () => {
    renderToasts()
    act(() => { api.info('提示信息') })
    const toast = screen.getByText('提示信息').closest('.toast-item')
    const btn = toast.querySelector('button')
    expect(btn).not.toBeNull()
    expect(btn).toHaveAttribute('aria-label')
  })
})
