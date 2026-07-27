import { useEffect, useRef } from 'react'
import { useApplePress } from '../utils/applePress.js'

export default function ConfirmDialog({ open, title, message, onConfirm, onCancel, confirmText = '确定', cancelText = '取消', danger = false }) {
  const overlayRef = useRef(null)
  const confirmBtn = useApplePress({ spring: true })
  const cancelBtn = useApplePress()

  useEffect(() => {
    if (!open) return
    const handleKey = (e) => {
      if (e.key === 'Escape') onCancel?.()
      if (e.key === 'Enter') onConfirm?.()
    }
    window.addEventListener('keydown', handleKey)
    // 禁止背后滚动
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', handleKey)
      document.body.style.overflow = ''
    }
  }, [open, onCancel, onConfirm])

  if (!open) return null

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4 animate-fade-in"
      onClick={(e) => { if (e.target === overlayRef.current) onCancel?.() }}
    >
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-scale-in"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-6">
          {title && <h3 className="text-lg font-semibold text-gray-900 mb-2">{title}</h3>}
          <p className="text-sm text-gray-600 whitespace-pre-line leading-relaxed">{message}</p>
        </div>
        <div className="flex border-t border-gray-100">
          <button
            onClick={onCancel}
            {...cancelBtn.handlers}
            style={cancelBtn.style}
            className="flex-1 px-4 py-3 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors rounded-bl-2xl"
          >
            {cancelText}
          </button>
          <button
            onClick={onConfirm}
            {...confirmBtn.handlers}
            style={confirmBtn.style}
            className={`flex-1 px-4 py-3 text-sm font-semibold transition-colors rounded-br-2xl border-l border-gray-100 ${
              danger
                ? 'text-red-600 hover:bg-red-50'
                : 'text-primary hover:bg-primary/5'
            }`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  )
}
