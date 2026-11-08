import { defineConfig } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// ST-P1-07：端口必须可被自动分配。
// 原先写死 3337/3338，任何第二个 Playwright 实例（另一 worktree、没退干净的上一次运行、
// 本机另开的一次 e2e）都会撞端口，表现为「偶发失败」而不是明确报错。
// 默认 0 = 让操作系统分配空闲端口；需要固定端口（例如手工调试）时用环境变量指定。
// Playwright 会在 0 的情况下自行探测空闲端口并写回 use.baseURL / webServer.url。
const port = Number(process.env.STUDYTRACE_E2E_WEB_PORT ?? '0')
const baseURL = `http://127.0.0.1:${port}`
const e2eDirectory = fileURLToPath(new URL('.', import.meta.url))
const backendPort = Number(process.env.STUDYTRACE_E2E_API_PORT ?? '0')
const tempRoot = mkdtempSync(path.join(tmpdir(), 'studytrace-playwright-'))
const vaultPath = path.join(tempRoot, 'vault')
const vaultConfigPath = path.join(tempRoot, 'vault-config.json')
const backendPortFile = path.join(tempRoot, 'vault-port')
const tokenPath = path.join(tempRoot, 'pairing-token')
const pairingToken = randomBytes(32).toString('hex')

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
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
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
