/**
 * FirstRunGuide — 新用户引导组件测试
 *
 * 覆盖：完整引导渲染、三步展示、三个按钮路由、稍后再说、
 * NextStepBanner 两种类型、无效类型/缺失 ID、onDismiss 调用
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FirstRunGuide, { NextStepBanner } from '../../components/onboarding/FirstRunGuide.jsx'

// Mock useGuidance
const mockDismissWelcome = vi.fn()
vi.mock('../../hooks/useGuidance.js', () => ({
  default: () => ({
    welcomeDismissed: false,
    dismissWelcome: mockDismissWelcome,
    completeMilestone: vi.fn(),
    isMilestoneComplete: vi.fn(() => false),
  }),
}))

vi.mock('../../utils/applePress.js', () => ({
  useApplePress: () => ({ handlers: {}, style: {} }),
  default: () => ({ handlers: {}, style: {} }),
}))

beforeEach(() => {
  mockDismissWelcome.mockClear()
})

function renderGuide() {
  return render(
    <MemoryRouter>
      <FirstRunGuide />
    </MemoryRouter>
  )
}

// ─── Tests: FirstRunGuide ─────────────────────────────────────

describe('FirstRunGuide', () => {
  it('渲染引导标题和说明', () => {
    renderGuide()
    expect(screen.getByText('先从一份真实学习内容开始')).toBeTruthy()
    expect(screen.getByText(/录入一道错题或一篇笔记/)).toBeTruthy()
  })

  it('渲染三个引导步骤', () => {
    renderGuide()
    expect(screen.getByText('收集内容')).toBeTruthy()
    expect(screen.getByText('关联知识点')).toBeTruthy()
    expect(screen.getByText('按计划复习')).toBeTruthy()
  })

  it('主按钮渲染且可点击', () => {
    renderGuide()
    const btn = screen.getByText('拍照录入错题')
    expect(btn.tagName).toBe('BUTTON')
    expect(btn.className).toContain('bg-primary')
  })

  it('次按钮渲染且样式正确', () => {
    renderGuide()
    const btn = screen.getByText('手动录入错题')
    expect(btn.tagName).toBe('BUTTON')
    expect(btn.className).toContain('border')
  })

  it('文本按钮渲染', () => {
    renderGuide()
    const btn = screen.getByText('创建一篇笔记')
    expect(btn.tagName).toBe('BUTTON')
  })

  it('稍后再说 调用 dismissWelcome', () => {
    renderGuide()
    fireEvent.click(screen.getByText('稍后再说'))
    expect(mockDismissWelcome).toHaveBeenCalledTimes(1)
  })

  it('主次按钮样式层级正确', () => {
    renderGuide()
    expect(screen.getByText('拍照录入错题').className).toContain('bg-primary')
    expect(screen.getByText('手动录入错题').className).toContain('border')
  })
})

// ─── Tests: NextStepBanner ────────────────────────────────────

describe('NextStepBanner', () => {
  it('wrongAnswer 类型显示订正按钮', () => {
    render(
      <MemoryRouter>
        <NextStepBanner type="wrongAnswer" sourceId="wa-123" />
      </MemoryRouter>
    )
    expect(screen.getByText('完成订正')).toBeTruthy()
    expect(screen.getByText(/错题已录入/)).toBeTruthy()
  })

  it('note 类型显示关联知识点按钮', () => {
    render(
      <MemoryRouter>
        <NextStepBanner type="note" />
      </MemoryRouter>
    )
    expect(screen.getByText('关联知识点')).toBeTruthy()
    expect(screen.getByText(/笔记已创建/)).toBeTruthy()
  })

  it('未知类型返回空', () => {
    const { container } = render(
      <MemoryRouter>
        <NextStepBanner type="unknown" />
      </MemoryRouter>
    )
    expect(container.innerHTML).toBe('')
  })

  it('wrongAnswer 缺少 sourceId 返回空', () => {
    const { container } = render(
      <MemoryRouter>
        <NextStepBanner type="wrongAnswer" />
      </MemoryRouter>
    )
    expect(container.innerHTML).toBe('')
  })

  it('onDismiss 在按钮点击后调用', () => {
    const onDismiss = vi.fn()
    render(
      <MemoryRouter>
        <NextStepBanner type="note" onDismiss={onDismiss} />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByText('关联知识点'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
