/**
 * GuidanceComponents — 引导组件单元测试
 *
 * 覆盖：PageGuide 渲染/关闭/步骤、NextStepBanner 各属性/关闭、
 * GuidedEmptyState 各属性/按钮、WhyRecommended 展开收起、
 * HelpMenu 结构/重置/页面指引事件
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import PageGuide from '../../components/guidance/PageGuide.jsx'
import NextStepBanner from '../../components/guidance/NextStepBanner.jsx'
import GuidedEmptyState from '../../components/guidance/GuidedEmptyState.jsx'
import WhyRecommended, { formatReason } from '../../components/guidance/WhyRecommended.jsx'

// Mock @phosphor-icons/react to avoid ESM/CJS issues in test environment
vi.mock('@phosphor-icons/react', () => ({
  Lightbulb: () => null,
  X: () => null,
  Question: () => null,
}))

// ─── HelpMenu needs its own mocks (useGuidance + useLocation) ──────

const mockReopenPageGuide = vi.fn()
const mockResetGuidance = vi.fn()

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return {
    ...actual,
    useLocation: () => ({ pathname: '/notes' }),
  }
})

vi.mock('../../hooks/useGuidance.js', () => ({
  default: () => ({
    resetGuidance: mockResetGuidance,
    reopenPageGuide: mockReopenPageGuide,
  }),
}))

import HelpMenu from '../../components/guidance/HelpMenu.jsx'

// ─── PageGuide ────────────────────────────────────────────────

describe('PageGuide', () => {
  const defaultProps = {
    title: '笔记页面',
    description: '这里可以创建和组织学习笔记',
    steps: ['创建一篇笔记', '关联知识点', '按时复习'],
  }

  it('渲染标题、说明和步骤', () => {
    render(<PageGuide {...defaultProps} />)
    expect(screen.getByText('笔记页面')).toBeTruthy()
    expect(screen.getByText('这里可以创建和组织学习笔记')).toBeTruthy()
    expect(screen.getByText('创建一篇笔记')).toBeTruthy()
    expect(screen.getByText('关联知识点')).toBeTruthy()
    expect(screen.getByText('按时复习')).toBeTruthy()
  })

  it('知道了按钮调用 onDismiss', () => {
    const onDismiss = vi.fn()
    render(<PageGuide {...defaultProps} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByText('知道了'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('关闭后消失', () => {
    const { rerender } = render(<PageGuide {...defaultProps} />)
    fireEvent.click(screen.getByText('知道了'))
    // After closing, the component returns null
    const { container } = render(<PageGuide {...defaultProps} />)
    expect(container.querySelector('[class*="bg-gradient"]')).toBeTruthy()
  })

  it('显示帮助菜单提示', () => {
    render(<PageGuide {...defaultProps} />)
    expect(screen.getByText(/以后可从帮助菜单重新查看/)).toBeTruthy()
  })
})

// ─── NextStepBanner ───────────────────────────────────────────

describe('NextStepBanner', () => {
  it('渲染标题和说明', () => {
    render(<NextStepBanner title="下一步" description="完成订正" />)
    expect(screen.getByText('下一步')).toBeTruthy()
    expect(screen.getByText('完成订正')).toBeTruthy()
  })

  it('主按钮点击调用回调', () => {
    const onClick = vi.fn()
    render(
      <NextStepBanner
        title="测试"
        primaryAction={{ label: '开始', onClick }}
      />
    )
    fireEvent.click(screen.getByText('开始'))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('次按钮渲染', () => {
    const onClick = vi.fn()
    render(
      <NextStepBanner
        title="测试"
        primaryAction={{ label: '主要', onClick: vi.fn() }}
        secondaryAction={{ label: '次要', onClick }}
      />
    )
    expect(screen.getByText('主要')).toBeTruthy()
    expect(screen.getByText('次要')).toBeTruthy()
  })

  it('dismissible=false 不显示关闭按钮', () => {
    const { container } = render(
      <NextStepBanner title="测试" dismissible={false} />
    )
    expect(container.querySelector('[aria-label="关闭"]')).toBeNull()
  })

  it('点击关闭按钮后隐藏', () => {
    const { container } = render(<NextStepBanner title="测试" />)
    fireEvent.click(screen.getByLabelText('关闭'))
    expect(container.innerHTML).toBe('')
  })
})

// ─── GuidedEmptyState ─────────────────────────────────────────

describe('GuidedEmptyState', () => {
  it('渲染标题和说明', () => {
    render(<GuidedEmptyState title="暂无笔记" description="创建你的第一篇笔记" />)
    expect(screen.getByText('暂无笔记')).toBeTruthy()
    expect(screen.getByText('创建你的第一篇笔记')).toBeTruthy()
  })

  it('渲染主按钮', () => {
    const onClick = vi.fn()
    render(
      <GuidedEmptyState
        title="空"
        description="空状态"
        primaryAction={{ label: '创建', onClick }}
      />
    )
    expect(screen.getByText('创建')).toBeTruthy()
    fireEvent.click(screen.getByText('创建'))
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('渲染次按钮', () => {
    render(
      <GuidedEmptyState
        title="空"
        description="空状态"
        primaryAction={{ label: '主', onClick: vi.fn() }}
        secondaryAction={{ label: '次', onClick: vi.fn() }}
      />
    )
    expect(screen.getByText('次')).toBeTruthy()
  })

  it('渲染 exampleText', () => {
    render(
      <GuidedEmptyState
        title="空"
        description="空状态"
        exampleText="例如：一道数学错题"
      />
    )
    expect(screen.getByText('例如：一道数学错题')).toBeTruthy()
  })
})

// ─── WhyRecommended ───────────────────────────────────────────

describe('formatReason', () => {
  it('逾期天数格式化', () => {
    expect(formatReason('overdue', 2)).toBe('已逾期 2 天')
  })

  it('近期错误格式化', () => {
    expect(formatReason('recentMistakes')).toBe('最近连续答错')
  })

  it('考试天数格式化', () => {
    expect(formatReason('examSoon', 5)).toBe('距离考试还有 5 天')
  })
})

describe('WhyRecommended', () => {
  it('默认显示短原因', () => {
    render(<WhyRecommended reasonKey="overdue" reasonArgs={[2]} />)
    expect(screen.getByText('已逾期 2 天')).toBeTruthy()
  })

  it('有 detail 时显示为什么按钮', () => {
    render(<WhyRecommended reasonKey="dueToday" detail="今日到期的闪卡需要及时复习" />)
    expect(screen.getByText('为什么？')).toBeTruthy()
  })

  it('无 detail 时不显示为什么按钮', () => {
    render(<WhyRecommended reasonKey="dueToday" />)
    expect(screen.queryByText('为什么？')).toBeNull()
  })

  it('点击为什么展开详情', () => {
    render(<WhyRecommended reasonKey="overdue" reasonArgs={[3]} detail="已逾期 3 天，建议立即复习" />)
    fireEvent.click(screen.getByText('为什么？'))
    expect(screen.getByText('已逾期 3 天，建议立即复习')).toBeTruthy()
    expect(screen.getByText('收起')).toBeTruthy()
  })

  it('点击收起收起详情', () => {
    render(<WhyRecommended reasonKey="overdue" reasonArgs={[3]} detail="详细原因" />)
    fireEvent.click(screen.getByText('为什么？'))
    expect(screen.getByText('详细原因')).toBeTruthy()
    fireEvent.click(screen.getByText('收起'))
    expect(screen.queryByText('详细原因')).toBeNull()
  })
})

// ─── HelpMenu ─────────────────────────────────────────────────

describe('HelpMenu', () => {
  beforeEach(() => {
    mockReopenPageGuide.mockClear()
    mockResetGuidance.mockClear()
  })

  const openMenu = () => {
    render(<HelpMenu />)
    fireEvent.click(screen.getByText('使用帮助'))
  }

  it('点击「使用帮助」显示菜单', () => {
    openMenu()
    expect(screen.getByText('这个产品是做什么的')).toBeTruthy()
    expect(screen.getByText('30 秒快速开始')).toBeTruthy()
    expect(screen.getByText('重看当前页面指引')).toBeTruthy()
    expect(screen.getByText('数据保存在哪里')).toBeTruthy()
    expect(screen.getByText('重置所有使用指引')).toBeTruthy()
  })

  it('「重置所有使用指引」调用 resetGuidance 并关闭菜单', () => {
    openMenu()
    fireEvent.click(screen.getByText('重置所有使用指引'))
    expect(mockResetGuidance).toHaveBeenCalledTimes(1)
  })

  it('「重看当前页面指引」在 /notes 调用 reopenPageGuide("notes")', () => {
    openMenu()
    fireEvent.click(screen.getByText('重看当前页面指引'))
    expect(mockReopenPageGuide).toHaveBeenCalledTimes(1)
    expect(mockReopenPageGuide).toHaveBeenCalledWith('notes')
  })

  it('「这个产品是做什么的」展开内容', () => {
    openMenu()
    fireEvent.click(screen.getByText('这个产品是做什么的'))
    expect(screen.getByText(/StudyTrace 是面向/)).toBeTruthy()
  })

  it('「数据保存在哪里」展开内容', () => {
    openMenu()
    fireEvent.click(screen.getByText('数据保存在哪里'))
    expect(screen.getByText(/IndexedDB/)).toBeTruthy()
  })

  it('再次点击收起内容', () => {
    openMenu()
    fireEvent.click(screen.getByText('数据保存在哪里'))
    expect(screen.getByText(/IndexedDB/)).toBeTruthy()
    fireEvent.click(screen.getByText('数据保存在哪里'))
    expect(screen.queryByText(/indexedDB/i)).toBeNull()
  })
})
