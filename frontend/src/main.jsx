import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import ThemeProvider from './components/ThemeProvider.jsx'
import { ToastProvider } from './components/ToastProvider.jsx'
import CompatibilityCheck from './components/shared/CompatibilityCheck.jsx'
import './index.css'
import './styles/pathflow.css'

if (typeof window !== 'undefined') {
  window.clearTimeout(window.__studyTraceBootTimer)
  delete window.__studyTraceBootTimer
  delete window.__studyTraceBootError

  // 前端资源更新后，仍开着旧页面的浏览器会按旧文件名请求 chunk → 404
  // （控制台表现为 "Failed to fetch dynamically imported module"）。
  // 这里在检测到该情况时自动刷新一次，用户不必手动强刷。
  // 用 sessionStorage 标记防止无限重载循环。
  const RELOAD_FLAG = 'studytrace:chunk-reloaded'
  const reloadOnce = (reason) => {
    try {
      if (sessionStorage.getItem(RELOAD_FLAG)) return
      sessionStorage.setItem(RELOAD_FLAG, '1')
    } catch {
      return // 隐私模式下 sessionStorage 不可用：放弃自动刷新，避免死循环
    }
    console.warn('[StudyTrace] 检测到前端资源已更新，正在自动刷新…', reason)
    window.location.reload()
  }
  // Vite 在预加载 chunk 失败时派发该事件
  window.addEventListener('vite:preloadError', () => reloadOnce('preloadError'))
  window.addEventListener('error', (e) => {
    const msg = String(e?.message || '')
    if (msg.includes('Failed to fetch dynamically imported module') || msg.includes('Importing a module script failed')) {
      reloadOnce('dynamic import failed')
    }
  }, true)
  // 页面正常加载后清除标记，保证下次构建后仍能自动重载
  window.addEventListener('load', () => {
    setTimeout(() => {
      try { sessionStorage.removeItem(RELOAD_FLAG) } catch { /* 忽略 */ }
    }, 3000)
  })
}

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('StudyTrace 启动失败：缺少 #root 容器')
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <ToastProvider>
      <ThemeProvider>
        <CompatibilityCheck />
        <App />
      </ThemeProvider>
    </ToastProvider>
  </React.StrictMode>,
)
