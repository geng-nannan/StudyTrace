/**
 * useGuidance — 引导状态 hook 单元测试
 *
 * 覆盖场景：默认状态、里程碑完成/检查、欢迎引导关闭、
 * 页面引导关闭/显示、重置、localStorage 持久化、版本不匹配合并
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import useGuidance from '../../hooks/useGuidance.js'
import { GUIDANCE_VERSION } from '../../config/guidance.js'

const STORAGE_KEY = 'studytrace-guidance-v1'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  localStorage.clear()
})

// ─── Helpers ──────────────────────────────────────────────────

function readStorage() {
  const raw = localStorage.getItem(STORAGE_KEY)
  return raw ? JSON.parse(raw) : null
}

// ─── Tests ────────────────────────────────────────────────────

describe('useGuidance', () => {
  it('默认状态：欢迎未关闭，无里程碑，无页面引导', () => {
    const { result } = renderHook(() => useGuidance())
    expect(result.current.welcomeDismissed).toBe(false)
    expect(result.current.completedMilestones).toEqual([])
    expect(result.current.dismissedPageGuides).toEqual([])
    expect(result.current.lastPrimaryAction).toBeNull()
  })

  it('dismissWelcome() 关闭欢迎引导', () => {
    const { result } = renderHook(() => useGuidance())
    expect(result.current.welcomeDismissed).toBe(false)

    act(() => {
      result.current.dismissWelcome()
    })

    expect(result.current.welcomeDismissed).toBe(true)
  })

  it('completeMilestone() 标记并记录 lastPrimaryAction', () => {
    const { result } = renderHook(() => useGuidance())

    act(() => {
      result.current.completeMilestone('first_note')
    })

    expect(result.current.completedMilestones).toContain('first_note')
    expect(result.current.lastPrimaryAction).toBe('first_note')
  })

  it('isMilestoneComplete() 正确反映完成状态', () => {
    const { result } = renderHook(() => useGuidance())

    expect(result.current.isMilestoneComplete('first_capture')).toBe(false)

    act(() => {
      result.current.completeMilestone('first_capture')
    })

    expect(result.current.isMilestoneComplete('first_capture')).toBe(true)
    expect(result.current.isMilestoneComplete('first_note')).toBe(false)
  })

  it('重复完成同一里程碑幂等', () => {
    const { result } = renderHook(() => useGuidance())

    act(() => {
      result.current.completeMilestone('first_review')
    })
    act(() => {
      result.current.completeMilestone('first_review')
    })

    expect(result.current.completedMilestones).toHaveLength(1)
    expect(result.current.completedMilestones).toEqual(['first_review'])
  })

  it('dismissPageGuide() 关闭指定页面引导', () => {
    const { result } = renderHook(() => useGuidance())

    act(() => {
      result.current.dismissPageGuide('dashboard')
    })

    expect(result.current.dismissedPageGuides).toContain('dashboard')
  })

  it('shouldShowPageGuide() 正确判断', () => {
    const { result } = renderHook(() => useGuidance())

    expect(result.current.shouldShowPageGuide('notes')).toBe(true)

    act(() => {
      result.current.dismissPageGuide('notes')
    })

    expect(result.current.shouldShowPageGuide('notes')).toBe(false)
    expect(result.current.shouldShowPageGuide('review')).toBe(true)
  })

  it('重复关闭同一页面引导幂等', () => {
    const { result } = renderHook(() => useGuidance())

    act(() => {
      result.current.dismissPageGuide('dashboard')
    })
    act(() => {
      result.current.dismissPageGuide('dashboard')
    })

    expect(result.current.dismissedPageGuides).toHaveLength(1)
  })

  it('resetGuidance() 重置所有状态', () => {
    const { result } = renderHook(() => useGuidance())

    act(() => {
      result.current.completeMilestone('first_capture')
      result.current.dismissWelcome()
      result.current.dismissPageGuide('dashboard')
    })

    expect(result.current.welcomeDismissed).toBe(true)
    expect(result.current.completedMilestones).toHaveLength(1)

    act(() => {
      result.current.resetGuidance()
    })

    expect(result.current.welcomeDismissed).toBe(false)
    expect(result.current.completedMilestones).toEqual([])
    expect(result.current.dismissedPageGuides).toEqual([])
    expect(result.current.lastPrimaryAction).toBeNull()
  })

  it('状态变化自动持久化到 localStorage', () => {
    const { result } = renderHook(() => useGuidance())

    act(() => {
      result.current.completeMilestone('first_review')
      result.current.dismissPageGuide('wrong_answers')
    })

    const stored = readStorage()
    expect(stored).not.toBeNull()
    expect(stored.version).toBe(GUIDANCE_VERSION)
    expect(stored.completedMilestones).toContain('first_review')
    expect(stored.dismissedPageGuides).toContain('wrong_answers')
  })

  it('从 localStorage 恢复状态', () => {
    // Pre-seed localStorage
    const seedState = {
      version: GUIDANCE_VERSION,
      welcomeDismissed: true,
      completedMilestones: ['first_capture', 'first_note'],
      dismissedPageGuides: ['dashboard'],
      lastPrimaryAction: 'first_note',
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seedState))

    const { result } = renderHook(() => useGuidance())
    expect(result.current.welcomeDismissed).toBe(true)
    expect(result.current.completedMilestones).toEqual(['first_capture', 'first_note'])
    expect(result.current.dismissedPageGuides).toEqual(['dashboard'])
    expect(result.current.lastPrimaryAction).toBe('first_note')
  })

  it('版本不匹配时保留里程碑，重置页面引导', () => {
    const oldState = {
      version: 0, // ancient version
      welcomeDismissed: true,
      completedMilestones: ['first_note', 'first_review'],
      dismissedPageGuides: ['notes', 'review'],
      lastPrimaryAction: 'first_review',
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(oldState))

    const { result } = renderHook(() => useGuidance())

    // Milestones preserved
    expect(result.current.completedMilestones).toEqual(['first_note', 'first_review'])
    // Welcome state preserved
    expect(result.current.welcomeDismissed).toBe(true)
    // Page guides reset (new version = fresh guides)
    expect(result.current.dismissedPageGuides).toEqual([])
    // lastPrimaryAction also reset
    expect(result.current.lastPrimaryAction).toBeNull()
  })

  it('localStorage 损坏时回退到默认值', () => {
    localStorage.setItem(STORAGE_KEY, '{invalid-json')

    const { result } = renderHook(() => useGuidance())
    expect(result.current.welcomeDismissed).toBe(false)
    expect(result.current.completedMilestones).toEqual([])
  })
})
