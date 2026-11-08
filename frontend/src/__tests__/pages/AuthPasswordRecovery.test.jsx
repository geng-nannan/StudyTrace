/**
 * ST-P0-05 回归：密码重置闭环
 *
 * 复现的断链（修复前实测失败）：
 *  1. 邮件链接回跳 /auth?reset=true 后，页面既没有 PASSWORD_RECOVERY 处理，也没有新密码表单，
 *     用户被卡在「发送重置链接」页 —— 重置流程永远走不到「设置新密码」。
 *  2. lib/supabase.js 里 detectSessionInUrl: false，邮件回跳的 recovery token 根本不会被兑换成会话，
 *     onAuthStateChange 也不会发出 PASSWORD_RECOVERY。
 *  3. 没有任何 updatePassword 动作，Auth.jsx 也从不读本地错误以外的失败来源。
 *  4. 密码策略只有「≥6 位」，弱密码（纯数字 / 全重复）直接放行；重复提交无防抖。
 *
 * 本文件用受控状态机验证：不依赖真实邮件投递（真实邮件验收未做，见汇报）。
 * 约束：不得把密码或 recovery token 写进 console / 日志 / URL。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

// ============ 受控 Supabase 假实现 ============
const authMock = {
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  getSession: vi.fn(),
  onAuthStateChange: vi.fn(),
  detectSessionInUrl: true,
}

vi.mock('../../lib/supabase.js', () => ({
  supabase: { auth: authMock },
  isSupabaseReady: () => true,
  isOnline: () => true,
  getAuthHeader: vi.fn(async () => ({})),
}))

vi.mock('../../utils/storage.js', () => ({
  saveDataSync: vi.fn(),
  loadDataSync: vi.fn(() => null),
}))

vi.mock('../../utils/applePress.js', () => ({ useApplePress: () => ({ handlers: {}, style: {} }) }))
vi.mock('../../components/LoadingSpinner.jsx', () => ({ default: () => <div data-testid="spinner" /> }))
vi.mock('../../config/product.js', () => ({ PRODUCT: { descriptor: 'test' } }))

// ============ 页面渲染 ============
const storeMock = {
  supabaseUser: null,
  authLoading: false,
  authError: null,
  authRecovery: { status: 'idle', error: null, email: null },
  signIn: vi.fn(),
  signUp: vi.fn(),
  resetPassword: vi.fn(),
  updatePassword: vi.fn(),
  initAuthRecoveryListener: vi.fn(),
  beginPasswordRecovery: vi.fn(),
  endPasswordRecovery: vi.fn(),
  checkPasswordStrength: null,
}

function setStore(patch) {
  Object.assign(storeMock, patch)
}

vi.mock('../../store/useStore.js', () => ({
  useStore: (selector) => selector(storeMock),
}))

const Auth = (await import('../../pages/Auth.jsx')).default
const { evaluatePassword, recoveryReducer } = await import('../../utils/passwordRecovery.js')

/**
 * P0-05 复核后：Auth.jsx 只从**真实地址栏**判定 recovery 回跳（不再读 react-router 的
 * searchParams —— 它在 history.replaceState 后仍是旧值，导致恢复态关不掉）。
 * 所以这里必须同步设置 window.location，否则测的就不是真实回跳。
 */
const renderAuth = (entry = '/auth') => {
  window.history.replaceState({}, '', entry)
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
        <Route path="/dashboard" element={<div data-testid="dashboard">dash</div>} />
      </Routes>
    </MemoryRouter>
  )
}

const originalLocation = { pathname: window.location.pathname, search: window.location.search, hash: window.location.hash }

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  setStore({
    supabaseUser: null,
    authLoading: false,
    authError: null,
    authRecovery: { status: 'idle', error: null, email: null },
  })
})

afterEach(() => {
  cleanup()
  window.history.replaceState({}, '', originalLocation.pathname + originalLocation.search + originalLocation.hash)
})

// ============ 状态机（纯函数） ============
describe('ST-P0-05 密码策略与恢复状态机', () => {
  it('弱密码被拒，强密码通过', () => {
    expect(evaluatePassword('123456').ok).toBe(false)
    expect(evaluatePassword('aaaaaa').ok).toBe(false)
    expect(evaluatePassword('short').ok).toBe(false)
    expect(evaluatePassword('').ok).toBe(false)
    expect(evaluatePassword('Str0ng!pass').ok).toBe(true)
  })

  it('恢复状态机覆盖 idle → requesting → sent → ready → updated', () => {
    let s = { status: 'idle', error: null, email: null }
    s = recoveryReducer(s, { type: 'REQUEST' })
    expect(s.status).toBe('requesting')
    s = recoveryReducer(s, { type: 'REQUEST_OK', email: 'a@b.com' })
    expect(s.status).toBe('sent')
    expect(s.email).toBe('a@b.com')
    s = recoveryReducer(s, { type: 'RECOVERY_READY' })
    expect(s.status).toBe('ready')
    s = recoveryReducer(s, { type: 'UPDATE_OK' })
    expect(s.status).toBe('updated')
  })

  it('恢复状态机：失败 / 过期链接 / 重复提交都有稳定状态', () => {
    let s = { status: 'ready', error: null, email: null }
    expect(recoveryReducer(s, { type: 'UPDATE_START' }).status).toBe('submitting')
    // 重复提交：submitting 状态下再次 UPDATE_START 保持幂等
    const again = recoveryReducer(recoveryReducer(s, { type: 'UPDATE_START' }), { type: 'UPDATE_START' })
    expect(again.status).toBe('submitting')
    expect(recoveryReducer(s, { type: 'LINK_EXPIRED' }).status).toBe('expired')
    expect(recoveryReducer(s, { type: 'UPDATE_FAIL', error: '网络连接失败' })).toMatchObject({ status: 'error', error: '网络连接失败' })
  })
})

// ============ 页面 ============
describe('ST-P0-05 重置链接回跳后必须能设置新密码', () => {
  it('?reset=true 时展示新密码表单（修复前只会停在发送链接页）', async () => {
    renderAuth('/auth?reset=true')

    expect(await screen.findByLabelText('新密码')).toBeTruthy()
    expect(screen.getByLabelText('确认新密码')).toBeTruthy()
    // 不得再让用户「发送重置链接」
    expect(screen.queryByRole('button', { name: '发送重置链接' })).toBeNull()
  })

  it('两次密码不一致时报错且不调用 updateUser', async () => {
    const updatePassword = vi.fn(async () => ({ success: false, error: '两次输入的密码不一致' }))
    setStore({ updatePassword })
    renderAuth('/auth?reset=true')

    fireEvent.change(await screen.findByLabelText('新密码'), { target: { value: 'Str0ng!pass' } })
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'Different1!' } })
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }))

    expect(await screen.findByText('两次输入的密码不一致')).toBeTruthy()
    expect(updatePassword).not.toHaveBeenCalled()
  })

  it('弱密码在前端就被拦下，不发起请求', async () => {
    const updatePassword = vi.fn()
    setStore({ updatePassword })
    renderAuth('/auth?reset=true')

    fireEvent.change(await screen.findByLabelText('新密码'), { target: { value: '123456' } })
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }))

    expect(await screen.findByText(/密码强度不足/)).toBeTruthy()
    expect(updatePassword).not.toHaveBeenCalled()
  })

  it('成功后显示成功提示并引导回登录，不保留密码输入', async () => {
    const updatePassword = vi.fn(async () => ({ success: true }))
    setStore({ updatePassword })
    renderAuth('/auth?reset=true')

    fireEvent.change(await screen.findByLabelText('新密码'), { target: { value: 'Str0ng!pass' } })
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'Str0ng!pass' } })
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }))

    expect(await screen.findByText(/新密码已保存/)).toBeTruthy()
    expect(screen.queryByLabelText('新密码')).toBeNull()
  })

  it('网络失败给出可执行提示并允许重试', async () => {
    const updatePassword = vi.fn(async () => ({ success: false, error: '网络连接失败，请检查网络后重试' }))
    setStore({ updatePassword })
    renderAuth('/auth?reset=true')

    fireEvent.change(await screen.findByLabelText('新密码'), { target: { value: 'Str0ng!pass' } })
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'Str0ng!pass' } })
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }))

    expect(await screen.findByText(/网络连接失败/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '保存新密码' })).not.toBeDisabled()
  })

  it('进行中重复点击只发一次请求', async () => {
    let resolveCall
    const updatePassword = vi.fn(() => new Promise(r => { resolveCall = r }))
    setStore({ updatePassword })
    renderAuth('/auth?reset=true')

    fireEvent.change(await screen.findByLabelText('新密码'), { target: { value: 'Str0ng!pass' } })
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'Str0ng!pass' } })
    const btn = screen.getByRole('button', { name: '保存新密码' })
    fireEvent.click(btn)
    fireEvent.click(btn)
    fireEvent.click(btn)

    await waitFor(() => expect(updatePassword).toHaveBeenCalledTimes(1))
    resolveCall({ success: true })
  })

  it('链接已过期时说明原因并给出重新发送入口', async () => {
    setStore({ authRecovery: { status: 'expired', error: null, email: 'a@b.com' } })
    renderAuth('/auth?reset=true')

    expect(await screen.findByText(/重置链接已失效/)).toBeTruthy()
    expect(screen.getByRole('button', { name: '重新发送重置邮件' })).toBeTruthy()
  })
})

describe('ST-P0-05 不泄露秘密', () => {
  it('密码与 token 不会进入 console', async () => {
    const spy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const updatePassword = vi.fn(async () => ({ success: true }))
    setStore({ updatePassword })
    renderAuth('/auth?reset=true&access_token=SECRET_TOKEN&refresh_token=SECRET_REFRESH')

    fireEvent.change(await screen.findByLabelText('新密码'), { target: { value: 'UltraSecret!42' } })
    fireEvent.change(screen.getByLabelText('确认新密码'), { target: { value: 'UltraSecret!42' } })
    fireEvent.click(screen.getByRole('button', { name: '保存新密码' }))
    await screen.findByText(/新密码已保存/)

    const dump = [...spy.mock.calls, ...errSpy.mock.calls, ...warnSpy.mock.calls].flat().map(String).join(' ')
    expect(dump).not.toContain('UltraSecret!42')
    expect(dump).not.toContain('SECRET_TOKEN')
    expect(dump).not.toContain('SECRET_REFRESH')

    spy.mockRestore(); errSpy.mockRestore(); warnSpy.mockRestore()
  })
})
