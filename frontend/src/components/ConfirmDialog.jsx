import { useEffect, useId, useRef } from 'react'
import { useApplePress } from '../utils/applePress.js'

export default function ConfirmDialog({ open, title, message, onConfirm, onCancel, confirmText = '确定', cancelText = '取消', danger = false }) {
  const overlayRef = useRef(null)
  const cancelButtonRef = useRef(null)
  const confirmButtonRef = useRef(null)
  const onCancelRef = useRef(onCancel)
  const titleId = useId()
  const messageId = useId()
  const confirmBtn = useApplePress({ spring: true })
  const cancelBtn = useApplePress()

  onCancelRef.current = onCancel

  useEffect(() => {
    if (!open) return
    const previousFocus = document.activeElement
    cancelButtonRef.current?.focus()
    const previousOverflow = document.body.style.overflow
    // 禁止背后滚动
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [open])

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancelRef.current?.()
      return
    }
    if (event.key !== 'Tab') return
    const first = cancelButtonRef.current
    const last = confirmButtonRef.current
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  if (!open) return null

  return (
    <div
      ref={overlayRef}
      onKeyDown={handleKeyDown}
      className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4 animate-fade-in"
      onClick={(e) => { if (e.target === overlayRef.current) onCancelRef.current?.() }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={message ? messageId : undefined}
        aria-label={!title ? (message || '确认操作') : undefined}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden animate-scale-in"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-6">
          {title && <h3 id={titleId} className="text-lg font-semibold text-gray-900 mb-2">{title}</h3>}
          <p id={messageId} className="text-sm text-gray-600 whitespace-pre-line leading-relaxed">{message}</p>
        </div>
        <div className="flex border-t border-gray-100">
          <button
            ref={cancelButtonRef}
            onClick={onCancel}
            {...cancelBtn.handlers}
            style={cancelBtn.style}
            className="flex-1 px-4 py-3 text-sm font-medium text-gray-600 hover:bg-gray-50 transition-colors rounded-bl-2xl"
          >
            {cancelText}
          </button>
          <button
            ref={confirmButtonRef}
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
