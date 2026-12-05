/**
 * 轻量结构化日志（2026-12-05，阶段三）
 *
 * 为什么需要：后端此前 **123 处裸 console**，无 level、无 requestId、无脱敏。
 * 排查线上问题时无法把一次请求的日志串起来；更糟的是随手 `console.log(对象)`
 * 可能把 API Key、图片 base64、题干原文写进日志。
 *
 * 设计取舍（刻意保持轻量）：
 *   - 不引入 pino / winston：本项目是单机单用户工具，零依赖比功能完备重要
 *   - 输出仍是单行文本（不是 JSON）：人读得懂，grep 也好用
 *   - level 可由 STUDYTRACE_LOG_LEVEL 控制，默认 info
 *
 * **脱敏是硬要求**（ST-SEC-004 同源）：任何进入日志的字符串都会过一遍
 * redact()，剥掉 sk-* 形式的 Key、Bearer token、以及超长的 base64 片段。
 * 调用方仍应避免主动记录敏感内容——redact 是兜底，不是许可。
 */

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 }

function resolveThreshold() {
  const raw = String(process.env.STUDYTRACE_LOG_LEVEL || 'info').toLowerCase()
  return Object.prototype.hasOwnProperty.call(LEVELS, raw) ? LEVELS[raw] : LEVELS.info
}

let threshold = resolveThreshold()

/** 允许测试与运行时调整阈值 */
function setLogLevel(level) {
  if (Object.prototype.hasOwnProperty.call(LEVELS, level)) threshold = LEVELS[level]
}

/**
 * 当前请求的 requestId。
 *
 * **2026-12-05 修正**：最初实现是模块级单值（`setRequestId(id)`），
 * 但 Node 服务是并发的——请求 A 设了 id，请求 B 紧接着设另一个，
 * A 后续的日志就会带上 B 的 id。串号比没有 id 更糟（会误导排查）。
 *
 * 改用 AsyncLocalStorage：每个请求的异步上下文独立持有自己的 id，
 * 无需在每个 log 调用点手动传参。
 */
const { AsyncLocalStorage } = require('node:async_hooks')
const requestContext = new AsyncLocalStorage()

/**
 * 在一个请求的整个异步生命周期内绑定 requestId。
 * 用法（index.js 的请求 ID 中间件）：
 *   app.use((req, res, next) => requestContext.run({ requestId: req.id }, next))
 */
function runWithRequestId(requestId, fn) {
  return requestContext.run({ requestId }, fn)
}

function getRequestId() {
  return requestContext.getStore()?.requestId || null
}

/** 兼容旧接口名：仅在当前异步上下文内生效（不再是全局单值） */
function setRequestId(id) {
  const store = requestContext.getStore()
  if (store) store.requestId = id || null
}

/**
 * 剥掉日志里可能出现的敏感片段。
 *
 * 覆盖：
 *   - sk-xxx 形式的 API Key（含 DeepSeek / OpenAI 风格）
 *   - Bearer token
 *   - data:image/...;base64,xxxx 这类内联图片
 *   - 裸的超长 base64 块（>120 字符且几乎无空格）
 *
 * 不做全文正则匹配业务字段（如题干），那需要语义判断，超出日志层职责。
 */
function redact(value) {
  if (value == null) return value
  if (typeof value !== 'string') return value
  let out = value
  out = out.replace(/\bsk-[A-Za-z0-9_-]{8,}/g, 'sk-<redacted>')
  // 保留原文的 Bearer 大小写：正则带 /i 但替换串不能写死大写，
  // 否则 'bearer xyz' 会被改成 'Bearer <redacted>'——日志内容被悄悄改写。
  out = out.replace(/\b(Bearer)\s+[A-Za-z0-9._-]{8,}/gi, (m, kw) => `${kw} <redacted>`)
  out = out.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]{16,}/g, 'data:image/<redacted>')
  // 裸 base64 长块：连续 120+ 个 base64 字符。
  // 前面不能要求 \b ——「payload=AAAA…」里 = 与 A 之间没有单词边界。
  // 字符类里也**不能**含 =：payload= 的那个 = 会被算进长块，连前缀一起吃掉。
  // = 只作为 base64 末尾的填充位出现，单独允许在结尾。
  out = out.replace(/[A-Za-z0-9+/]{120,}={0,2}/g, '<base64-redacted>')
  return out
}

function stringifyExtra(extra) {
  if (extra === undefined) return ''
  if (typeof extra === 'string') return ' ' + redact(extra)
  try {
    const json = JSON.stringify(extra)
    return json === undefined ? '' : ' ' + redact(json)
  } catch (_err) {
    // 循环引用 / BigInt 等无法序列化：不因此让日志调用抛错
    return ' [unserializable]'
  }
}

function emit(level, tag, message, extra) {
  if (LEVELS[level] > threshold) return
  const parts = [new Date().toISOString(), level.toUpperCase().padEnd(5)]
  const rid = getRequestId()
  if (rid) parts.push(`[${rid}]`)
  if (tag) parts.push(`[${tag}]`)
  parts.push(redact(String(message)))
  const line = parts.join(' ') + stringifyExtra(extra)
  const sink = level === 'error' ? console.error : level === 'warn' ? console.warn : console.log
  sink(line)
}

/**
 * 创建带固定 tag 的 logger。
 * @param {string} tag 模块名（如 'KeyPool' / '/ai/scan'）
 */
function createLogger(tag) {
  return {
    error: (msg, extra) => emit('error', tag, msg, extra),
    warn: (msg, extra) => emit('warn', tag, msg, extra),
    info: (msg, extra) => emit('info', tag, msg, extra),
    debug: (msg, extra) => emit('debug', tag, msg, extra),
  }
}

module.exports = {
  createLogger,
  redact,
  setLogLevel,
  runWithRequestId,
  setRequestId,
  getRequestId,
  LEVELS,
}
