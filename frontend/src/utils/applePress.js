import { useState, useCallback, useMemo } from 'react'

/**
 * Apple-style press feedback hook — 优化版
 *
 * 手感优化要点：
 * - 弹簧弹性：0.2s spring → 快回弹不拖沓
 * - 普通按下：0.1s ease-out → 瞬时反馈
 * - scale 0.90（比之前 0.92 更明显）
 * - GPU 加速：will-change + translateZ(0) 防止重绘
 * - opacity 微降：按下时 opacity:0.85 增加按压感
 * - 使用 onPointerDown 统一触摸和鼠标事件
 */

const SPRING_DOWN = 'transform 0.1s ease-out, opacity 0.1s ease-out'
const SPRING_UP   = 'transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.2s ease-out'
const EASE_DOWN   = 'transform 0.08s ease-out, opacity 0.08s ease-out'
const EASE_UP     = 'transform 0.12s cubic-bezier(0.34, 1.2, 0.64, 1), opacity 0.12s ease-out'

export function useApplePress({ scale = 0.90, spring = false, disabled = false } = {}) {
  const [pressed, setPressed] = useState(false)

  const onPointerDown = useCallback(() => {
    if (!disabled) setPressed(true)
  }, [disabled])

  const onPointerUp   = useCallback(() => setPressed(false), [])
  const onPointerLeave = useCallback(() => setPressed(false), [])
  // 防止指针被事件捕获系统吞掉
  const onPointerCancel = useCallback(() => setPressed(false), [])

  const baseStyle = useMemo(() => ({
    WebkitTapHighlightColor: 'transparent',
    userSelect: 'none',
    WebkitUserSelect: 'none',
    willChange: 'transform, opacity',
    transform: 'translateZ(0)',  // GPU 加速
  }), [])

  const style = pressed
    ? {
        ...baseStyle,
        transform: `scale(${scale}) translateZ(0)`,
        opacity: 0.85,
        transition: spring ? SPRING_DOWN : EASE_DOWN,
      }
    : {
        ...baseStyle,
        transform: 'scale(1) translateZ(0)',
        opacity: 1,
        transition: spring ? SPRING_UP : EASE_UP,
      }

  return {
    pressed,
    handlers: { onPointerDown, onPointerUp, onPointerLeave, onPointerCancel },
    style,
  }
}
