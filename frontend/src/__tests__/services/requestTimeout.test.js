/**
 * 请求超时分层 — 前端不得比后端更早放弃
 *
 * 背景（GPT 复核阻断）：apiClient 曾对全部请求设 15s 超时，而 AI 路由允许跑到
 * backend/src/routes/ai.js:138 REQUEST_DEADLINE_MS（默认 170000），单次上游 120000
 * （:559 keyPool.acquire(120000)）。费曼评估 / 评分 / 试卷 / 扫描这类正常长请求
 * 会在前端被提前取消，用户看到「失败」而后端仍在算。
 *
 * 锁定行为：
 * 1. AI 请求用 AI_TIMEOUT_MS（180s），20s 时绝不能被中断；
 * 2. 到点按 TimeoutError 中止，message 带具体毫秒数；
 * 3. 用户取消（AbortController）按 AbortError 中止，与超时可区分；
 * 4. 普通本地接口仍是 15s 短超时，不能因为 AI 放宽而一起变长。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('../../lib/supabase.js', () => ({ getAuthHeader: vi.fn(async () => ({})) }))

import apiClient, {
  DEFAULT_TIMEOUT_MS,
  AI_TIMEOUT_MS,
  createTimeoutSignal,
  combineAbortSignals,
} from '../../services/apiClient.js'
import { aiClient } from '../../services/aiClient.js'

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => 'application/json' },
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

/** 像真 fetch 一样响应中止：signal 中止时 rejct(signal.reason)，否则一直挂着 */
function installAbortAwareFetch() {
  const fetchMock = vi.fn((url, init = {}) => new Promise((resolve, reject) => {
    const signal = init.signal
    const timer = setTimeout(() => resolve(jsonResponse(200, { ok: true })), 60 * 60 * 1000)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    if (signal?.aborted) onAbort()
    else signal?.addEventListener('abort', onAbort, { once: true })
  }))
  global.fetch = fetchMock
  return fetchMock
}

/** 等一帧微任务后判断 promise 是否仍未落定 */
async function settledState(promise) {
  const settled = promise.then(() => 'resolved', () => 'rejected')
  return Promise.race([settled, Promise.resolve('pending')])
}

describe('请求超时分层', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    installAbortAwareFetch()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    delete global.fetch
  })

  it('常量约束：AI 超时盖住后端 170s 预算，本地仍为 15s', () => {
    expect(DEFAULT_TIMEOUT_MS).toBe(15000)
    expect(AI_TIMEOUT_MS).toBeGreaterThan(170000)
    expect(AI_TIMEOUT_MS).toBeGreaterThan(DEFAULT_TIMEOUT_MS)
  })

  it('AI 请求跑到 20 秒仍不中断（后端正在算）', async () => {
    const promise = aiClient.feynmanReview({ question: '什么是熵' })
    const settled = promise.then(() => 'resolved', (error) => error)

    await vi.advanceTimersByTimeAsync(20000)
    expect(await settledState(settled)).toBe('pending')

    // 收尾：推进到统一的 AI 超时点，保证没有悬挂定时器
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS - 20000)
    const error = await settled
    expect(error.name).toBe('TimeoutError')
  })

  it('AI 请求到 180s 才按 TimeoutError 中止，message 带毫秒数', async () => {
    const promise = aiClient.generateExam({ subject: '数学' })
    const settled = promise.then(() => 'resolved', (error) => error)

    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS - 1)
    expect(await settledState(settled)).toBe('pending')

    await vi.advanceTimersByTimeAsync(1)
    const error = await settled
    expect(error.name).toBe('TimeoutError')
    expect(error.message).toContain(String(AI_TIMEOUT_MS))
  })

  it('用户取消立刻中止，原因是 AbortError，与 TimeoutError 可区分', async () => {
    const controller = new AbortController()
    const promise = aiClient.wrongAnswer({ images: ['a'] }, { signal: controller.signal })
    const settled = promise.then(() => 'resolved', (error) => error)

    await vi.advanceTimersByTimeAsync(5000)
    expect(await settledState(settled)).toBe('pending')

    controller.abort()
    const error = await settled
    expect(error.name).toBe('AbortError')
    expect(error.name).not.toBe('TimeoutError')
    // 取消已经生效：之后再推进 180s，原因仍必须是 AbortError，不能被超时覆盖
    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS)
    expect((await promise.catch((reason) => reason)).name).toBe('AbortError')
  })

  it('普通本地接口仍是 15s 短超时', async () => {
    const { localNotesApi } = await import('../../services/apiClient.js')
    const promise = localNotesApi.list()
    const settled = promise.then(() => 'resolved', (error) => error)

    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1)
    expect(await settledState(settled)).toBe('pending')

    await vi.advanceTimersByTimeAsync(1)
    const error = await settled
    expect(error.name).toBe('TimeoutError')
    expect(error.message).toContain(String(DEFAULT_TIMEOUT_MS))
  })

  it('调用方可用 timeoutMs 覆盖，Infinity 表示不设超时', async () => {
    const promise = apiClient.get('/health', { timeoutMs: Infinity })
    const settled = promise.then(() => 'resolved', (error) => error)

    await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS * 2)
    expect(await settledState(settled)).toBe('pending')
  })

  it('createTimeoutSignal 与 combineAbortSignals 的原因不互相污染', async () => {
    const timeout = createTimeoutSignal(1000)
    const signal = combineAbortSignals([undefined, timeout.signal])
    if (typeof AbortSignal.any !== 'function') {
      expect(signal).toBeInstanceOf(AbortSignal)
    }
    await vi.advanceTimersByTimeAsync(1000)
    expect(signal.aborted).toBe(true)
    expect(signal.reason.name).toBe('TimeoutError')
    timeout.cleanup()

    const user = new AbortController()
    const merged = combineAbortSignals([user.signal, undefined])
    user.abort()
    expect(merged.reason.name).toBe('AbortError')
  })
})
