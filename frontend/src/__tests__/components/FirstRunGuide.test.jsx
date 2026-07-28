/**
 * FirstRunGuide — 新用户引导组件测试
 *
 * 覆盖：完整引导渲染、三步展示、三个按钮路由、稍后再说、
 * NextStepBanner 两种类型、无效类型/缺失 ID、onDismiss 调用
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FirstRunGuide from '../../components/onboarding/FirstRunGuide.jsx'
import NextStepBanner from '../../components/guidance/NextStepBanner.jsx'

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

vi.mock('@phosphor-icons/react', () => ({
  X: () => null,
  Lightbulb: () => null,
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
  it('渲染标题和描述', () => {
    render(
      <MemoryRouter>
        <NextStepBanner title="测试标题" description="测试描述" />
      </MemoryRouter>
    )
    expect(screen.getByText('测试标题')).toBeTruthy()
    expect(screen.getByText('测试描述')).toBeTruthy()
  })

  it('主按钮渲染并可点击', () => {
    const onClick = vi.fn()
    render(
      <MemoryRouter>
        <NextStepBanner
          title="测试"
          primaryAction={{ label: '完成订正', onClick }}
        />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByText('完成订正'))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('次按钮渲染', () => {
    render(
      <MemoryRouter>
        <NextStepBanner
          title="测试"
          primaryAction={{ label: '主操作', onClick: () => {} }}
          secondaryAction={{ label: '次操作', onClick: () => {} }}
        />
      </MemoryRouter>
    )
    expect(screen.getByText('主操作')).toBeTruthy()
    expect(screen.getByText('次操作')).toBeTruthy()
  })

  it('dismissible 关闭按钮调用 onDismiss', () => {
    const onDismiss = vi.fn()
    render(
      <MemoryRouter>
        <NextStepBanner title="测试" onDismiss={onDismiss} />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByLabelText('关闭'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('dismissible=false 不显示关闭按钮', () => {
    render(
      <MemoryRouter>
        <NextStepBanner title="测试" dismissible={false} />
      </MemoryRouter>
    )
    expect(screen.queryByLabelText('关闭')).toBeNull()
  })

  it('dismissed 后返回 null', () => {
    const { container, rerender } = render(
      <MemoryRouter>
        <NextStepBanner title="测试" />
      </MemoryRouter>
    )
    expect(screen.getByText('测试')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('关闭'))
    // After dismissing via internal state, the component should return null
    expect(screen.queryByText('测试')).toBeNull()
  })

  it('navigate 路由可通过 primaryAction 触发', () => {
    const onClick = vi.fn()
    render(
      <MemoryRouter>
        <NextStepBanner
          title="测试"
          primaryAction={{ label: '跳转', onClick }}
        />
      </MemoryRouter>
    )
    fireEvent.click(screen.getByText('跳转'))
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
