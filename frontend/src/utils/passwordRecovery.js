/**
 * 密码重置闭环的纯状态机与密码策略
 *
 * ST-P0-05：把「忘记密码 → 收邮件 → 回跳 → 设置新密码 → 回登录」的状态迁移
 * 从 Auth.jsx / authSlice 里抽成纯函数，便于在无真实邮件的前提下做受控测试。
 *
 * 约束：本模块只处理状态与强度，不接触密码明文持久化，不读也不打印 token。
 */

/** 密码最短长度（与项目既有 6 位下限保持一致，另加复杂度要求） */
export const PASSWORD_MIN_LENGTH = 8

/**
 * 评估密码强度
 * @param {string} password
 * @returns {{ ok: boolean, reasons: string[] }}
 */
export function evaluatePassword(password) {
  const value = typeof password === 'string' ? password : ''
  const reasons = []

  if (value.length < PASSWORD_MIN_LENGTH) {
    reasons.push(`密码至少 ${PASSWORD_MIN_LENGTH} 位`)
  }
  if (!/[A-Za-z]/.test(value)) {
    reasons.push('需要包含字母')
  }
  if (!/[0-9]/.test(value)) {
    reasons.push('需要包含数字')
  }
  // 纯重复字符（aaaaaa / 12341234 之外的极端情况）：整体去重后不足 3 种字符视为弱
  if (value.length > 0 && new Set(value).size < 3) {
    reasons.push('字符种类过少')
  }
  // 连续数字串（12345678 / 87654321）
  if (/^(0123456789|9876543210)/.test(value)) {
    reasons.push('不能是顺序数字')
  }

  return { ok: reasons.length === 0, reasons }
}

/** 恢复流程初始状态 */
export const RECOVERY_INITIAL_STATE = Object.freeze({
  status: 'idle',   // idle | requesting | sent | ready | submitting | updated | expired | error
  error: null,
  email: null,
})

/**
 * 恢复流程状态机（纯函数，幂等）
 *
 * idle       → 未发起
 * requesting → 已请求发送重置邮件
 * sent       → 邮件已发出
 * ready      → 回跳落地，持有可用恢复会话，等待设置新密码
 * submitting → 正在保存新密码（重复事件保持该状态）
 * updated    → 已保存成功
 * expired    → 链接无效或过期
 * error      → 上一次提交失败（可重试）
 */
export function recoveryReducer(state, action) {
  const current = state && typeof state === 'object' ? state : RECOVERY_INITIAL_STATE
  switch (action?.type) {
    case 'REQUEST':
      return { ...current, status: 'requesting', error: null }
    case 'REQUEST_OK':
      return { ...current, status: 'sent', error: null, email: action.email ?? current.email ?? null }
    case 'REQUEST_FAIL':
      return { ...current, status: 'error', error: action.error || '发送失败' }
    case 'RECOVERY_READY':
      return { ...current, status: 'ready', error: null }
    case 'LINK_EXPIRED':
      return { ...current, status: 'expired', error: action.error || null }
    case 'UPDATE_START':
      // 已在提交中：幂等，不产生第二个请求
      if (current.status === 'submitting') return current
      return { ...current, status: 'submitting', error: null }
    case 'UPDATE_OK':
      return { ...current, status: 'updated', error: null }
    case 'UPDATE_FAIL':
      return { ...current, status: 'error', error: action.error || '保存失败' }
    case 'RESET':
      return { ...RECOVERY_INITIAL_STATE }
    default:
      return current
  }
}

/**
 * 把 Supabase 的恢复相关错误归一到「用户能否重试」的判定
 * @param {unknown} err
 * @returns {{ expired: boolean, message: string }}
 */
export function classifyRecoveryError(err) {
  const errObj = /** @type {{ message?: unknown, error_description?: unknown, code?: unknown }} */ (
    err && typeof err === 'object' ? err : {}
  )
  const raw = String(errObj.message || errObj.error_description || errObj.code || (typeof err === 'string' ? err : ''))
  const lower = raw.toLowerCase()

  const expired = lower.includes('expired')
    || lower.includes('invalid')
    || lower.includes('token has expired')
    || lower.includes('otp_expired')
    || lower.includes('flow_state_not_found')
    || lower.includes('session missing')
    || lower.includes('auth session missing')

  if (expired) {
    return { expired: true, message: '重置链接已失效或已被使用，请重新发送重置邮件' }
  }
  if (lower.includes('weak') || lower.includes('password should be')) {
    return { expired: false, message: '密码强度不足，请使用更复杂的密码' }
  }
  if (lower.includes('same password') || lower.includes('should be different')) {
    return { expired: false, message: '新密码不能与旧密码相同' }
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return { expired: false, message: '请求过于频繁，请稍后再试' }
  }
  if (lower.includes('network') || lower.includes('fetch') || lower.includes('failed to fetch')) {
    return { expired: false, message: '网络连接失败，请检查网络后重试' }
  }
  return { expired: false, message: raw || '保存失败，请稍后重试' }
}

/**
 * 从回跳 URL 中判定是否处于恢复模式
 *
 * 只读布尔事实，**不提取、不返回** token 本身（避免把它带进日志或第二个组件）。
 * 支持：
 *  - ?reset=true（项目现有的标记）
 *  - ?type=recovery（Supabase 默认的 recovery 回跳）
 *  - hash 中的 type=recovery（Supabase implicit flow 的 #access_token=...&type=recovery）
 *
 * @param {string} url - location.href 或 location.search + hash
 * @returns {boolean}
 */
export function isRecoveryCallbackUrl(url) {
  if (typeof url !== 'string' || url.length === 0) return false

  // 只看 query 与 hash 的键名，不做任何 token 读取
  let search = ''
  let hash = ''
  try {
    const parsed = new URL(url, 'http://localhost')
    search = parsed.search || ''
    hash = parsed.hash || ''
  } catch {
    const qIndex = url.indexOf('?')
    const hIndex = url.indexOf('#')
    search = qIndex >= 0 ? url.slice(qIndex, hIndex > qIndex ? hIndex : undefined) : ''
    hash = hIndex >= 0 ? url.slice(hIndex) : ''
  }

  const params = new URLSearchParams(search)
  if (params.get('reset') === 'true' || params.get('type') === 'recovery') return true

  if (hash.length > 1) {
    const hashParams = new URLSearchParams(hash.slice(1))
    if (hashParams.get('type') === 'recovery') return true
  }
  return false
}

export default {
  PASSWORD_MIN_LENGTH,
  evaluatePassword,
  recoveryReducer,
  RECOVERY_INITIAL_STATE,
  classifyRecoveryError,
  isRecoveryCallbackUrl,
}
