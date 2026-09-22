/**
 * localNotesSymlink — 笔记文件层面的符号链接防护与并发写入
 * （复测报告第三节第 1 条残余项：符号链接竞态/并发写入的补充测试）
 *
 * 说明：getVaultPath 的来源（backend/vault-config.json > 环境变量）是固定路径的，
 * 这里用 require.cache 桩替换 config 模块，确保测试只操作临时 vault，绝不触碰真实笔记目录。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const express = require('express')

let currentVault = ''

const configId = require.resolve('../src/routes/config.js')
require.cache[configId] = {
  id: configId,
  filename: configId,
  loaded: true,
  exports: { getVaultPath: () => currentVault },
}

const notesRouter = require('../src/routes/local-notes.js')

/** 建一个临时 vault：<root>/StudyTrace 目录 + 一个 vault 外的"敏感文件" */
function makeVault() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'st-vault-'))
  const notesDir = path.join(root, 'StudyTrace')
  fs.mkdirSync(notesDir)
  return { root, notesDir, outside: path.join(root, 'outside.txt') }
}

async function withServer(vaultRoot, fn) {
  currentVault = vaultRoot
  const app = express()
  app.use(express.json())
  app.use('/api/local-notes', notesRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test('GET 拒绝符号链接笔记', async () => {
  const v = makeVault()
  fs.writeFileSync(v.outside, 'SECRET-CONTENT')
  fs.symlinkSync(v.outside, path.join(v.notesDir, 'linked.md'))

  await withServer(v.root, async (base) => {
    const res = await fetch(`${base}/api/local-notes/linked`)
    assert.equal(res.status, 400)
    const body = await res.json()
    assert.equal(body.error, '不允许访问符号链接')
  })
})

test('PUT 拒绝符号链接笔记，不读取也不改写链接目标', async () => {
  const v = makeVault()
  fs.writeFileSync(v.outside, 'SECRET-CONTENT')
  const link = path.join(v.notesDir, 'linked.md')
  fs.symlinkSync(v.outside, link)

  await withServer(v.root, async (base) => {
    const res = await fetch(`${base}/api/local-notes/linked`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Hijack', content: 'HACKED' }),
    })
    assert.equal(res.status, 400)
    const body = await res.json()
    assert.equal(body.error, '不允许访问符号链接')
    // 链接目标内容不变，且链接本身仍是符号链接（未被 rename 覆盖成普通文件）
    assert.equal(fs.readFileSync(v.outside, 'utf-8'), 'SECRET-CONTENT')
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true)
  })
})

test('DELETE 拒绝符号链接笔记，不删除链接目标', async () => {
  const v = makeVault()
  fs.writeFileSync(v.outside, 'SECRET-CONTENT')
  const link = path.join(v.notesDir, 'linked.md')
  fs.symlinkSync(v.outside, link)

  await withServer(v.root, async (base) => {
    const res = await fetch(`${base}/api/local-notes/linked`, { method: 'DELETE' })
    assert.equal(res.status, 400)
    assert.equal(fs.existsSync(v.outside), true)
    assert.equal(fs.lstatSync(link).isSymbolicLink(), true)
  })
})

test('同一笔记并发 PUT：两次都成功、内容完整、无临时文件残留', async () => {
  const v = makeVault()

  await withServer(v.root, async (base) => {
    const created = await fetch(`${base}/api/local-notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'concurrent', content: '初始内容' }),
    })
    assert.equal(created.status, 200)

    const put = (content) =>
      fetch(`${base}/api/local-notes/concurrent`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      })

    const [a, b] = await Promise.all([put('PAYLOAD-A'), put('PAYLOAD-B')])
    assert.equal(a.status, 200)
    assert.equal(b.status, 200)

    const final = fs.readFileSync(path.join(v.notesDir, 'concurrent.md'), 'utf-8')
    // 原子写入语义：最终内容必须是两次写入之一（完整），不能是交错/截断结果
    const hasA = final.endsWith('PAYLOAD-A')
    const hasB = final.endsWith('PAYLOAD-B')
    assert.ok(hasA !== hasB, `最终内容应为两次写入之一，实际: ${JSON.stringify(final)}`)
    assert.equal(final.startsWith('---\n'), true)

    const leftovers = fs.readdirSync(v.notesDir).filter((f) => f.includes('.tmp.'))
    assert.deepEqual(leftovers, [])
  })
})
