/**
 * verifyGateParity.test.js — 本地 verify 与 CI 门禁的一致性守卫（ST-P1-03）
 *
 * 「本地绿 / CI 红」或反过来的根因通常是两边清单各写一份，改了一边忘了另一边。
 * 现在门禁清单只有一份（scripts/verifyAll.mjs 的 GATES），本文件把它锁死：
 *   - GATES 与 CI 步骤必须一一对应（每个 gate 在 verify.yml 里出现且只出现一次）
 *   - 两端都不许出现 || true 之类吞掉失败的写法
 *   - 覆盖率必须带 --coverage，且阈值不得低于 45（只许上调）
 *   - 不许引入新的第三方 action
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { GATES } from '../../../../scripts/verifyAll.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const WORKFLOW_PATH = path.join(REPO_ROOT, '.github', 'workflows', 'verify.yml')
const WORKFLOW = fs.readFileSync(WORKFLOW_PATH, 'utf8')
const VITEST_CONFIG = fs.readFileSync(path.join(REPO_ROOT, 'frontend', 'vitest.config.ts'), 'utf8')
const ROOT_PKG = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))

describe('verify 门禁清单与 CI 一一对应', () => {
  it('CI 里每个 gate 都被调用，且每个 gate 只被调用一次', () => {
    for (const gate of GATES) {
      const calls = WORKFLOW.match(new RegExp(`--only ${gate.id}(?![\\w-])`, 'g')) || []
      expect(calls.length, `verify.yml 中 --only ${gate.id} 出现 ${calls.length} 次，应为 1`).toBe(1)
    }
  })

  it('CI 里没有清单之外的 --only 调用（避免两边出现孤儿步骤）', () => {
    const referenced = [...WORKFLOW.matchAll(/--only ([\w-]+)/g)].map((match) => match[1])
    const known = new Set(GATES.map((gate) => gate.id))
    const orphans = [...new Set(referenced)].filter((id) => !known.has(id))
    expect(orphans, `verify.yml 引用了清单里不存在的 gate：${orphans.join(', ')}`).toEqual([])
  })

  it('CI 步骤执行的是清单脚本本身，而不是复写的命令', () => {
    const runLines = WORKFLOW.split('\n').filter((line) => line.trim().startsWith('run:'))
    const gateRuns = runLines.filter((line) => line.includes('--only'))
    for (const line of gateRuns) {
      expect(line).toMatch(/node scripts\/verifyAll\.mjs/)
    }
    // 覆盖率与审计不得再以「复写的 shell」形式出现在 CI 里
    expect(gateRuns.some((line) => line.includes('vitest run --coverage'))).toBe(false)
    expect(gateRuns.some((line) => line.includes('npm audit'))).toBe(false)
  })

  it('两端都没有 || true 之类吞掉失败的写法', () => {
    const gateCommands = GATES.map((gate) => gate.run).join('\n')
    expect(gateCommands).not.toMatch(/\|\|\s*true/)
    expect(WORKFLOW).not.toMatch(/\|\|\s*true/)
    expect(WORKFLOW).not.toMatch(/continue-on-error:\s*true/)
  })

  it('覆盖率门禁带 --coverage（否则 thresholds 静默失效）', () => {
    const coverageGate = GATES.find((gate) => gate.id === 'frontend-coverage')
    expect(coverageGate).toBeTruthy()
    expect(coverageGate.run).toContain('--coverage')
  })

  it('覆盖率 lines 阈值不低于 45', () => {
    const match = VITEST_CONFIG.match(/thresholds:\s*\{([^}]*)\}/)
    expect(match, 'vitest.config.ts 里找不到 coverage.thresholds').toBeTruthy()
    const linesMatch = match[1].match(/lines:\s*(\d+(?:\.\d+)?)/)
    expect(linesMatch, 'thresholds 里没有 lines 阈值').toBeTruthy()
    expect(Number(linesMatch[1])).toBeGreaterThanOrEqual(45)
  })

  it('根 package.json 的 verify 走清单脚本，且没有绕过清单的替代入口', () => {
    expect(ROOT_PKG.scripts.verify).toBe('node scripts/verifyAll.mjs')
    expect(ROOT_PKG.scripts['verify:lists']).toBe('node scripts/verifyAll.mjs --print-plan')
    // 旧的手写链式 verify 不得复活成第二条真源
    expect(ROOT_PKG.scripts.verify).not.toMatch(/vitest|npm audit|eslint/)
  })

  it('CI 只使用既有 action，不新增第三方 action', () => {
    const allowed = new Set(['actions/checkout', 'actions/setup-node'])
    const used = [...WORKFLOW.matchAll(/uses:\s*([\w.-]+\/[\w.-]+)/g)].map((match) => match[1])
    for (const action of used) {
      expect(allowed.has(action), `verify.yml 引入了新的 action：${action}`).toBe(true)
    }
  })

  it('审计门禁是硬失败口径：--audit-level=high 且无非零退出豁免', () => {
    const auditSource = fs.readFileSync(path.join(REPO_ROOT, 'scripts', 'auditProduction.mjs'), 'utf8')
    expect(auditSource).toContain("'--audit-level=high'")
    expect(auditSource).not.toMatch(/\|\|\s*true/)
    const auditGate = GATES.find((gate) => gate.id === 'audit')
    expect(auditGate.run).toBe('node scripts/auditProduction.mjs')
  })
})
