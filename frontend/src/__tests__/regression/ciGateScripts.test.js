/**
 * ciGateScripts.test.js — CI 门禁脚本的可执行性守卫（ST-P1-03）
 *
 * 背景：verify.yml 里的「秘密模式检查」和「生产依赖审计」原本是两段写死在 YAML 里的
 * shell。shell 无法单测，改动只能靠肉眼看 YAML，而且本地 `npm run verify` 跑不到。
 * 本任务把它们抽成 scripts/ 下的 Node 脚本，由本地 verify 与 CI 共用同一份实现。
 *
 * 本文件既验证「正常路径能过」，也验证「失败样本必须真被拦」：
 * 每个脚本都带 --self-test，用内存里构造的假数据跑真判定逻辑。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const SCRIPTS = path.join(REPO_ROOT, 'scripts')

function runScript(scriptName, args) {
  const result = spawnSync(process.execPath, [path.join(SCRIPTS, scriptName), ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
  if (result.error) throw result.error
  return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

describe('scripts/secretScan.mjs', () => {
  it('自检通过：合法/非法样本的判定与脚本自身一致', () => {
    const { status, stdout, stderr } = runScript('secretScan.mjs', ['--self-test'])
    expect(stderr).toBe('')
    expect(stdout).toContain('SELF-TEST OK')
    expect(status).toBe(0)
  })

  it('--self-test 里确实包含「必须被拦」的反例，且反例真的被判为命中', () => {
    const { stdout } = runScript('secretScan.mjs', ['--self-test'])
    // 自检会逐条打印每条样本的期望/实际；任何一条「期望命中却没命中」都会让脚本非零退出。
    expect(stdout).toMatch(/case .*expect=hit .*actual=hit/)
    expect(stdout).toMatch(/case .*expect=clean .*actual=clean/)
  })

  it('对当前仓库受控文件的真实扫描能跑通并给出扫描计数', () => {
    const { status, stdout, stderr } = runScript('secretScan.mjs', [])
    expect(stderr).toBe('')
    expect(stdout).toMatch(/files:\s*\d+/)
    expect(status).toBe(0)
  })

  it('受控文件里出现 .env 时判失败（用假文件清单，不碰真实文件）', () => {
    const { status, stderr, stdout } = runScript('secretScan.mjs', ['--self-test'])
    expect(status).toBe(0)
    expect(stdout + stderr).toContain('tracked-env')
  })
})

describe('scripts/auditProduction.mjs', () => {
  it('自检通过：high/critical 判失败、moderate 放行', () => {
    const { status, stdout, stderr } = runScript('auditProduction.mjs', ['--self-test'])
    expect(stderr).toBe('')
    expect(stdout).toContain('SELF-TEST OK')
    expect(stdout).toContain('exit-would-be=1')
    expect(stdout).toContain('exit-would-be=0')
    expect(status).toBe(0)
  })

  it('审计脚本里没有任何 || true / --audit-level=moderate 之类的降级写法', () => {
    const source = fs.readFileSync(path.join(SCRIPTS, 'auditProduction.mjs'), 'utf8')
    expect(source).not.toMatch(/\|\|\s*true/)
    expect(source).not.toContain("'--audit-level=moderate'")
    expect(source).not.toContain('--audit-level=none')
    expect(source).toContain("'--audit-level=high'")
  })

  it('秘密扫描脚本的回显里不包含命中内容的源码写法（只报 文件:行号）', () => {
    const source = fs.readFileSync(path.join(SCRIPTS, 'secretScan.mjs'), 'utf8')
    // 允许出现 ${hit.file}:${hit.line}，不允许把命中行正文写进输出
    expect(source).not.toMatch(/console\.(log|error)\(.*\bhit\.text\b/)
    expect(source).toContain('${hit.file}:${hit.line}')
  })
})
