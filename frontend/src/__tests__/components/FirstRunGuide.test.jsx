import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FirstRunGuide from '../../components/onboarding/FirstRunGuide.jsx'

// Mock useApplePress (resolved from test path: __tests__/components/)
vi.mock('../../utils/applePress.js', () => ({
  useApplePress: () => ({ handlers: {}, style: {} }),
}))

describe('FirstRunGuide', () => {
  it('should render the welcome title', () => {
    render(
      <MemoryRouter>
        <FirstRunGuide />
      </MemoryRouter>
    )
    expect(screen.getByText('欢迎使用 StudyTrace')).toBeTruthy()
  })

  it('should render three step cards', () => {
    render(
      <MemoryRouter>
        <FirstRunGuide />
      </MemoryRouter>
    )
    expect(screen.getByText('收集')).toBeTruthy()
    expect(screen.getByText('整理')).toBeTruthy()
    expect(screen.getByText('掌握')).toBeTruthy()
  })

  it('should render scan wrong answer button', () => {
    render(
      <MemoryRouter>
        <FirstRunGuide />
      </MemoryRouter>
    )
    expect(screen.getByText(/扫描一道错题/)).toBeTruthy()
  })

  it('should render create note button', () => {
    render(
      <MemoryRouter>
        <FirstRunGuide />
      </MemoryRouter>
    )
    expect(screen.getByText(/创建第一篇笔记/)).toBeTruthy()
  })

  it('should render manual entry link', () => {
    render(
      <MemoryRouter>
        <FirstRunGuide />
      </MemoryRouter>
    )
    expect(screen.getByText(/手动录入错题/)).toBeTruthy()
  })
})
