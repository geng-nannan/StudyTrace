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

test('ai 路由不保留调用方覆盖统一模型的入口', () => {
  // 拆分后要扫全部门面与子模块：只扫 ai.js 会扫到门面而静默通过
  const { readAiRouteSources } = require('./sourceScan.js')
  const sources = readAiRouteSources()
  assert.ok(sources.length >= 1, '未扫到任何 ai 路由源码')
  for (const file of sources) {
    assert.ok(file.source.trim().length > 0, `${file.rel} 内容为空，守卫会静默通过`)
    assert.equal(
      /options\.model/.test(file.source),
      false,
      `${file.rel} 出现 options.model：统一模型不得由调用方覆盖`
    )
  }
})

test('.env.example 不再配置独立 vision 模型，且默认模型为 deepseek-flash', () => {
  // 只检查仓库内的示例文件：真实 .env 属本机密钥文件，测试不得读取（C-02）
  const name = '.env.example'
  const file = path.join(BACKEND, name)
  assert.equal(fs.existsSync(file), true, `${name} 应存在于仓库中`)
  const source = fs.readFileSync(file, 'utf8')

  // 断言只比对布尔/名称结果，不回显文件内容（内容可能含密钥）
  const legacyFound = LEGACY_NAMES.filter((legacy) => source.includes(legacy))
  assert.deepEqual(legacyFound, [], `${name} 仍含退役配置名`)

  const defaultModel = /^DEEPSEEK_MODEL=(.*)$/m.exec(source)?.[1]
  assert.equal(defaultModel === 'deepseek-flash', true, `${name} 的 DEEPSEEK_MODEL 应为 deepseek-flash`)
})
