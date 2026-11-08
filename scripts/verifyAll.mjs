#!/usr/bin/env node
/**
 * verifyAll.mjs — 本地 `npm run verify` 与 CI(.github/workflows/verify.yml) 的**唯一门禁清单**
 *
 * 背景（ST-P1-03）：此前本地 verify 是一条串起来的 npm 链，CI 是另一份步骤清单，
 * 两边口径不一致——本地跑的是裸 vitest（不读 coverage.thresholds，覆盖率门槛等于没跑），
 * 也没有依赖审计和秘密扫描；CI 有，本地没有。两份清单各改各的，必然继续漂移。
 *
 * 现在两边共用这一份 GATES 定义：
 *   - 本地：npm run verify             → 全部跑
 *   - 本地：npm run verify:lists        → 只打印清单（与 CI 顺序一致，可核对）
 *   - CI  ：node scripts/verifyAll.mjs --only <step>
 *
 * 纪律：任何一个 gate 失败就是整体失败，没有任何 --force / 忽略开关。
 *
 * 退出码：0 = 全部通过；1 = 有 gate 失败；2 = 参数错误。
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/**
 * 门禁清单。id 同时是 CI 里 `--only` 的取值，改名等于改 CI，必须同步改 verify.yml。
 * run: 交给 shell 执行的完整命令（`sh -c`），cwd 统一为仓库根，命令内部自己 cd。
 * shell: 需要 pipefail 的步骤显式声明 bash，避免 CI(ubuntu) 与本地(macOS) 行为漂移。
 */
export const GATES = [
  {
    id: 'frontend-lint-typecheck',
    title: '前端静态检查（ESLint + 渐进式类型检查）',
    run: 'cd frontend && npm run lint && npm run typecheck',
  },
  {
    id: 'backend-lint',
    title: '后端静态检查（ESLint）',
    run: 'cd backend && npm run lint',
  },
  {
    id: 'frontend-coverage',
    title: '前端测试 + 覆盖率门槛（vitest run --coverage）',
    // 必须是 --coverage：只有带 --coverage 时才读 vitest.config.ts 的 coverage.thresholds，
    // 裸 `vitest run` 会让 lines 门槛静默失效。
    // ST-P1-07：输出同时落盘到 .verify-artifacts/，并用固定 reportsDirectory，
    // 这样「跑完看不到统计」不再因为临时目录被并发运行删掉而丢失证据。
    run: 'cd frontend && npx vitest run --coverage',
    artifactLog: path.join('.verify-artifacts', 'frontend-coverage.log'),
    coverageDir: path.join('.verify-artifacts', 'coverage'),
  },
  {
    id: 'frontend-build',
    title: '前端生产构建',
    run: 'cd frontend && npm run build',
  },
  {
    id: 'e2e',
    title: '前端真实浏览器 E2E',
    run: 'cd e2e && npm test',
  },
  {
    id: 'build-smoke',
    title: '前端构建产物 smoke 检查（纯静态）',
    run: 'node scripts/verifyAll.mjs --only build-smoke',
  },
  {
    id: 'runtime-smoke',
    title: '运行时 smoke（启动服务 + 静态托管 + 认证接线）',
    run: 'node scripts/verifyAll.mjs --only runtime-smoke',
  },
  {
    id: 'backend-test',
    title: '后端测试（node --test）',
    run: 'cd backend && npm test',
  },
  {
    id: 'backend-syntax',
    title: '后端语法检查（node --check）',
    run: "cd backend && find src -name '*.js' -exec node --check {} +",
  },
  {
    id: 'audit',
    title: '生产依赖审计（npm audit --omit=dev --audit-level=high）',
    run: 'node scripts/auditProduction.mjs',
  },
  {
    id: 'secrets',
    title: '秘密模式检查（受控文件）',
    run: 'node scripts/secretScan.mjs',
  },
]

const SMOKE_PORT = Number(process.env.STUDYTRACE_VERIFY_PORT || 3210)

/** 纯静态检查：构建产物里必须有 dist/index.html 和它引用的入口脚本 */
async function runBuildSmoke() {
  const { existsSync, readFileSync } = await import('node:fs')
  const indexPath = path.join(REPO_ROOT, 'frontend', 'dist', 'index.html')
  if (!existsSync(indexPath)) {
    console.error(`构建产物缺失：${indexPath}`)
    return 1
  }
  const html = readFileSync(indexPath, 'utf8')
  const match = html.match(/src="([^"]*\/assets\/[^"]*\.js)"/)
  if (!match) {
    console.error('dist/index.html 里找不到 /assets/*.js 入口脚本')
    return 1
  }
  const entry = match[1]
  const entryPath = path.join(REPO_ROOT, 'frontend', 'dist', entry.replace(/^\//, ''))
  if (!existsSync(entryPath)) {
    console.error(`入口资源不存在：${entryPath}`)
    return 1
  }
  console.log(`OK：构建产物入口资源 ${entry} 存在`)
  return 0
}

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * 运行时 smoke：真启动一次服务（不是 jsdom、不是 stub），断言
 *   1) / 返回 200 且含入口资源
 *   2) 该入口资源可被取到
 *   3) 未带凭证的 /api/ai/health 返回 401
 * 令牌文件指向临时目录，不碰仓库里的 backend/.auth-token。
 */
async function runRuntimeSmoke() {
  const { spawn } = await import('node:child_process')
  const { mkdtempSync, writeFileSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')

  const tmpRoot = mkdtempSync(path.join(tmpdir(), 'studytrace-verify-smoke-'))
  const tokenFile = path.join(tmpRoot, 'token')
  writeFileSync(tokenFile, 'verify-smoke-token\n', { mode: 0o600 })
  const base = `http://127.0.0.1:${SMOKE_PORT}`

  const child = spawn(process.execPath, ['backend/src/index.js'], {
    cwd: REPO_ROOT,
    env: { ...process.env, PORT: String(SMOKE_PORT), STUDYTRACE_TOKEN_FILE: tokenFile },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const logChunks = []
  child.stdout.on('data', (chunk) => logChunks.push(chunk))
  child.stderr.on('data', (chunk) => logChunks.push(chunk))

  const finish = () => {
    try {
      child.kill('SIGTERM')
    } catch {
      /* already gone */
    }
  }

  try {
    let ready = false
    for (let i = 0; i < 40; i += 1) {
      try {
        const res = await fetch(base + '/', { signal: AbortSignal.timeout(1000) })
        if (res.ok) {
          ready = true
          break
        }
      } catch {
        /* not up yet */
      }
      sleepMs(500)
    }
    if (!ready) {
      console.error('服务在 20s 内未就绪')
      console.error(Buffer.concat(logChunks).toString('utf8').slice(-2000))
      return 1
    }

    const indexRes = await fetch(base + '/', { headers: { 'cache-control': 'no-cache' } })
    if (indexRes.status !== 200) {
      console.error(`GET / 期望 200，实际 ${indexRes.status}`)
      return 1
    }
    const html = await indexRes.text()
    const entryMatch = html.match(/\/assets\/[^"]*\.js/)
    if (!entryMatch) {
      console.error('GET / 返回的 HTML 里找不到 /assets/*.js')
      return 1
    }
    const entry = entryMatch[0]

    const assetRes = await fetch(base + entry)
    if (assetRes.status !== 200) {
      console.error(`GET ${entry} 期望 200，实际 ${assetRes.status}`)
      return 1
    }

    const healthRes = await fetch(base + '/api/ai/health')
    if (healthRes.status !== 401) {
      console.error(`未认证 GET /api/ai/health 期望 401，实际 ${healthRes.status}`)
      return 1
    }

    // 防御性：日志里不应出现令牌原文
    const log = Buffer.concat(logChunks).toString('utf8')
    if (log.includes('verify-smoke-token')) {
      console.error('服务日志里出现了令牌原文')
      return 1
    }
    console.log(`OK：静态托管 index.html=200、入口资源 ${entry}=200、未认证 /api/ai/health=401`)
    return 0
  } finally {
    finish()
    // 等子进程真的退出，避免端口占用影响下一次运行
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 3000)
      child.on('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
}

/**
 * 从覆盖率门禁的原始输出里抽出「可追溯的统计行」。
 * 无论门禁通过还是失败都必须打印：失败时最容易只剩一条 ENOENT/超时，
 * 看不到到底跑了多少测试、覆盖率多少，无法判断红的是门槛还是环境。
 * @param {string} output vite + vitest 的原始输出
 */
export function summarizeFrontendCoverage(output) {
  const text = String(output || '')
  const pick = (pattern) => {
    const match = text.match(pattern)
    return match ? match[0].replace(/\s+/g, ' ').trim() : null
  }
  const testFiles = pick(/Test Files\s+\S+.*?(?=\n|$)/)
  const tests = pick(/Tests\s+\S+.*?(?=\n|$)/)
  const allFiles = pick(/All files\s*\|[^\n]*/)
  const errors = pick(/Error: ENOENT[^\n]*/)
  const failedCase = pick(/FAIL\s+\S+\s*>\s*[^\n]*/)
  return { testFiles, tests, allFiles, errors, failedCase }
}

/** 读 coverage-summary.json 的 total 行（存在才有；用于门禁通过后的机器可核对留档） */
function readCoverageSummaryTotal(dir) {
  try {
    const raw = readFileSync(path.join(dir, 'coverage-summary.json'), 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && parsed.total ? parsed.total : null
  } catch {
    return null
  }
}

function formatCoverageReport(gate, status, summary, total) {
  const lines = [`覆盖率门禁统计（${status === 0 ? '通过' : '失败'}）：`]
  const push = (label, value) => lines.push(`  ${label}：${value === null || value === undefined ? '（未产出）' : value}`)
  push('Test Files', summary.testFiles)
  push('Tests', summary.tests)
  push('All files', summary.allFiles)
  if (total) {
    push(
      'coverage-summary.json total',
      `lines ${total.lines && total.lines.pct}% / statements ${total.statements && total.statements.pct}% / branches ${total.branches && total.branches.pct}% / functions ${total.functions && total.functions.pct}%`,
    )
  } else {
    push('coverage-summary.json total', null)
  }
  if (summary.failedCase) push('失败用例', summary.failedCase)
  if (summary.errors) push('错误', summary.errors)
  if (gate.artifactLog) push('原始输出留档', gate.artifactLog)
  return lines.join('\n')
}

function runShell(gate) {
  const result = spawnSync('bash', ['-c', gate.run], { cwd: REPO_ROOT, stdio: 'inherit' })
  if (result.error) {
    console.error(`${gate.id} 执行失败：${result.error.message}`)
    return 1
  }
  return result.status === null ? 1 : result.status
}

/**
 * 覆盖率门禁专用执行器：输出既打到屏幕，也完整落盘一份。
 * 失败时仍然打印测试数与覆盖率汇总，避免「只知道红了、不知道为什么红」。
 */
function runCoverageGate(gate) {
  const logPath = path.join(REPO_ROOT, gate.artifactLog)
  const coverageDir = path.join(REPO_ROOT, gate.coverageDir)
  mkdirSync(path.dirname(logPath), { recursive: true })
  rmSync(coverageDir, { recursive: true, force: true })
  mkdirSync(coverageDir, { recursive: true })

  const result = spawnSync('bash', ['-c', gate.run], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, STUDYTRACE_COVERAGE_DIR: coverageDir },
    maxBuffer: 64 * 1024 * 1024,
  })
  const output = `${result.stdout || ''}${result.stderr || ''}`
  writeFileSync(logPath, output, 'utf8')
  // vitest 的 text reporter 输出到 stderr，逐字回放到屏幕，保持和直跑一致的可见性
  process.stdout.write(output)

  const status = result.error ? 1 : result.status === null ? 1 : result.status
  const summary = summarizeFrontendCoverage(output)
  const total = readCoverageSummaryTotal(coverageDir)
  console.log('')
  console.log(formatCoverageReport(gate, status, summary, total))
  if (result.error) console.error(`${gate.id} 执行失败：${result.error.message}`)
  return status
}

function printPlan() {
  console.log('门禁清单（本地 npm run verify 与 .github/workflows/verify.yml 共用）：')
  GATES.forEach((gate, index) => {
    console.log(`${String(index + 1).padStart(2, ' ')}. ${gate.id.padEnd(24)} ${gate.title}`)
    console.log(`    ${gate.run}`)
  })
  return 0
}

async function main(argv) {
  if (argv.includes('--print-plan')) return printPlan()

  const only = []
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--only') only.push(argv[i + 1])
  }
  const selected = only.length > 0 ? GATES.filter((gate) => only.includes(gate.id)) : GATES
  if (only.length > 0 && selected.length !== only.length) {
    const known = GATES.map((gate) => gate.id).join(', ')
    console.error(`未知的 --only 取值：${only.filter((id) => !GATES.some((g) => g.id === id)).join(', ')}；可用：${known}`)
    return 2
  }

  const failures = []
  for (const gate of selected) {
    console.log(`\n=== [${gate.id}] ${gate.title} ===`)
    let status
    if (gate.id === 'build-smoke') status = await runBuildSmoke()
    else if (gate.id === 'runtime-smoke') status = await runRuntimeSmoke()
    else if (gate.id === 'frontend-coverage') status = runCoverageGate(gate)
    else status = runShell(gate)
    if (status !== 0) {
      failures.push(gate.id)
      console.error(`*** [${gate.id}] 失败（exit ${status}）`)
      if (only.length === 0) break // 全量跑：第一个失败就停，和 CI 的失败即止一致
    }
  }

  console.log('')
  if (failures.length > 0) {
    console.error(`verify 失败：${failures.join(', ')}`)
    return 1
  }
  console.log(`verify 通过：${selected.length} 个门禁全绿`)
  return 0
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error('verifyAll 执行失败：' + (error && error.stack ? error.stack : String(error)))
      process.exit(1)
    })
}
