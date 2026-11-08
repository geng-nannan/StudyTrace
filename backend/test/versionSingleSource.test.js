/**
 * versionSingleSource — 后端版本口径（计划书 ST-P1-02）
 *
 * 修复前 health.js 写的是 `require('../../package.json').version || '1.0.0'`：
 * package.json 一旦漏写 version，诊断里会静默回落到一个写死的 1.0.0，
 * 用户看到的版本与发布版本无法对账。
 *
 * 口径约定（写进 docs/ARCHITECTURE.md）：
 *   frontend/package.json version = 唯一真值
 *   backend/package.json  version = 必须与前端一致（同一发布单元）
 *   前端界面/诊断/备份导出 —— 经 src/config/version.js 构建期注入
 *   后端诊断               —— 直接读 backend/package.json
 * 两边都不许再有第二处硬编码。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..', '..')
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))

test('前后端 package.json 版本一致（同一发布单元）', () => {
  const fe = readJson('frontend/package.json').version
  const be = readJson('backend/package.json').version
  assert.match(fe, /^\d+\.\d+\.\d+/, 'frontend version 必须符合 semver')
  assert.equal(be, fe, 'backend 版本必须与 frontend 一致')
})

test('前端版本只从 config/version.js 读取，源码无硬编码', () => {
  const versionModule = fs.readFileSync(
    path.join(ROOT, 'frontend', 'src', 'config', 'version.js'),
    'utf8'
  )
  // 唯一真值入口：必须读取 package.json 或构建期注入，不得写死版本
  assert.match(versionModule, /__APP_VERSION__|package\.json/)

  const literal = /(['"`])v?\d+\.\d+\.\d+\1|\bv\d+\.\d+\.\d+\b/
  const offenders = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === '__tests__' || entry.name === 'node_modules') continue
        walk(full)
      } else if (/\.(js|jsx)$/.test(entry.name) && entry.name !== 'version.js') {
        fs.readFileSync(full, 'utf8').split('\n').forEach((line, i) => {
          if (literal.test(line)) {
            offenders.push(path.relative(ROOT, full) + ':' + (i + 1))
          }
        })
      }
    }
  }
  walk(path.join(ROOT, 'frontend', 'src'))
  assert.deepEqual(offenders, [], '前端源码不得硬编码版本号')
})

test('后端诊断版本来自 package.json，没有写死的兜底值', () => {
  const src = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'routes', 'health.js'), 'utf8')
  assert.match(src, /version:\s*require\('\.\.\/\.\.\/package\.json'\)\.version/)
  assert.doesNotMatch(src, /version:\s*require\('[^']+'\)\.version\s*\|\|/, '不得再有 || 兜底硬编码')
})
