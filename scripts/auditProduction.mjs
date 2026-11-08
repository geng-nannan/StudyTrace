#!/usr/bin/env node
/**
 * auditProduction.mjs — 生产依赖审计（本地 verify 与 CI 共用同一份实现）
 *
 * 覆盖三棵安装树：仓库根 / frontend / backend。口径 --omit=dev（只查随服务真正运行的
 * 依赖）+ --audit-level=high（high、critical 即失败）。
 *
 * 硬门禁纪律：出现新的 high/critical 时**不许**调高 --audit-level、更不许把失败吞掉
 * （例如在命令末尾接一个恒真分支），应当升级依赖。脚本里没有任何吞掉非零退出的分支。
 *
 * 用法：
 *   node scripts/auditProduction.mjs              真跑三棵树
 *   node scripts/auditProduction.mjs --self-test  用假 audit 结果跑判定逻辑（不联网）
 *
 * 退出码：0 = 全部通过；1 = 有树存在 high/critical；2 = 环境错误（npm 不可用等）。
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TREES = ['.', 'frontend', 'backend']

/**
 * 由一个 npm audit 报告对象判定是否放行。
 * npm audit 的 metadata.vulnerabilities 直接给出分级计数；缺失时退回逐条 severity 判断。
 * @param {{metadata?: {vulnerabilities?: Record<string, number>}, vulnerabilities?: Record<string, {severity?: string}>}} report
 * @returns {{blocking: boolean, counts: Record<string, number>}}
 */
export function classifyAuditReport(report) {
  const counts = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 }
  const meta = report && report.metadata && report.metadata.vulnerabilities
  if (meta) {
    for (const key of Object.keys(counts)) counts[key] = Number(meta[key] || 0)
  } else {
    const vulns = (report && report.vulnerabilities) || {}
    for (const item of Object.values(vulns)) {
      const severity = String((item && item.severity) || 'info').toLowerCase()
      if (severity in counts) counts[severity] += 1
    }
  }
  return { blocking: counts.high > 0 || counts.critical > 0, counts }
}

function runAudit(tree) {
  const cwd = path.resolve(REPO_ROOT, tree)
  const result = spawnSync('npm', ['audit', '--omit=dev', '--audit-level=high', '--json'], {
    cwd,
    encoding: 'utf8',
    // npm 在有漏洞时仍会输出完整 JSON 并返回非 0，必须读 stdout 而不是只看退出码
    maxBuffer: 32 * 1024 * 1024,
  })
  if (result.error) throw result.error
  let report = null
  try {
    report = JSON.parse(result.stdout)
  } catch {
    // 解析失败说明 npm audit 本身出错（网络/锁文件损坏），属于硬失败
    return { tree, ok: false, reason: `npm audit 输出不是 JSON（退出码 ${result.status}）`, raw: (result.stderr || '').slice(0, 800) }
  }
  const { blocking, counts } = classifyAuditReport(report)
  const detail = `high=${counts.high} critical=${counts.critical} moderate=${counts.moderate}`
  if (blocking) return { tree, ok: false, reason: `存在 high/critical 生产依赖告警（${detail}）` }
  // npm 因为其它原因（如网络错误）返回非 0 时同样不能放过
  if (result.status !== 0 && !report.metadata) {
    return { tree, ok: false, reason: `npm audit 异常退出 ${result.status}`, raw: (result.stderr || '').slice(0, 800) }
  }
  return { tree, ok: true, reason: detail }
}

function selfTest() {
  const cases = [
    {
      name: '含 critical 必须失败',
      report: { metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 1 } } },
      expect: 1,
    },
    {
      name: '含 high 必须失败',
      report: { metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 2, critical: 0 } } },
      expect: 1,
    },
    {
      name: '含 high 与 critical 时同样失败（不允许被 critical 计数掩盖）',
      report: { metadata: { vulnerabilities: { info: 0, low: 0, moderate: 1, high: 1, critical: 3 } } },
      expect: 1,
    },
    {
      name: '只有 moderate/low 放行',
      report: { metadata: { vulnerabilities: { info: 1, low: 2, moderate: 2, high: 0, critical: 0 } } },
      expect: 0,
    },
    {
      name: '全清零放行',
      report: { metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0 } } },
      expect: 0,
    },
    {
      name: '无 metadata 时退回逐条 severity（含 high）',
      report: { vulnerabilities: { a: { severity: 'high' }, b: { severity: 'moderate' } } },
      expect: 1,
    },
    {
      name: '无 metadata 时退回逐条 severity（全 moderate）',
      report: { vulnerabilities: { a: { severity: 'moderate' } } },
      expect: 0,
    },
  ]
  let failed = false
  for (const testCase of cases) {
    const { blocking } = classifyAuditReport(testCase.report)
    const actual = blocking ? 1 : 0
    const ok = actual === testCase.expect
    if (!ok) failed = true
    console.log(`case ${ok ? 'ok' : 'FAIL'} ${testCase.name}: expect=${testCase.expect} exit-would-be=${actual}`)
  }
  if (failed) {
    console.error('SELF-TEST FAILED')
    return 1
  }
  console.log('SELF-TEST OK')
  return 0
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()
  const results = TREES.map((tree) => {
    try {
      return runAudit(tree)
    } catch (error) {
      return { tree, ok: false, reason: 'npm 不可用：' + (error && error.message ? error.message : String(error)) }
    }
  })
  for (const item of results) {
    console.log(`${item.ok ? 'OK  ' : 'FAIL'} ${item.tree.padEnd(9)} ${item.reason}`)
    if (item.raw) console.log('     ' + item.raw.replace(/\n/g, '\n     '))
  }
  const failed = results.filter((item) => !item.ok)
  if (failed.length > 0) {
    console.error('生产依赖审计失败，涉及安装树: ' + failed.map((item) => item.tree).join(', '))
    return 1
  }
  console.log('三棵安装树的生产依赖均无 high/critical 告警')
  return 0
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  try {
    process.exit(main(process.argv.slice(2)))
  } catch (error) {
    console.error('auditProduction 执行失败: ' + (error && error.message ? error.message : String(error)))
    process.exit(2)
  }
}
