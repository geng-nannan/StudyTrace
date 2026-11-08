import { defineConfig } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// ST-P1-07：端口必须可被自动分配。
// 原先写死 3337/3338，任何第二个 Playwright 实例（另一 worktree、没退干净的上一次运行、
// 本机另开的一次 e2e）都会撞端口，表现为「偶发失败」而不是明确报错。
//
// 注意：Playwright **不会**替我们把 0 换成实际端口，它只拿 webServer.url 里的
// "127.0.0.1:0" 去探活。所以配置必须自己申请一个真实空闲端口，
// 这样直接跑 `node node_modules/@playwright/test/cli.js test`（不经 run-playwright.mjs）
// 也能正常起来。run-playwright.mjs 仍会先申请好并通过环境变量传入。
// 必须在自己进程里也把回环目标排除出代理：
// Playwright 的 webServer 探活（isURLAvailable）跑在本进程，走 Node http 栈并读
// HTTP(S)_PROXY。验收环境有代理时探活会打向代理，表现为
// "Timed out waiting 60000ms from config.webServer"（实测）。
for (const key of ['NO_PROXY', 'no_proxy']) {
  const current = String(process.env[key] || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
  for (const host of ['127.0.0.1', 'localhost', '::1']) {
    if (!current.includes(host)) current.push(host)
  }
  process.env[key] = current.join(',')
}

const port = resolvePort('STUDYTRACE_E2E_WEB_PORT')
const baseURL = `http://127.0.0.1:${port}`
const e2eDirectory = fileURLToPath(new URL('.', import.meta.url))
const backendPort = resolvePort('STUDYTRACE_E2E_API_PORT')
const tempRoot = mkdtempSync(path.join(tmpdir(), 'studytrace-playwright-'))
const vaultPath = path.join(tempRoot, 'vault')
const vaultConfigPath = path.join(tempRoot, 'vault-config.json')
const backendPortFile = path.join(tempRoot, 'vault-port')
const tokenPath = path.join(tempRoot, 'pairing-token')
const pairingToken = randomBytes(32).toString('hex')

/**
 * 环境变量给了就用它，否则向操作系统要一个空闲端口。
 *
 * **必须让整次运行只解析一次**：Playwright 的每个 worker 进程都会重新加载本配置，
 * 各自 freePortSync() 就会得到不同端口，于是 worker 访问的是别的 worker 分配的那个，
 * 全部 net::ERR_CONNECTION_REFUSED（实测 22 failed）。
 * 所以第一次解析后立刻写回 process.env，后续所有 worker 都读到同一个值。
 */
function resolvePort(envName) {
  const configured = Number(process.env[envName])
  if (Number.isInteger(configured) && configured > 0) return configured
  const allocated = freePortSync()
  process.env[envName] = String(allocated)
  return allocated
}

/**
 * 同步申请一个空闲端口。
 * node:net 的 listen 是异步的，而 config 是同步加载的，所以开一个短命子进程完成
 * 「listen(0) → 读端口 → close」并取回端口号。只起一次，代价可忽略。
 */
function freePortSync() {
  const script = [
    'const net=require("node:net")',
    'const s=net.createServer()',
    's.listen(0,"127.0.0.1",()=>{const p=s.address().port;s.close(()=>{process.stdout.write(String(p))})})',
  ].join(';')
  return Number(execFileSync(process.execPath, ['-e', script], { encoding: 'utf8' }).trim())
}
/**
 * 浏览器代理配置：始终显式声明 bypass，回环目标永远直连。
 * 环境里有代理时把代理地址显式交给 Chromium（否则它会自己读环境变量，
 * 行为随 shell 变化）；没有代理时用 DIRECT。
 */
function browserProxyOptions() {
  const env = process.env
  const server = env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy
  return {
    proxy: {
      // Chromium 接受 'direct://' 表示不走代理
      server: server || 'direct://',
      bypass: '127.0.0.1,localhost,::1',
    },
  }
}

mkdirSync(vaultPath)
writeFileSync(vaultConfigPath, JSON.stringify({ vaultPath }), 'utf8')
writeFileSync(tokenPath, `${pairingToken}\n`, { mode: 0o600 })
process.env.STUDYTRACE_E2E_TEMP_ROOT = tempRoot

export default defineConfig({
  // Pass only the temporary credential file path through config metadata. The
  // secret stays in the mode-0600 file and never enters test reports.
  metadata: {
    studyTraceE2e: {
      pairingTokenFile: tokenPath,
      // 端口要等子进程真正 listen 后才知道（端口 0 = 系统分配），子进程把真实端口
      // 写进这两个文件，用例通过 readPublishedPort() 读回。写的是端口号，不是密钥。
      vaultPortFile: backendPortFile,
    },
  },
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: 'list',
  // 产物目录也必须是本次运行独占的：两个 Playwright 实例共用一个 test-results/
  // 会互相删对方的 trace / .playwright-artifacts-*，表现为「trace 解压失败」
  // 与大量莫名超时（ST-P1-07 实测复现）。
  outputDir: path.join(tempRoot, 'test-results'),
  use: {
    baseURL,
    // 引擎可切换（跨浏览器验收用）；默认仍是 chromium，行为不变。
    // 用环境变量而不是 projects 矩阵：本项目 E2E 共享同一套 webServer，
    // projects 并行会让多个引擎争同一对服务端口；按引擎串行跑更确定。
    browserName: (process.env.STUDYTRACE_E2E_BROWSER || 'chromium'),
    headless: true,
    trace: 'retain-on-failure',
    // ST-P1-07 验收追加：浏览器进程必须显式绕过代理。
    // 验收环境的 shell 带 HTTP(S)_PROXY；Chromium 会读环境代理，页面与 /api 请求
    // 全部打向代理导致超时。这里在浏览器进程上显式声明「有代理、但回环直连」：
    // bypass 命中回环目标时不经过 server，其余请求仍按环境语义走代理。
    // 若环境没设代理，用 Chromium 的 DIRECT 语义（无代理）。
    // （Node 侧的探活/curl 由 run-playwright.mjs / dev-stack.mjs 的 NO_PROXY 负责。）
    launchOptions: browserProxyOptions(),
  },
  globalTeardown: path.join(e2eDirectory, 'global-teardown.js'),
  // 只有一个 webServer 条目：两个服务由 dev-stack.mjs 按**确定顺序**拉起
  // （后端先 listen 并回写端口 → 前端用它作 /api 代理目标再启动）。
  // Playwright 的 webServer 是并行启动的，两条独立条目无法表达这个依赖。
  webServer: {
    command: 'node dev-stack.mjs',
    cwd: e2eDirectory,
    env: {
      // Playwright 的 webServer.env 会**替换**整个子进程环境，不是合并。
      // 不带 PATH 时 dev-stack.mjs 里的 spawn('npm', ...) 直接 ENOENT，
      // 表现为「webServer exited early」而不给原因（本机 e2e 全挂的根因）。
      ...process.env,
      STUDYTRACE_VAULT_CONFIG_FILE: vaultConfigPath,
      STUDYTRACE_TOKEN_FILE: tokenPath,
      STUDYTRACE_E2E_PAIRING_TOKEN: pairingToken,
      STUDYTRACE_E2E_VAULT_PORT: String(backendPort),
      STUDYTRACE_E2E_VAULT_PORT_FILE: backendPortFile,
      STUDYTRACE_E2E_WEB_PORT: String(port),
      OBSIDIAN_VAULT_PATH: '',
      SUPABASE_URL: '',
      SUPABASE_ANON_KEY: '',
      VITE_SUPABASE_URL: '',
      VITE_SUPABASE_ANON_KEY: '',
    },
    url: baseURL + '/',
    timeout: 60_000,
    reuseExistingServer: false,
  },
})
