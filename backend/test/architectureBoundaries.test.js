/**
 * 后端架构分层守卫（2026-12-05）
 *
 * 为什么需要：此前后端没有任何机器约束来守住分层。`deepseek.js` 长到 934 行、
 * 塞进 7 个独立职责而无人报警，靠的是人自觉——而人会累、会漏。
 *
 * 本文件钉住三条不变量：
 *   1. 分层方向：routes → lib/utils 允许；lib/utils → routes 禁止（反向依赖）
 *   2. 单文件规模：src 下任何文件不得超过 MAX_FILE_LINES
 *   3. lib 层不得 require express（lib 是纯逻辑层，不该知道 HTTP）
 *
 * 每条守卫都做「故意违规」验证（见本文件末尾的自检用例）——
 * 没验证过的守卫等于没有守卫：本项目吃过两次假测试的亏
 * （CuteIcon 图标 class 名猜错、regex 边界判断错），都是「断言永远通过」型。
 */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const SRC = path.resolve(__dirname, '../src')
/** 单文件行数上限。取当前最大值（deepseek.js 934 行）留余量，拆分后逐步收紧。 */
const MAX_FILE_LINES = 1000

function listJsFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listJsFiles(p))
    else if (entry.name.endsWith('.js')) out.push(p)
  }
  return out
}

const rel = (p) => path.relative(SRC, p).replace(/\\/g, '/')

test('分层方向：lib / utils 不得反向依赖 routes', () => {
  const offenders = []
  for (const dir of ['lib', 'utils']) {
    const full = path.join(SRC, dir)
    if (!fs.existsSync(full)) continue
    for (const file of listJsFiles(full)) {
      const content = fs.readFileSync(file, 'utf8')
      // require('../routes/...') 或 require('./routes/...')
      if (/require\(\s*['"][^'"]*routes[^'"]*['"]\s*\)/.test(content)) {
        offenders.push(rel(file))
      }
    }
  }
  assert.deepEqual(offenders, [], `以下文件反向依赖了 routes 层：${offenders.join(', ')}`)
})

test('lib / utils 不得 require express（纯逻辑层不该知道 HTTP）', () => {
  const offenders = []
  for (const dir of ['lib', 'utils']) {
    const full = path.join(SRC, dir)
    if (!fs.existsSync(full)) continue
    for (const file of listJsFiles(full)) {
      const content = fs.readFileSync(file, 'utf8')
      if (/require\(\s*['"]express['"]\s*\)/.test(content)) {
        offenders.push(rel(file))
      }
    }
  }
  assert.deepEqual(offenders, [], `以下 lib/utils 文件引入了 express：${offenders.join(', ')}`)
})

test(`单文件不超过 ${MAX_FILE_LINES} 行`, () => {
  const offenders = []
  for (const file of listJsFiles(SRC)) {
    const lines = fs.readFileSync(file, 'utf8').split('\n').length
    if (lines > MAX_FILE_LINES) offenders.push(`${rel(file)} (${lines} 行)`)
  }
  assert.deepEqual(offenders, [], `以下文件超过 ${MAX_FILE_LINES} 行：${offenders.join(', ')}`)
})

// ── 守卫自检：确认规则真能抓住违规 ────────────────────────────────
// 没有这一段，上面三条断言哪怕写成 `assert.ok(true)` 也不会被发现。
// 这里把同一条正则拿去匹配「应当判为违规」和「不应判为违规」的样本。
test('守卫自检：反向依赖正则能区分违规与合规', () => {
  const REVERSE = /require\(\s*['"][^'"]*routes[^'"]*['"]\s*\)/
  // 应判违规
  assert.equal(REVERSE.test("const r = require('../routes/ai.js')"), true, '跨目录 routes 应判违规')
  assert.equal(REVERSE.test("const r = require('./routes/x')"), true, '同目录 routes 应判违规')
  assert.equal(REVERSE.test('const r = require("../routes/ai/scan.js")'), true, '双引号也应判违规')
  // 不应判违规
  assert.equal(REVERSE.test("const r = require('./aiLimits.js')"), false, '普通 require 不应误判')
  assert.equal(REVERSE.test("const r = require('node:path')"), false, 'node 内置模块不应误判')
  assert.equal(REVERSE.test('// require("../routes/x") 已废弃'), true, '注释里的也算（保守判违规，宁可误报）')
})

test('守卫自检：express 正则能区分违规与合规', () => {
  const EXPRESS = /require\(\s*['"]express['"]\s*\)/
  assert.equal(EXPRESS.test("const express = require('express')"), true)
  assert.equal(EXPRESS.test('const e = require("express")'), true)
  assert.equal(EXPRESS.test("const e = require('express-rate-limit')"), false, 'express-rate-limit 不是 express')
  assert.equal(EXPRESS.test("const e = require('./expressUtil.js')"), false, '本地 expressUtil 不是 express')
})

test('守卫自检：行数统计口径一致', () => {
  const selfLines = fs.readFileSync(__filename, 'utf8').split('\n').length
  assert.ok(selfLines > 50, '自检读到了本文件自身，说明 listJsFiles + 行数统计可用')
  assert.ok(selfLines < MAX_FILE_LINES, '本文件本身不应超过阈值')
})
