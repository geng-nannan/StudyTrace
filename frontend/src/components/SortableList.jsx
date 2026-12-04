import { useState, useRef, useCallback, useEffect } from 'react'
import CuteIcon from './CuteIcon.jsx'

/**
 * SortableList — 拖拽排序 + 键盘导航列表组件
 *
 * 特性：
 * 1. 原生 HTML5 Drag & Drop 拖拽排序（桌面端原生体验，零依赖）
 * 2. 键盘快捷键：↑↓ 移动焦点 | Ctrl+↑↓ 移动位置 | Enter/Space 拖起 | Escape 取消
 * 3. 放置指示线动画 + 拖拽半透明预览
 * 4. 首次使用时显示键盘快捷键提示
 * 5. 基于 item.id 传递给 onReorder，避免过滤后索引错位 Bug
 *
 * @param {Array}    items           — 排序后的数据列表
 * @param {Function} onReorder       — (fromId, toId) => void，触发重排（基于 ID）
 * @param {Function} renderItem      — (item, index, isDragging) => JSX，渲染每一项
 * @param {string}   className       — 外层容器类名（默认 grid 三列）
 * @param {Function} getItemKey      — (item) => string，获取唯一标识（用于 React key）
 * @param {boolean}  disabled        — 禁用拖拽（过滤/搜索状态下使用）
 */

export default function SortableList({
  items = [],
  onReorder,
  renderItem,
  className = '',
  getItemKey = (item, idx) => item?.id || `item-${idx}`,
  disabled = false,
}) {
  const [dragId, setDragId]         = useState(null)    // 正在拖拽的 item.id
  const [dropTargetId, setDropTargetId] = useState(null)  // 放置目标 id
  const [focusedIndex, setFocusedIndex] = useState(-1)
  const [showHint, setShowHint]     = useState(true)
  const dragNodeRef = useRef(null)
  const containerRef = useRef(null)

  // 根据 id 找索引（在 items 中，而非 store 全量）
  const idxById = useCallback((id) => items.findIndex(item => (item?.id ?? item) === id), [items])

  // ==================== 键盘导航 ====================
  const handleKeyDown = useCallback((e) => {
    if (items.length === 0 || disabled) return
    if (showHint) setShowHint(false)

    const cols = getGridCols()

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        if (focusedIndex > 0) {
          const fromItem = items[focusedIndex]
          const toItem   = items[focusedIndex - 1]
          onReorder(fromItem?.id ?? fromItem, toItem?.id ?? toItem)
          setFocusedIndex(focusedIndex - 1)
        }
      } else {
        setFocusedIndex(prev => Math.max(0, prev - cols))
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        if (focusedIndex < items.length - 1) {
          const fromItem = items[focusedIndex]
          const toItem   = items[focusedIndex + 1]
          onReorder(fromItem?.id ?? fromItem, toItem?.id ?? toItem)
          setFocusedIndex(focusedIndex + 1)
        }
      } else {
        setFocusedIndex(prev => Math.min(items.length - 1, prev + cols))
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      setFocusedIndex(prev => Math.max(0, prev - 1))
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      setFocusedIndex(prev => Math.min(items.length - 1, prev + 1))
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      const el = document.querySelector(`[data-sortable-index="${focusedIndex}"]`)
      if (el) {
        el.classList.add('ring-2', 'ring-primary', 'ring-offset-2')
        setTimeout(() => el.classList.remove('ring-2', 'ring-primary', 'ring-offset-2'), 600)
      }
    } else if (e.key === 'Escape') {
      setFocusedIndex(-1)
      containerRef.current?.blur()
    }

    if (focusedIndex >= 0) {
      const el = document.querySelector(`[data-sortable-index="${focusedIndex}"]`)
      el?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
    }
  }, [items, focusedIndex, onReorder, showHint, disabled])

  const getGridCols = useCallback(() => {
    if (!containerRef.current) return 3
    const style = window.getComputedStyle(containerRef.current)
    const cols = style.gridTemplateColumns?.split(' ').length || 3
    return cols
  }, [])

  useEffect(() => {
    const handler = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setFocusedIndex(-1)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])

  // ==================== 拖拽处理（基于 ID） ====================
  const handleDragStart = useCallback((e, item) => {
    if (disabled) return
    const id = item?.id ?? item
    setDragId(id)
    dragNodeRef.current = e.currentTarget
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(id))
    requestAnimationFrame(() => {
      e.currentTarget.classList.add('opacity-40', 'scale-95')
    })
  }, [disabled])

  const handleDragEnd = useCallback(() => {
    setDragId(null)
    setDropTargetId(null)
    if (dragNodeRef.current) {
      dragNodeRef.current.classList.remove('opacity-40', 'scale-95')
      dragNodeRef.current = null
    }
  }, [])

  const handleDragOver = useCallback((e, item) => {
    if (disabled) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const toId = item?.id ?? item
    if (dragId !== toId) {
      setDropTargetId(toId)
    }
  }, [dragId, disabled])

  const handleDragLeave = useCallback((e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) {
      setDropTargetId(null)
    }
  }, [])

  const handleDrop = useCallback((e, item) => {
    if (disabled) return
    e.preventDefault()
    const toId = item?.id ?? item
    if (dragId !== null && dragId !== toId) {
      onReorder(dragId, toId)
      setFocusedIndex(idxById(toId))
    }
    setDragId(null)
    setDropTargetId(null)
    if (dragNodeRef.current) {
      dragNodeRef.current.classList.remove('opacity-40', 'scale-95')
      dragNodeRef.current = null
    }
  }, [dragId, onReorder, idxById, disabled])

  const handleContainerDragOver = useCallback((e) => {
    if (disabled) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
  }, [disabled])

  const handleContainerDrop = useCallback((e) => {
    if (disabled) return
    e.preventDefault()
    if (dragId !== null && dropTargetId === null && items.length > 0) {
      const lastItem = items[items.length - 1]
      const lastId = lastItem?.id ?? lastItem
      if (dragId !== lastId) onReorder(dragId, lastId)
    }
    setDragId(null)
    setDropTargetId(null)
    if (dragNodeRef.current) {
      dragNodeRef.current.classList.remove('opacity-40', 'scale-95')
      dragNodeRef.current = null
    }
  }, [dragId, dropTargetId, items, onReorder, disabled])

  if (items.length === 0) return null

  return (
    <div
      ref={containerRef}
      className={`${className}`}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={handleKeyDown}
      onDragOver={handleContainerDragOver}
      onDrop={handleContainerDrop}
      role="list"
      aria-label={disabled ? '列表（搜索/过滤中，排序已暂停）' : '可排序列表（拖拽或使用方向键导航，Ctrl+↑↓ 移动位置）'}
    >
      {/* 过滤中提示 */}
      {disabled && (
        <div className="col-span-full mb-2 p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-700 flex items-center gap-2">
          <CuteIcon name="search" size={15} />
          <span>搜索/过滤中，拖拽排序已暂停。清除过滤条件后可重新排序。</span>
        </div>
      )}

      {/* 正常首次提示 */}
      {!disabled && showHint && items.length >= 2 && (
        <div className="col-span-full mb-2 p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-700 flex items-center gap-2">
          <CuteIcon name="insight" size={15} />
          <span>拖拽卡片可自由排序 · 键盘 <kbd className="px-1.5 py-0.5 bg-blue-100 rounded text-[10px] font-mono">↑↓</kbd> 导航 <kbd className="px-1.5 py-0.5 bg-blue-100 rounded text-[10px] font-mono">Ctrl+↑↓</kbd> 移动位置</span>
          <button onClick={() => setShowHint(false)} aria-label="关闭排序提示" className="ml-auto text-blue-400 hover:text-blue-600">✕</button>
        </div>
      )}

      {items.map((item, index) => {
        const itemId = item?.id ?? item
        const isDragging = dragId === itemId
        const isDropTarget = dropTargetId === itemId
        const dragIdx = idxById(dragId)
        const showDropBefore = isDropTarget && dragIdx > index
        const showDropAfter  = isDropTarget && dragIdx < index

        return (
          <div
            key={getItemKey(item, index)}
            data-sortable-index={index}
            className={`
              relative transition-all duration-200
              ${focusedIndex === index ? 'ring-2 ring-primary/40 ring-offset-2 rounded-xl' : ''}
              ${isDragging ? 'opacity-40 scale-95' : ''}
            `}
            draggable={!disabled}
            onDragStart={(e) => handleDragStart(e, item)}
            onDragEnd={handleDragEnd}
            onDragOver={(e) => handleDragOver(e, item)}
            onDragLeave={handleDragLeave}
            onDrop={(e) => handleDrop(e, item)}
            onClick={() => setFocusedIndex(index)}
            role="listitem"
            aria-label={`第 ${index + 1} 项${disabled ? '' : '，可拖拽排序'}`}
            aria-grabbed={isDragging}
          >
            {/* 拖拽手柄指示器（仅非禁用时显示） */}
            {!disabled && (
              <div
                className="absolute top-2 right-2 z-10 opacity-0 hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500"
                title="拖拽排序"
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                  <circle cx="5" cy="3" r="1.5" /><circle cx="11" cy="3" r="1.5" />
                  <circle cx="5" cy="8" r="1.5" /><circle cx="11" cy="8" r="1.5" />
                  <circle cx="5" cy="13" r="1.5" /><circle cx="11" cy="13" r="1.5" />
                </svg>
              </div>
            )}

            {/* 放置指示线（上方） */}
            {showDropBefore && (
              <div className="absolute -top-1 left-2 right-2 h-0.5 bg-primary rounded-full z-20 animate-pulse" />
            )}

            {renderItem(item, index, isDragging)}

            {/* 放置指示线（下方） */}
            {showDropAfter && (
              <div className="absolute -bottom-1 left-2 right-2 h-0.5 bg-primary rounded-full z-20 animate-pulse" />
            )}
          </div>
        )
      })}
    </div>
  )
}
