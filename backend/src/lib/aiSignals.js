/**
 * AI 调用的错误类型与取消信号（2026-12-05 从 lib/deepseek.js 抽出）
 *
 * 抽出范围：统一截止时间常量、取消原因常量、abortedError / busyError
 * 两个错误构造器、requestSignal（HTTP 请求取消信号）、raceWithSignal
 * （把不理会 signal 的 promise 纳入取消）。
 *
 * 不含 sleep / acquirePermit：那两个属于并发控制，依赖全局 aiSemaphore，
 * 留在 deepseek.js。
 *
 * 行为与抽出前完全一致：错误 name/code/status 固定值、截止时间默认值 170s
 * 与可调范围（1000–600000）、requestSignal 不加 unref 的理由、
 * raceWithSignal 的 settled 去重逻辑全部原样保留。
 */
const { normalizeBoundedInteger } = require('../utils/aiLimits.js')

// ==================== 统一截止时间与取消信号（ST-AUD-008）====================
/**
 * 统一截止时间：默认 170s，小于 index.js connect-timeout 的 180s，
 * 让业务层先于连接层停手（客户端断开或到点后撤销排队项、停止后续轮次）。
 * 可用 AI_REQUEST_DEADLINE_MS 收紧。
 */
const REQUEST_DEADLINE_MS = normalizeBoundedInteger(process.env.AI_REQUEST_DEADLINE_MS, 170000, 1000, 600000)

/** 取消原因（作为 AbortController 的 reason 传递） */
const CANCEL_CLIENT = 'client'
const CANCEL_DEADLINE = 'deadline'

/** 取消错误：name/code 固定，便于调用方与 axios 的 CanceledError 区分 */
function abortedError(reason) {
  const err = new Error(
    reason === CANCEL_DEADLINE ? 'AI 请求超出统一截止时间，已取消' : '客户端已断开，请求已取消'
  )
  err.name = 'AbortError'
  err.code = 'AI_ABORTED'
  return err
}

/** 排队预算拒绝：code 固定为 AI_BUSY，路由据此返回 429（不重试、不进冷却） */
function busyError(message = 'AI 服务当前排队已满，请稍后重试') {
  const err = new Error(message)
  err.status = 429
  err.code = 'AI_BUSY'
  return err
}

/**
 * 为一次 HTTP 请求创建取消信号：
 * - 客户端断开（响应未正常结束就 close）→ abort('client')
 * - 到达统一截止时间 → abort('deadline')
 * 正常结束的响应（writableFinished）不触发取消。
 */
function requestSignal(_req, res, { deadlineMs = REQUEST_DEADLINE_MS } = {}) {
  const controller = new AbortController()
  // 不加 unref（ST-P0-06 复核项 2）：这是一个「必须能触发」的截止定时器。
  // unref 后若事件循环里再无其它 ref 句柄，Node 直接退出、abort 永不触发；
  // 若上层正 await 一个忽略 signal 的上游 promise，就会变成不可结算的悬挂。
  // 正常路径由 finish/close/abort 三个钩子 clearTimeout，不会拖住进程退出。
  //
  // deadlineMs 可注入：让「到期即 abort」这条路径能在毫秒级被测试断言，
  // 不必真的等满 170s 默认值。
  const timer = setTimeout(() => controller.abort(CANCEL_DEADLINE), Math.max(1, deadlineMs))
  const stopTimer = () => clearTimeout(timer)
  res.on('finish', stopTimer)
  res.on('close', () => {
    stopTimer()
    if (!res.writableFinished) controller.abort(CANCEL_CLIENT)
  })
  controller.signal.addEventListener('abort', stopTimer, { once: true })
  return controller.signal
}

/**
 * 把「不一定理会 signal 的异步操作」也纳入取消：中断即抛取消错误，
 * 底层 promise 的后续结果被丢弃（已挂处理函数，不会变成 unhandledRejection）。
 */
function raceWithSignal(promise, signal) {
  if (!signal) return promise
  if (signal.aborted) return Promise.reject(abortedError(signal.reason))
  return new Promise((resolve, reject) => {
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      reject(abortedError(signal.reason))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (err) => {
        if (settled) return
        settled = true
        signal.removeEventListener('abort', onAbort)
        reject(err)
      }
    )
  })
}

module.exports = {
  REQUEST_DEADLINE_MS,
  CANCEL_CLIENT,
  CANCEL_DEADLINE,
  abortedError,
  busyError,
  requestSignal,
  raceWithSignal,
}
