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

  return (
    <ToastContext.Provider value={{ success, error, info, warning, dismiss }}>
      {children}
      <div className="toast-container">
        {toasts.map(t => (
          <div
            key={t.id}
            className={`toast-item ${typeClass[t.type]} ${t.leaving ? 'leaving' : ''}`}
            onClick={() => dismiss(t.id)}
          >
            <CuteIcon name={typeIcon[t.type]} size={18} />
            <span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}
