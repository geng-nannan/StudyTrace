/**
 * 安全的错误响应工具（漏洞补缺书 ST-SEC-004）
 *
 * production 环境下，内部错误（文件系统/上游 API/依赖库）的原始 message
 * 不得拼进对外响应；细节只进服务端日志。
 */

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

module.exports = { clientSafeMessage }
