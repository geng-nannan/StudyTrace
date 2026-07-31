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
