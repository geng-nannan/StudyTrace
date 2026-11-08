import { Component } from 'react'

/**
 * 页面级错误边界（ST-P1-04）
 *
 * 旧实现把 error.name / error.message / componentStack 直接铺在页面上，
 * 会把内部堆栈、包名甚至绝对路径暴露给用户（也可能进入截图/反馈）。
 * 现在：
 *  - 页面只显示可读中文提示，不渲染任何原始错误文本；
 *  - 提供「重试」（重置自身状态重渲染子内容）与「回到首页」；
 *  - 详细错误只作为参数交给 onError 回调（默认打 console，便于本地排查）。
 *
 * 重试是有意义的：常见触发是数据尚未就绪 / 临时状态不一致，
 * 重新渲染即可恢复，不需要用户手工刷新整页。
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false }
    this.handleRetry = this.handleRetry.bind(this)
  }

  static getDerivedStateFromError() {
    // 不把 error 本身放进 state：避免它被渲染或被序列化到任何地方
    return { hasError: true }
  }

  componentDidCatch(error, errorInfo) {
    // 完整错误只走回调/控制台；同时保留一次会话级标记便于定位
    if (typeof this.props.onError === 'function') {
      this.props.onError(error, errorInfo)
    } else {
      console.error('[ErrorBoundary] 捕获到渲染错误:', error, errorInfo)
    }
  }

  handleRetry() {
    this.setState({ hasError: false })
  }

  handleReset() {
    this.setState({ hasError: false })
    if (typeof this.props.onReset === 'function') {
      this.props.onReset()
      return
    }
    if (typeof window !== 'undefined' && window.location) {
      // 回到首页而不是 reload：页面级边界不应强刷整页
      if (window.history && typeof window.location.replace === 'function') {
        window.location.replace('/dashboard')
      }
    }
  }

  render() {
    if (this.state.hasError) {
      const isDark = this.props.darkMode || false
      return (
        <div
          role="alert"
          style={{
            padding: '24px',
            margin: '16px',
            borderRadius: '12px',
            background: isDark ? '#1e1e2e' : '#fef2f2',
            border: `1px solid ${isDark ? '#7f1d1d' : '#fecaca'}`,
            color: isDark ? '#fca5a5' : '#991b1b',
            maxWidth: '560px',
            marginLeft: 'auto',
            marginRight: 'auto',
          }}
        >
          <div style={{ fontSize: '16px', fontWeight: 'bold', marginBottom: '8px' }}>
            页面渲染异常
          </div>
          <div style={{ marginBottom: '16px', fontSize: '13px', lineHeight: 1.6 }}>
            这一页没能正常显示。你的本地数据保存在浏览器里，没有丢失。
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={this.handleRetry}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: 600,
                color: '#fff',
                background: isDark ? '#b91c1c' : '#dc2626',
              }}
            >
              重试
            </button>
            <button
              type="button"
              onClick={this.handleReset}
              style={{
                padding: '8px 16px',
                borderRadius: '8px',
                cursor: 'pointer',
                fontSize: '13px',
                background: 'transparent',
                color: isDark ? '#fca5a5' : '#991b1b',
                border: `1px solid ${isDark ? '#7f1d1d' : '#fecaca'}`,
              }}
            >
              回到首页
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
