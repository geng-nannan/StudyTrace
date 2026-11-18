const axios = require('axios')
// 不在路由模块里加载 .env：被测试 require 时会读到仓库里的真实密钥文件（C-02）。
// 真实启动由 src/index.js 在 require 本模块之前完成 dotenv 加载。

const DEEPSEEK_API_URL = process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com'
/** 统一目标模型：所有 AI 功能（含错题图片识别）都走这一个模型 */
const UNIFIED_MODEL = 'deepseek-flash'
// 仅用于诊断：误设不得改变实际上游路由，请求恒用 UNIFIED_MODEL（C-01）
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || UNIFIED_MODEL

/**
 * 模型配置诊断：环境变量把模型指到非统一目标时，健康检查必须降级告警，
 * 不能让「所有 AI 统一走 Flash」的验收在配置漂移下静默通过。
 */
function modelConfigWarning() {
  if (DEEPSEEK_MODEL === UNIFIED_MODEL) return null
  return {
    code: 'MODEL_CONFIG_MISMATCH',
    message: `DEEPSEEK_MODEL=${DEEPSEEK_MODEL} 与统一目标 ${UNIFIED_MODEL} 不一致`,
    hint: `请在 backend/.env 设置 DEEPSEEK_MODEL=${UNIFIED_MODEL} 后重启后端（旧模型名已退役）`,
  }
}
const { normalizeRequestOptions, parallelBranchBudget } = require('../utils/aiPolicy.js')
const { LIMITS, hashRequest, AiSemaphore, normalizeBoundedInteger, normalizeMaxRetries } = require('../utils/aiLimits.js')
const { safeErrorSummary } = require('../utils/errorResponse.js')

// ==================== 全局并发信号量（ST-SEC-003） ====================
const aiSemaphore = new AiSemaphore()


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

/** 可被取消的等待：取消时立即抛出，不占着并发名额干等 */
function sleep(ms, signal) {
  if (signal?.aborted) return Promise.reject(abortedError(signal.reason))
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      cleanup()
      reject(abortedError(signal.reason))
    }
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    if (typeof timer.unref === 'function') timer.unref()
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * 申请全局并发许可（ST-AUD-007：所有实际上游调用都必须经过这一层）。
 * 队列满 → busyError（立即 429，不进模型调用）；
 * 排队期间被取消 → 撤销排队项，并把可能到手的名额立即让回（不泄漏许可）。
 */
async function acquirePermit(signal) {
  // tryAcquire 有名额时同步返回许可对象，排队时返回 Promise —— 这里统一成 Promise
  const pending = Promise.resolve(aiSemaphore.tryAcquire())
  if (signal?.aborted) {
    pending.then((permit) => { if (permit.ok) permit.release() })
    throw abortedError(signal.reason)
  }
  if (!signal) return await pending
  return await new Promise((resolve, reject) => {
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      reject(abortedError(signal.reason))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    pending.then(
      (permit) => {
        if (settled) {
          // 已取消：名额让回队列，交给下一个等待者
          if (permit.ok) permit.release()
          return
        }
        settled = true
        signal.removeEventListener('abort', onAbort)
        resolve(permit)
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

// ==================== AI 响应缓存（减少重复请求）====================
// 安全整改（ST-SEC-003）：Key 为规范化请求的 SHA-256（不保留原文/Base64），
// 含图片的请求一律不缓存；缓存有 TTL、条数与总字节上限。
const aiCache = new Map()
const CACHE_TTL = LIMITS.cacheTtlMs

/** 消息中是否包含图片（多模态 content 数组含 image_url） */
function messagesContainImages(messages) {
  try {
    const raw = JSON.stringify(messages)
    return raw.includes('"image_url"')
  } catch (_err) {
    return true // 无法判定时按含敏感内容处理，不缓存
  }
}

function getCachedResponse(messages) {
  const key = hashRequest(messages)
  const cached = aiCache.get(key)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    console.log('[AI Cache] 命中缓存，直接返回')
    return cached.response
  }
  // 过期则删除
  if (cached) {
    aiCache.delete(key)
  }
  return null
}

function setCacheResponse(messages, response) {
  const key = hashRequest(messages)
  let sizeBytes = 0
  try {
    sizeBytes = Buffer.byteLength(JSON.stringify(response) || '', 'utf8')
  } catch (_err) {
    return // 不可序列化的响应不缓存
  }
  if (sizeBytes > LIMITS.cacheMaxBytes) return // 单条超上限不缓存
  aiCache.set(key, { response, timestamp: Date.now(), sizeBytes })
  // 淘汰：先按条数，再按总字节
  while (aiCache.size > LIMITS.cacheMaxEntries) {
    aiCache.delete(aiCache.keys().next().value)
  }
  let totalBytes = 0
  for (const entry of aiCache.values()) totalBytes += entry.sizeBytes || 0
  while (totalBytes > LIMITS.cacheMaxBytes && aiCache.size > 1) {
    const oldest = aiCache.keys().next().value
    const evicted = aiCache.get(oldest)
    totalBytes -= evicted?.sizeBytes || 0
    aiCache.delete(oldest)
  }
}

/**
 * 让某次请求的缓存失效（只删这一条 key）。
 *
 * 为什么需要：缓存写入发生在 callDeepSeekWithDedupe 的 then 里，早于路由的
 * JSON 解析与结构校验。模型偶发返回不可解析内容时，坏响应会留在缓存里，
 * 用户不改输入点重试会命中同一份坏内容，10 分钟内必然再次失败。
 *
 * 约束：用与读写缓存**完全同一份** messages 计算 hash；不动 TTL、容量、
 * 去重语义与 key 生成方式，也不做全量清空。
 */
function invalidateCachedResponse(messages) {
  try {
    aiCache.delete(hashRequest(messages))
  } catch (_err) {
    // 失效失败不应影响错误响应本身
  }
}

// ==================== 请求去重（防止同一请求并发）====================
// 去重条目按「订阅者」管理取消（ST-AUD-008）：一个客户端退出不得取消别人的任务，
// 只有全部订阅者都退出，才真正撤销这次共享的上游调用与排队项。
const pendingRequests = new Map()

/** 订阅一个在途调用：自身被取消只影响自己 */
async function subscribeToPending(entry, signal) {
  entry.subscribers += 1
  try {
    return await raceWithSignal(entry.promise, signal)
  } finally {
    entry.subscribers -= 1
    // 无人订阅：撤销上游调用（已结束则 abort 无副作用）
    if (entry.subscribers <= 0) entry.controller.abort(CANCEL_CLIENT)
  }
}

async function callDeepSeekWithDedupe(messages, options = {}) {
  const cacheKey = hashRequest(messages)
  const sensitive = messagesContainImages(messages)
  const signal = options.signal || null

  // 检查缓存（含图片的请求不读不写）
  if (!sensitive) {
    const cached = getCachedResponse(messages)
    if (cached) return cached

    // 检查是否已有相同的请求在进行中
    const existing = pendingRequests.get(cacheKey)
    if (existing) {
      console.log('[AI Dedupe] 等待进行中的相同请求...')
      return await subscribeToPending(existing, signal)
    }
  }

  // 共享调用持有自己的控制器：并发/排队预算在 callDeepSeek 层统一申请（ST-AUD-007），
  // 订阅者共用同一份许可，不重复占用名额。
  const controller = new AbortController()
  const run = callDeepSeek(messages, { ...options, signal: controller.signal })
  const entry = { controller, subscribers: 0 }
  entry.promise = (sensitive
    ? run
    : run.then((response) => {
      setCacheResponse(messages, response)
      return response
    })
  ).finally(() => {
    pendingRequests.delete(cacheKey)
  })
  // 订阅者可能已全部取消：先挂一个空 catch，避免共享 promise 变成 unhandledRejection
  entry.promise.catch(() => {})

  // 仅对可缓存请求登记去重
  if (!sensitive) pendingRequests.set(cacheKey, entry)
  return await subscribeToPending(entry, signal)
}

// 加载所有 API Keys
// 兼容两种命名：优先 DEEPSEEK_API_KEY，回退 DEEPSEEK_API_KEY_1
const API_KEYS = []
const key1 = process.env.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY_1
if (key1) API_KEYS.push({ id: 'KEY1', key: key1, label: '主Key' })
// 仅加载非占位符的真实 Key
if (process.env.DEEPSEEK_API_KEY_2 && process.env.DEEPSEEK_API_KEY_2 !== 'sk-your-key-2') API_KEYS.push({ id: 'KEY2', key: process.env.DEEPSEEK_API_KEY_2, label: '副Key' })
if (process.env.DEEPSEEK_API_KEY_3 && process.env.DEEPSEEK_API_KEY_3 !== 'sk-your-key-3') API_KEYS.push({ id: 'KEY3', key: process.env.DEEPSEEK_API_KEY_3, label: 'Key3' })
if (process.env.DEEPSEEK_API_KEY_4 && process.env.DEEPSEEK_API_KEY_4 !== 'sk-your-key-4') API_KEYS.push({ id: 'KEY4', key: process.env.DEEPSEEK_API_KEY_4, label: 'Key4' })

// ==================== KeyPool：并发 Key 池化管理 ====================
class KeyPool {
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
        console.log(`[KeyPool] 分配 ${slot.label}（剩余可用: ${this.available}）`)
        return slot
      }
    }
    if (signal?.aborted) throw abortedError(signal.reason)

    // 所有 Key 都忙或冷却中，排队等待
    if (this.waitQueue.length >= this.maxQueue) {
      console.warn(`[KeyPool] 排队已满（上限 ${this.maxQueue}），拒绝新请求`)
      throw busyError('AI 服务当前排队已满，请稍后重试')
    }
    console.log(`[KeyPool] 所有 ${this.total} 个 Key 均繁忙，排队等待...`)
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
    console.log(`[KeyPool] 释放 ${slot.label}（剩余可用: ${this.available}）`)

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
    console.warn(`[KeyPool] ${slot.label} 进入冷却 ${backoff}ms（连续失败 ${slot.failures} 次）`)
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
    console.log(`[KeyPool] 唤醒排队请求，分配 ${freeSlot.label}`)
    entry.resolve(freeSlot)
  }

  /**
   * 在最早一次冷却到期时唤醒排队者（NCL-04）。
   * 只安排一个定时器，重复调用会重置；没有排队者或没有冷却中的 slot 时不做任何事。
   * unref() 避免定时器把进程吊住（测试与服务优雅退出都不该被它阻塞）。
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

const keyPool = new KeyPool(API_KEYS)
console.log(`[KeyPool] 初始化完成：${keyPool.total} 个 API Key 可用`)

/**
 * 调用 DeepSeek API（池化版本 — Key 用完即释放，允许并行）
 * - 从 KeyPool 获取 Key，用完释放
 * - 失败自动标记冷却 + 重试拿另一个 Key
 * - ST-AUD-007：并发/排队许可在这一层统一申请，所有实际调用（含多轮投票、
 *   评分重试、多 Key 并行分支、健康探测）都必然受同一份预算约束
 * - ST-AUD-008：接受 options.signal，客户端断开或到点即中止在途/排队中的调用，不重试
 */
async function callDeepSeek(messages, options = {}) {
  const signal = options.signal || null
  const policy = normalizeRequestOptions('default', options)
  const temperature = options.temperature ?? policy.temperature
  const max_tokens = policy.max_tokens
  // thinking 策略来自端点策略（经 normalizeRequestOptions 透传），未声明则随服务端默认
  const thinking = policy.thinking
  // 重试次数：默认每个 Key 一次；AI_UPSTREAM_MAX_RETRIES 可收紧。
  // 无效值（负数/非整数/垃圾）一律回退到默认，否则循环不执行会抛出 null（N-06）。
  const maxRetries = options.maxRetries ?? normalizeMaxRetries(process.env.AI_UPSTREAM_MAX_RETRIES, API_KEYS.length)
  // 统一模型：不接受调用方覆盖，也不受 DEEPSEEK_MODEL 影响——请求级不变量（C-01）
  const requestModel = UNIFIED_MODEL
  let lastError = null

  // 全局预算：满载且队列已满 → 快速 429；排队中被取消 → 撤销排队项
  const permit = await acquirePermit(signal)
  if (!permit.ok) throw busyError()

  try {
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      if (signal?.aborted) throw abortedError(signal.reason)
      let slot = null
      try {
        slot = await keyPool.acquire(120000, signal)
        const apiKey = slot.key

        const response = await raceWithSignal(axios.post(
          `${DEEPSEEK_API_URL}/chat/completions`,
          {
            model: requestModel,
            messages,
            temperature,
            max_tokens,
            ...(thinking ? { thinking: { type: thinking } } : {}),
          },
          {
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            timeout: LIMITS.upstreamTimeoutMs, // ST-SEC-003：从 300s 收紧（默认 120s，可用 AI_UPSTREAM_TIMEOUT_MS 覆盖）
            // P1-4：不跟随 3xx。跟随重定向会把带 Authorization 的请求头转到
            // Location 指向的主机，等于泄漏 API Key。
            maxRedirects: 0,
            ...(signal ? { signal } : {}), // ST-AUD-008：中断即断开在途连接
          }
        ), signal)

        keyPool.release(slot, true)
        slot = null // 已释放：避免后续异常路径二次释放
        return response.data.choices[0].message.content

      } catch (err) {
        // 客户端断开/截止时间到点：不是 Key 的错，不进冷却、不重试
        const canceled = Boolean(signal?.aborted) || err.code === 'AI_ABORTED'
        const status = err.response?.status
        const isRateLimit = status === 429
        const isAuthError = status === 401 || status === 403

        if (slot) {
          if (canceled) {
            keyPool.release(slot, false)
          } else if (isAuthError) {
            // 认证错误也使用退避策略，不永久跳过（可能是暂时性问题：
            // API Key 刚创建还未生效、网络代理问题、DeepSeek 服务波动等）
            const authCooldown = Math.min(30000 * Math.pow(2, slot.failures), 300000) // 30s→60s→2m→5m
            slot.busy = false
            slot.failures++
            slot.cooldownUntil = Date.now() + authCooldown
            console.warn(
              `[DeepSeek] ${slot.label} 认证失败（第 ${slot.failures} 次），` +
              `冷却 ${Math.round(authCooldown / 1000)}s 后重试`
            )
            if (slot.failures >= 3) {
              console.warn(
                `[DeepSeek] ${slot.label} 已连续 ${slot.failures} 次认证失败，` +
                `可能是 API Key 无效。请检查 backend/.env 中 DEEPSEEK_API_KEY_1 的值。`
              )
            }
          } else {
            keyPool.markFailed(slot, isRateLimit)
          }
          slot = null
        }

        if (canceled) throw abortedError(signal?.reason)
        lastError = err
        // 排队预算被拒：立即失败，不做无意义重试
        if (err.code === 'AI_BUSY') throw err
        if (attempt >= maxRetries) break

        // 等待后重试（取消时立即中断等待）
        const wait = isRateLimit ? 2000 * (attempt + 1) : 500 * (attempt + 1)
        await sleep(wait, signal)
      }
    }
  } finally {
    permit.release()
  }

  console.error('[DeepSeek] 所有 Key 均失败:', safeErrorSummary(lastError))
  // 永不抛出 null：调用方会读 err.message，抛 null 会让它在 catch 里二次抛错
  throw lastError instanceof Error ? lastError : new Error('所有 API Key 均失败，请检查 Key 配置与网络')
}

// ==================== 并行任务拆分：同时用两个 Key 加速大任务 ====================

/**
 * 并行生成知识图谱 — 拆成两个子任务，同时用两个 Key
 * 速度提升 ~40-50%
 */
async function parallelGenerateGraph(topic, signal = null) {
  const keyCount = keyPool.total
  if (keyCount < 2) {
    console.log('[Parallel] 单 Key 模式，使用普通生成')
    return null
  }

  // 🔥 三线并行模式（keyCount >= 3）
  if (keyCount >= 3) {
    console.log('[Parallel] 启动三 Key 并行图谱生成')

    const task1 = callDeepSeek([
      {
        role: 'system',
        content: `你的任务是为指定主题生成结构化的知识点数据。主题是：「${topic}」

请生成该主题的 8-12 个基础知识点（group=1）。这些知识点应该是该主题领域内的入门/核心概念，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"a1","label":"具体知识点名称","group":1}, ...],
  "links": [{"source":"a1","target":"a2","value":2}, ...]
}`
      },
      { role: 'user', content: `主题：「${topic}」—— 请生成该主题的基础概念（8-12个），id 用 a1~a15 格式。必须直接输出 JSON，不要任何解释。` }
    ], { max_tokens: parallelBranchBudget('generate-graph', 3), signal })

    const task2 = callDeepSeek([
      {
        role: 'system',
        content: `你的任务是为指定主题生成结构化的知识点数据。主题是：「${topic}」

请生成该主题的 8-12 个中等难度知识点（group=2）。这些知识点应该是该主题领域内的进阶概念，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"b1","label":"具体知识点名称","group":2}, ...],
  "links": [{"source":"b1","target":"b2","value":2}, ...]
}`
      },
      { role: 'user', content: `主题：「${topic}」—— 请生成该主题的中级知识点（8-12个），id 用 b1~b15 格式。必须直接输出 JSON，不要任何解释。` }
    ], { max_tokens: parallelBranchBudget('generate-graph', 3), signal })

    const task3 = callDeepSeek([
      {
        role: 'system',
        content: `你的任务是为指定主题生成结构化的知识点数据。主题是：「${topic}」

请生成该主题的 8-12 个高级或应用层面的知识点（group=3 或 4）。这些知识点应该是该主题领域内的高阶/前沿内容，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"c1","label":"具体知识点名称","group":3}, ...],
  "links": [{"source":"c1","target":"c2","value":2}, ...]
}`
      },
      { role: 'user', content: `主题：「${topic}」—— 请生成该主题的高级和应用知识点（8-12个），id 用 c1~c15 格式。必须直接输出 JSON，不要任何解释。` }
    ], { max_tokens: parallelBranchBudget('generate-graph', 3), signal })

    try {
      const [result1, result2, result3] = await Promise.all([task1, task2, task3])
      const json1 = extractJSON(result1)
      const json2 = extractJSON(result2)
      const json3 = extractJSON(result3)

      // 至少 2 个子任务成功即可合并
      const validJsons = [json1, json2, json3].filter(Boolean)
      if (validJsons.length < 2) {
        console.warn('[Parallel 3-Way] 子任务成功率不足，回退到单 Key')
        return validJsons[0] ? { nodes: validJsons[0].nodes, links: validJsons[0].links } : null
      }

      // 合并所有节点，重新分配统一 ID
      const allNodes = []
      validJsons.forEach(j => allNodes.push(...j.nodes))
      const idMap = {}
      allNodes.forEach((n, i) => {
        idMap[n.id] = String(i + 1)
        n._origId = n.id
        n.id = String(i + 1)
      })

      // 合并连线
      const linkSet = new Set()
      const uniqueLinks = []
      validJsons.forEach(j => {
        j.links.forEach(l => {
          const src = idMap[l.source] || l.source
          const tgt = idMap[l.target] || l.target
          const key = `${src}→${tgt}`
          if (!linkSet.has(key)) {
            linkSet.add(key)
            uniqueLinks.push({ source: src, target: tgt, value: l.value || 2 })
          }
        })
      })

      allNodes.forEach(n => delete n._origId)

      console.log(`[Parallel 3-Way] 图谱合并完成：${allNodes.length} 节点，${uniqueLinks.length} 连线（${validJsons.length}/3 子任务成功）`)
      return { nodes: allNodes, links: uniqueLinks }
    } catch (err) {
      console.warn('[Parallel 3-Way] 并行生成失败，回退到单 Key 模式:', safeErrorSummary(err))
      return null
    }
  }

  // 🔥 双线并行模式（keyCount == 2）
  console.log('[Parallel] 启动双 Key 并行图谱生成')

  const task1 = callDeepSeek([
    {
      role: 'system',
      content: `你的任务是为指定主题生成结构化的知识点数据。主题是：「${topic}」

请生成该主题的 15-25 个基础到中级难度知识点（group=1 或 2）。这些知识点应该是该主题领域内的核心概念，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"a1","label":"具体知识点名称","group":1}, ...],
  "links": [{"source":"a1","target":"a2","value":2}, ...]
}`
    },
    { role: 'user', content: `主题：「${topic}」—— 请生成该主题的基础和中级知识点（15-25个），id 用 a1~a30 格式。必须直接输出 JSON，不要任何解释。` }
  ], { max_tokens: parallelBranchBudget('generate-graph', 2), signal })

  const task2 = callDeepSeek([
    {
      role: 'system',
      content: `你的任务是为指定主题生成结构化的知识点数据。主题是：「${topic}」

请生成该主题的 15-25 个高级或应用层面的知识点（group=3 或 4）。这些知识点应该是该主题领域内的进阶内容，而非解释"知识图谱"这个词本身。

输出纯 JSON（不要任何额外文字）：
{
  "nodes": [{"id":"b1","label":"具体知识点名称","group":3}, ...],
  "links": [{"source":"b1","target":"b2","value":2}, ...]
}`
    },
    { role: 'user', content: `主题：「${topic}」—— 请生成该主题的高级和应用知识点（15-25个），id 用 b1~b30 格式。必须直接输出 JSON，不要任何解释。` }
  ], { max_tokens: parallelBranchBudget('generate-graph', 2), signal })

  try {
    const [result1, result2] = await Promise.all([task1, task2])
    const json1 = extractJSON(result1)
    const json2 = extractJSON(result2)

    if (!json1 || !json2) {
      console.warn('[Parallel] 其中一个子任务解析失败，回退到单结果')
      return json1 || json2 || null
    }

    const allNodes = [...json1.nodes, ...json2.nodes].map((n, i) => ({
      ...n,
      id: String(i + 1),
      _origId: n.id
    }))

    const idMap = {}
    allNodes.forEach(n => { idMap[n._origId] = n.id })

    const allLinks = [...json1.links, ...json2.links].map(l => ({
      source: idMap[l.source] || l.source,
      target: idMap[l.target] || l.target,
      value: l.value || 2
    }))

    const linkSet = new Set()
    const uniqueLinks = allLinks.filter(l => {
      const key = `${l.source}-${l.target}`
      if (linkSet.has(key)) return false
      linkSet.add(key)
      return true
    })

    allNodes.forEach(n => delete n._origId)

    console.log(`[Parallel] 图谱合并完成：${allNodes.length} 节点，${uniqueLinks.length} 连线`)
    return { nodes: allNodes, links: uniqueLinks }
  } catch (err) {
    console.warn('[Parallel] 并行生成失败，回退到单 Key 模式:', safeErrorSummary(err))
    return null
  }
}

/**
 * 并行生成闪卡 — 拆成两个子任务
 */
async function parallelGenerateFlashcards(noteTitle, noteContent, signal = null) {
  const keyCount = keyPool.total
  if (keyCount < 2) return null

  // 🔥 三线并行（keyCount >= 3）
  if (keyCount >= 3) {
    console.log(`[Parallel] 启动三 Key 并行闪卡生成`)

    // 按段落拆分成三等份
    const paragraphs = noteContent.split(/\n{2,}/).filter(p => p.trim().length > 20)
    const chunkSize = Math.max(1, Math.ceil(paragraphs.length / 3))
    const parts = [
      paragraphs.slice(0, chunkSize).join('\n\n'),
      paragraphs.slice(chunkSize, chunkSize * 2).join('\n\n'),
      paragraphs.slice(chunkSize * 2).join('\n\n'),
    ]

    const tasks = parts.map((content, i) => {
      const partLabel = ['前三分之一', '中间三分之一', '后三分之一'][i]
      if (!content.trim()) return null // 空段跳过

      return callDeepSeek([
        {
          role: 'system',
          content: `你是闪卡生成器。从笔记内容中提取 4-8 张闪卡，聚焦于${partLabel}的内容。
输出纯 JSON 数组：[{"front":"问题","back":"答案"},...]

如果该部分内容太短或没有实质信息，返回空数组 []。`
        },
        { role: 'user', content: `笔记：${noteTitle}\n\n${content}\n\n请从${partLabel}内容中生成闪卡。` }
      ], { max_tokens: parallelBranchBudget('flashcards', 3), signal })
    })

    try {
      const results = await Promise.all(tasks.filter(Boolean))
      const allCards = []
      results.forEach(r => {
        const cards = extractJSONArray(r) || []
        allCards.push(...cards)
      })

      // 去重
      const seen = new Set()
      const unique = allCards.filter(c => {
        const key = c.front?.trim()
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
      })

      console.log(`[Parallel 3-Way] 闪卡合并完成：${unique.length} 张（去重前 ${allCards.length}）`)
      return unique.length >= 6 ? unique : null
    } catch (err) {
      console.warn('[Parallel 3-Way] 并行闪卡生成失败:', safeErrorSummary(err))
      return null
    }
  }

  // 两路并行
  console.log(`[Parallel] 启动双路并行闪卡生成`)
  const fc2Budget = { max_tokens: parallelBranchBudget('flashcards', 2), signal }

  const task1 = callDeepSeek([
    {
      role: 'system',
      content: `你是闪卡生成器。从笔记内容中提取 6-12 张闪卡，覆盖前半部分的内容。
输出纯 JSON 数组：[{"front":"问题","back":"答案"},...]`
    },
    { role: 'user', content: `笔记：${noteTitle}\n\n${noteContent}\n\n请从前半部分内容中生成闪卡。` }
  ], fc2Budget)

  const task2 = callDeepSeek([
    {
      role: 'system',
      content: `你是闪卡生成器。从笔记内容中提取 6-12 张闪卡，覆盖后半部分的内容。
输出纯 JSON 数组：[{"front":"问题","back":"答案"},...]`
    },
    { role: 'user', content: `笔记：${noteTitle}\n\n${noteContent}\n\n请从后半部分内容中生成闪卡。` }
  ], fc2Budget)

  try {
    const [result1, result2] = await Promise.all([task1, task2])
    const cards1 = extractJSONArray(result1) || []
    const cards2 = extractJSONArray(result2) || []

    const allCards = [...cards1, ...cards2]
    const seen = new Set()
    const unique = allCards.filter(c => {
      const key = c.front?.trim()
      if (!key || seen.has(key)) return false
      seen.add(key)
      return true
    })

    console.log(`[Parallel] 闪卡合并完成：${unique.length} 张（去重前 ${allCards.length}）`)
    return unique.length >= 6 ? unique : null
  } catch (err) {
    console.warn('[Parallel] 并行闪卡生成失败:', safeErrorSummary(err))
    return null
  }
}

function extractJSON(text) {
  try {
    const match = text.match(/\{[\s\S]*\}/)
    return match ? JSON.parse(match[0]) : null
  } catch { return null }
}

function extractJSONArray(text) {
  try {
    const match = text.match(/\[[\s\S]*\]/)
    return match ? JSON.parse(match[0]) : null
  } catch { return null }
}


// 传输层对外暴露面：路由层与测试只从这里取，避免再次把限流/KeyPool 复制到调用点。
module.exports = {
  axios,
  DEEPSEEK_API_URL,
  UNIFIED_MODEL,
  DEEPSEEK_MODEL,
  modelConfigWarning,
  REQUEST_DEADLINE_MS,
  CANCEL_CLIENT,
  CANCEL_DEADLINE,
  abortedError,
  busyError,
  requestSignal,
  raceWithSignal,
  sleep,
  acquirePermit,
  extractJSON,
  extractJSONArray,
  invalidateCachedResponse,
  callDeepSeek,
  callDeepSeekWithDedupe,
  KeyPool,
  keyPool,
  API_KEYS,
  parallelGenerateGraph,
  parallelGenerateFlashcards,
}
