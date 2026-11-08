/**
 * requestDeadline — 请求截止定时器必须可结算（ST-P0-06 复核项 2）
 *
 * `requestSignal` 的截止定时器负责在 REQUEST_DEADLINE_MS 后 abort，
 * 让「上游永不响应」的请求有界失败。此前它带了 unref()：
 * 该定时器不计入事件循环存活，空循环下 Node 直接退出、abort 永不触发。
 *
 * 本文件验证：
 *   1) 截止时间到达后 signal 真的 abort，且 reason 是 CANCEL_DEADLINE；
 *   2) 响应正常结束（finish）后定时器被清掉，不会事后误 abort；
 *   3) 客户端提前断开（close 且未 writableFinished）走 client 取消；
 *   4) 忽略 signal 的上游 promise 经 raceWithSignal 也能有界失败，不悬挂。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')

const {
  requestSignal,
  raceWithSignal,
  CANCEL_DEADLINE,
  CANCEL_CLIENT,
} = require('../src/lib/deepseek.js')

/** 测试用短截止时间：真实默认 170s，绝不能真等 */
const TEST_DEADLINE_MS = 80

/** 最小 res 桩：只需要 on/emit/writableFinished */
function makeRes() {
  const res = new EventEmitter()
  res.writableFinished = false
  return res
}

test('截止时间到达时 abort，reason 为 deadline', async () => {
  const res = makeRes()
  const signal = requestSignal({}, res, { deadlineMs: TEST_DEADLINE_MS })
  assert.equal(signal.aborted, false)

  await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
  assert.equal(signal.aborted, true)
  assert.equal(signal.reason, CANCEL_DEADLINE)
  res.emit('finish')
}, { timeout: 5000 })

test('响应正常结束（finish）后不再触发截止 abort', async () => {
  const res = makeRes()
  const signal = requestSignal({}, res, { deadlineMs: TEST_DEADLINE_MS })
  res.writableFinished = true
  res.emit('finish')
  // 等到原截止时间之后，确认没有被误 abort
  await new Promise((resolve) => setTimeout(resolve, TEST_DEADLINE_MS + 120))
  assert.equal(signal.aborted, false, '正常结束的请求不应在事后被 abort')
})

test('客户端提前断开走 client 取消', () => {
  const res = makeRes()
  const signal = requestSignal({}, res, { deadlineMs: TEST_DEADLINE_MS })
  res.emit('close') // writableFinished 仍为 false
  assert.equal(signal.aborted, true)
  assert.equal(signal.reason, CANCEL_CLIENT)
})

test('忽略 signal 的上游 promise 经 raceWithSignal 有界失败，不悬挂', async () => {
  const res = makeRes()
  const signal = requestSignal({}, res, { deadlineMs: TEST_DEADLINE_MS })
  const started = Date.now()
  await assert.rejects(
    raceWithSignal(new Promise(() => {}), signal),
    (err) => {
      assert.equal(err.code, 'AI_ABORTED')
      assert.equal(err.name, 'AbortError')
      return true
    }
  )
  const elapsed = Date.now() - started
  assert.ok(elapsed < 3000, '应在截止预算内结算，实际 ' + elapsed + 'ms')
  res.emit('finish')
}, { timeout: 5000 })