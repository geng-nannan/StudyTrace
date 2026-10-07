import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import ConfirmDialog from '../../components/ConfirmDialog.jsx'

describe('ConfirmDialog accessibility and keyboard behavior', () => {
  it('announces the dialog, keeps focus on its actions, and does not confirm on a window Enter key', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { rerender } = render(
      <>
        <button type="button">Open dialog</button>
        <ConfirmDialog open={false} title="删除笔记" message="确定删除吗？" onConfirm={onConfirm} onCancel={onCancel} />
      </>,
    )

    const trigger = screen.getByRole('button', { name: 'Open dialog' })
    trigger.focus()
    rerender(
      <>
        <button type="button">Open dialog</button>
        <ConfirmDialog open title="删除笔记" message="确定删除吗？" onConfirm={onConfirm} onCancel={onCancel} />
      </>,
    )

    const dialog = screen.getByRole('alertdialog', { name: '删除笔记' })
    const cancel = screen.getByRole('button', { name: '取消' })
    const confirm = screen.getByRole('button', { name: '确定' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveAttribute('aria-describedby')
    expect(document.activeElement).toBe(cancel)

    fireEvent.keyDown(window, { key: 'Enter' })
    expect(onConfirm).not.toHaveBeenCalled()

    fireEvent.keyDown(cancel, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(confirm)
    fireEvent.keyDown(confirm, { key: 'Tab' })
    expect(document.activeElement).toBe(cancel)

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(onCancel).toHaveBeenCalledOnce()
    rerender(
      <>
        <button type="button">Open dialog</button>
        <ConfirmDialog open={false} title="删除笔记" message="确定删除吗？" onConfirm={onConfirm} onCancel={onCancel} />
      </>,
    )
    expect(document.activeElement).toBe(trigger)
  })
})
