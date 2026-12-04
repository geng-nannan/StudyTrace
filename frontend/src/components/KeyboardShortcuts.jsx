import { useEffect, useRef } from 'react'
import { useModalA11y } from '../hooks/useModalA11y.js'
import { useApplePress } from '../utils/applePress.js'
import CuteIcon from './CuteIcon.jsx'

/**
 * 键盘快捷键帮助模态框
 * 触发方式：Ctrl+/ 或 Cmd+/
 */
export default function KeyboardShortcuts({ isOpen, onClose }) {
  const closeBtn = useApplePress({ spring: true })
  // ST-P1-05：焦点圈定 / Esc / 关闭后焦点归还
  const { containerRef, onOverlayKeyDown } = useModalA11y({ open: isOpen, onClose })

  // ESC 关闭
  useEffect(() => {
    if (!isOpen) return
    const handler = (e) => { if (e.key === 'Escape' || e.key === '/') onClose() }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [isOpen, onClose])

  // Ctrl+/ 全局监听
  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault()
        onClose() // 切换显示
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose])

  if (!isOpen) return null

  const shortcuts = [
    { category: '全局', items: [
      { keys: ['Ctrl', 'K'], description: '打开全局搜索' },
      { keys: ['Ctrl', '/'], description: '显示/隐藏快捷键帮助' },
      { keys: ['Esc'], description: '关闭弹窗/取消操作' },
    ]},
    { category: '笔记', items: [
      { keys: ['Ctrl', 'S'], description: '保存当前笔记' },
      { keys: ['Ctrl', 'N'], description: '新建笔记' },
      { keys: ['Ctrl', 'E'], description: '导出为 Markdown' },
      { keys: ['Ctrl', 'F'], description: '聚焦搜索框' },
    ]},
    { category: '闪卡', items: [
      { keys: ['Ctrl', 'N'], description: '新建闪卡' },
      { keys: ['Ctrl', 'F'], description: '聚焦搜索框' },
      { keys: ['Delete'], description: '删除选中闪卡' },
      { keys: ['Esc'], description: '关闭表单' },
    ]},
    { category: '复习', items: [
      { keys: ['Space'], description: '翻转卡片' },
      { keys: ['1'], description: '评分：再次' },
      { keys: ['2'], description: '评分：困难' },
      { keys: ['3'], description: '评分：良好' },
      { keys: ['4'], description: '评分：简单' },
      { keys: ['Enter'], description: '开始新一轮复习' },
    ]},
    { category: '知识图谱', items: [
      { keys: ['Ctrl', 'Z'], description: '撤销' },
      { keys: ['Ctrl', 'Y'], description: '重做' },
      { keys: ['Ctrl', 'F'], description: '聚焦搜索框' },
      { keys: ['Ctrl', 'S'], description: '保存快照' },
      { keys: ['F11'], description: '切换全屏' },
      { keys: ['Delete'], description: '删除选中节点' },
    ]},
  ]

  const renderKeys = (keys) => (
    <span className="flex items-center gap-1">
      {keys.map((k, i) => (
        <span key={k}>
          <kbd className="px-2 py-0.5 bg-gray-200 text-gray-700 rounded text-xs font-mono">{k}</kbd>
          {i < keys.length - 1 && <span className="text-gray-400">+</span>}
        </span>
      ))}
    </span>
  )

  return (
    <div
      className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
      onClick={onClose}
      onKeyDown={onOverlayKeyDown}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="keyboard-shortcuts-title"
        tabIndex={-1}
        className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[80vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-6 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white z-10">
          <h3 id="keyboard-shortcuts-title" className="text-xl font-semibold text-gray-800 inline-flex items-center gap-1.5"><CuteIcon name="keyboard" size={20} />键盘快捷键</h3>
          <button
            onClick={onClose}
            aria-label="关闭键盘快捷键说明"
            {...closeBtn.handlers}
            style={closeBtn.style}
            className="text-gray-400 hover:text-gray-600 text-2xl leading-none"
          >
            &times;
          </button>
        </div>
        <div className="p-6 space-y-6">
          {shortcuts.map(section => (
            <div key={section.category}>
              <h4 className="text-sm font-semibold text-gray-500 uppercase tracking-wider mb-3">{section.category}</h4>
              <div className="space-y-2">
                {section.items.map((item, i) => (
                  <div key={i} className="flex items-center justify-between py-2 px-3 rounded-lg hover:bg-gray-50 transition-colors">
                    <span className="text-sm text-gray-600">{item.description}</span>
                    {renderKeys(item.keys)}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="p-4 border-t border-gray-100 text-center text-xs text-gray-400">
          按 <kbd className="px-1.5 py-0.5 bg-gray-200 rounded">Esc</kbd> 或 <kbd className="px-1.5 py-0.5 bg-gray-200 rounded">Ctrl+/</kbd> 关闭
        </div>
      </div>
    </div>
  )
}
