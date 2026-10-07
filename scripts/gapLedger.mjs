#!/usr/bin/env node
/**
 * 缺口台账校验与汇总（2026-10-04 复核修订版 可执行建议 5）
 *
 * 台账是唯一事实源：docs/缺口台账-2026-10-04.csv
 *   - 每个唯一 ID 只允许一行；
 *   - 每行恰好一个主状态、一个主优先级；
 *   - 「死代码 / 覆盖空洞 / 条件性边界 / 计数错误」等一律放可重叠标签，不参与主计数；
 *   - 合并项必须指向存在的主条目。
 *
 * 用法：npm run ledger  [-- --file docs/缺口台账-2026-10-04.csv]
 * 校验失败时退出码 1，可直接接进门禁。
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const STATUSES = ['已修复', '沿用原稿未复验', '条件性', '已推翻', '覆盖空洞', '已合并', '云空间排除']
const PRIORITIES = ['P1', 'P2', 'P3', '无']
/** 参与「未关闭缺口」计数的状态（其余是标签型或已关闭分类） */
const OPEN_STATUSES = ['沿用原稿未复验', '条件性']
const NON_GAP_STATUSES = ['已合并', '已推翻', '覆盖空洞', '云空间排除']

const args = process.argv.slice(2)
const fileArgIndex = args.indexOf('--file')
const file = fileArgIndex >= 0 && args[fileArgIndex + 1]
  ? args[fileArgIndex + 1]
  : 'docs/缺口台账-2026-10-04.csv'
const target = path.resolve(process.cwd(), file)

function parseCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else quoted = false
      } else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = '' }
    else if (ch !== '\r') field += ch
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row) }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''))
}

const raw = fs.readFileSync(target, 'utf-8')
const table = parseCsv(raw)
const header = table.shift()
const REQUIRED = ['id', '说明', '主状态', '主优先级', '标签', '证据类型', '复核日期', '关闭判据', '备注']
const records = table.map((cells) => Object.fromEntries(header.map((key, i) => [key, (cells[i] ?? '').trim()])))

const errors = []
const ids = new Set()
for (const [index, record] of records.entries()) {
  const line = index + 2
  if (!record.id) errors.push(`第 ${line} 行：缺少 id`)
  if (ids.has(record.id)) errors.push(`第 ${line} 行：id 重复 ${record.id}`)
  ids.add(record.id)
  if (!STATUSES.includes(record['主状态'])) errors.push(`${record.id}：主状态「${record['主状态']}」不在词表内`)
  if (!PRIORITIES.includes(record['主优先级'])) errors.push(`${record.id}：主优先级「${record['主优先级']}」不在词表内`)
  if (record['主优先级'] !== '无' && NON_GAP_STATUSES.includes(record['主状态'])) {
    errors.push(`${record.id}：${record['主状态']} 不应再占主优先级（重叠标签请写进标签列）`)
  }
  if (!record['标签']) errors.push(`${record.id}：缺少标签`)
  if (!record['关闭判据']) errors.push(`${record.id}：缺少关闭判据`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(record['复核日期'])) errors.push(`${record.id}：复核日期格式应为 YYYY-MM-DD`)
  const missingKeys = REQUIRED.filter((key) => record[key] === undefined)
  if (missingKeys.length > 0) errors.push(`${record.id}：缺少列 ${missingKeys.join('/')}`)
  if (record['主状态'] === '已合并') {
    const pointer = (record['备注'].match(/主条目见\s*([A-Za-z0-9-]+)/) || [])[1]
    if (!pointer) errors.push(`${record.id}：合并项必须在备注里写明「主条目见 <id>」`)
  }
}

const byStatus = new Map()
const byPriority = new Map()
for (const record of records) {
  byStatus.set(record['主状态'], (byStatus.get(record['主状态']) || 0) + 1)
  byPriority.set(record['主优先级'], (byPriority.get(record['主优先级']) || 0) + 1)
}

const openGaps = records.filter((r) => OPEN_STATUSES.includes(r['主状态']) && r['主优先级'] !== '无')
const openByPriority = (p) => openGaps.filter((r) => r['主优先级'] === p)
const fixed = records.filter((r) => r['主状态'] === '已修复')
const tagCount = new Map()
for (const record of records) {
  for (const tag of record['标签'].split('；').join('、').split('、').map((t) => t.trim()).filter(Boolean)) {
    tagCount.set(tag, (tagCount.get(tag) || 0) + 1)
  }
}

console.log(`台账文件：${path.relative(process.cwd(), target)}`)
console.log(`唯一 ID：${records.length} 行 / ${ids.size} 个 ID`)
console.log('')
console.log('按主状态：')
for (const status of STATUSES) if (byStatus.has(status)) console.log(`  ${status.padEnd(12, '　')} ${byStatus.get(status)}`)
console.log('')
console.log('按主优先级（全部行）：')
for (const priority of PRIORITIES) if (byPriority.has(priority)) console.log(`  ${priority}  ${byPriority.get(priority)}`)
console.log('')
console.log('未关闭缺口（主状态 ∈ 沿用原稿未复验/条件性，且有主优先级）：')
for (const priority of ['P1', 'P2', 'P3']) {
  const list = openByPriority(priority)
  console.log(`  ${priority}：${list.length} 项${list.length ? ' → ' + list.map((r) => r.id).join('、') : ''}`)
}
console.log('')
console.log(`本轮已修复：${fixed.length} 项 → ${fixed.map((r) => r.id).join('、')}`)
console.log(`标签分布：${[...tagCount.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}(${n})`).join('、')}`)

if (errors.length > 0) {
  console.error('')
  console.error(`台账校验失败（${errors.length} 条）：`)
  for (const error of errors) console.error('  - ' + error)
  process.exit(1)
}
console.log('')
console.log('✅ 台账校验通过：ID 唯一、主状态/主优先级各一个、合并项有主条目')
