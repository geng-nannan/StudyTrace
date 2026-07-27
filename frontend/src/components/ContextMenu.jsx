import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'

// 右键菜单组件
export default function ContextMenu({ x, y, items, onClose }) {
  const [position, setPosition] = useState({ x, y })

  useEffect(() => {
    // 调整位置，确保菜单不超出视口
    const menuWidth = 200
    const menuHeight = items.length * 36 + 16
    const newX = x + menuWidth > window.innerWidth ? x - menuWidth : x
    const newY = y + menuHeight > window.innerHeight ? y - menuHeight : y
    setPosition({ x: newX, y: newY })
  }, [x, y, items.length])

  useEffect(() => {
    const handleClick = () => onClose()
    const handleEsc = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('click', handleClick)
    document.addEventListener('keydown', handleEsc)
    return () => {
      document.removeEventListener('click', handleClick)
      document.removeEventListener('keydown', handleEsc)
    }
  }, [onClose])

  return createPortal(
    <div
      className="fixed z-50 bg-white rounded-lg shadow-xl border border-gray-200 py-2 min-w-[200px] animate-fade-in"
      style={{ left: position.x, top: position.y }}
      onClick={(e) => e.stopPropagation()}
    >
      {items.map((item, index) => (
        <button
          key={index}
          onClick={() => { item.onClick(); onClose() }}
          className="w-full text-left px-4 py-2 text-sm text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors flex items-center gap-2"
          disabled={item.disabled}
        >
          {item.icon && <span className="text-base">{item.icon}</span>}
          <span>{item.label}</span>
          {item.shortcut && (
            <span className="ml-auto text-xs text-gray-400">{item.shortcut}</span>
          )}
        </button>
      ))}
    </div>,
    document.body
  )
}

// 使用 Hook：管理右键菜单状态
export function useContextMenu() {
  const [contextMenu, setContextMenu] = useState(null)

  const showContextMenu = useCallback((e, items) => {
    e.preventDefault()
    e.stopPropagation()
    setContextMenu({ x: e.clientX, y: e.clientY, items })
  }, [])

  const hideContextMenu = useCallback(() => {
    setContextMenu(null)
  }, [])

  return { contextMenu, showContextMenu, hideContextMenu }
}
