import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null, errorInfo: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ errorInfo })
    console.error('[ErrorBoundary] 捕获到渲染错误:', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      const { error, errorInfo } = this.state
      const isDark = this.props.darkMode || false
      return (
        <div style={{
          padding: '24px',
          margin: '16px',
          borderRadius: '12px',
          background: isDark ? '#1e1e2e' : '#fef2f2',
          border: `1px solid ${isDark ? '#7f1d1d' : '#fecaca'}`,
          color: isDark ? '#fca5a5' : '#dc2626',
          fontFamily: 'monospace',
          fontSize: '14px',
          maxHeight: '80vh',
          overflow: 'auto',
        }}>
          <div style={{ fontSize: '18px', fontWeight: 'bold', marginBottom: '12px' }}>
            ⚠️ 页面渲染异常
          </div>
          <div style={{ marginBottom: '8px', fontWeight: 'bold' }}>
            {error?.name}: {error?.message}
          </div>
          {errorInfo && (
            <pre style={{
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              fontSize: '12px',
              opacity: 0.8,
              background: isDark ? '#0c0a09' : '#fee2e2',
              padding: '12px',
              borderRadius: '8px',
              marginTop: '8px',
            }}>
              {errorInfo.componentStack}
            </pre>
          )}
          <div style={{ marginTop: '12px', fontSize: '12px', opacity: 0.7 }}>
            请检查浏览器控制台 (F12) 获取完整堆栈信息
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
