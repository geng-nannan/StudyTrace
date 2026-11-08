import { createContext, useContext, useState, useCallback, useRef } from 'react'
import CuteIcon from './CuteIcon.jsx'

const ToastContext = createContext(null)

export function useToast() {
  return useContext(ToastContext)
}

let toastIdCounter = 0

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])
  const timersRef = useRef({})

  const dismiss = useCallback((id) => {
    setToasts(prev => prev.map(t => t.id === id ? { ...t, leaving: true } : t))
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
    }, 300)
  }, [])

  const toast = useCallback((type, message, duration = 3000) => {
    const id = ++toastIdCounter
    setToasts(prev => [...prev, { id, type, message, leaving: false }])
    const timer = setTimeout(() => dismiss(id), duration)
    timersRef.current[id] = timer
    return id
  }, [dismiss])

  const success = useCallback((msg) => toast('success', msg), [toast])
  const error = useCallback((msg) => toast('error', msg), [toast])
  const info = useCallback((msg) => toast('info', msg), [toast])
  const warning = useCallback((msg) => toast('warning', msg), [toast])

  const typeClass = {
    success: 'toast-success-item',
    error: 'toast-error-item',
    info: 'toast-info-item',
    warning: 'toast-warning-item',
  }

  const typeIcon = {
    success: 'checkCircle',
    error: 'warning',
    info: 'insight',
    warning: 'bell',
  }

  // ST-P1-05：错误不能只靠红色区分 —— 前缀文字让色盲/读屏用户也能辨别类型
  const typeLabel = {
    success: '成功',
    error: '错误',
    info: '提示',
    warning: '注意',
  }

  return (
    <ToastContext.Provider value={{ success, error, info, warning, dismiss }}>
      {children}
      {/* aria-live 容器：成功的播报不打断当前朗读，错误的用 role=alert 立即播报 */}
      <div className="toast-container" role="region" aria-label="通知">
        {toasts.map(t => (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : 'status'}
            aria-live={t.type === 'error' ? 'assertive' : 'polite'}
            aria-atomic="true"
            data-testid="toast-item"
            className={`toast-item ${typeClass[t.type]} ${t.leaving ? 'leaving' : ''}`}
          >
            <CuteIcon name={typeIcon[t.type]} size={18} />
            <span className="toast-type-label">{typeLabel[t.type]}：</span>
            <span>{t.message}</span>
            <button
              type="button"
              aria-label={`关闭通知：${t.message}`}
              onClick={() => dismiss(t.id)}
              className="toast-dismiss"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
