/**
 * 安全的错误响应工具（漏洞补缺书 ST-SEC-004）
 *
 * production 环境下，内部错误（文件系统/上游 API/依赖库）的原始 message
 * 不得拼进对外响应；细节只进服务端日志。
 */

/** Log only stable error metadata; Axios/parser errors can carry headers or bodies. */
function safeErrorSummary(error) {
  const summary = {}
  const name = typeof error?.name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/.test(error.name)
    ? error.name
    : 'Error'
  summary.name = name
  if (typeof error?.code === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(error.code)) {
    summary.code = error.code
  }
  const status = Number.isInteger(error?.status)
    ? error.status
    : Number.isInteger(error?.response?.status) ? error.response.status : null
  if (status !== null && status >= 400 && status <= 599) summary.status = status
  return summary
}

/**
 * 返回可安全对外的错误提示
 * @param {Error} err
 * @param {string} fallback 面向用户的稳定提示语
 */
function clientSafeMessage(err, fallback = '服务器内部错误') {
  if (process.env.NODE_ENV === 'production') return fallback
  // development 保留细节便于调试（配合回环监听，暴露面可控）
  return err?.message ? `${fallback}（${err.message}）` : fallback
}

module.exports = { clientSafeMessage, safeErrorSummary }
