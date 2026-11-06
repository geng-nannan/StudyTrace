import { useState, useRef, useEffect, useCallback } from 'react'
/**
 * SplitPane — 通用可拖拽分栏组件
 *
 * 用法（水平分栏）：
 * <SplitPane
 *   left={<div>左侧</div>}
 *   right={<div>右侧</div>}
 *   minLeft={200}
 *   minRight={300}
 * />
 *
 * 用法（垂直分栏）：
 * <SplitPane direction="vertical" top={...} bottom={...} />
 */

export default function SplitPane({
  // 水平模式
  left, right,
  minLeft = 150, minRight = 150,
  defaultLeftRatio = 0.3,
  storageKey,
  // 垂直模式
  direction = 'horizontal',
  top, bottom,
  minTop = 100, minBottom = 100,
  defaultTopRatio = 0.5,
}) {
  const isHorizontal = direction === 'horizontal'
  const [ratio, setRatio] = useState(() => {
    if (storageKey) {
      try {
        const saved = localStorage.getItem(storageKey)
        if (saved) {
          const r = parseFloat(saved)
          if (r > 0.05 && r < 0.95) return r
        }
      } catch { /* 隐私模式禁用 localStorage：用默认分隔比例 */ }
    }
    return isHorizontal ? defaultLeftRatio : defaultTopRatio
  })

  const containerRef = useRef(null)
  const isDragging = useRef(false)
  const startPos = useRef(0)
  const startRatio = useRef(0)

  const handleDragStart = useCallback((e) => {
    e.preventDefault()
    isDragging.current = true
    startPos.current = isHorizontal ? e.clientX : e.clientY
    startRatio.current = ratio
    document.body.style.cursor = isHorizontal ? 'col-resize' : 'row-resize'
    document.body.style.userSelect = 'none'
  }, [ratio, isHorizontal])

  const handleDragMove = useCallback((e) => {
    if (!isDragging.current || !containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const currentPos = isHorizontal ? e.clientX : e.clientY
    const size = isHorizontal ? rect.width : rect.height

    let minR, maxR
    if (isHorizontal) {
      minR = minLeft / size
      maxR = 1 - minRight / size
    } else {
      minR = minTop / size
      maxR = 1 - minBottom / size
    }

    const delta = currentPos - startPos.current
    const deltaRatio = delta / size
    const newRatio = Math.max(minR, Math.min(maxR, startRatio.current + deltaRatio))
    setRatio(newRatio)
  }, [isHorizontal, minLeft, minRight, minTop, minBottom])

  const handleDragEnd = useCallback(() => {
    if (!isDragging.current) return
    isDragging.current = false
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    if (storageKey) {
      try { localStorage.setItem(storageKey, String(ratio)) } catch { /* 写不进去只丢记忆值，不影响拖拽 */ }
    }
  }, [ratio, storageKey])

  useEffect(() => {
    window.addEventListener('mousemove', handleDragMove)
    window.addEventListener('mouseup', handleDragEnd)
    return () => {
      window.removeEventListener('mousemove', handleDragMove)
      window.removeEventListener('mouseup', handleDragEnd)
    }
  }, [handleDragMove, handleDragEnd])

  // 拖拽手柄样式
  const handleBar = (
    <div
      onMouseDown={handleDragStart}
      className={`
        ${isHorizontal ? 'w-[3px] cursor-col-resize' : 'h-[3px] cursor-row-resize'}
        flex-shrink-0
        hover:bg-blue-400 hover:w-[4px] active:bg-blue-500
        transition-all
        z-10
        group
      `}
      title="拖拽调整大小"
    >
      {/* 拖拽时的蓝色指示条 */}
      <div className={`
        ${isHorizontal ? 'w-full h-full' : 'h-full w-full'}
        group-hover:bg-blue-400
      `} />
    </div>
  )

  if (isHorizontal) {
    return (
      <div ref={containerRef} className="flex h-full w-full overflow-hidden">
        <div style={{ width: `${ratio * 100}%` }} className="h-full overflow-auto">
          {left}
        </div>
        {handleBar}
        <div style={{ width: `${(1 - ratio) * 100}%` }} className="h-full overflow-auto">
          {right}
        </div>
      </div>
    )
  }

  return (
    <div ref={containerRef} className="flex flex-col h-full w-full overflow-hidden">
      <div style={{ height: `${ratio * 100}%` }} className="w-full overflow-auto">
        {top}
      </div>
      {handleBar}
      <div style={{ height: `${(1 - ratio) * 100}%` }} className="w-full overflow-auto">
        {bottom}
      </div>
    </div>
  )
}
