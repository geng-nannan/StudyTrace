/**
 * CuteIcon 组件测试
 *
 * 覆盖：
 * - 已知图标名正确渲染
 * - 未知图标名安全回退到帮助图标（不抛错）
 * - 默认装饰性（aria-hidden），避免污染无障碍名称
 * - 非装饰场景（decorative=false）时不设置 aria-hidden，可配合 aria-label
 */
import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import CuteIcon from '../../components/CuteIcon.jsx'

describe('CuteIcon', () => {
  it('未知名称安全回退到帮助图标', () => {
    const { container } = render(<CuteIcon name="not-a-real-icon" />)
    // 不抛错，且渲染出 svg 图标
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
  })

  it('默认是装饰性图标：带 aria-hidden，不污染可访问名称', () => {
    render(<button><CuteIcon name="book" />学习</button>)
    const svg = screen.getByRole('button').querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(screen.getByRole('button')).toHaveAccessibleName('学习')
  })

  it('decorative=false 时不设置 aria-hidden，可配合 aria-label 表达含义', () => {
    render(
      <button aria-label="删除">
        <CuteIcon name="trash" decorative={false} />
      </button>
    )
    const svg = screen.getByRole('button').querySelector('svg')
    expect(svg.getAttribute('aria-hidden')).toBeNull()
    expect(screen.getByRole('button')).toHaveAccessibleName('删除')
  })

  it('学科与题型图标名全部可用（2026-12-05 补，替换 emoji 时依赖）', () => {
    const names = [
      'subjectChinese', 'subjectMath', 'subjectEnglish', 'subjectPhysics',
      'subjectChemistry', 'subjectBiology', 'subjectHistory', 'subjectGeography',
      'subjectPolitics', 'subjectOther',
      'typeChoice', 'typeFill', 'typeEssay',
      'sliders',
    ]
    names.forEach((name) => {
      const { container } = render(<CuteIcon name={name} />)
      const svg = container.querySelector('svg')
      expect({ name, rendered: svg !== null }).toEqual({ name, rendered: true })
      // 未知名称会回退到 HelpCircle。lucide 1.21 给它的 class 是
      // `lucide-circle-question-mark`（不是旧版的 lucide-help-circle / lucide-circle-help），
      // 实测踩过：写成旧名会让这条断言永远通过，变成假测试。
      const cls = svg?.getAttribute('class') || ''
      expect({ name, isFallback: cls.includes('lucide-circle-question-mark') })
        .toEqual({ name, isFallback: false })
    })
  })
})
