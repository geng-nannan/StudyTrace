/**
 * 认证页面 — 登录 / 注册 / 重置密码
 * 独立页面，不渲染 Layout（无侧边栏）
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useApplePress } from '../utils/applePress.js'
import { safeReturnTo } from '../utils/safeReturnTo.js'
import { evaluatePassword, isRecoveryCallbackUrl } from '../utils/passwordRecovery.js'
import LoadingSpinner from '../components/LoadingSpinner.jsx'
import { PRODUCT } from '../config/product.js'

export default function AuthPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()

  const supabaseUser = useStore((s) => s.supabaseUser)
  const authLoading = useStore((s) => s.authLoading)
  const authError = useStore((s) => s.authError)
  const signIn = useStore((s) => s.signIn)
  const signUp = useStore((s) => s.signUp)
  const resetPassword = useStore((s) => s.resetPassword)
  // ST-P0-05 密码重置闭环
  const authRecovery = useStore((s) => s.authRecovery)
  const updatePassword = useStore((s) => s.updatePassword)
  const beginPasswordRecovery = useStore((s) => s.beginPasswordRecovery)
  const endPasswordRecovery = useStore((s) => s.endPasswordRecovery)

  const [mode, setMode] = useState('login') // 'login' | 'register' | 'reset'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [localError, setLocalError] = useState('')
  const [loading, setLoading] = useState(false)
  const [successMsg, setSuccessMsg] = useState('')

  // 恢复模式：只由「本次 URL 带回的 recovery 标记」或「本组件已消费过该标记」决定
  // 只读**当前**地址栏，不读 react-router 的 searchParams：
  // searchParams 绑定在路由初始 entry 上，history.replaceState 之后仍是旧值，
  // 会让恢复态恒为 true（这正是复核里重发/返回登录关不掉的原因）。
  // 又要放进 state：replaceState 不会触发 React 重渲染，内联求值会一直拿到旧结果。
  const [recoveryFromUrl, setRecoveryFromUrl] = useState(() =>
    typeof window !== 'undefined' ? isRecoveryCallbackUrl(window.location.href) : false
  )
  const recoveryStatus = authRecovery?.status || 'idle'

  // P0-05 复核：URL 只能作为「进入恢复态」的一次性信号。
  // 一旦消费过就必须清掉，否则 recoveryFromUrl 永远为 true，
  // 重发/返回登录都无法把页面带回可用状态，刷新也会再次落进恢复态。
  const [recoveryEntered, setRecoveryEntered] = useState(false)

  // 进入恢复态只可能来自两件事：本次 URL 带回 recovery 标记，或本组件内已消费过该标记。
  // 不能只看 store 的 authRecovery.status：用户关闭/刷新页面后 store 里可能残留
  // ready/submitting/expired，刷新会再次落进恢复表单（复核红项之一）。
  const isRecoveryMode = recoveryEntered || recoveryFromUrl

  const [newPassword, setNewPassword] = useState('')
  const [confirmNewPassword, setConfirmNewPassword] = useState('')
  const [recoveryDone, setRecoveryDone] = useState(false)
  const submittingRef = useRef(false)

  /**
   * 把地址栏清成干净的 /auth
   * 去掉 ?reset / ?type / ?returnTo 之外的一切与 hash 里的 recovery token，
   * 避免 token 留在浏览历史里、以及刷新后重新进入恢复态。
   */
  const cleanRecoveryUrl = useCallback(() => {
    if (typeof window === 'undefined' || !window.history?.replaceState) return
    const { pathname, search, hash } = window.location
    const hasRecoveryMarker = /[?&](reset|type)=/.test(search) || hash.includes('access_token') || hash.includes('type=recovery')
    const dirty = search !== '' || hash !== '' || hasRecoveryMarker || pathname !== '/auth'
    if (!dirty) return
    window.history.replaceState({}, '', '/auth')
    setRecoveryFromUrl(false)
  }, [])

  /**
   * 退出恢复态并回到可登录状态
   * 幂等：已在 idle 时只做 URL 清理，不重复派发 store 动作。
   */
  const exitRecovery = useCallback(() => {
    const status = authRecovery?.status || 'idle'
    if (status !== 'idle') endPasswordRecovery?.()
    setRecoveryEntered(false)
    setRecoveryDone(false)
    setNewPassword('')
    setConfirmNewPassword('')
    setLocalError('')
    cleanRecoveryUrl()
  }, [authRecovery?.status, endPasswordRecovery, cleanRecoveryUrl])

  // 回跳落地：进入恢复模式并立刻清理 URL。
  // URL 里不带任何可用会话时 Supabase 会返回 Auth session missing，这里只做状态初始化，不解析 token。
  useEffect(() => {
    if (recoveryFromUrl) {
      if (!recoveryEntered) setRecoveryEntered(true)
      if (recoveryStatus === 'idle') beginPasswordRecovery?.(null)
      cleanRecoveryUrl()
    }
  }, [recoveryFromUrl, recoveryEntered, recoveryStatus, beginPasswordRecovery, cleanRecoveryUrl])

  const loginBtn = useApplePress()

  // 登录成功后跳转
  useEffect(() => {
    // 恢复会话期间不是「登录成功」，不能把用户带走
    if (supabaseUser && !isRecoveryMode) {
      // 只允许站内相对路径：挡住 /auth?returnTo=//evil.com 这类开放重定向（ST-AUD-014）
      const returnTo = safeReturnTo(searchParams.get('returnTo'))
      navigate(returnTo, { replace: true })
    }
  }, [supabaseUser, navigate, searchParams, isRecoveryMode])

  // 清除错误
  useEffect(() => {
    setLocalError('')
    setSuccessMsg('')
  }, [mode])

  const validate = () => {
    if (!email.trim()) {
      setLocalError('请输入邮箱地址')
      return false
    }
    if (!email.includes('@') || !email.includes('.')) {
      setLocalError('请输入有效的邮箱地址')
      return false
    }
    if (mode !== 'reset') {
      if (!password) {
        setLocalError('请输入密码')
        return false
      }
      if (password.length < 6) {
        setLocalError('密码长度至少为 6 位')
        return false
      }
    }
    if (mode === 'register' && password !== confirmPassword) {
      setLocalError('两次输入的密码不一致')
      return false
    }
    return true
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLocalError('')
    if (!validate()) return

    setLoading(true)
    try {
      if (mode === 'login') {
        const result = await signIn(email, password)
        if (!result.success) {
          setLocalError(result.error || '登录失败')
        }
      } else if (mode === 'register') {
        const result = await signUp(email, password)
        if (result.needsConfirmation) {
          setSuccessMsg(result.message)
          setMode('login')
        } else if (!result.success) {
          setLocalError(result.error || '注册失败')
        }
      } else if (mode === 'reset') {
        const result = await resetPassword(email)
        if (result.success) {
          setSuccessMsg('重置链接已发送到你的邮箱（如果该邮箱已注册）')
        } else {
          setLocalError(result.error || '发送失败')
        }
      }
    } catch {
      setLocalError('操作失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  /**
   * 设置新密码（ST-P0-05）
   * 提交中重复点击直接返回，不排队第二个请求。
   */
  const handleRecoverySubmit = async (e) => {
    e.preventDefault()
    if (submittingRef.current) return
    setLocalError('')

    if (newPassword !== confirmNewPassword) {
      setLocalError('两次输入的密码不一致')
      return
    }
    const strength = evaluatePassword(newPassword)
    if (!strength.ok) {
      setLocalError(`密码强度不足：${strength.reasons.join('，')}`)
      return
    }

    submittingRef.current = true
    setLoading(true)
    try {
      const result = await updatePassword(newPassword, confirmNewPassword)
      if (result.success) {
        // 成功即清空本地明文输入，并切到「已完成」视图
        setNewPassword('')
        setConfirmNewPassword('')
        setRecoveryDone(true)
      } else {
        setLocalError(result.error || '保存失败，请稍后重试')
      }
    } catch {
      setLocalError('保存失败，请稍后重试')
    } finally {
      submittingRef.current = false
      setLoading(false)
    }
  }

  /**
   * P0-05 复核：「重新发送重置邮件」必须真正退出恢复态
   * 之前只 setMode('reset')，但 isRecoveryMode 仍由 URL 推导为 true，页面还是恢复表单。
   * 现在：退出恢复态 → 清 URL → 回到可提交邮箱的 sent 流程。
   */
  const handleResendReset = () => {
    exitRecovery()
    setMode('reset')
  }

  /** P0-05 复核：「返回登录」清空恢复态并回到可登录表单 */
  const handleBackToLogin = () => {
    exitRecovery()
    setMode('login')
  }

  const handleSkip = () => {
    navigate('/dashboard', { replace: true })
  }

  // 如果正在检查 session
  if (authLoading && !loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-white to-purple-50">
        <LoadingSpinner />
      </div>
    )
  }

  const displayError = localError || authError

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 via-white to-purple-50 px-4">
      <div className="w-full max-w-md">
        {/* 品牌区 */}
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-primary">StudyTrace</h1>
          <p className="text-gray-500 mt-2">{PRODUCT.descriptor}</p>
        </div>

        {/* 表单卡片 */}
        <div className="bg-white rounded-2xl shadow-lg p-8 border border-gray-100">
          {/* ============ ST-P0-05 恢复模式：设置新密码 ============ */}
          {isRecoveryMode ? (
            <div>
              <h2 className="text-lg font-semibold text-gray-800 mb-2">设置新密码</h2>

              {recoveryStatus === 'updated' || recoveryDone ? (
                <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-700">
                  新密码已保存，下次登录请使用新密码。
                </div>
              ) : recoveryStatus === 'expired' ? (
                <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
                  <p>重置链接已失效或已被使用，请重新发送重置邮件。</p>
                  <button
                    onClick={handleResendReset}
                    className="mt-2 font-medium text-amber-900 underline"
                  >
                    重新发送重置邮件
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-sm text-gray-500 mb-4">
                    请输入新密码。密码至少 8 位，需同时包含字母和数字。
                  </p>

                  {(localError || authRecovery?.error) && (
                    <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                      {localError || authRecovery?.error}
                    </div>
                  )}

                  <form onSubmit={handleRecoverySubmit} className="space-y-4">
                    <div>
                      <label htmlFor="new-password" className="block text-sm font-medium text-gray-700 mb-1">
                        新密码
                      </label>
                      <input
                        id="new-password"
                        aria-label="新密码"
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                        className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm"
                        disabled={loading}
                      />
                    </div>

                    <div>
                      <label htmlFor="confirm-new-password" className="block text-sm font-medium text-gray-700 mb-1">
                        确认新密码
                      </label>
                      <input
                        id="confirm-new-password"
                        aria-label="确认新密码"
                        type="password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        autoComplete="new-password"
                        className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm"
                        disabled={loading}
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-2.5 bg-primary text-white rounded-lg font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                    >
                      {loading ? '保存中...' : '保存新密码'}
                    </button>
                  </form>
                </>
              )}

              <div className="mt-4 text-center text-sm">
                <button
                  onClick={handleBackToLogin}
                  className="text-gray-400 hover:text-primary transition-colors"
                >
                  ← 返回登录
                </button>
              </div>
            </div>
          ) : (
          <>
          {/* 模式切换 */}
          <div className="flex mb-6 border-b border-gray-200">
            <button
              onClick={() => setMode('login')}
              className={`flex-1 pb-3 text-sm font-medium transition-colors ${
                mode === 'login'
                  ? 'text-primary border-b-2 border-primary'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              登录
            </button>
            <button
              onClick={() => setMode('register')}
              className={`flex-1 pb-3 text-sm font-medium transition-colors ${
                mode === 'register'
                  ? 'text-primary border-b-2 border-primary'
                  : 'text-gray-400 hover:text-gray-600'
              }`}
            >
              注册
            </button>
          </div>

          {/* 成功消息 */}
          {successMsg && (
            <div className="mb-4 p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-700">
              {successMsg}
            </div>
          )}

          {/* 错误消息 */}
          {displayError && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
              {displayError}
            </div>
          )}

          {/* 表单 */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="auth-email" className="block text-sm font-medium text-gray-700 mb-1">邮箱</label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your@email.com"
                autoComplete="email"
                className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm"
                disabled={loading}
              />
            </div>

            {mode !== 'reset' && (
              <div>
                <label htmlFor="auth-password" className="block text-sm font-medium text-gray-700 mb-1">密码</label>
                <input
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="至少 6 位"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm"
                  disabled={loading}
                />
              </div>
            )}

            {mode === 'register' && (
              <div>
                <label htmlFor="auth-confirm-password" className="block text-sm font-medium text-gray-700 mb-1">确认密码</label>
                <input
                  id="auth-confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="再次输入密码"
                  autoComplete="new-password"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm"
                  disabled={loading}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              {...loginBtn.handlers}
              style={loginBtn.style}
              className="w-full py-2.5 bg-primary text-white rounded-lg font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed text-sm"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  {mode === 'login' ? '登录中...' : mode === 'register' ? '注册中...' : '发送中...'}
                </span>
              ) : (
                mode === 'login' ? '登录' : mode === 'register' ? '注册' : '发送重置链接'
              )}
            </button>
          </form>

          {/* 底部链接 */}
          <div className="mt-4 text-center text-sm">
            {mode === 'login' && (
              <>
                <button
                  onClick={() => setMode('reset')}
                  className="text-gray-400 hover:text-primary transition-colors"
                >
                  忘记密码？
                </button>
                <span className="text-gray-300 mx-2">|</span>
                <button
                  onClick={() => setMode('register')}
                  className="text-primary hover:text-primary/80 transition-colors font-medium"
                >
                  没有账号？注册
                </button>
              </>
            )}
            {mode === 'register' && (
              <button
                onClick={() => setMode('login')}
                className="text-gray-400 hover:text-primary transition-colors"
              >
                已有账号？登录
              </button>
            )}
            {mode === 'reset' && (
              <button
                onClick={() => setMode('login')}
                className="text-gray-400 hover:text-primary transition-colors"
              >
                ← 返回登录
              </button>
            )}
          </div>
          </>
          )}
        </div>

        {/* 跳过登录 */}
        <div className="text-center mt-6">
          <button
            onClick={handleSkip}
            className="text-sm text-gray-400 hover:text-gray-600 transition-colors"
          >
            无需登录即可使用，学习内容默认保存在当前设备。
          </button>
        </div>
      </div>
    </div>
  )
}
