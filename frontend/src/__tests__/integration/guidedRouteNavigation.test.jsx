/**
 * guidedRouteNavigation — AiAssistant 路由切换集成测试
 *
 * 覆盖：每次切换后渲染不报错、AiAssistant 只在允许页面渲染、
 * 不允许页面关闭抽屉、回 Dashboard 后不残留抽屉
 */
import React, { useRef, useEffect } from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
import { MemoryRouter, useNavigate, Routes, Route } from 'react-router-dom'
import AiAssistant from '../../components/ai/AiAssistant.jsx'

// ─── Store mock ─────────────────────────────────────────────────

const mockStore = {
  aiConfig: { baseUrl: '' },
  notes: [],
  graphNodes: [],
  getDueFlashcards: () => [],
}

vi.mock('../../store/useStore.js', () => ({
  default: (selector) => (selector ? selector(mockStore) : mockStore),
  useStore: (selector) => (selector ? selector(mockStore) : mockStore),
}))

// ─── Helpers ────────────────────────────────────────────────────

function NavigateHelper({ onMount }) {
  const navigate = useNavigate()
  const ref = useRef(null)
  if (!ref.current) ref.current = navigate
  useEffect(() => { onMount(ref.current) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function renderWithNav(initialPath) {
  let navigateFn
  render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/dashboard" element={<AiAssistant />} />
        <Route path="/notes" element={<AiAssistant />} />
        <Route path="/notes/:noteId" element={<AiAssistant />} />
        <Route path="/review" element={<AiAssistant />} />
        <Route path="/settings" element={<AiAssistant />} />
        <Route path="/wrong-answers" element={<AiAssistant />} />
        <Route path="/wrong-answers/:id" element={<AiAssistant />} />
        <Route path="/adaptive-path" element={<AiAssistant />} />
        <Route path="/analytics" element={<AiAssistant />} />
      </Routes>
      <NavigateHelper onMount={n => navigateFn = n} />
    </MemoryRouter>
  )
  return (path) => act(() => navigateFn(path))
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AiAssistant />
    </MemoryRouter>
  )
}

// ─── Routes matrix ──────────────────────────────────────────────

const ALLOWED = [
  { path: '/notes', name: '/notes' },
  { path: '/wrong-answers/some-id', name: '/wrong-answers/:id' },
  { path: '/adaptive-path', name: '/adaptive-path' },
  { path: '/review', name: '/review' },
]
const NOT_ALLOWED = [
  { path: '/dashboard', name: '/dashboard' },
  { path: '/settings', name: '/settings' },
  { path: '/analytics', name: '/analytics' },
  { path: '/wrong-answers', name: '/wrong-answers（无 id）' },
]

// ─── Tests ──────────────────────────────────────────────────────

describe('AiAssistant 路由切换', () => {
  afterEach(cleanup)

  // ── 允许页面 ──

  it.each(ALLOWED)('允许页面 $name 渲染 AiAssistant', ({ path }) => {
    renderAt(path)
    expect(screen.getByText('🤖 就当前内容提问')).toBeTruthy()
  })

  // ── 不允许页面 ──

  it.each(NOT_ALLOWED)('不允许页面 $name 不渲染 AiAssistant', ({ path }) => {
    renderAt(path)
    expect(screen.queryByText('🤖 就当前内容提问')).toBeNull()
  })

  // ── /wrong-answers/:id 含 id 才允许 ──

  it('/wrong-answers 不带 id 不允许', () => {
    renderAt('/wrong-answers')
    expect(screen.queryByText('🤖 就当前内容提问')).toBeNull()
  })

  it('/wrong-answers/123 带 id 允许', () => {
    renderAt('/wrong-answers/123')
    expect(screen.getByText('🤖 就当前内容提问')).toBeTruthy()
  })

  // ── 独立渲染不报错（Hook 数量一致）──

  it('/dashboard → /notes 独立渲染无 Hook 报错', () => {
    const { unmount } = renderAt('/dashboard')
    expect(screen.queryByText('🤖 就当前内容提问')).toBeNull()
    unmount()
    renderAt('/notes')
    expect(screen.getByText('🤖 就当前内容提问')).toBeTruthy()
    // 若 Hook 数量变化，React 会在 unmount/mount 时报错
  })

  // ── 关闭抽屉后回 Dashboard ──

  it('打开抽屉后导航到不允许页面，返回 Dashboard 不残留抽屉', () => {
    const navigate = renderWithNav('/notes')

    // 在 /notes 打开抽屉
    fireEvent.click(screen.getByText('🤖 就当前内容提问'))
    expect(screen.getByText('✕')).toBeTruthy()

    // 导航到 /dashboard（不允许页面），应清理抽屉
    navigate('/dashboard')
    expect(screen.queryByText('✕')).toBeNull()
    expect(screen.queryByText('🤖 就当前内容提问')).toBeNull()

    // 导航回 /notes，按钮应重新出现，抽屉应关闭（没有"清空"文字 = 消息列表为空）
    navigate('/notes')
    expect(screen.getByText('🤖 就当前内容提问')).toBeTruthy()
    expect(screen.queryByText('清空')).toBeNull()
  })

  // ── 连续来回切换 ──

  it('连续来回切换允许/不允许页面不报错', () => {
    const navigate = renderWithNav('/dashboard')
    const steps = [
      { route: '/notes',              visible: true },
      { route: '/dashboard',          visible: false },
      { route: '/review',             visible: true },
      { route: '/settings',           visible: false },
      { route: '/adaptive-path',      visible: true },
      { route: '/analytics',          visible: false },
    ]
    for (const s of steps) {
      navigate(s.route)
      if (s.visible) {
        expect(screen.getByText('🤖 就当前内容提问')).toBeTruthy()
      } else {
        expect(screen.queryByText('🤖 就当前内容提问')).toBeNull()
      }
    }
  })

  // ── 连续来回切换（含 /wrong-answers/:id） ──

  it('含 /wrong-answers/:id 的连续切换', () => {
    const navigate = renderWithNav('/dashboard')
    const steps = [
      { route: '/wrong-answers/abc',  visible: true },
      { route: '/analytics',          visible: false },
      { route: '/adaptive-path',      visible: true },
      { route: '/dashboard',          visible: false },
    ]
    for (const s of steps) {
      navigate(s.route)
      if (s.visible) {
        expect(screen.getByText('🤖 就当前内容提问')).toBeTruthy()
      } else {
        expect(screen.queryByText('🤖 就当前内容提问')).toBeNull()
      }
    }
  })
})
