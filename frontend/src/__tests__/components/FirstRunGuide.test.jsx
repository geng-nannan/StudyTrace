/**
 * FirstRunGuide — 新用户引导组件测试
 *
 * 覆盖：完整引导渲染、三步展示、两个主要按钮、手动录入文字链接
 */
import { describe, it, expect } from 'vitest'

vi.mock('@phosphor-icons/react', () => ({
  X: () => null,
}))
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import FirstRunGuide from '../../components/onboarding/FirstRunGuide.jsx'
import NextStepBanner from '../../components/guidance/NextStepBanner.jsx'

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
    expect(screen.getByText(/录入一道错题或一条笔记/)).toBeTruthy()
  })

  it('渲染三步说明', () => {
    renderGuide()
    expect(screen.getByText('1')).toBeTruthy()
    expect(screen.getByText('2')).toBeTruthy()
    expect(screen.getByText('3')).toBeTruthy()
    expect(screen.getByText('录入内容')).toBeTruthy()
    expect(screen.getByText('系统整理')).toBeTruthy()
    expect(screen.getByText('每天复习')).toBeTruthy()
  })

  it('主按钮「拍一道错题」渲染为 primary 样式', () => {
    renderGuide()
    const btn = screen.getByText('拍一道错题')
    expect(btn.tagName).toBe('BUTTON')
    expect(btn.className).toContain('bg-primary')
  })

  it('次按钮「写一条知识」渲染', () => {
    renderGuide()
    const btn = screen.getByText('写一条知识')
    expect(btn.tagName).toBe('BUTTON')
    expect(btn.className).toContain('border')
  })

  it('文字链接「没有图片？手动录入错题」渲染', () => {
    renderGuide()
    const btn = screen.getByText('没有图片？手动录入错题')
    expect(btn.tagName).toBe('BUTTON')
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
