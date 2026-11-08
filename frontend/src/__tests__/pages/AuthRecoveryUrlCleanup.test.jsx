/**
 * P0-05 复核回归（task-21）：URL 清理与恢复态闭合
 *
 * 复核判 FAIL 的三条红项（本文件修复前实测失败）：
 *  1. 回跳 URL 未清：兑换成功（或进入恢复态）后，地址栏仍是 /auth?reset=true，
 *     hash 里还挂着 recovery token。用户刷新会再次进入恢复态，且 token 留在历史记录里。
 *  2. 「重新发送重置邮件」只是 setMode('reset') + endPasswordRecovery()，
 *     但 isRecoveryMode 仍由 URL 的 ?reset=true 推导为 true —— 页面依旧渲染恢复表单，
 *     用户根本没有「可提交邮箱」的重发流程。
 *  3. 「返回登录」同样只清 authRecovery，URL 标记还在，isRecoveryMode 依旧为 true，
 *     登录表单不可用；多次点击还会重复触发。
 *
 * 本文件只用受控状态机验证，不依赖真实邮件（真实邮件验收仍未做，见汇报）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, cleanup, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const authMock = {
  resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })),
  updateUser: vi.fn(async () => ({ data: { user: { id: 'u1', email: 'a@b.com' } }, error: null })),
  signInWithPassword: vi.fn(async () => ({ data: { user: { id: 'u1', email: 'a@b.com' } }, error: null })),
  signUp: vi.fn(),
  signOut: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
}

vi.mock('../../lib/supabase.js', () => ({
  supabase: { auth: authMock },
  isSupabaseReady: () => true,
  isOnline: () => true,
  getAuthHeader: vi.fn(async () => ({})),
}))
vi.mock('../../utils/storage.js', () => ({ saveDataSync: vi.fn(), loadDataSync: vi.fn(() => null) }))
vi.mock('../../utils/applePress.js', () => ({ useApplePress: () => ({ handlers: {}, style: {} }) }))
vi.mock('../../components/LoadingSpinner.jsx', () => ({ default: () => <div data-testid="spinner" /> }))
vi.mock('../../config/product.js', () => ({ PRODUCT: { descriptor: 'test' } }))

const storeMock = {
  supabaseUser: null,
  authLoading: false,
  authError: null,
  authRecovery: { status: 'idle', error: null, email: null },
  signIn: vi.fn(),
  signUp: vi.fn(),
  resetPassword: vi.fn(async () => ({ success: true })),
  updatePassword: vi.fn(async () => ({ success: true })),
  beginPasswordRecovery: vi.fn(),
  endPasswordRecovery: vi.fn(),
}

vi.mock('../../store/useStore.js', () => ({ useStore: (selector) => selector(storeMock) }))

const Auth = (await import('../../pages/Auth.jsx')).default

function WhereAmI() {
  const loc = useLocation()
  return <div data-testid="loc">{loc.pathname + loc.search}</div>
}

const renderAuth = (entry) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
        <Route path="/dashboard" element={<div data-testid="dashboard" />} />
      </Routes>
      <WhereAmI />
    </MemoryRouter>
  )

/** 复位：URL 与 store 都回到初始 */
let originalPathname
let originalSearch
let originalHash

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  Object.assign(storeMock, {
    supabaseUser: null,
    authLoading: false,
    authError: null,
    authRecovery: { status: 'idle', error: null, email: null },
    resetPassword: vi.fn(async () => ({ success: true })),
    updatePassword: vi.fn(async () => ({ success: true })),
  })
  // 受控 store 必须像真实 slice 一样真的改状态，否则组件的「退出恢复态」永远不生效
  // （真实实现见 authSlice.endPasswordRecovery：recoveryReducer(state, { type: 'RESET' })）
  storeMock.endPasswordRecovery = vi.fn(() => {
    storeMock.authRecovery = { status: 'idle', error: null, email: null }
  })
  storeMock.beginPasswordRecovery = vi.fn((email = null) => {
    storeMock.authRecovery = { status: 'ready', error: null, email }
  })
  originalPathname = window.location.pathname
  originalSearch = window.location.search
  originalHash = window.location.hash
  // 模拟真实回跳：地址栏确实带 ?reset=true 与 hash token
  window.history.replaceState({}, '', '/auth?reset=true&type=recovery#access_token=SECRET_TOKEN&refresh_token=SECRET_REFRESH')
})

afterEach(() => {
  cleanup()
  window.history.replaceState({}, '', originalPathname + originalSearch + originalHash)
})

// ==================== 1. URL 清理 ====================
describe('P0-05 URL 清理：恢复态不得留在地址栏', () => {
  it('进入恢复态后地址栏不再有 reset / type / token', async () => {
    renderAuth('/auth?reset=true&type=recovery#access_token=SECRET_TOKEN')

    // 先看到恢复表单，说明确实进入了恢复态
    expect(await screen.findByLabelText('新密码')).toBeTruthy()

    await waitFor(() => {
      const url = window.location.href
      expect(url).not.toContain('reset=')
      expect(url).not.toContain('type=recovery')
      expect(url).not.toContain('access_token')
      expect(url).not.toContain('SECRET_TOKEN')
      expect(window.location.pathname).toBe('/auth')
      expect(window.location.hash).toBe('')
    })
  })

  it('设置新密码成功后地址栏仍保持干净', async () => {
    renderAuth('/auth?reset=true')

    fireEvent.change(await screen.findByLabelText('新密码'), { target: { value: 'Str0ng!pass' } })
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'Str0ng!pass' } })
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }))
    await screen.findByText(/新密码已保存/)

    expect(window.location.search).toBe('')
    expect(window.location.hash).toBe('')
  })

  it('URL 清理后刷新不会回到恢复态（模拟重新挂载）', async () => {
    renderAuth('/auth?reset=true')
    expect(await screen.findByLabelText('新密码')).toBeTruthy()
    await waitFor(() => expect(window.location.search).toBe(''))

    cleanup()
    // 刷新 = 用当前（已清理的）地址重新挂载
    renderAuth(window.location.pathname + window.location.search)

    // 刷后应是可登录的登录页，不是恢复表单
    expect(await screen.findByLabelText('密码')).toBeTruthy()
    expect(screen.queryByLabelText('新密码')).toBeNull()
  })
})

// ==================== 2. 重新发送 ====================
describe('P0-05 「重新发送重置邮件」真正退出恢复态', () => {
  it('链接失效态的「重新发送」回到可提交邮箱的 sent 流程', async () => {
    // store 是受控 mock：必须在 render 之前设定过期态，否则组件读不到
    storeMock.authRecovery = { status: 'expired', error: null, email: 'a@b.com' }
    renderAuth('/auth?reset=true')

    fireEvent.click(await screen.findByRole('button', { name: '重新发送重置邮件' }))

    // 必须真的回到「发送重置链接」表单
    const submit = await screen.findByRole('button', { name: '发送重置链接' })
    expect(submit).toBeTruthy()
    expect(screen.queryByLabelText('新密码')).toBeNull()

    // 并且能把邮箱再提交一次
    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'a@b.com' } })
    fireEvent.click(submit)

    await waitFor(() => expect(storeMock.resetPassword).toHaveBeenCalledTimes(1))
    expect(storeMock.resetPassword).toHaveBeenCalledWith('a@b.com')
    // 成功后停在 sent 提示上，可再次提交
    expect(await screen.findByText(/重置链接已发送/)).toBeTruthy()
  })

  it('重发后 URL 不再带 reset 标记', async () => {
    storeMock.authRecovery = { status: 'expired', error: null, email: 'a@b.com' }
    renderAuth('/auth?reset=true')

    fireEvent.click(await screen.findByRole('button', { name: '重新发送重置邮件' }))

    await waitFor(() => expect(window.location.search).toBe(''))
  })
})

// ==================== 3. 返回登录 ====================
describe('P0-05 「返回登录」闭合到可登录状态', () => {
  it('返回登录后恢复态清空且登录表单可用', async () => {
    renderAuth('/auth?reset=true')

    // 进入恢复态
    await screen.findByLabelText('新密码')
    fireEvent.click(screen.getByRole('button', { name: '← 返回登录' }))

    expect(storeMock.endPasswordRecovery).toHaveBeenCalled()
    expect(await screen.findByLabelText('密码')).toBeTruthy()
    expect(screen.queryByLabelText('新密码')).toBeNull()
    expect(window.location.search).toBe('')
  })

  it('从 submitting / ready / expired 任一残留状态返回登录都能闭合', async () => {
    // 真实路径：URL 带回 recovery 标记 → 进入恢复态；
    // 此时 store 可能是 ready/submitting/expired 任一残留值，返回登录都必须闭合。
    for (const status of ['ready', 'submitting', 'expired']) {
      cleanup()
      // 循环内 afterEach 还没跑：每个状态都要把 URL 复位成真实回跳地址，
      // 否则上一轮的 replaceState 清理会让这一轮直接进入登录页
      window.history.replaceState({}, '', '/auth?reset=true')
      storeMock.authRecovery = { status, error: null, email: null }
      renderAuth('/auth?reset=true')

      const back = await screen.findByRole('button', { name: '← 返回登录' })
      fireEvent.click(back)

      expect(await screen.findByLabelText('密码'), `status=${status} 时无法回到登录表单`).toBeTruthy()
      expect(screen.queryByLabelText('新密码')).toBeNull()
      expect(storeMock.endPasswordRecovery).toHaveBeenCalled()
    }
  })
})

// ==================== 4. 幂等 ====================
describe('P0-05 多次点击幂等', () => {
  it('连续点「重新发送」不产生重复请求', async () => {
    storeMock.authRecovery = { status: 'expired', error: null, email: 'a@b.com' }
    renderAuth('/auth?reset=true')

    fireEvent.click(await screen.findByRole('button', { name: '重新发送重置邮件' }))
    const submit = await screen.findByRole('button', { name: '发送重置链接' })

    fireEvent.change(screen.getByPlaceholderText('your@email.com'), { target: { value: 'a@b.com' } })
    fireEvent.click(submit)
    fireEvent.click(submit)
    fireEvent.click(submit)

    await waitFor(() => expect(storeMock.resetPassword).toHaveBeenCalledTimes(1))
  })

  it('连续点「返回登录」不重复派发退出恢复', async () => {
    renderAuth('/auth?reset=true')
    await screen.findByLabelText('新密码')

    const back = screen.getByRole('button', { name: '← 返回登录' })
    fireEvent.click(back)
    await screen.findByLabelText('密码')

    expect(storeMock.endPasswordRecovery).toHaveBeenCalledTimes(1)
  })
})
