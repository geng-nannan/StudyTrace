/**
 * localNotesFrontmatter — PUT 不得丢弃用户 frontmatter（C-04 A）
 *
 * 原状：PUT 用 buildFrontmatter() 重建整块 frontmatter，只保留
 * title / tags / knowledgePointIds / subject / createdAt。
 * 用户自己的 aliases、cssclasses、嵌套字段与注释会在一次「关联知识点」后消失，
 * 而关联知识点正是走 PUT。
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

// Do not let an existing backend/vault-config.json redirect this HTTP test into
// the user's vault. Stub only the route dependency, always pointing at this temp dir.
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

// 只清理本测试自己创建的临时 vault（避免每次全量验证在系统临时目录留 st-vault-*）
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

const ID = 'note-frontmatter'
const BODY = '\n正文第一行\n正文第二行\n'
const SAMPLE = `---
title: 因式分解
aliases: [提公因式, 十字相乘]
cssclasses:
  - wide
  - math
custom:
  nested:
    deep: 值
# 这是用户注释，必须保留
tags: [数学]
knowledgePointIds: [kp-old]
---${BODY}`

const writeNote = (text) => fs.writeFileSync(path.join(NOTES_DIR, `${ID}.md`), text, 'utf-8')
const readNote = () => fs.readFileSync(path.join(NOTES_DIR, `${ID}.md`), 'utf-8')

const put = (base, body, id = ID) =>
  fetch(`${base}/api/local-notes/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

test('更新 knowledgePointIds 后，未知 frontmatter、嵌套字段与注释都保留', async () => {
  writeNote(SAMPLE)
  await withServer(async (base) => {
    const res = await put(base, {
      title: '因式分解',
      content: BODY,
      tags: ['数学'],
      knowledgePointIds: ['kp-1', 'kp-2'],
    })
    assert.equal(res.status, 200)
    assert.equal((await res.json()).success, true)

    const text = readNote()
    // 用户自己写的字段，一个都不能丢
    assert.ok(text.includes('aliases: [提公因式, 十字相乘]'), 'aliases 被丢弃')
    assert.ok(text.includes('cssclasses:'), 'cssclasses 键被丢弃')
    assert.ok(text.includes('- wide') && text.includes('- math'), 'cssclasses 取值被丢弃')
    assert.ok(text.includes('custom:'), '自定义嵌套键被丢弃')
    assert.ok(text.includes('deep: 值'), '嵌套取值被丢弃')
    assert.ok(text.includes('# 这是用户注释，必须保留'), '注释被丢弃')
    // 目标字段更新，正文不变
    assert.match(text, /knowledgePointIds:\s*\["?kp-1"?, ?"?kp-2"?\]/, '目标字段未更新')
    assert.equal(text.includes('kp-old'), false, '旧的知识点应被替换')
    assert.ok(text.endsWith(BODY), '正文被改动')
  })
})

test('未携带 content 的 PUT 不得清空正文', async () => {
  writeNote(SAMPLE)
  await withServer(async (base) => {
    const res = await put(base, { knowledgePointIds: ['kp-3'] })
    assert.equal(res.status, 200)

    const text = readNote()
    assert.ok(text.includes('正文第一行') && text.includes('正文第二行'), '正文被清空')
    assert.match(text, /knowledgePointIds:\s*\["?kp-3"?\]/)
    assert.ok(text.includes('aliases: [提公因式, 十字相乘]'))
  })
})

test('POST/PUT 拒绝非字符串数组的 tags 与 knowledgePointIds', async () => {
  writeNote(SAMPLE)
  await withServer(async (base) => {
    for (const fields of [
      { tags: '数学' },
      { tags: { length: 1 } },
      { tags: ['数学', 1] },
      { knowledgePointIds: 'kp-1' },
      { knowledgePointIds: { length: 1 } },
      { knowledgePointIds: ['kp-1', null] },
    ]) {
      const created = await fetch(`${base}/api/local-notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '校验', ...fields }),
      })
      assert.equal(created.status, 400, `POST 应拒绝 ${JSON.stringify(fields)}`)

      const updated = await put(base, fields)
      assert.equal(updated.status, 400, `PUT 应拒绝 ${JSON.stringify(fields)}`)
    }
  })
  assert.equal(readNote(), SAMPLE, '被拒绝的 PUT 不得改动笔记文件')
})

const CRLF_ID = 'note-crlf'
const CRLF_BODY = 'CRLF 正文第一行\r\nCRLF 正文第二行\r\n'
const CRLF_SAMPLE =
  '---\r\n' +
  'title: CRLF 笔记\r\n' +
  'aliases: [别名甲, 别名乙]\r\n' +
  'cssclasses:\r\n' +
  '  - wide\r\n' +
  '# CRLF 注释必须保留\r\n' +
  'tags: [数学]\r\n' +
  'knowledgePointIds: [kp-old]\r\n' +
  '---\r\n' +
  CRLF_BODY

const writeCrlf = (text) => fs.writeFileSync(path.join(NOTES_DIR, `${CRLF_ID}.md`), text, 'utf-8')
const readCrlf = () => fs.readFileSync(path.join(NOTES_DIR, `${CRLF_ID}.md`), 'utf-8')
const countFences = (text) => text.split(/\r?\n/).filter((l) => l.trim() === '---').length

test('CRLF 笔记：GET 返回正确标题与纯正文，不把 YAML 头当正文', async () => {
  writeCrlf(CRLF_SAMPLE)
  await withServer(async (base) => {
    const list = await (await fetch(`${base}/api/local-notes`)).json()
    const note = (list.data || []).find((n) => n.id === CRLF_ID)
    assert.ok(note, 'CRLF 笔记应出现在列表里')
    assert.equal(note.title, 'CRLF 笔记', '标题被退回文件 ID：frontmatter 未被解析')
    assert.equal(note.content.includes('---'), false, '正文里混进了 frontmatter 围栏')
    assert.equal(note.content.includes('aliases'), false, '正文里混进了 YAML')
    assert.ok(note.content.includes('CRLF 正文第一行'), '正文丢失')
    assert.deepEqual(note.knowledgePointIds, ['kp-old'])

    const single = await (await fetch(`${base}/api/local-notes/${CRLF_ID}`)).json()
    assert.equal(single.data.title, 'CRLF 笔记')
    assert.equal(single.data.content.includes('---'), false)
  })
})

test('CRLF 笔记：只更新 knowledgePointIds 的 PUT 保持单一围栏、未知字段、注释与行尾', async () => {
  writeCrlf(CRLF_SAMPLE)
  await withServer(async (base) => {
    const res = await put(base, { knowledgePointIds: ['kp-1', 'kp-2'] }, CRLF_ID)
    assert.equal(res.status, 200)

    const text = readCrlf()
    assert.equal(countFences(text), 2, `frontmatter 围栏应恰有一对，实际 ${countFences(text)} 行`)
    assert.ok(text.includes('aliases: [别名甲, 别名乙]'), 'CRLF 笔记的 aliases 被丢弃')
    assert.ok(text.includes('# CRLF 注释必须保留'), 'CRLF 笔记的注释被丢弃')
    assert.ok(text.includes('- wide'), '嵌套取值被丢弃')
    assert.match(text, /knowledgePointIds:\s*\["?kp-1"?, ?"?kp-2"?\]/)
    assert.ok(text.includes('CRLF 正文第一行') && text.includes('CRLF 正文第二行'), '正文被改动')
    // 行尾风格必须保持 CRLF：去掉所有 \r\n 后不应再出现裸 \n
    assert.equal(text.replace(/\r\n/g, '').includes('\n'), false, '写回时把 CRLF 变成了 LF')
  })
})

test('CRLF 笔记：GET 到的正文原样回传写回，正文与行尾都不回退', async () => {
  writeCrlf(CRLF_SAMPLE)
  await withServer(async (base) => {
    const list = await (await fetch(`${base}/api/local-notes`)).json()
    const note = (list.data || []).find((n) => n.id === CRLF_ID)

    // 模拟页面：用 GET 到的标题/正文 + 新知识点写回（不手工构造正文）
    const res = await put(base, {
      title: note.title,
      content: note.content,
      tags: note.tags,
      knowledgePointIds: ['kp-7'],
    }, CRLF_ID)
    assert.equal(res.status, 200)

    const text = readCrlf()
    assert.equal(countFences(text), 2)
    assert.ok(text.includes('CRLF 正文第一行') && text.includes('CRLF 正文第二行'), '正文被 GET 的解析错误污染')
    assert.match(text, /knowledgePointIds:\s*\["?kp-7"?\]/)
    assert.equal(text.includes('kp-old'), false)
    assert.ok(text.includes('aliases: [别名甲, 别名乙]'))
  })
})

test('纯新增（POST）仍写出可解析的 frontmatter', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/local-notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '新笔记', content: '内容', tags: ['tag-a'], knowledgePointIds: ['kp-9'] }),
    })
    assert.equal(res.status, 200)
    const { data } = await res.json()
    const text = fs.readFileSync(path.join(NOTES_DIR, `${data.id}.md`), 'utf-8')
    assert.ok(text.startsWith('---\n'))
    // safeFmValue 可能给值加引号，断言不依赖引号
    assert.match(text, /title:\s*"?新笔记"?/)
    assert.match(text, /tags:\s*\["?tag-a"?\]/)
    assert.match(text, /knowledgePointIds:\s*\["?kp-9"?\]/)
    assert.ok(text.includes('内容'))
  })
})
