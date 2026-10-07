/**
 * ClickEffects 最小单元测试
 * 覆盖：Provider 契约、触发与节流、undo/redo、启用开关、自动清理（CLEANUP）
 * 说明：使用真实 timers（fake timers 会劫持 React act 的调度），
 *       通过 updateConfig 将 duration/autoCleanup 调小以保持测试速度。
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import { ClickEffectsProvider, ClickEffectsOverlay, useClickEffects } from '../../components/ClickEffects.jsx'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function Probe({ onReady }) {
  const fx = useClickEffects()
  onReady(fx)
  return null
}

function setup() {
  const ref = { current: null }
  const view = render(
    <ClickEffectsProvider>
      <Probe onReady={(f) => { ref.current = f }} />
      <ClickEffectsOverlay />
    </ClickEffectsProvider>
  )
  // getter 保证测试始终读取最新一次渲染的 hook 值
  return { get fx() { return ref.current }, view }
}

describe('ClickEffects', () => {
  afterEach(() => {
    cleanup()
  })

  it('Provider 外使用 Overlay 时仅警告且不渲染', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { container } = render(<ClickEffectsOverlay />)
    expect(container).toBeEmptyDOMElement()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ClickEffectsProvider'))
    warn.mockRestore()
  })

  it('Provider 外使用 useClickEffects 抛出明确错误', () => {
    function Bad() {
      useClickEffects()
      return null
    }
    expect(() => render(<Bad />)).toThrow('useClickEffects 必须在 ClickEffectsProvider 内使用')
  })

  it('triggerClick 记录效果并渲染动画节点，节流窗口内连点只记一次', () => {
    const s = setup()
    // 窗口须显著大于调用间隔：并行跑全量用例时线程被抢占，两次 triggerClick 的真实
    // 间隔可能超过默认 50ms，会让"第二次被忽略"的断言随机失败（故不用真实等待）
    act(() => { s.fx.updateConfig({ throttle: 10000 }) })
    act(() => { s.fx.triggerClick(10, 20, s.fx.ANIMATION_TYPES.PARTICLE) })
    expect(s.fx.effects).toHaveLength(1)
    expect(s.fx.effects[0].animationType).toBe('particle')
    expect(s.fx.activeCount).toBe(1)
    expect(s.fx.stats.total).toBe(1)

    // 节流窗口内的第二次触发应被忽略
    act(() => { s.fx.triggerClick(30, 40, s.fx.ANIMATION_TYPES.RIPPLE) })
    expect(s.fx.effects).toHaveLength(1)

    // 越过节流窗口后可再次触发：把窗口调为 0 表达"已越过"，不依赖真实等待
    act(() => { s.fx.updateConfig({ throttle: 0 }) })
    act(() => { s.fx.triggerClick(30, 40, s.fx.ANIMATION_TYPES.RIPPLE) })
    expect(s.fx.effects).toHaveLength(2)
  })

  it('undo/redo 正确切换效果状态与栈', async () => {
    const s = setup()
    // 关闭节流、缩短反转时长，便于测试
    act(() => { s.fx.updateConfig({ duration: 10, throttle: 0 }) })
    act(() => { s.fx.triggerClick(1, 2) })
    act(() => { s.fx.triggerClick(3, 4) })

    expect(s.fx.canUndo).toBe(true)
    expect(s.fx.canRedo).toBe(false)
    expect(s.fx.undoStack).toHaveLength(2)

    act(() => { s.fx.undo() })
    expect(s.fx.undoStack).toHaveLength(1)
    expect(s.fx.redoStack).toHaveLength(1)
    expect(s.fx.stats.undo).toBe(1)
    // 反转动画期间 isReversing=true，canRedo 暂为 false
    expect(s.fx.isReversing).toBe(true)

    // 等 STOP_REVERSING 生效后再 redo
    await act(async () => { await sleep(20) })
    expect(s.fx.canRedo).toBe(true)
    act(() => { s.fx.redo() })
    expect(s.fx.undoStack).toHaveLength(2)
    expect(s.fx.redoStack).toHaveLength(0)
    expect(s.fx.stats.redo).toBe(1)
  })

  it('toggleEnabled 禁用后 Overlay 不渲染任何节点', () => {
    const s = setup()
    act(() => { s.fx.triggerClick(5, 5) })
    expect(s.view.container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0)

    act(() => { s.fx.toggleEnabled() })
    expect(s.fx.isEnabled).toBe(false)
    expect(s.view.container.querySelector('[aria-hidden="true"]')).toBeNull()
  })

  it('CLEANUP 自动移除已完成效果，避免 DOM 与内存堆积', async () => {
    const s = setup()
    act(() => { s.fx.updateConfig({ autoCleanup: 60 }) })
    act(() => { s.fx.triggerClick(1, 1) })
    // 越过 autoCleanup 后第一个效果被清理
    await act(async () => { await sleep(80) })
    expect(s.fx.effects).toHaveLength(0)

    // 新效果正常记录；再越过 autoCleanup 后同样被清理，统计保留
    act(() => { s.fx.triggerClick(2, 2) })
    expect(s.fx.effects).toHaveLength(1)
    await act(async () => { await sleep(120) })
    expect(s.fx.effects).toHaveLength(0)
    expect(s.fx.activeCount).toBe(0)
    expect(s.fx.stats.total).toBe(2)
  })

  it('undoStack 遵循 maxHistory 上限', () => {
    const s = setup()
    act(() => { s.fx.updateConfig({ maxHistory: 3, throttle: 0 }) })
    for (let i = 0; i < 6; i++) {
      act(() => { s.fx.triggerClick(i, i) })
    }
    expect(s.fx.undoStack).toHaveLength(3)
    expect(s.fx.effects).toHaveLength(6)
  })
})
