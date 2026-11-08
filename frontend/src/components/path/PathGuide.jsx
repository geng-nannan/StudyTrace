/**
 * PathGuide — 知识图谱新手使用指引
 * 首次进入时自动弹出，3 步引导，可永久关闭或通过按钮重新打开
 */
import { useState, useEffect, useCallback } from 'react'
import CuteIcon from '../CuteIcon.jsx'
import { useModalA11y } from '../../hooks/useModalA11y.js'

const STORAGE_KEY = 'pathflow_guide_dismissed'

export default function PathGuide({ onClose }) {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const dismissed = localStorage.getItem(STORAGE_KEY)
    if (!dismissed) {
      setVisible(true)
    }
  }, [])

  const handleDismiss = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, '1')
    setVisible(false)
    onClose?.()
  }, [onClose])

  const handleStart = useCallback(() => {
    setVisible(false)
    onClose?.()
  }, [onClose])

  // ST-P1-05：焦点圈定 / Esc / 关闭后焦点归还
  const { containerRef, onOverlayKeyDown } = useModalA11y({ open: visible, onClose: handleDismiss })

  if (!visible) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onKeyDown={onOverlayKeyDown}>
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="path-guide-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden animate-slide-down"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-indigo-500 to-purple-500 px-6 py-4">
          <h3 id="path-guide-title" className="text-white text-lg font-bold inline-flex items-center gap-1.5"><CuteIcon name="sparkle" size={20} />知识图谱使用指南</h3>
          <p className="text-indigo-100 text-sm mt-0.5">3 步上手，轻松规划你的学习路径</p>
        </div>

        {/* Steps */}
        <div className="px-6 py-5 space-y-4">
          <div className="flex gap-3">
            <span className="flex-shrink-0 w-8 h-8 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center text-sm font-bold">
              1
            </span>
            <div>
              <p className="font-semibold text-gray-800 text-sm">告诉我你考什么</p>
              <p className="text-gray-500 text-sm mt-0.5">
                选择科目和考试，系统自动找出你需要掌握的知识点
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <span className="flex-shrink-0 w-8 h-8 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-sm font-bold">
              2
            </span>
            <div>
              <p className="font-semibold text-gray-800 text-sm">跟着推荐路径学习</p>
              <p className="text-gray-500 text-sm mt-0.5">
                金色节点 = 现在最适合学的内容。一步步通关，逐个掌握
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <span className="flex-shrink-0 w-8 h-8 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-sm font-bold">
              3
            </span>
            <div>
              <p className="font-semibold text-gray-800 text-sm">看看全图了解进展</p>
              <div className="text-gray-500 text-sm mt-0.5 space-y-0.5">
                <p>🟢 绿色 = 已经掌握</p>
                <p>🔵 蓝色 = 可以开始</p>
                <p>⚫ 灰色 = 还没解锁</p>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 bg-gray-50 flex items-center justify-between gap-3">
          <button
            onClick={handleDismiss}
            className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700 transition-colors"
          >
            不再显示
          </button>
          <button
            onClick={handleStart}
            className="px-6 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"
          >
            开始使用
          </button>
        </div>
      </div>
    </div>
  )
}

/** 检查引导是否已被关闭 */
export function isGuideDismissed() {
  return localStorage.getItem(STORAGE_KEY) === '1'
}

/** 重置引导（允许再次弹出） */
export function resetGuide() {
  localStorage.removeItem(STORAGE_KEY)
}
