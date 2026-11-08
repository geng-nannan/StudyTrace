#!/usr/bin/env node
/**
 * e2e/run-playwright.mjs — 为每次 e2e 运行分配独占端口再交给 Playwright（ST-P1-07）
 *
 * 背景：playwright.config.js 原先写死 3337/3338。任何第二个 Playwright 实例
 * （另一个 worktree、上一次没退干净的服务、本机另开的一次 e2e）都会撞端口，
 * 表现为「偶发失败」：有时报 EADDRINUSE，有时表现为某条用例莫名超时。
 *
 * 做法：每次运行在**启动配置之前**占用两个空闲端口，通过环境变量传给
 * playwright.config.js（它只读环境变量，不含任何写死端口）。关掉占位 socket
 * 到真正 listen 之间有一个很小的窗口，但这比固定端口下「必然互相冲突」好得多，
 * 且同时运行多实例时概率足够低——这一点在报告里如实标为「降低概率」而非「已消除」。
 *
 * 用法：node run-playwright.mjs [playwright 参数...]
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/**
 * 回环目标的代理 bypass（ST-P1-07 验收追加项）。
 *
 * 验收环境的 shell 里带着 HTTP(S)_PROXY，而 e2e 全程只访问 127.0.0.1：
 *   - Playwright 自己的 webServer 探活与后端请求会走代理 → 探活永远失败；
 *   - 浏览器上下文若继承环境代理，页面加载与 /api 请求全部打向代理。
 * 本机无代理变量时测不出这两点，验收环境才暴露。
 * 这里把回环目标显式登记进 NO_PROXY/no_proxy，并给浏览器上下文设置
 * 显式 bypass；两层都做，任一失效仍有一层兜住。
 */
export const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '::1']

/** 把回环地址并入已有的 NO_PROXY 值（保留用户原有条目，去重，不丢内容） */
export function withLoopbackBypass(existing) {
  const entries = String(existing || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
  for (const host of LOOPBACK_HOSTS) {
    if (!entries.includes(host)) entries.push(host)
  }
  return entries.join(',')
}

/** 子进程环境：NO_PROXY/no_proxy 都设，且大小写两套代理变量都要能被 bypass 覆盖 */
export function loopbackEnv(baseEnv = process.env) {
  const bypass = withLoopbackBypass(baseEnv.NO_PROXY || baseEnv.no_proxy)
  return {
    ...baseEnv,
    NO_PROXY: bypass,
    no_proxy: bypass,
    // Playwright 自己的探活用 Node 的 http 栈，读的是 NO_PROXY；
    // 浏览器进程另由 launchOptions.proxy.bypass 决定，见 playwright.config.js。
  }
}

/** 申请一个空闲端口后立刻释放；端口号来自操作系统，不猜、不写死 */
function reservePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

async function main() {
  const [webPort, apiPort] = await Promise.all([reservePort(), reservePort()])
  const cli = path.join(HERE, 'node_modules', '@playwright', 'test', 'cli.js')
  const child = spawn(process.execPath, [cli, 'test', ...process.argv.slice(2)], {
    cwd: HERE,
    stdio: 'inherit',
    env: {
      ...loopbackEnv(),
      STUDYTRACE_E2E_WEB_PORT: String(webPort),
      STUDYTRACE_E2E_API_PORT: String(apiPort),
    },
  })
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => child.kill(signal))
  }
  child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal)
    else process.exit(code ?? 1)
  })
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) main().catch((error) => {
  console.error('e2e 运行器失败：' + (error && error.stack ? error.stack : String(error)))
  process.exit(1)
})
