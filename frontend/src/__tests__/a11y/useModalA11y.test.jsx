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

  it('打开期间禁止背景滚动，关闭后恢复', () => {
    const before = document.body.style.overflow
    render(<DemoModal />)
    fireEvent.click(screen.getByRole('button', { name: '打开' }))
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    expect(document.body.style.overflow).toBe(before)
  })
})
