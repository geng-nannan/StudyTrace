/**
 * coverageDeterminism.test.js — 覆盖率运行的确定性与可追溯性守卫（ST-P1-07 补丁）
 *
 * 复现到两个真实缺陷：
 *   1) 两次 vitest --coverage 并发跑到同一 coverage/ 目录时，v8 provider 的临时目录
 *      coverage/.tmp 被对方删掉，跑完后报
 *        Error: ENOENT: no such file or directory, lstat '.../coverage/.tmp'
 *      整次运行 EXIT=1——报告里看不到覆盖率门禁失败的原因，只看到 ENOENT。
 *      （本机用两个 --coverage 实例并发已复现，见报告。）
 *   2) 覆盖率 reporter 里没有 json-summary，跑完不产出 coverage-summary.json，
 *      「All files」汇总只能在屏幕文本里找，无法机器核对、也无法作为门禁证据留档。
 *
 * 本文件把这两条钉死。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const VITEST_CONFIG = fs.readFileSync(path.join(REPO_ROOT, 'frontend', 'vitest.config.ts'), 'utf8')
const VERIFY_ALL = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'verifyAll.mjs'), 'utf8')

describe('覆盖率运行确定性', () => {
  it('reporter 里必须有 json-summary（产出 coverage-summary.json 才能机器核对）', () => {
    const match = VITEST_CONFIG.match(/reporter:\s*\[([^\]]*)\]/)
    expect(match, 'vitest.config.ts 里找不到 coverage.reporter').toBeTruthy()
    expect(match[1]).toContain('json-summary')
  })

  it('coverage 目录必须每次运行独立（并发运行不互相删临时文件）', () => {
    // reportsDirectory 指向按运行隔离的路径，而不是固定的 coverage/
    // 只看配置对象里的实际赋值，不看注释（注释里也出现了 reportsDirectory 这个词）
    const match = VITEST_CONFIG.match(/reportsDirectory\s*:\s*([A-Za-z_$][\w$]*)/)
    expect(match, 'vitest.config.ts 里没有 reportsDirectory，固定目录会被并发运行互相删掉').toBeTruthy()
    // 值必须是变量名，且该变量由 mkdtempSync 生成（每次运行独占），不是字面量路径
    const variable = match[1]
    expect(VITEST_CONFIG).not.toMatch(new RegExp(`reportsDirectory\\s*:\\s*['\`]`))
    const assignment = new RegExp('const ' + variable + '\\s*=[\\s\\S]*?mkdtempSync')
    expect(VITEST_CONFIG).toMatch(assignment)
  })

  it('verifyAll 在门禁失败时仍打印完整统计（测试数 + coverage 汇总）', () => {
    // 必须在非零退出码分支里做统计提取，而不是只在成功时打印
    expect(VERIFY_ALL).toContain('summarizeFrontendCoverage')
    const summaryFn = VERIFY_ALL.match(/function summarizeFrontendCoverage[\s\S]*?\n}/)
    expect(summaryFn, '缺少 summarizeFrontendCoverage 实现').toBeTruthy()
    // 统计来源：测试计数 + All files 汇总
    expect(summaryFn[0]).toContain('Tests')
    expect(summaryFn[0]).toContain('All files')
  })

  it('覆盖率门禁的输出被留档，便于失败后追溯', () => {
    expect(VERIFY_ALL).toContain('frontend-coverage')
    expect(VITEST_CONFIG).toContain('json')
  })
})
