/**
 * NCL-34 — 非 UTF-8（GB18030）笔记不得被 UTF-8 回写毁掉
 *
 * 原状：parseNote / PUT 一律按 utf-8 读，PUT 再把整篇拼好按 utf-8 写回。
 * 一次「只改标签」的保存就会把 GBK 正文变成替换字符，且不可恢复。
 *
 * 修复后的契约：
 *   - GET 仍能正确解码并展示 GBK 内容（不让用户看到乱码）；
 *   - PUT 检测到源文件不是 UTF-8 → 415 NOTE_ENCODING_UNSUPPORTED，磁盘零改动。
 *
 * 本文件只操作 os.tmpdir() 下的临时 vault，不触碰真实 vault / .env / .auth-token。
 */
const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const express = require('express')

const VAULT = fs.mkdtempSync(path.join(os.tmpdir(), 'st-vault-gbk-'))
const NOTES_DIR = path.join(VAULT, 'StudyTrace')
fs.mkdirSync(NOTES_DIR, { recursive: true })

// 不让已有的 backend/vault-config.json 把测试引到真实 vault：只桩掉路由依赖。
const configModuleId = require.resolve('../src/routes/config.js')
const previousConfigModule = require.cache[configModuleId]
require.cache[configModuleId] = {
  id: configModuleId,
  filename: configModuleId,
  loaded: true,
  exports: { getVaultPath: () => VAULT },
}
const localNotesModuleId = require.resolve('../src/routes/local-notes.js')
delete require.cache[localNotesModuleId]
const localNotesRouter = require('../src/routes/local-notes.js')
if (previousConfigModule) require.cache[configModuleId] = previousConfigModule
else delete require.cache[configModuleId]

after(() => {
  try { fs.rmSync(VAULT, { recursive: true, force: true }) } catch { /* 清理失败不影响结论 */ }
})

async function withServer(fn) {
  const app = express()
  app.use(express.json())
  app.use('/api/local-notes', localNotesRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  try {
    await fn(`http://127.0.0.1:${server.address().port}`)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

// GBK 字节：测 B2E2、试 CAD4、中 D6D0、文 CEC4、正 D5FD
const GBK_TITLE = Buffer.from([0xb2, 0xe2, 0xca, 0xd4])            // 测试
const GBK_BODY = Buffer.from([0xd6, 0xd0, 0xce, 0xc4, 0xd5, 0xfd, 0xce, 0xc4]) // 中文正文
const ID = 'gbk-note'
const NOTE_PATH = path.join(NOTES_DIR, `${ID}.md`)

function writeGbkNote() {
  const buf = Buffer.concat([
    Buffer.from('---\ntitle: ', 'ascii'),
    GBK_TITLE,
    Buffer.from('\ntags: [math]\n---\n\n', 'ascii'),
    GBK_BODY,
    Buffer.from('\n', 'ascii'),
  ])
  fs.writeFileSync(NOTE_PATH, buf)
  return buf
}

test('GET 单篇：GB18030 正文被正确解码，不是乱码', async () => {
  writeGbkNote()
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/local-notes/${ID}`)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.equal(body.success, true)
    assert.equal(body.data.title, '测试')
    assert.match(body.data.content, /中文正文/)
    assert.ok(!body.data.content.includes('\uFFFD'), '不应出现替换字符')
  })
})

test('PUT 只改标签：拒绝写入并保持字节完全不变', async () => {
  const before = writeGbkNote()
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/local-notes/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tags: ['physics'] }),
    })
    assert.equal(res.status, 415)
    const body = await res.json()
    assert.equal(body.success, false)
    assert.equal(body.code, 'NOTE_ENCODING_UNSUPPORTED')
  })
  const afterBytes = fs.readFileSync(NOTE_PATH)
  assert.ok(before.equals(afterBytes), '非 UTF-8 笔记被改写（字节不一致）')
})

test('UTF-8 笔记仍可正常保存（回归）', async () => {
  const utf8Note = '---\ntitle: 原题\ntags: [数学]\n---\n\n原始正文\n'
  fs.writeFileSync(NOTE_PATH, utf8Note, 'utf-8')
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/local-notes/${ID}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tags: ['物理'] }),
    })
    assert.equal(res.status, 200)
    const text = fs.readFileSync(NOTE_PATH, 'utf-8')
    assert.match(text, /tags: \["物理"\]/)
    assert.match(text, /原始正文/)
  })
})
