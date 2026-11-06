/**
 * config 路由的坏文件隔离不变量（缺口反馈 3）
 *
 * 两条底线：
 *   1) 坏配置只许搬到**唯一**备份名——写死 .corrupt 会把上一份坏文件覆盖掉；
 *   2) 备份失败时损坏文件仍在原路径，此时任何写入都必须拒绝，否则用户设置被静默抹掉。
 *
 * 用独立临时目录 + STUDYTRACE_VAULT_CONFIG_FILE，绝不读写用户真实 vault-config.json；
 * 只挂 config 路由本身，不引入鉴权与限流（那两件事另有测试）。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const fs = require('fs')
const os = require('os')
const path = require('path')

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-config-robust-'))
const CONFIG_PATH = path.join(dir, 'vault-config.json')
process.env.STUDYTRACE_VAULT_CONFIG_FILE = CONFIG_PATH

const { router } = require('../src/routes/config.js')

const app = express()
app.use(express.json())
app.use('/api/config', router)

async function withServer(fn) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise(resolve => server.close(resolve))
  }
}

function corruptBackups() {
  return fs.readdirSync(dir).filter(name => name.startsWith('vault-config.json.corrupt.'))
}

function cleanup() {
  for (const name of fs.readdirSync(dir)) fs.rmSync(path.join(dir, name), { force: true })
}

test('坏配置备份不覆盖已有 .corrupt：新备份落到带时间戳的唯一文件名', async () => {
  cleanup()
  fs.writeFileSync(`${CONFIG_PATH}.corrupt`, 'OLD-BACKUP', 'utf-8')
  fs.writeFileSync(CONFIG_PATH, '{ broken json', 'utf-8')

  await withServer(async (base) => {
    const res = await fetch(base + '/api/config/vault')
    const body = await res.json()
    assert.equal(res.status, 200)
    assert.equal(body.success, true)
    assert.equal(body.data.vaultPath, '', '坏配置回退为空配置')
  })

  assert.equal(fs.existsSync(CONFIG_PATH), false, '坏文件必须被搬走，避免下次写入覆盖')
  assert.equal(fs.readFileSync(`${CONFIG_PATH}.corrupt`, 'utf-8'), 'OLD-BACKUP', '上一份备份不得被覆盖')
  const newBackups = corruptBackups()
  assert.equal(newBackups.length, 1, '应当且只应当多出一份带时间戳的备份')
  assert.equal(fs.readFileSync(path.join(dir, newBackups[0]), 'utf-8'), '{ broken json')
})

test('备份失败时拒绝后续写入，损坏文件保持原样', async () => {
  cleanup()
  fs.writeFileSync(CONFIG_PATH, '{ still broken', 'utf-8')

  // 让隔离用的 rename 失败，模拟无权限/文件被占用
  const realRename = fs.renameSync
  fs.renameSync = () => {
    const err = new Error('EPERM: operation not permitted, rename')
    err.code = 'EPERM'
    throw err
  }
  try {
    await withServer(async (base) => {
      const res = await fetch(base + '/api/config/vault')
      assert.equal(res.status, 200, '读配置仍要能返回默认值，不能 500')
    })
  } finally {
    fs.renameSync = realRename
  }

  assert.equal(fs.existsSync(CONFIG_PATH), true, '备份失败时坏文件必须留在原路径')
  assert.equal(fs.readFileSync(CONFIG_PATH, 'utf-8'), '{ still broken')
  assert.deepEqual(corruptBackups(), [], '备份失败不应产生半份备份')

  await withServer(async (base) => {
    const res = await fetch(base + '/api/config/vault', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vaultPath: dir }),
    })
    const body = await res.json()
    assert.equal(res.status, 500, '备份失败后写入必须被拒绝，而不是覆盖坏文件')
    assert.equal(body.success, false)
    assert.equal(body.code, 'CONFIG_QUARANTINE_FAILED')
  })

  assert.equal(fs.readFileSync(CONFIG_PATH, 'utf-8'), '{ still broken', '拒绝写入后原文件内容必须不变')
})

test('手工修好配置后写入解封（封锁不是永久的）', async () => {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify({ vaultPath: '' }), 'utf-8')

  await withServer(async (base) => {
    const res = await fetch(base + '/api/config/vault', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ vaultPath: dir }),
    })
    const body = await res.json()
    assert.equal(res.status, 200, JSON.stringify(body))
    assert.equal(body.success, true)
  })

  const saved = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
  assert.equal(saved.vaultPath, path.resolve(dir))
})
