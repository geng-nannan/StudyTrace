/**
 * modelUnification — 模型名统一守卫（ST-PLAN-20260922 Step 2 验收）
 *
 * 退役模型名（deepseek-vl2 / deepseek-v4-flash）零残留；
 * .env / .env.example 不再出现独立 vision 模型配置。
 * 说明：本文件是验收标准的回归守卫，不是 TDD 驱动用例。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const BACKEND = path.resolve(__dirname, '..')

/** 递归收集 backend/src 下的 .js 文件 */
function collectSourceFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...collectSourceFiles(full))
    else if (entry.name.endsWith('.js')) out.push(full)
  }
  return out
}

const LEGACY_NAMES = ['deepseek-vl2', 'deepseek-v4-flash', 'DEEPSEEK_VISION_MODEL']

test('backend/src 无退役模型名残留', () => {
  const offenders = []
  for (const file of collectSourceFiles(path.join(BACKEND, 'src'))) {
    const source = fs.readFileSync(file, 'utf8')
    for (const name of LEGACY_NAMES) {
      if (source.includes(name)) {
        offenders.push(`${path.relative(BACKEND, file)} 含 ${name}`)
      }
    }
  }
  assert.deepEqual(offenders, [])
})

test('.env / .env.example 不再配置独立 vision 模型，且默认模型为 deepseek-flash', () => {
  for (const name of ['.env', '.env.example']) {
    const file = path.join(BACKEND, name)
    if (!fs.existsSync(file)) continue
    const source = fs.readFileSync(file, 'utf8')
    for (const legacy of LEGACY_NAMES) {
      assert.equal(source.includes(legacy), false, `${name} 仍含 ${legacy}`)
    }
    assert.match(
      source,
      /^DEEPSEEK_MODEL=deepseek-flash$/m,
      `${name} 的 DEEPSEEK_MODEL 应为 deepseek-flash`
    )
  }
})
