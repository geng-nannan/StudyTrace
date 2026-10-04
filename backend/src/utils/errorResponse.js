/**
 * 安全的错误响应工具（漏洞补缺书 ST-SEC-004 / ST-AUD-021）
 *
 * production 环境下，内部错误（文件系统/上游 API/依赖库）的原始 message
 * 不得拼进对外响应；细节只进服务端日志。
 *
 * ST-AUD-021：默认只监听回环时，development 下的调试细节（原始 message、堆栈）
 * 是可控的排查手段；但 STUDYTRACE_HOST 可显式把服务绑到 0.0.0.0 / :: / 局域网地址，
 * 那时它就不再可控。因此「是否允许对外暴露调试细节」统一由本模块判定：
 *   仅当 NODE_ENV 非 production 且监听地址是回环时才允许。
 * index.js 的统一错误中间件与各路由的 clientSafeMessage 共用这一套判定。
 */

/** 回环地址白名单：只有这些才是「本机」 */
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]']

/** 监听地址是否为回环（缺省按 index.js 的默认值 127.0.0.1 处理） */
function isLoopbackHost(host = process.env.STUDYTRACE_HOST || '127.0.0.1') {
  if (typeof host !== 'string') return false
  return LOOPBACK_HOSTS.includes(host.trim().toLowerCase())
}

/**
 * 是否允许对外暴露调试细节（堆栈 / 内部 message）
 * @param {string} [host] 实际监听地址；不传则取 STUDYTRACE_HOST（缺省回环）
 */
function exposeErrorDetails(host) {
  if (process.env.NODE_ENV === 'production') return false
  return isLoopbackHost(host === undefined ? undefined : host)
}

/**
 * 去掉文本中的服务端绝对路径（纵深防御：任何形态的对外文案都不带出文件路径）
 * 例：ENOENT: open '/Volumes/xxx/secret.md' → ENOENT: open '[路径已隐藏]'
 * 路径段允许非 ASCII（中文目录名很常见），但要求≥2 段，
 * 避免把「0/1」「and/or」这类正常文本误伤成路径。
 */
function stripAbsolutePaths(text) {
  if (typeof text !== 'string') return text
  return text
    .replace(/(?:\/[^\s/\\'"]+){2,}\/?/g, '[路径已隐藏]') // POSIX 绝对路径
    .replace(/[A-Za-z]:\\(?:[^\s\\'"]+\\)*[^\s\\'"]+/g, '[路径已隐藏]') // Windows 绝对路径
}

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
  if (!exposeErrorDetails()) return fallback
  // 回环 + development：保留细节便于调试（暴露面可控）
  return err?.message ? `${fallback}（${err.message}）` : fallback
}

module.exports = {
  LOOPBACK_HOSTS,
  clientSafeMessage,
  exposeErrorDetails,
  isLoopbackHost,
  safeErrorSummary,
  stripAbsolutePaths,
}
