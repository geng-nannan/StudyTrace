#!/usr/bin/env node
/**
 * 后端覆盖率统计（剔除沙箱 shim 污染）
 *
 * 为什么需要这个脚本：`node --test --experimental-test-coverage` 的表格会混入
 * WorkBuddy 沙箱的 shim 文件（broker-ipc-client.cjs、node-brokered-fs-shim.cjs 等），
 * 它们的低覆盖率会把平均值拉得毫无意义（实测混入 81 个文件、平均被拉到 97.59%，
 * 而真实 src 只有 25 个文件）。手工 grep 又容易漏。
 *
 * 用法：
 *   node scripts/coverage.mjs            # 打印统计
 *   node scripts/coverage.mjs --check    # 检查门槛，低于则 exit 1
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

/** 止损线，不是达标线：只拦继续下滑（项目纪律：门槛不许下调求绿）。 */
const THRESHOLD = { line: 60, branch: 25, funcs: 50 }

const run = spawnSync(
  process.execPath,
  ['--test', '--experimental-test-coverage', 'test/**/*.test.js'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: false },
)

const out = `${run.stdout || ''}\n${run.stderr || ''}`

// node --test 的覆盖率表格**只给 basename，不给路径**——所以
// `src/lib/deepseek.js` 与 `test/xxx.test.js` 在表里长得一样，
// 无法靠名字区分；沙箱 shim（broker-ipc-client.cjs 等）同样混在里面。
// 实测第一次跑把 81 个文件全算进去了（真实 src 只有 25 个），平均值被拉到 97.59%，
// 毫无意义。
//
// 正确做法：从磁盘枚举 src/ 下的真实源文件，用 basename 建白名单，
// 只保留命中白名单的行。
const SRC_FILES = (() => {
  const out = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(p)
      else if (entry.name.endsWith('.js')) out.push(entry.name)
    }
  }
  walk(path.join(ROOT, 'src'))
  return new Set(out)
})()

const rows = []
for (const line of out.split('\n')) {
  const m = line.match(/^#\s+(.+?)\s+\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|/)
  if (!m) continue
  const [, name, linePct, branchPct, funcPct] = m
  const base = name.trim()
  // 白名单过滤：只认 src/ 下真实存在的源文件 basename。
  // 这样 *.test.js、all files 汇总行、沙箱 shim 全部被排除。
  if (!SRC_FILES.has(base)) continue
  const entry = { name: base, line: +linePct, branch: +branchPct, funcs: +funcPct }
  if (!(entry.line > 0)) continue
  rows.push(entry)
}

if (rows.length === 0) {
  console.error('未解析到覆盖率数据；node --test 输出格式可能变了。')
  process.exit(2)
}

const avg = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length
const min = (k) => rows.reduce((best, r) => (r[k] < best[k] ? r : best), rows[0])

const stats = {
  files: rows.length,
  line: avg('line'),
  branch: avg('branch'),
  funcs: avg('funcs'),
}
const worst = { line: min('line'), branch: min('branch'), funcs: min('funcs') }

console.log(`=== 后端覆盖率（已剔除沙箱 shim，${rows.length} 个源文件）===`)
console.log(`平均  line ${stats.line.toFixed(2)}%  branch ${stats.branch.toFixed(2)}%  funcs ${stats.funcs.toFixed(2)}%`)
console.log('')
console.log('最弱 5 个文件（按 line%）：')
;[...rows].sort((a, b) => a.line - b.line).slice(0, 5)
  .forEach((r) => console.log(`  ${String(r.line.toFixed(2)).padStart(6)}%  ${r.name}（branch ${r.branch.toFixed(2)}% / funcs ${r.funcs.toFixed(2)}%）`))
console.log('')
console.log(`最弱单项：line ${worst.line.name} ${worst.line.line}% | branch ${worst.branch.name} ${worst.branch.branch}% | funcs ${worst.funcs.name} ${worst.funcs.funcs}%`)
console.log('')
console.log(`门槛（止损线）：line ${THRESHOLD.line}% / branch ${THRESHOLD.branch}% / funcs ${THRESHOLD.funcs}%`)

const failures = []
if (worst.line.line < THRESHOLD.line) failures.push(`最弱文件行覆盖 ${worst.line.name} ${worst.line.line}% < ${THRESHOLD.line}%`)
if (worst.branch.branch < THRESHOLD.branch) failures.push(`最弱文件分支覆盖 ${worst.branch.name} ${worst.branch.branch}% < ${THRESHOLD.branch}%`)
if (worst.funcs.funcs < THRESHOLD.funcs) failures.push(`最弱文件函数覆盖 ${worst.funcs.name} ${worst.funcs.funcs}% < ${THRESHOLD.funcs}%`)

if (failures.length) {
  console.log('')
  failures.forEach((f) => console.error('FAIL: ' + f))
  if (process.argv.includes('--check')) process.exit(1)
} else {
  console.log('OK: 全部文件均高于门槛')
}

// 把统计写进 JSON，供 CI 与后续对比
if (process.argv.includes('--json')) {
  const target = path.join(ROOT, 'coverage-summary.json')
  fs.writeFileSync(target, JSON.stringify({ generatedAt: new Date().toISOString(), threshold: THRESHOLD, stats, worst, rows }, null, 2) + '\n')
  console.log(`\n已写入 ${path.relative(ROOT, target)}`)
}
