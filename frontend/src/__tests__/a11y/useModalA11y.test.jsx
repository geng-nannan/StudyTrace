/**
 * ST-P1-05：模态框焦点与键盘回归。
 *
 * 覆盖：
 *  - 打开时焦点移入弹窗；关闭后焦点回到触发按钮
 *  - Tab / Shift+Tab 在弹窗内循环（焦点圈定）
 *  - Esc 触发关闭
 *  - 打开期间禁止背景滚动
 */
import React, { useRef, useState } from 'react'
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { useModalA11y } from '../../hooks/useModalA11y.js'

afterEach(cleanup)

/** 用 hook 拼一个最小模态框 */
function DemoModal({ onClose }) {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef(null)
  const { containerRef, onOverlayKeyDown } = useModalA11y({
    open,
    onClose: () => { setOpen(false); onClose?.() },
  })

  return (
    <div>
      <button ref={triggerRef} onClick={() => setOpen(true)}>打开</button>
      {open && (
        <div onKeyDown={onOverlayKeyDown}>
          <div ref={containerRef} role="dialog" aria-modal="true" aria-label="示例弹窗">
            <button>第一个</button>
            <button>第二个</button>
            <button>最后一个</button>
          </div>
        </div>
      )}
    </div>
  )
}

describe('useModalA11y', () => {
  it('打开时焦点进入弹窗，关闭后回到触发按钮', () => {
    render(<DemoModal />)
    const trigger = screen.getByRole('button', { name: '打开' })
    trigger.focus()
    fireEvent.click(trigger)

    const dialog = screen.getByRole('dialog', { name: '示例弹窗' })
    expect(dialog.contains(document.activeElement)).toBe(true)

    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('Tab 在弹窗内循环，不会跑到背后的页面', () => {
    render(<DemoModal />)
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    const buttons = screen.getAllByRole('button', { name: /第一个|第二个|最后一个/ })
    const last = buttons[buttons.length - 1]

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(buttons[0])

    buttons[0].focus()
    fireEvent.keyDown(buttons[0], { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('打开前焦点在 body 上：关闭后绝不归还到 body，而是回落到可聚焦元素', () => {
    // 复现：hook 原先只判断 previousFocus instanceof HTMLElement && isConnected，
    // body 也满足这两个条件 → 关闭时 body.focus()，等于把焦点丢了：
    // 键盘用户下一次 Tab 从文档开头重新开始，屏幕阅读器也不再停在有意义的位置。
    render(<DemoModal />)
    document.body.focus()
    const trigger = screen.getByRole('button', { name: '打开' })
    fireEvent.click(trigger)
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()

    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement).not.toBe(document.documentElement)
    expect(document.activeElement.tagName).not.toBe('BODY')
  })

  it('触发元素在打开期间变得不可聚焦（disabled）时，焦点回落到首个可聚焦元素', () => {
    function DisablingModal() {
      const [open, setOpen] = useState(false)
      const [gone, setGone] = useState(false)
      const fallbackRef = useRef(null)
      const { containerRef, onOverlayKeyDown } = useModalA11y({
        open,
        onClose: () => setOpen(false),
        fallbackFocusRef: fallbackRef,
      })
      return (
        <div>
          <button ref={fallbackRef} onClick={() => { setOpen(true); setGone(true) }}>打开</button>
          {gone && <span data-testid="other" tabIndex={0}>其他</span>}
          {open && (
            <div onKeyDown={onOverlayKeyDown}>
              <div ref={containerRef} role="dialog" aria-modal="true" aria-label="回落弹窗">
                <button>唯一按钮</button>
              </div>
            </div>
          )}
        </div>
      )
    }
    render(<DisablingModal />)
    const trigger = screen.getByRole('button', { name: '打开' })
    trigger.focus()
    fireEvent.click(trigger)
    // 打开期间触发按钮被禁用：它仍在文档里，但已经不能接住焦点
    trigger.disabled = true
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()

    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).not.toBe(trigger)
    expect(document.activeElement).not.toBe(document.body)
    // 回落到 fallbackFocusRef（本例里它也被禁用了 → 用不上），再回落到文档里第一个可聚焦元素
    expect(document.activeElement).toBe(screen.getByTestId('other'))
  })

  it('isRestorableFocusTarget 拒绝 body / tabindex=-1 / disabled / inert，接受原生可聚焦与 tabindex>=0', async () => {
    const { isRestorableFocusTarget } = await import('../../hooks/useModalA11y.js')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const table = [
      ['<button type="button">x</button>', true],
      ['<a href="#x">x</a>', true],
      ['<a>x</a>', false],
      ['<div tabindex="0">x</div>', true],
      ['<div tabindex="-1">x</div>', false],
      ['<button type="button" disabled>x</button>', false],
      ['<div tabindex="0" inert>x</div>', false],
      ['<span>x</span>', false],
    ]
    for (const [html, expected] of table) {
      host.innerHTML = html
      const el = host.firstElementChild
      expect(isRestorableFocusTarget(el), html).toBe(expected)
    }
    expect(isRestorableFocusTarget(document.body)).toBe(false)
    expect(isRestorableFocusTarget(document.documentElement)).toBe(false)
    expect(isRestorableFocusTarget(null)).toBe(false)
    host.remove()
  })

  it('打开期间禁止背景滚动，关闭后恢复', () => {
    const before = document.body.style.overflow
    render(<DemoModal />)
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    expect(document.body.style.overflow).toBe(before)
  })
})
