import { defineConfig } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const port = 3337
const baseURL = `http://127.0.0.1:${port}`
const frontendDirectory = fileURLToPath(new URL('../frontend', import.meta.url))
const e2eDirectory = fileURLToPath(new URL('.', import.meta.url))
const backendPort = 3338
const backendURL = `http://127.0.0.1:${backendPort}`
const tempRoot = mkdtempSync(path.join(tmpdir(), 'studytrace-playwright-'))
const vaultPath = path.join(tempRoot, 'vault')
const vaultConfigPath = path.join(tempRoot, 'vault-config.json')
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
      vaultBaseURL: backendURL,
    },
  },
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
  },
  globalTeardown: path.join(e2eDirectory, 'global-teardown.js'),
  webServer: [
    {
      command: 'node vault-test-server.cjs',
      cwd: e2eDirectory,
      env: {
        STUDYTRACE_VAULT_CONFIG_FILE: vaultConfigPath,
        STUDYTRACE_TOKEN_FILE: tokenPath,
        STUDYTRACE_E2E_PAIRING_TOKEN: pairingToken,
        STUDYTRACE_E2E_VAULT_PORT: String(backendPort),
        OBSIDIAN_VAULT_PATH: '',
        SUPABASE_URL: '',
        SUPABASE_ANON_KEY: '',
      },
      url: `${backendURL}/healthz`,
      timeout: 60_000,
      reuseExistingServer: false,
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
      cwd: frontendDirectory,
      env: {
        ...process.env,
        VITE_API_PROXY_TARGET: backendURL,
        VITE_SUPABASE_URL: '',
        VITE_SUPABASE_ANON_KEY: '',
      },
      url: `${baseURL}/`,
      timeout: 60_000,
      reuseExistingServer: false,
    },
  ],
})
