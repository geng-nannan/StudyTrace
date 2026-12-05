/**
 * KeyPool —— 并发 API Key 池化管理（2026-12-05 从 lib/deepseek.js 抽出）
 *
 * 抽出的原因：deepseek.js 原本 934 行塞了 7 个独立职责（错误类型、截止信号、
 * 并发信号量、响应缓存、请求去重、KeyPool、并行拆分）。KeyPool 是其中
 * 边界最清晰的一个——自包含 class、无 HTTP 依赖、只被 callDeepSeek 与
 * 少量测试引用，所以作为拆分的第一步。
 *
 * 依赖注入：LIMITS / abortedError / busyError 原本是 deepseek.js 里的模块级
 * 标识符。这里改为由工厂函数注入，避免 lib/keyPool.js 反向依赖 deepseek.js
 * （那会形成循环依赖，也是架构守卫明令禁止的方向）。
 *
 * 行为保持不变：构造函数签名、acquire/release/markFailed/resetAll 的语义、
 * 排队上限、冷却退避曲线、unref 定时器全部与抽出前一致。
 */

/**
 * @param {Object} deps
 * @param {{ concurrency: { maxQueue: number } }} deps.LIMITS 并发预算（排队上限取自这里）
 * @param {(reason?: any) => Error} deps.abortedError 构造「已中止」错误
 * @param {(message?: string) => Error} deps.busyError   构造「排队已满」错误
 * @returns {typeof KeyPool}
 */
const { createLogger } = require('../utils/logger.js')

function createKeyPool({ LIMITS, abortedError, busyError }) {
  const log = createLogger('KeyPool')
  return class KeyPool {
    constructor(keys, { maxQueue = LIMITS.concurrency.maxQueue } = {}) {
      // 每个 slot 记录 Key 信息 + 是否正在使用
      this.slots = keys.map(k => ({
        ...k,
        busy: false,
        failures: 0,      // 连续失败计数
        cooldownUntil: 0, // 冷却到何时（时间戳）
      }))
      this.waitQueue = [] // 等待队列：{ resolve, reject, timeout, cleanup }
      this.nextIndex = 0  // round-robin 指针
      this._wakeTimer = null // 冷却到期唤醒定时器（NCL-04）
      // 排队上限与全局预算同一份 AI_MAX_QUEUE（ST-AUD-007）：
      // 队列满时立即拒绝，而不是无上限排队挂满整个 acquire 超时。
      this.maxQueue = maxQueue
    }

    get total() { return this.slots.length }
    get available() { return this.slots.filter(s => !s.busy && Date.now() > s.cooldownUntil).length }

    /** 获取一个可用 Key，没有则排队等待（队列满或被取消时立即失败） */
    async acquire(timeoutMs = 60000, signal = null) {
      const now = Date.now()

      // 找第一个空闲且不在冷却中的 slot
      for (let i = 0; i < this.slots.length; i++) {
        // round-robin：从上次分配的下一个开始找
        const idx = (this.nextIndex + i) % this.slots.length
        const slot = this.slots[idx]
        if (!slot.busy && now > slot.cooldownUntil) {
          slot.busy = true
          this.nextIndex = (idx + 1) % this.slots.length
          log.info(`分配 ${slot.label}（剩余可用: ${this.available}）`)
          return slot
        }
      }
      if (signal?.aborted) throw abortedError(signal.reason)

      // 所有 Key 都忙或冷却中，排队等待
      if (this.waitQueue.length >= this.maxQueue) {
        log.warn(`排队已满（上限 ${this.maxQueue}），拒绝新请求`)
        throw busyError('AI 服务当前排队已满，请稍后重试')
      }
      log.info(`所有 ${this.total} 个 Key 均繁忙，排队等待...`)
      return new Promise((resolve, reject) => {
        const entry = { resolve, reject }
        const removeFromQueue = () => {
          const i = this.waitQueue.indexOf(entry)
          if (i >= 0) this.waitQueue.splice(i, 1)
        }
        entry.cleanup = () => {
          if (entry.timeout) clearTimeout(entry.timeout)
          if (entry.onAbort && signal) signal.removeEventListener('abort', entry.onAbort)
        }
        this.waitQueue.push(entry)
        // 入队时若有 Key 正在冷却，按最早到期时间安排唤醒：
        // 否则只能等 release/markFailed 顺带触发，全部冷却时要白等到 120s 超时（NCL-04）
        this._scheduleCooldownWake()

        // 超时处理
        if (timeoutMs > 0) {
          entry.timeout = setTimeout(() => {
            removeFromQueue()
            reject(new Error('所有 API Key 均繁忙，等待超时'))
          }, timeoutMs)
        }

        // 客户端断开/截止时间到点：撤销排队项
        if (signal) {
          entry.onAbort = () => {
            removeFromQueue()
            entry.cleanup()
            reject(abortedError(signal.reason))
          }
          signal.addEventListener('abort', entry.onAbort, { once: true })
        }
      })
    }

    /** 释放 Key 回池 */
    release(slot, success = true) {
      slot.busy = false
      if (success) {
        slot.failures = 0 // 成功后重置失败计数
      }
      log.info(`释放 ${slot.label}（剩余可用: ${this.available}）`)

      // 唤醒等待队列中的下一个请求
      this._wakeNext()
    }

    /** 标记 Key 失败，触发冷却 */
    markFailed(slot, isRateLimit = false) {
      slot.busy = false
      slot.failures++
      const backoff = isRateLimit
        ? Math.min(5000 * Math.pow(2, slot.failures - 1), 60000) // 限流：5s→10s→20s→40s→60s
        : Math.min(2000 * slot.failures, 15000)                  // 其他错误：2s→4s→8s→15s
      slot.cooldownUntil = Date.now() + backoff
      log.warn(`${slot.label} 进入冷却 ${backoff}ms（连续失败 ${slot.failures} 次）`)
      this._wakeNext()
    }

    _wakeNext() {
      if (this.waitQueue.length === 0) return
      const now = Date.now()
      // 找空闲 slot
      const freeSlot = this.slots.find(s => !s.busy && now > s.cooldownUntil)
      if (!freeSlot) {
        // 没有可用 slot 但有人在冷却：到点再试，别等调用方的 120s 超时
        this._scheduleCooldownWake()
        return
      }

      const entry = this.waitQueue.shift()
      if (entry.cleanup) entry.cleanup()
      else if (entry.timeout) clearTimeout(entry.timeout)
      freeSlot.busy = true
      log.info(`唤醒排队请求，分配 ${freeSlot.label}`)
      entry.resolve(freeSlot)
    }

    /**
     * 在最早一次冷却到期时唤醒排队者（NCL-04）。
     * 只安排一个定时器，重复调用会重置；没有排队者或没有冷却中的 slot 时不做任何事。
     * unref() 避免定时器把进程吊住（测试与服务优雅退出都不该被它阻塞）。
     *
     * 注意 unref 的副作用（2026-12-05 实测）：事件循环若没有其它 ref 句柄，
     * Node 会直接跳过这个定时器——测试里 80ms 的冷却被跳过、一路等到
     * acquire 的 5000ms 超时（elapsed=5007ms）。测试需自己撑住事件循环。
     */
    _scheduleCooldownWake() {
      if (this.waitQueue.length === 0) return
      if (this._wakeTimer) {
        clearTimeout(this._wakeTimer)
        this._wakeTimer = null
      }
      const now = Date.now()
      const cooling = this.slots.filter(s => !s.busy && s.cooldownUntil > now)
      if (cooling.length === 0) return
      const nextAt = Math.min(...cooling.map(s => s.cooldownUntil))
      this._wakeTimer = setTimeout(() => {
        this._wakeTimer = null
        this._wakeNext()
      }, Math.max(0, nextAt - now) + 1)
      if (typeof this._wakeTimer.unref === 'function') this._wakeTimer.unref()
    }

    /** 重置所有冷却（用于手动恢复） */
    resetAll() {
      this.slots.forEach(s => {
        s.busy = false
        s.failures = 0
        s.cooldownUntil = 0
      })
      if (this._wakeTimer) {
        clearTimeout(this._wakeTimer)
        this._wakeTimer = null
      }
      this._wakeNext()
    }
  }
}

module.exports = { createKeyPool }
