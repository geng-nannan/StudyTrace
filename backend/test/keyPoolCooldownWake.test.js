/**
 * NCL-04 — 全部 Key 冷却时，排队请求必须在冷却到期后醒来
 *
 * 原状：_wakeNext 只在 release / markFailed 时被调用，冷却到期没有任何定时器。
 * 若所有 Key 同时进入冷却，队列里的请求只能等到 acquire 的 120s 超时——
 * 哪怕 Key 2 秒后就能用。
 *
 * 修复后：markFailed / 入队 / _wakeNext 发现无空闲 slot 时，都会按「最早到期时间」
 * 安排一个 unref 定时器；resetAll 会清掉定时器并立即唤醒。
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')

// 导入即会构建全局 keyPool（读 .env），但不会发起任何上游调用
const { KeyPool } = require('../src/lib/deepseek.js')

const key = (id = 'K1') => ({ id, key: `sk-test-${id}`, label: `测试-${id}` })

test('冷却到期后自动唤醒，不等 acquire 超时', async () => {
  const pool = new KeyPool([key()])
  pool.slots[0].cooldownUntil = Date.now() + 80

  const started = Date.now()
  const slot = await pool.acquire(5000)
  const elapsed = Date.now() - started

  assert.equal(slot.label, '测试-K1')
  assert.ok(elapsed >= 60, `应至少等到冷却结束，实际 ${elapsed}ms`)
  assert.ok(elapsed < 1500, `不应等到 5000ms 超时，实际 ${elapsed}ms`)
  pool.release(slot)
})

test('resetAll 立即唤醒排队者并清理定时器', async () => {
  const pool = new KeyPool([key()])
  pool.slots[0].cooldownUntil = Date.now() + 60000

  const pending = pool.acquire(5000)
  const started = Date.now()
  setTimeout(() => pool.resetAll(), 20)
  const slot = await pending

  assert.equal(slot.label, '测试-K1')
  assert.ok(Date.now() - started < 1500, 'resetAll 后应立即分配')
  assert.equal(pool._wakeTimer, null, 'resetAll 后不应残留唤醒定时器')
  pool.release(slot)
})

test('多个 Key 全部冷却时按最早到期时间唤醒', async () => {
  const pool = new KeyPool([key('K1'), key('K2')])
  pool.slots[0].cooldownUntil = Date.now() + 400
  pool.slots[1].cooldownUntil = Date.now() + 60

  const started = Date.now()
  const slot = await pool.acquire(5000)
  const elapsed = Date.now() - started

  assert.equal(slot.label, '测试-K2', '应优先使用最早解除冷却的 Key')
  assert.ok(elapsed < 1000, `实际等待 ${elapsed}ms`)
  pool.release(slot)
})
