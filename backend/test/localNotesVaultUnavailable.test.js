/**
 * NCL-37 — vault 已配置但不可用时，列表接口不能返回「200 + 空数组」
 *
 * 原状：`!getVaultPath() || !ensureDir()` 合并成一个分支，两种完全不同的情况
 * （本地模式未启用 / vault 路径坏了）都返回 success:true + data:[]。
 * 前端据此渲染「你还没有笔记」，用户会以为数据丢了。
 *
 * 修复后的契约：
 *   - 未配置 vault → 200 + localModeAvailable:false（本地模式本就不可用）
 *   - 配置了但目录不可用 → 503 VAULT_UNAVAILABLE
 */
const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const express = require('express')

// 指向一个确定不存在的目录：ensureDir 会因 vault 根不存在而返回 false
const MISSING_VAULT = path.join(os.tmpdir(), `st-vault-missing-${process.pid}-${Date.now()}`)
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'st-vault-503-'))

function stubConfig(vaultPath) {
  const configModuleId = require.resolve('../src/routes/config.js')
  const previous = require.cache[configModuleId]
  require.cache[configModuleId] = {
    id: configModuleId,
    filename: configModuleId,
    loaded: true,
    exports: { getVaultPath: () => vaultPath },
  }
  const localNotesModuleId = require.resolve('../src/routes/local-notes.js')
  delete require.cache[localNotesModuleId]
  const router = require('../src/routes/local-notes.js')
  if (previous) require.cache[configModuleId] = previous
  else delete require.cache[configModuleId]
  return router
}

async function withServer(router, fn) {
  const app = express()
  app.use(express.json())
  app.use('/api/local-notes', router)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

after(() => {
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }) } catch { /* 清理失败不影响结论 */ }
})

test('vault 路径不存在 → 503 VAULT_UNAVAILABLE，而不是空列表', async () => {
  const router = stubConfig(MISSING_VAULT)
  await withServer(router, async (base) => {
    const res = await fetch(`${base}/api/local-notes`)
    assert.equal(res.status, 503)
    const body = await res.json()
    assert.equal(body.success, false)
    assert.equal(body.code, 'VAULT_UNAVAILABLE')
    assert.equal(body.data, undefined, '故障时不应返回 data 数组')
  })
})

test('未配置 vault → 200 且显式标注 localModeAvailable:false', async () => {
  const router = stubConfig('')
  await withServer(router, async (base) => {
    const res = await fetch(`${base}/api/local-notes`)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.success, true)
    assert.deepEqual(body.data, [])
    assert.equal(body.localModeAvailable, false)
  })
})
