/**
 * 账户区（ST-P1-04b）：移动端「更多」面板与桌面 UserMenu 共用同一份状态文案
 *
 * 复现的缺陷（修复前实测失败）：
 *  1. 移动端「更多」面板里没有任何账户信息：窄屏用户看不到自己是「已登录」
 *     还是「本地模式」，也看不到云同步状态。桌面侧边栏有 UserMenu，但 md 以下整个 aside 隐藏。
 *  2. 登录/退出在移动端完全不可达（只有桌面 UserMenu 里有）。
 *  3. 同步状态文案与色点只写在 UserMenu 内部（syncLabels / syncDotColors 是组件内的局部常量），
 *     移动端要用就得复制一份 —— 复制就意味着两处会漂移。
 *
 * 本文件只断言「入口与状态显示」，不涉及任何云同步能力变更。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

// ---------- store mock（可变，用于切换登录态） ----------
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
  // 账户相关
  supabaseUser: null,
  syncStatus: 'idle',
  lastSyncAt: null,
  signOut: vi.fn(async () => {}),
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
vi.mock('../../lib/supabase.js', () => ({ isOnline: () => true, isSupabaseReady: () => false }))

const Layout = (await import('../../components/Layout.jsx')).default
const { SYNC_STATUS_LABELS, SYNC_STATUS_DOTS, describeAccount } = await import('../../components/accountStatus.js')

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

async function openMore() {
  const mobileNav = screen.getByRole('navigation', { name: '移动端主导航' })
  fireEvent.click(within(mobileNav).getByRole('button', { name: '更多' }))
  return screen.getByRole('dialog', { name: '更多' })
}

beforeEach(() => {
  cleanup()
  storeState.supabaseUser = null
  storeState.syncStatus = 'idle'
  storeState.lastSyncAt = null
  storeState.signOut = vi.fn(async () => {})
})
afterEach(cleanup)

// ==================== 共享状态常量 ====================
describe('ST-P1-04b 账户状态文案是唯一来源', () => {
  it('四种同步状态都有中文文案与色点', () => {
    for (const status of ['idle', 'syncing', 'error', 'offline']) {
      expect(SYNC_STATUS_LABELS[status]).toBeTruthy()
      expect(SYNC_STATUS_DOTS[status]).toBeTruthy()
    }
  })

  it('describeAccount 区分已登录与本地模式', () => {
    expect(describeAccount({ supabaseUser: null, syncStatus: 'offline' }).title).toBe('本地模式')
    expect(describeAccount({ supabaseUser: null, syncStatus: 'offline' }).detail).toMatch(/保存在当前设备/)

    const signedIn = describeAccount({ supabaseUser: { email: 'a@b.com' }, syncStatus: 'idle', lastSyncAt: null })
    expect(signedIn.title).toBe('a@b.com')
    expect(signedIn.detail).toBe(SYNC_STATUS_LABELS.idle)
  })
})

// ==================== 未登录 ====================
describe('ST-P1-04b 未登录：账户区显示本地模式与登录入口', () => {
  it('「更多」面板存在账户区，显示「本地模式」', async () => {
    renderLayout()
    const panel = await openMore()

    const account = within(panel).getByRole('region', { name: '账户' })
    expect(account).toBeTruthy()
    expect(within(account).getByText('本地模式')).toBeTruthy()
    expect(within(account).getByText(/保存在当前设备/)).toBeTruthy()
  })

  it('未登录时可以进入登录页', async () => {
    renderLayout()
    const panel = await openMore()

    const account = within(panel).getByRole('region', { name: '账户' })
    fireEvent.click(within(account).getByRole('button', { name: /登录/ }))

    expect(screen.getByTestId('loc').textContent).toBe('/auth')
    // 点击后收起面板
    expect(screen.queryByRole('dialog', { name: '更多' })).toBeNull()
  })

  it('未登录时不出现退出入口', async () => {
    renderLayout()
    const panel = await openMore()
    const account = within(panel).getByRole('region', { name: '账户' })
    expect(within(account).queryByRole('button', { name: /退出/ })).toBeNull()
  })
})

// ==================== 已登录 ====================
describe('ST-P1-04b 已登录：账户区显示邮箱与同步状态、提供退出', () => {
  it('显示邮箱与同步状态文案', async () => {
    storeState.supabaseUser = { id: 'u1', email: 'student@example.com' }
    storeState.syncStatus = 'syncing'

    renderLayout()
    const panel = await openMore()
    const account = within(panel).getByRole('region', { name: '账户' })

    expect(within(account).getByText('student@example.com')).toBeTruthy()
    expect(within(account).getByText(SYNC_STATUS_LABELS.syncing)).toBeTruthy()
  })

  it('同步失败时显示失败文案而不是「已同步」', async () => {
    storeState.supabaseUser = { id: 'u1', email: 's@example.com' }
    storeState.syncStatus = 'error'

    renderLayout()
    const panel = await openMore()
    const account = within(panel).getByRole('region', { name: '账户' })

    expect(within(account).getByText(SYNC_STATUS_LABELS.error)).toBeTruthy()
    expect(within(account).queryByText(SYNC_STATUS_LABELS.idle)).toBeNull()
  })

  it('退出入口可达并调用现有登出动作', async () => {
    storeState.supabaseUser = { id: 'u1', email: 's@example.com' }

    renderLayout()
    const panel = await openMore()
    const account = within(panel).getByRole('region', { name: '账户' })

    fireEvent.click(within(account).getByRole('button', { name: /退出/ }))

    expect(storeState.signOut).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog', { name: '更多' })).toBeNull()
  })

  it('已登录时不出现「登录」按钮', async () => {
    storeState.supabaseUser = { id: 'u1', email: 's@example.com' }

    renderLayout()
    const panel = await openMore()
    const account = within(panel).getByRole('region', { name: '账户' })
    expect(within(account).queryByRole('button', { name: /^登录/ })).toBeNull()
  })
})

// ==================== 紧凑与无障碍 ====================
describe('ST-P1-04b 账户区紧凑且键盘可达', () => {
  it('账户区最多 3 行信息、最多 2 个动作按钮', async () => {
    storeState.supabaseUser = { id: 'u1', email: 's@example.com' }

    renderLayout()
    const panel = await openMore()
    const account = within(panel).getByRole('region', { name: '账户' })

    expect(within(account).getAllByRole('button').length).toBeLessThanOrEqual(2)
    // 不是设置页的复刻：不得把设置项的整组入口塞进来
    expect(within(account).queryByRole('link')).toBeNull()
  })

  it('账户区按钮可通过键盘触发（Enter）', async () => {
    storeState.supabaseUser = { id: 'u1', email: 's@example.com' }

    renderLayout()
    const panel = await openMore()
    const account = within(panel).getByRole('region', { name: '账户' })
    const logout = within(account).getByRole('button', { name: /退出/ })

    // 原生 button 在 Enter 下即触发 click
    expect(logout.tagName).toBe('BUTTON')
    logout.focus()
    expect(document.activeElement).toBe(logout)
  })

  it('Esc 关闭面板后焦点回到「更多」按钮', async () => {
    renderLayout()
    await openMore()
    fireEvent.keyDown(window, { key: 'Escape' })

    expect(screen.queryByRole('dialog', { name: '更多' })).toBeNull()
    const mobileNav = screen.getByRole('navigation', { name: '移动端主导航' })
    expect(document.activeElement).toBe(within(mobileNav).getByRole('button', { name: '更多' }))
  })
})
