/**
 * ST-P1-04 移动端导航可达性与错误恢复
 *
 * 复现的缺陷（修复前实测失败）：
 *  1. 移动端底部导航只有 4 项，且**没有**「更多」入口：设置、分析、备份、
 *     帮助、学习反思、复习、考试记录、学习计划、知识结构在窄屏上完全不可达
 *     （底部导航没链接，侧边栏 md 以下隐藏，用户只能靠记住 URL）。
 *  2. 桌面侧边栏与移动端的同名入口命名/高亮口径不一致：
 *     移动端把「费曼学习」截断成「费曼」，且高亮用 location.pathname === path 精确匹配，
 *     子路由（/notes/:id、/wrong-answers/:id）高亮丢失。
 *  3. Dashboard / Notes 显式 withoutErrorBoundary —— 这两个核心页渲染异常时整页白屏，
 *     用户只能手工刷新。
 *  4. ErrorBoundary 直接把 error.name / error.message / componentStack 渲染到页面上，
 *     会暴露堆栈与绝对路径；且没有重试/重置按钮。
 *
 * 本文件不断言产品规则，只断言「可达性 / 一致性 / 可恢复 / 不泄露」四条。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

// ---------- store mock ----------
const storeState = {
  globalSearch: () => ({ notes: [], flashcards: [], nodes: [], wrongAnswers: [], reflections: [], feynmanSessions: [] }),
  recentlyDeleted: null,
  undoDelete: vi.fn(),
  dismissUndo: vi.fn(),
  showNotifications: false,
  getTodayGoalProgress: () => ({ review: { current: 0, target: 20 }, note: { current: 0, target: 1 }, newCards: { current: 0, target: 5 } }),
  getTodayStudyMinutes: () => 0,
  loadAllDataFromDB: vi.fn(),
  loadGraphFromDB: vi.fn(),
  dataLoadStatus: 'loaded',
  graphLoadStatus: 'ok',
  graphLoadWarning: null,
}

vi.mock('../../store/useStore.js', () => {
  const useStore = (selector) => selector(storeState)
  useStore.getState = () => storeState
  return { useStore, default: useStore }
})
vi.mock('../../components/ToastProvider.jsx', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }))
vi.mock('../../components/KeyboardShortcuts.jsx', () => ({ default: () => null }))
vi.mock('../../components/ConfirmDialog.jsx', () => ({ default: () => null }))
vi.mock('../../components/ai/AiAssistant.jsx', () => ({ default: () => null }))
vi.mock('../../components/UserMenu.jsx', () => ({ default: () => null }))
vi.mock('../../components/CuteIcon.jsx', () => ({ default: () => null }))

const Layout = (await import('../../components/Layout.jsx')).default
const ErrorBoundary = (await import('../../components/ErrorBoundary.jsx')).default
const { NAV_ITEMS, MOBILE_NAV, MORE_NAV_SECTIONS, isNavItemActive } = await import('../../components/navigation.js')

function WhereAmI() {
  const loc = useLocation()
  return <div data-testid="loc">{loc.pathname}</div>
}

const renderLayout = (entry = '/dashboard') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route path="*" element={<div data-testid="page">page</div>} />
        </Route>
      </Routes>
      <WhereAmI />
    </MemoryRouter>
  )

beforeEach(() => { cleanup() })
afterEach(cleanup)

// ==================== 1. 移动端可达性 ====================
describe('ST-P1-04 移动端：全部功能可达', () => {
  it('移动端底部导航包含「更多」入口', () => {
    renderLayout()
    const mobileNav = screen.getByRole('navigation', { name: '移动端主导航' })
    expect(within(mobileNav).getByRole('button', { name: /更多/ })).toBeTruthy()
  })

  it('「更多」面板列出设置/分析/备份/帮助与其余学习页', () => {
    renderLayout()
    const mobileNav = screen.getByRole('navigation', { name: '移动端主导航' })
    fireEvent.click(within(mobileNav).getByRole('button', { name: /更多/ }))

    const panel = screen.getByRole('dialog', { name: /更多/ })
    const links = within(panel).getAllByRole('link').map(a => a.getAttribute('href'))

    for (const path of ['/settings', '/analytics', '/reflections', '/review', '/exam-papers', '/planner', '/adaptive-path', '/flashcards']) {
      expect(links).toContain(path)
    }
    // 备份与帮助是可执行动作，不是路由（导出与导入各自是独立入口）
    expect(within(panel).getByRole('button', { name: '导出备份' })).toBeTruthy()
    expect(within(panel).getByRole('button', { name: '导入备份' })).toBeTruthy()
    expect(within(panel).getByRole('button', { name: /帮助/ })).toBeTruthy()
  })

  it('移动端能到达的路径集合 ⊇ 桌面侧边栏 + 一级/二级功能页', () => {
    const mobilePaths = new Set([
      ...MOBILE_NAV.filter(i => i.type !== 'more').map(i => i.path),
      ...MORE_NAV_SECTIONS.flatMap(s => s.items.filter(i => i.path).map(i => i.path)),
    ])
    for (const item of NAV_ITEMS) {
      expect(mobilePaths.has(item.path), `移动端缺少入口：${item.path}`).toBe(true)
    }
    for (const path of ['/settings', '/analytics', '/review', '/exam-papers', '/planner', '/adaptive-path']) {
      expect(mobilePaths.has(path), `移动端缺少入口：${path}`).toBe(true)
    }
  })

  it('Escape 关闭「更多」面板', () => {
    renderLayout()
    const mobileNav = screen.getByRole('navigation', { name: '移动端主导航' })
    fireEvent.click(within(mobileNav).getByRole('button', { name: /更多/ }))
    expect(screen.getByRole('dialog', { name: /更多/ })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: /更多/ })).toBeNull()
  })

  it('点击面板内链接后关闭面板并跳转', () => {
    renderLayout()
    const mobileNav = screen.getByRole('navigation', { name: '移动端主导航' })
    fireEvent.click(within(mobileNav).getByRole('button', { name: /更多/ }))
    fireEvent.click(within(screen.getByRole('dialog', { name: /更多/ })).getByRole('link', { name: /设置/ }))
    expect(screen.queryByRole('dialog', { name: /更多/ })).toBeNull()
    expect(screen.getByTestId('loc').textContent).toBe('/settings')
  })
})

// ==================== 2. 命名与激活态一致 ====================
describe('ST-P1-04 桌面与移动命名/激活态一致', () => {
  it('移动端底部导航的标签与桌面同一路径的标签一致（不截断）', () => {
    for (const mobileItem of MOBILE_NAV.filter(i => i.type !== 'more')) {
      const desktop = NAV_ITEMS.find(i => i.path === mobileItem.path)
      if (!desktop) continue // 移动端允许有桌面侧边栏没有的高频项
      expect(mobileItem.label, `${mobileItem.path} 的移动端标签被截断`).toBe(desktop.label)
    }
  })

  it('子路由仍高亮父级入口', () => {
    expect(isNavItemActive('/notes/abc', '/notes')).toBe(true)
    expect(isNavItemActive('/wrong-answers/xyz', '/wrong-answers')).toBe(true)
    expect(isNavItemActive('/dashboard', '/notes')).toBe(false)
    // 前缀不得误伤：/notes-old 不是 /notes 的子路由
    expect(isNavItemActive('/notes-archive', '/notes')).toBe(false)
  })
})

// ==================== 3. 错误边界覆盖核心页 ====================
describe('ST-P1-04 核心页面必须有错误边界', () => {
  it('App.jsx 的每个路由都不再显式跳过错误边界', async () => {
    const { readFileSync } = await import('node:fs')
    const path = await import('node:path')
    const root = path.resolve(import.meta.dirname, '../../../..')
    const src = readFileSync(path.resolve(root, 'frontend/src/App.jsx'), 'utf8')
    expect(src).not.toContain('withoutErrorBoundary')
  })
})

// ==================== 4. ErrorBoundary 可恢复且不泄露 ====================
describe('ST-P1-04 ErrorBoundary 重试/重置且不暴露堆栈', () => {
  const Boom = ({ shouldThrow }) => {
    if (shouldThrow) {
      const err = new Error('Cannot read /Users/secret/project/src/App.jsx line 42')
      err.name = 'TypeError'
      throw err
    }
    return <div data-testid="recovered">已恢复</div>
  }

  it('渲染失败后显示中文提示与重试按钮，不显示堆栈/绝对路径/原始 message', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(<ErrorBoundary><Boom shouldThrow /></ErrorBoundary>)

    const alert = screen.getByRole('alert')
    expect(within(alert).getByText(/页面渲染异常|出了点问题/)).toBeTruthy()
    expect(within(alert).getByRole('button', { name: /重试/ })).toBeTruthy()

    const text = alert.textContent
    expect(text).not.toContain('/Users/secret')
    expect(text).not.toContain('componentStack')
    expect(text).not.toContain('at ')
    expect(text).not.toContain('TypeError')
    expect(text).not.toContain('Cannot read')
    spy.mockRestore()
  })

  it('点击重试后重新渲染子内容（无需手工刷新）', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    let shouldThrow = true
    const Toggle = () => {
      if (shouldThrow) throw new Error('boom')
      return <div data-testid="ok">ok</div>
    }
    render(<ErrorBoundary><Toggle /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toBeTruthy()

    shouldThrow = false
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: /重试/ }))
    expect(screen.getByTestId('ok')).toBeTruthy()
    spy.mockRestore()
  })
})
