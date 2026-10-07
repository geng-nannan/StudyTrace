/**
 * Notes 页面 — Obsidian 本地模式页面级验收（C-04）
 *
 * 背景：localMode 曾是恒定 false 的死代码，Settings 却承诺"可在笔记页切换本地模式"。
 * 本文件按收口书的页面验收用例，走真实交互（切换入口 → 打开笔记 → 保存 → 生成卡片 → 删除）：
 *   1) vault 未配置时不显示入口；已配置时可成功进入本地模式
 *   2) PUT 保存成功后列表展示的更新时间与服务端返回一致
 *   3) 本地 PUT 失败保持未保存并可重试；新建（POST）失败同样保持未保存、重试成功后才显示已保存
 *   4) DELETE 失败不从列表移除
 *   5) 退出本地模式后浏览器笔记不被覆盖
 *   6) 本地模式「生成复习卡」用当前 vault 笔记的标题/正文，不再按 id 查浏览器 notes 表
 *   7) 本地模式「关联知识点」写回 vault，不改浏览器 store、不谎报成功
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import Notes from '../../pages/Notes.jsx'

const { vaultApi, localNotesApi, mockToast, hooks, menu } = vi.hoisted(() => ({
  vaultApi: { get: vi.fn() },
  localNotesApi: { list: vi.fn(), save: vi.fn(), create: vi.fn(), remove: vi.fn() },
  mockToast: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() },
  hooks: { store: {} },
  menu: { items: [] },
}))

vi.mock('../../services/apiClient.js', () => ({ vaultApi, localNotesApi }))
// 右键菜单不渲染真实浮层，只记录菜单项，测试直接调用页面的真实 handler
vi.mock('../../components/ContextMenu.jsx', () => ({
  default: () => null,
  useContextMenu: () => ({ showContextMenu: ({ items }) => { menu.items = items } }),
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
vi.mock('../../db/db.js', () => ({
  db: {
    subjects: { toArray: async () => [] },
    courses: { toArray: async () => [] },
    chapters: { toArray: async () => [] },
  },
}))
vi.mock('../../store/useStore.js', () => ({
  default: (selector) => (selector ? selector(hooks.store) : hooks.store),
  useStore: (selector) => (selector ? selector(hooks.store) : hooks.store),
}))

const BROWSER_NOTES = [
  { id: 'b1', title: '浏览器笔记A', content: '浏览器内容', tags: [], updatedAt: '2026-09-01T00:00:00.000Z' },
]
const VAULT_NOTES = [
  { id: 'L1', title: '本地笔记一', content: 'vault 内容', tags: [], updatedAt: '2026-09-20T10:00:00.000Z' },
]

beforeEach(() => {
  hooks.store = {
    notes: BROWSER_NOTES,
    flashcards: [],
    globalTags: [],
    graphNodes: [],
    knowledgeSubjects: [],
    addNote: vi.fn(() => ({ id: 'new-browser' })),
    updateNote: vi.fn(),
    deleteNote: vi.fn(),
    deleteWithUndo: vi.fn(),
    reorderNotes: vi.fn(),
    getAllTags: vi.fn(() => []),
    getTagsWithColors: vi.fn(() => []),
    previewFlashcardsFromNote: vi.fn(() => []),
    previewFlashcardsFromContent: vi.fn(() => []),
    confirmFlashcardsFromNote: vi.fn(),
    getRelatedNotes: vi.fn(() => []),
    parseNoteLinks: vi.fn(() => []),
    exportNoteAsMarkdown: vi.fn(),
    startLearningCycle: vi.fn(),
    getNoteCycleProgress: vi.fn(() => ({})),
    skipCycleStep: vi.fn(),
  }
  Object.values(mockToast).forEach((fn) => fn.mockReset())
  vaultApi.get.mockReset().mockResolvedValue({ success: true, data: { effectivePath: '/tmp/vault' } })
  localNotesApi.list.mockReset().mockResolvedValue({ success: true, data: VAULT_NOTES })
  localNotesApi.save.mockReset().mockResolvedValue({ success: true })
  localNotesApi.create.mockReset().mockResolvedValue('L2')
  localNotesApi.remove.mockReset().mockResolvedValue({ success: true })
})

afterEach(cleanup)

const renderNotes = () =>
  render(
    <MemoryRouter initialEntries={['/notes']}>
      <Notes />
    </MemoryRouter>
  )

const renderNotesWithExitRoute = () =>
  render(
    <MemoryRouter initialEntries={['/notes']}>
      <Routes>
        <Route path="/notes" element={<><Link to="/elsewhere">离开笔记</Link><Notes /></>} />
        <Route path="/elsewhere" element={<div>已离开笔记</div>} />
      </Routes>
    </MemoryRouter>
  )

/** 进入本地模式：等入口出现 → 点击 → 等 vault 笔记渲染出来 */
async function enterLocalMode() {
  const toggle = await screen.findByRole('button', { name: /切换到本地模式/ })
  fireEvent.click(toggle)
  await waitFor(() => expect(screen.getByText('本地笔记一')).toBeTruthy())
}

describe('Notes 页面 — Obsidian 本地模式', () => {
  it('vault 未配置时不显示本地模式入口（不给不可用的承诺）', async () => {
    vaultApi.get.mockResolvedValue({ success: true, data: { effectivePath: '' } })
    renderNotes()

    await waitFor(() => expect(vaultApi.get).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: /本地模式/ })).toBeNull()
  })

  it('vault 已配置时可成功进入本地模式，列表显示 vault 笔记', async () => {
    renderNotes()
    await enterLocalMode()

    expect(screen.getByRole('button', { name: /本地模式（Obsidian）/ })).toBeTruthy()
    expect(screen.queryByText('浏览器笔记A')).toBeNull()
  })

  it('保存成功后列表的更新时间来自服务端返回，与保存结果一致', async () => {
    const newTime = '2026-09-26T12:34:00.000Z'
    const expectedDate = new Date(newTime).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
    // 服务端在 PUT 后返回新时间：列表刷新应体现该时间，而不是本地乐观值
    localNotesApi.save.mockImplementation(async () => {
      localNotesApi.list.mockResolvedValue({
        success: true,
        data: [{ ...VAULT_NOTES[0], updatedAt: newTime }],
      })
      return { success: true }
    })
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByText('本地笔记一'))
    fireEvent.click(await screen.findByRole('button', { name: '保存修改' }))

    await waitFor(() => expect(localNotesApi.save).toHaveBeenCalled())
    await waitFor(() => expect(localNotesApi.list.mock.calls.length).toBeGreaterThan(1))
    await waitFor(() => expect(screen.getAllByText(expectedDate).length).toBeGreaterThan(0))
  })

  it('本地保存失败时保持未保存状态、提示错误，重试可成功', async () => {
    localNotesApi.save.mockRejectedValueOnce(new Error('500 服务器错误'))
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByText('本地笔记一'))
    fireEvent.click(await screen.findByRole('button', { name: '保存修改' }))

    await waitFor(() => expect(screen.getByText('● 保存失败')).toBeTruthy())
    expect(mockToast.error).toHaveBeenCalled()
    expect(screen.queryByText('已保存')).toBeNull()

    // 重试：第二次 PUT 成功后才显示已保存
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(localNotesApi.save).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByText('已保存')).toBeTruthy())
  })

  it('关闭编辑器时先保存尚未经过防抖自动保存的修改', async () => {
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByText('本地笔记一'))
    fireEvent.change(await screen.findByPlaceholderText('记录你的学习笔记...'), {
      target: { value: '关闭前立即保存的正文' },
    })
    fireEvent.click(screen.getByText('×'))

    await waitFor(() => expect(localNotesApi.save).toHaveBeenCalledWith('L1', expect.objectContaining({
      title: '本地笔记一',
      content: '关闭前立即保存的正文',
    })))
    expect(screen.queryByPlaceholderText('记录你的学习笔记...')).toBeNull()
  })

  it('路由离开时尝试写入尚未经过防抖自动保存的草稿', async () => {
    renderNotesWithExitRoute()
    await enterLocalMode()

    fireEvent.click(screen.getByText('本地笔记一'))
    fireEvent.change(await screen.findByPlaceholderText('记录你的学习笔记...'), {
      target: { value: '路由切换前写入的正文' },
    })
    fireEvent.click(screen.getByRole('link', { name: '离开笔记' }))

    await waitFor(() => expect(localNotesApi.save).toHaveBeenCalledWith('L1', expect.objectContaining({
      title: '本地笔记一',
      content: '路由切换前写入的正文',
    })))
    expect(screen.getByText('已离开笔记')).toBeTruthy()
  })

  it('本地删除失败时笔记仍留在列表里', async () => {
    localNotesApi.remove.mockRejectedValue(new Error('404 未找到'))
    renderNotes()
    await enterLocalMode()

    fireEvent.contextMenu(screen.getByText('本地笔记一'))
    const del = menu.items.find((i) => i.label === '删除')
    expect(del, '右键菜单应有删除项').toBeTruthy()
    await act(async () => { del.onClick() })
    const confirmBtn = await screen.findByRole('button', { name: /^(确定|删除)$/ })
    fireEvent.click(confirmBtn)

    await waitFor(() => expect(mockToast.error).toHaveBeenCalled())
    expect(screen.getByText('本地笔记一')).toBeTruthy()
  })

  it('本地新建笔记 POST 失败保持未保存，重试成功后才显示已保存', async () => {
    localNotesApi.create.mockRejectedValueOnce(new Error('500 服务器错误'))
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByRole('button', { name: /＋ 新建/ }))
    fireEvent.change(screen.getByPlaceholderText('输入笔记标题...'), { target: { value: '本地新笔记' } })
    fireEvent.click(screen.getByRole('button', { name: '创建笔记' }))

    await waitFor(() => expect(localNotesApi.create).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(mockToast.error).toHaveBeenCalled())
    expect(screen.queryByText('已保存')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '创建笔记' }))
    await waitFor(() => expect(localNotesApi.create).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByText('已保存')).toBeTruthy())
  })

  it('本地模式生成复习卡时传入当前 vault 笔记的标题与正文，不按 id 查浏览器 notes 表', async () => {
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByText('本地笔记一'))
    fireEvent.click(await screen.findByRole('button', { name: '保存修改' }))
    // 知识点步骤先跳过，进到"加入复习"步骤
    fireEvent.click(await screen.findByRole('button', { name: '跳过' }))
    fireEvent.click(await screen.findByRole('button', { name: '生成本周复习问题' }))

    await waitFor(() => expect(hooks.store.previewFlashcardsFromContent).toHaveBeenCalled())
    expect(hooks.store.previewFlashcardsFromContent).toHaveBeenCalledWith({
      noteId: 'L1',
      title: '本地笔记一',
      content: 'vault 内容',
    })
    expect(hooks.store.previewFlashcardsFromNote).not.toHaveBeenCalled()
  })

  it('本地模式生成复习卡失败时给出错误，不伪装成 AI 结果', async () => {
    hooks.store.previewFlashcardsFromContent.mockRejectedValueOnce(new Error('上游不可用'))
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByText('本地笔记一'))
    fireEvent.click(await screen.findByRole('button', { name: '保存修改' }))
    fireEvent.click(await screen.findByRole('button', { name: '跳过' }))
    fireEvent.click(await screen.findByRole('button', { name: '生成本周复习问题' }))

    await waitFor(() => expect(mockToast.error).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: '确认加入复习' })).toBeNull()
  })

  it('本地模式关联知识点写回 vault，而不是只改浏览器 store', async () => {
    hooks.store.graphNodes = [{ id: 'kp-1', label: '因式分解' }]
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByText('本地笔记一'))
    fireEvent.click(await screen.findByRole('button', { name: '保存修改' }))
    // 知识点步骤给出推荐项，"确认"即关联第一条
    fireEvent.click(await screen.findByRole('button', { name: '确认' }))

    await waitFor(() => expect(mockToast.success).toHaveBeenCalled())
    const [savedId, payload] = localNotesApi.save.mock.calls.at(-1)
    expect(savedId).toBe('L1')
    expect(payload.knowledgePointIds).toContain('kp-1')
    expect(hooks.store.updateNote).not.toHaveBeenCalled()
  })

  it('编辑正文 → 保存 → 生成复习卡：AI 收到刚编辑并保存的正文，不是打开时的旧内容', async () => {
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByText('本地笔记一'))
    fireEvent.change(await screen.findByPlaceholderText('记录你的学习笔记...'), {
      target: { value: '编辑后的正文内容' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(localNotesApi.save).toHaveBeenCalled())

    fireEvent.click(await screen.findByRole('button', { name: '跳过' }))
    fireEvent.click(await screen.findByRole('button', { name: '生成本周复习问题' }))

    await waitFor(() => expect(hooks.store.previewFlashcardsFromContent).toHaveBeenCalled())
    expect(hooks.store.previewFlashcardsFromContent).toHaveBeenCalledWith({
      noteId: 'L1',
      title: '本地笔记一',
      content: '编辑后的正文内容',
    })
  })

  it('编辑正文 → 保存 → 关联知识点：PUT 使用最新正文，不把旧正文写回去', async () => {
    hooks.store.graphNodes = [{ id: 'kp-2', label: '平方差' }]
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByText('本地笔记一'))
    fireEvent.change(await screen.findByPlaceholderText('记录你的学习笔记...'), {
      target: { value: '最新正文' },
    })
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    await waitFor(() => expect(localNotesApi.save).toHaveBeenCalled())

    fireEvent.click(await screen.findByRole('button', { name: '确认' }))
    await waitFor(() => expect(localNotesApi.save.mock.calls.length).toBeGreaterThan(1))

    const [savedId, payload] = localNotesApi.save.mock.calls.at(-1)
    expect(savedId).toBe('L1')
    expect(payload.content).toBe('最新正文')
    expect(payload.knowledgePointIds).toContain('kp-2')
  })

  it('退出本地模式后浏览器笔记原样恢复，未被本地数据覆盖', async () => {
    renderNotes()
    await enterLocalMode()

    fireEvent.click(screen.getByRole('button', { name: /本地模式（Obsidian）/ }))

    await waitFor(() => expect(screen.getByText('浏览器笔记A')).toBeTruthy())
    expect(screen.queryByText('本地笔记一')).toBeNull()
    // 全程不得写回浏览器笔记
    expect(hooks.store.updateNote).not.toHaveBeenCalled()
    expect(hooks.store.deleteNote).not.toHaveBeenCalled()
    expect(hooks.store.addNote).not.toHaveBeenCalled()
  })
})
