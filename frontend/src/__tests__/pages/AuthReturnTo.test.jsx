/**
 * 登录回跳必须经过白名单（ST-AUD-014）
 *
 * 页面级验证：Auth.jsx 在登录态成立时会 navigate(returnTo)，
 * 这里用真实 router 断言行为——恶意 returnTo 不能把用户带走。
 */
import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import Auth from '../../pages/Auth.jsx'

vi.mock('../../store/useStore.js', () => ({
  default: (selector) => selector({
    supabaseUser: { id: 'u1' }, // 已登录：useEffect 会执行回跳
    authLoading: false,
    authError: null,
    signIn: vi.fn(),
    signUp: vi.fn(),
  }),
  useStore: (selector) => selector({
    supabaseUser: { id: 'u1' },
    authLoading: false,
    authError: null,
    signIn: vi.fn(),
    signUp: vi.fn(),
  }),
}))
vi.mock('../../utils/applePress.js', () => ({ useApplePress: () => ({ handlers: {}, style: {} }) }))
vi.mock('../../lib/supabase.js', () => ({ isSupabaseReady: () => true, getAuthHeader: vi.fn(async () => ({})) }))

function WhereAmI() {
  const loc = useLocation()
  return <div data-testid="loc">{loc.pathname + loc.search}</div>
}

const renderAt = (entry) =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/auth" element={<Auth />} />
      </Routes>
      <WhereAmI />
    </MemoryRouter>
  )

afterEach(cleanup)

describe('ST-AUD-014 登录回跳白名单', () => {
  it('恶意 returnTo 不会把用户带出站外', async () => {
    renderAt('/auth?returnTo=//evil.com')

    expect(await screen.findByTestId('loc')).toBeTruthy()
    expect(screen.getByTestId('loc').textContent).toBe('/dashboard')
  })

  it('站内相对路径照常回跳', async () => {
    renderAt('/auth?returnTo=/notes%3Ftab%3Dall')

    expect(await screen.findByTestId('loc')).toBeTruthy()
    expect(screen.getByTestId('loc').textContent).toBe('/notes?tab=all')
  })
})
