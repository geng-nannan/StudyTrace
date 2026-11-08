#!/usr/bin/env node
/**
 * e2e/dev-stack.mjs — 按确定顺序拉起 e2e 需要的两个服务（ST-P1-07）
 *
 * 为什么不是两条 webServer：Playwright 的 webServer **并行**启动所有条目，
 * 而前端 vite 的 /api 代理目标必须指向后端**实际**端口；端口由系统分配时，
 * 前端启动那一刻后端很可能还没 listen 完，代理目标就只能是空的或写死的。
 * 这个包装器把顺序变成确定的：
 *   1. 起 vault-test-server（后端），等它把端口写进 STUDYTRACE_E2E_VAULT_PORT_FILE
 *   2. 用读到的端口作 VITE_API_PROXY_TARGET，再起 vite
 *   3. 收到 SIGTERM/SIGINT 时两个子进程一起收掉
 * 端口全部来自环境变量（0 = 系统分配），没有任何写死端口。
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loopbackEnv } from './run-playwright.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FRONTEND = path.resolve(HERE, '..', 'frontend')

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 有界等待端口文件出现；超时即失败，不猜端口 */
async function waitForPortFile(file, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const value = Number(readFileSync(file, 'utf8').trim())
      if (Number.isInteger(value) && value > 0) return value
    } catch {
      /* 还没写 */
    }
    await wait(50)
  }
  throw new Error(`后端在 ${timeoutMs}ms 内没有回写端口（${file}）`)
}

const portFile = process.env.STUDYTRACE_E2E_VAULT_PORT_FILE
if (!portFile) throw new Error('缺少 STUDYTRACE_E2E_VAULT_PORT_FILE')

/** 两个子进程都必须带上回环 bypass：验收环境有 HTTP(S)_PROXY，vite/后端探活都会走代理 */
const baseEnv = loopbackEnv()

const children = []
function spawnChild(command, args, options) {
  const child = spawn(command, args, { stdio: 'inherit', ...options })
  children.push(child)
  return child
}

let shuttingDown = false
function shutdown(code) {
  if (shuttingDown) return
  shuttingDown = true
  for (const child of children) {
    try {
      child.kill('SIGTERM')
    } catch {
      /* already gone */
    }
  }
  setTimeout(() => process.exit(code), 200)
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => shutdown(0))
}

const backend = spawnChild(process.execPath, ['vault-test-server.cjs'], { cwd: HERE, env: baseEnv })
backend.once('exit', (code) => {
  if (!shuttingDown) {
    console.error(`vault-test-server 提前退出（code ${code}）`)
    shutdown(code || 1)
  }
})

const backendPort = await waitForPortFile(portFile)
const proxyTarget = `http://127.0.0.1:${backendPort}`

// 端口一定由配置申请好并通过环境变量传入；缺省就报错，
// 不能落到 '0'——vite 会把 --port 0 当作「没指定」退回 5173，于是 Playwright
// 探活的那个端口上根本没服务（实测：页面 net::ERR_CONNECTION_REFUSED）。
const frontendPort = process.env.STUDYTRACE_E2E_WEB_PORT
if (!frontendPort || frontendPort === '0') {
  throw new Error('缺少 STUDYTRACE_E2E_WEB_PORT（前端端口必须由 playwright.config.js 解析后传入）')
}
const frontend = spawnChild(
  'npm',
  ['run', 'dev', '--', '--host', '127.0.0.1', '--port', frontendPort, '--strictPort'],
  { cwd: FRONTEND, env: { ...baseEnv, VITE_API_PROXY_TARGET: proxyTarget } },
)
frontend.once('exit', (code) => {
  if (!shuttingDown) shutdown(code || 1)
})
