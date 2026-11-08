/**
 * isolationGuard.test.js — 测试隔离守卫自身的测试（ST-P1-07 验收收尾）
 *
 * 目的不是「让测试变绿」，而是让「一条用例失败后残留污染下一条」这件事被显式发现：
 *   - 残留 DOM（忘了卸载的渲染结果）
 *   - 残留定时器（跨用例串行触发，制造随机失败）
 *   - 残留的 localStorage / sessionStorage（下一条用例读到上一条的状态）
 *
 * 本文件先证明**检测机制本身有效**：故意制造残留时，它必须报出来。
 * 同时验证 setup.js 的全局 afterEach 确实做了 cleanup（渲染后可回归到零节点）。
 */
import React from 'react'
import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { isolationSnapshot, clearPendingTimers } from '../setup.js'

function Probe() {
  return <div data-testid="probe">残留探针</div>
}

describe('隔离守卫：检测机制本身有效', () => {
  it('检测器不是恒为 0：渲染进 DOM 后能被看见，卸载后消失', () => {
    // RTL 会复用挂载容器，所以这里断言「探针节点」而不是 body 子节点个数
    expect(document.querySelector('[data-testid="probe"]')).toBeNull()
    const { unmount } = render(<Probe />)
    expect(document.querySelector('[data-testid="probe"]')).not.toBeNull()
    expect(isolationSnapshot().bodyChildren).toBeGreaterThan(0)
    unmount()
    expect(document.querySelector('[data-testid="probe"]')).toBeNull()
  })

  it('故意留下定时器时，快照能看见待清理数量', () => {
    const before = isolationSnapshot().pendingTimers
    // 故意挂一个不清理的长定时器（unref 语义：测试结束时只统计，不等待）
    window.setTimeout(() => {}, 60_000)
    expect(isolationSnapshot().pendingTimers).toBe(before + 1)
    // 守卫的清理器必须能收回它（证明清理逻辑真的生效，而不是只计数）
    const cleared = clearPendingTimers()
    expect(cleared).toBeGreaterThanOrEqual(1)
    expect(isolationSnapshot().pendingTimers).toBe(0)
  })

  it('故意写入 storage 时，快照能看见键（避免跨用例串状态）', () => {
    window.localStorage.setItem('isolation-probe', '1')
    expect(isolationSnapshot().localStorageKeys).toContain('isolation-probe')
    window.localStorage.removeItem('isolation-probe')
    expect(isolationSnapshot().localStorageKeys).not.toContain('isolation-probe')
  })
})

describe('隔离守卫：全局 afterEach 真的做了 cleanup', () => {
  it('第一条用例渲染后不手动卸载', () => {
    render(<Probe />)
    expect(screen.getByTestId('probe')).toBeTruthy()
  })

  it('第二条用例开始时，上一条的 DOM 已被 setup.js 的 afterEach 清掉', () => {
    // 若 setup.js 的全局 cleanup 失效，这里会看到上一条残留的 probe
    // （screen.getByTestId 会抛出「found multiple elements」或直接命中残留）
    expect(screen.queryByTestId('probe')).toBeNull()
  })
})
