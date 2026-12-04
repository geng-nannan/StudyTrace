/**
 * CompatibilityCheck — Browser compatibility detection banner
 * Displays warnings for Safari-specific issues
 */
import { memo, useState, useEffect } from 'react'
import CuteIcon from '../CuteIcon.jsx'

function CompatibilityCheck() {
  const [warnings, setWarnings] = useState([])
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    const issues = []

    // Safari detection
    const isSafari = /^((?!chrome|android).)*safari/i.test(navigator.userAgent)
    if (isSafari) {
      issues.push({
        type: 'info',
        message: '您正在使用 Safari 浏览器。知识结构功能已为 Safari 优化（纯 SVG 节点）。',
      })
    }

    // Web Worker support check
    if (typeof Worker === 'undefined') {
      issues.push({
        type: 'warning',
        message: '您的浏览器不支持 Web Worker，知识追踪将使用同步模式运行。',
      })
    }

    // IndexedDB check
    if (!window.indexedDB) {
      issues.push({
        type: 'error',
        message: '您的浏览器不支持 IndexedDB，数据将仅保存在内存中，刷新后可能丢失。',
      })
    }

    setWarnings(issues)
  }, [])

  if (warnings.length === 0 || dismissed) return null

  return (
    <div className="bg-amber-50 border-b border-amber-200 px-4 py-3">
      <div className="max-w-7xl mx-auto flex items-start justify-between">
        <div className="space-y-1">
          {warnings.map((w, i) => (
            <div key={i} className="flex items-center gap-2 text-sm">
              <span className={
                w.type === 'error' ? 'text-red-500' :
                w.type === 'warning' ? 'text-amber-500' : 'text-blue-500'
              }>
                <CuteIcon name={w.type === 'info' ? 'insight' : 'warning'} size={16} />
              </span>
              <span className="text-gray-700">{w.message}</span>
            </div>
          ))}
        </div>
        <button
          onClick={() => setDismissed(true)}
          aria-label="关闭兼容性提示"
          className="text-gray-400 hover:text-gray-600 text-sm ml-4 flex-shrink-0"
        >
          ✕
        </button>
      </div>
    </div>
  )
}

export default memo(CompatibilityCheck)
