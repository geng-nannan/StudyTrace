import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

/**
 * 成就解锁通知组件
 * 监听 window 的 'achievement-unlocked' 事件，显示解锁动画
 */
export default function AchievementNotification() {
  const [queue, setQueue] = useState([]) // 成就通知队列
  const [visible, setVisible] = useState(false)
  const [current, setCurrent] = useState(null)
  const timerRef = useRef(null)

  useEffect(() => {
    const handler = (e) => {
      const newAchievements = e.detail || []
      setQueue(prev => [...prev, ...newAchievements])
    }
    window.addEventListener('achievement-unlocked', handler)
    return () => window.removeEventListener('achievement-unlocked', handler)
  }, [])

  // 队列处理：当有新成就且当前没有显示的，立即显示
  useEffect(() => {
    if (queue.length === 0 || visible) return
    // 显示队列中的第一个
    setCurrent(queue[0])
    setVisible(true)
    setQueue(prev => prev.slice(1))
  }, [queue, visible])

  // 自动关闭
  useEffect(() => {
    if (!visible || !current) return
    timerRef.current = setTimeout(() => {
      setVisible(false)
      // 等待退出动画结束后清除 current
      setTimeout(() => setCurrent(null), 500)
    }, 3500)
    return () => clearTimeout(timerRef.current)
  }, [visible, current])

  const handleClose = () => {
    setVisible(false)
    setTimeout(() => setCurrent(null), 500)
    clearTimeout(timerRef.current)
  }

  if (!current) return null

  return createPortal(
    <div className="fixed top-4 right-4 z-[100] flex flex-col gap-3">
      <div
        className={`bg-white rounded-2xl shadow-2xl border border-amber-200 p-5 max-w-sm
          transform transition-all duration-500 ease-out
          ${visible ? 'translate-x-0 opacity-100' : 'translate-x-full opacity-0'}`}
        style={{ boxShadow: '0 20px 60px rgba(0,0,0,0.15), 0 0 40px rgba(255,193,7,0.1)' }}
      >
        {/* 顶部光芒效果 */}
        <div className="absolute -top-2 left-1/2 -translate-x-1/2 text-2xl animate-pulse">
          ✨
        </div>

        <div className="flex items-center gap-4">
          {/* 成就图标 */}
          <div className="relative">
            <div className="text-5xl animate-bounce-in">{current.icon}</div>
            {/* 光环动画 */}
            <div className="absolute inset-0 rounded-full border-4 border-amber-300 animate-ping opacity-20" />
          </div>

          {/* 成就信息 */}
          <div className="flex-1">
            <p className="text-xs font-bold text-amber-500 uppercase tracking-wider mb-1">
              🏆 成就解锁！
            </p>
            <p className="font-bold text-gray-800 text-lg">{current.title}</p>
            <p className="text-sm text-gray-500 mt-0.5">{current.description}</p>
            <p className="text-xs text-amber-600 mt-2 font-medium">
              🎁 {current.reward}
            </p>
          </div>

          {/* 关闭按钮 */}
          <button
            onClick={handleClose}
            className="absolute top-2 right-2 text-gray-400 hover:text-gray-600 transition-colors"
          >
            ✕
          </button>
        </div>

        {/* 进度条（自动关闭倒计时） */}
        <div className="mt-3 h-1 bg-gray-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-amber-400 to-orange-400 rounded-full"
            style={{ animation: 'countdown-bar 3.5s linear forwards' }}
          />
        </div>
      </div>
    </div>,
    document.body
  )
}

// 添加 bounce-in 动画和倒计时动画（如果全局 CSS 中没有）
const style = document.createElement('style')
style.textContent = `
  @keyframes bounce-in {
    0% { transform: scale(0.3); opacity: 0; }
    50% { transform: scale(1.1); }
    70% { transform: scale(0.95); }
    100% { transform: scale(1); opacity: 1; }
  }
  .animate-bounce-in {
    animation: bounce-in 0.6s ease-out;
  }
  @keyframes countdown-bar {
    from { width: 100%; }
    to { width: 0%; }
  }
`
if (!document.querySelector('#achievement-notification-styles')) {
  style.id = 'achievement-notification-styles'
  document.head.appendChild(style)
}
