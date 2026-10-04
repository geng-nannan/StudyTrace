/**
 * NCL-33 — PUT 本地笔记必须拒绝非字符串 content
 *
 * 原状：content: null 会命中原实现的 `content !== undefined` 分支，
 * 被 `---${fm}---${body}` 模板字符串写成文本 "null"，
 * 于是用户正文被字符串 null 覆盖，接口还返回 200。
 *
 * 本文件只操作 os.tmpdir() 下的临时 vault，不触碰真实 vault / .env / .auth-token。
 */
const { test, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const express = require('express')

const VAULT = fs.mkdtempSync(path.join(os.tmpdir(), 'st-vault-'))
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

const ID = 'note-content-type'
const ORIGINAL = '---\ntitle: 原题\ntags: [数学]\n---\n\n原始正文一行\n原始正文两行\n'
const NOTE_PATH = path.join(NOTES_DIR, `${ID}.md`)
const reset = () => fs.writeFileSync(NOTE_PATH, ORIGINAL, 'utf-8')
const read = () => fs.readFileSync(NOTE_PATH, 'utf-8')

const put = (base, body) =>
  fetch(`${base}/api/local-notes/${ID}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

test('content: null → 400，且磁盘上正文一个字节都不变', async () => {
  reset()
  await withServer(async (base) => {
    const res = await put(base, { title: '改过的标题', content: null })
    assert.equal(res.status, 400)
    const payload = await res.json()
    assert.equal(payload.success, false)
    assert.match(payload.error, /content/)
    assert.equal(read(), ORIGINAL, '被拒的请求不得改动文件')
    assert.equal(read().includes('null'), false, '正文不能出现字符串 null')
  })
})

for (const [label, value] of [
  ['数字', 123],
  ['布尔', true],
  ['对象', { text: 'x' }],
  ['数组', ['a']],
  ['空数组', []],
]) {
  test(`content: ${label} → 400，正文保持不变`, async () => {
    reset()
    await withServer(async (base) => {
      const res = await put(base, { content: value })
      assert.equal(res.status, 400)
      assert.equal(read(), ORIGINAL)
    })
  })
}

test('content: 空字符串是合法输入（显式清空正文），仍返回 200', async () => {
  reset()
  await withServer(async (base) => {
    const res = await put(base, { content: '' })
    assert.equal(res.status, 200)
    const text = read()
    assert.ok(text.includes('title: 原题'), 'frontmatter 应保留')
    assert.equal(text.includes('原始正文'), false, '显式传空串应清空正文')
  })
})

test('content: 合法字符串正常写入', async () => {
  reset()
  await withServer(async (base) => {
    const res = await put(base, { content: '新正文\n第二行\n' })
    assert.equal(res.status, 200)
    assert.ok(read().includes('新正文'), '合法内容必须写入')
    assert.equal(read().includes('原始正文'), false)
  })
})
