/**
 * 浏览器笔记保存失败不得显示"已保存"（ST-AUD-019）
 *
 * 用真实 store（notesSlice）+ fake-indexeddb，只 mock toast 与引导/菜单等外围组件，
 * 走真实链路：打开笔记 → 编辑 → 保存 → 注入 IndexedDB 写入失败。
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import Notes from '../../pages/Notes.jsx'
import { useStore } from '../../store/useStore.js'
import { db } from '../../db/db.js'

const { mockToast } = vi.hoisted(() => ({
  mockToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
}))

vi.mock('../../components/ToastProvider.jsx', () => ({ useToast: () => mockToast }))
vi.mock('../../utils/applePress.js', () => ({ useApplePress: () => ({ handlers: {}, style: {} }) }))
vi.mock('../../hooks/useGuidance.js', () => ({
  default: () => ({
    completeMilestone: vi.fn(),
    isMilestoneComplete: () => true,
    shouldShowPageGuide: () => false,
    dismissPageGuide: vi.fn(),
  }),
}))
vi.mock('../../components/ContextMenu.jsx', () => ({
  default: () => null,
  useContextMenu: () => ({ showContextMenu: vi.fn() }),
}))

const NOTE = { id: 'n-save', title: '会被保存失败', content: '原内容', tags: [], updatedAt: '2026-09-01T00:00:00.000Z' }

beforeEach(async () => {
  Object.values(mockToast).forEach((fn) => fn.mockReset())
  await db.notes.clear()
  await db.notes.put({ ...NOTE })
  useStore.setState({ notes: [{ ...NOTE }] })
  // 浏览器模式：确保不是本地 vault 模式
  useStore.setState({ localMode: false })
})

afterEach(cleanup)

const renderNotes = () =>
  render(
    <MemoryRouter initialEntries={['/notes']}>
      <Notes />
    </MemoryRouter>
  )

describe('ST-AUD-019 保存失败时的界面状态', () => {
  it('IndexedDB 写入失败：显示保存失败、不显示已保存，且内容仍在编辑框里', async () => {
    renderNotes()

    fireEvent.click(await screen.findByText('会被保存失败'))
    const editor = await screen.findByPlaceholderText('记录你的学习笔记...')
    fireEvent.change(editor, { target: { value: '修改后的内容' } })

    const spy = vi.spyOn(db.notes, 'update').mockRejectedValue(new Error('IndexedDB 写入失败'))
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))

    await waitFor(() => expect(screen.getByText('● 保存失败')).toBeTruthy())
    expect(screen.queryByText('已保存')).toBeNull()
    expect(mockToast.error).toHaveBeenCalled()
    expect(editor.value).toBe('修改后的内容')
    spy.mockRestore()
  })

  it('数据库恢复正常后重试成功，才显示已保存', async () => {
    renderNotes()

    fireEvent.click(await screen.findByText('会被保存失败'))
    const editor = await screen.findByPlaceholderText('记录你的学习笔记...')
    fireEvent.change(editor, { target: { value: '第二次内容' } })

    const spy = vi.spyOn(db.notes, 'update').mockRejectedValueOnce(new Error('IndexedDB 写入失败'))
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(screen.getByText('● 保存失败')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(screen.getByText('已保存')).toBeTruthy())
    expect((await db.notes.get('n-save')).content).toBe('第二次内容')
    spy.mockRestore()
  })
})
