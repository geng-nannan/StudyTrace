import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import ThemeProvider from './components/ThemeProvider.jsx'
import { ToastProvider } from './components/ToastProvider.jsx'
import CompatibilityCheck from './components/shared/CompatibilityCheck.jsx'
import './index.css'
import './styles/pathflow.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ToastProvider>
      <ThemeProvider>
        <CompatibilityCheck />
        <App />
      </ThemeProvider>
    </ToastProvider>
  </React.StrictMode>,
)
