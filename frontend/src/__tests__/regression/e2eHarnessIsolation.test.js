/**
 * e2eHarnessIsolation.test.js — E2E 运行环境的确定性守卫（ST-P1-07）
 *
 * 背景：core-workflows 的用例（Obsidian 笔记 / 通知开关 / answer-sheet / 备份恢复）
 * 在并行开发与 CI 下偶发红，单跑必过。实测定位到的不是测试里的 sleep 不够，而是
 * **运行环境本身不独占**：
 *   1) playwright.config.js 把 3337/3338 写死。第二个 Playwright 实例（另一 worktree、
 *      上次没退干净的服务）必然撞端口——本机已用两个目录并发复现出
 *      "…is already used" 与整批用例超时。
 *   2) 两个实例还共用 e2e/test-results/ 与 .playwright-artifacts-*，互相删对方的 trace，
 *      表现为 "End of central directory record signature not found" 与莫名超时。
 *   3) 备份恢复用例把 baseURL 又硬编码成 127.0.0.1:3337；端口一旦动态化就指向空气。
 * 本文件把这些约束钉死。端口取值只能来自 run-playwright.mjs（系统分配），
 * 测试与配置里 **不得** 再出现写死的 e2e 端口。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const E2E = path.join(REPO_ROOT, 'e2e')
const read = (rel) => fs.readFileSync(path.join(E2E, rel), 'utf8')

const CONFIG = read('playwright.config.js')
const RUNNER = read('run-playwright.mjs')
const STACK = read('dev-stack.mjs')
const SPECS = fs
  .readdirSync(path.join(E2E, 'tests'))
  .filter((name) => name.endsWith('.spec.js'))
  .map((name) => ({ name, source: read(path.join('tests', name)) }))

/** 曾经写死的两个端口；改成动态后只用来断言「没有残留」 */
const LEGACY_PORTS = ['3337', '3338']

describe('E2E 端口分配确定性', () => {
  it('配置、运行器、服务栈与所有 spec 里都不再出现写死的 e2e 端口', () => {
    // 只扫可执行代码：注释里写明「原先写死 3337/3338」是变更说明，不算写死端口
    const stripComments = (source) =>
      source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
    const sources = [
      ['playwright.config.js', stripComments(CONFIG)],
      ['run-playwright.mjs', stripComments(RUNNER)],
      ['dev-stack.mjs', stripComments(STACK)],
      ...SPECS.map((spec) => [`tests/${spec.name}`, stripComments(spec.source)]),
    ]
    for (const [name, source] of sources) {
      for (const legacy of LEGACY_PORTS) {
        expect(source.includes(legacy), `${name} 仍写死端口 ${legacy}`).toBe(false)
      }
    }
  })

  it('端口由运行器向操作系统申请，并通过环境变量传入配置', () => {
    expect(RUNNER).toContain('STUDYTRACE_E2E_WEB_PORT')
    expect(RUNNER).toContain('STUDYTRACE_E2E_API_PORT')
    // listen(0) = 让操作系统分配空闲端口
    expect(RUNNER).toMatch(/listen\(0,\s*'127\.0\.0\.1'/)
    expect(CONFIG).toContain('STUDYTRACE_E2E_WEB_PORT')
    expect(CONFIG).toContain('STUDYTRACE_E2E_API_PORT')
  })

  it('端口由系统分配，不使用任何写死的具体端口兜底', () => {
    // 端口来自 resolvePort()：环境变量优先，否则 freePortSync()（listen(0)）。
    expect(CONFIG).toMatch(/resolvePort\('STUDYTRACE_E2E_WEB_PORT'\)/)
    expect(CONFIG).toMatch(/resolvePort\('STUDYTRACE_E2E_API_PORT'\)/)
    expect(CONFIG).toContain('listen(0')
    // 任何「?? 一个具体端口」都等于写死端口，必须判红
    const fallbacks = [...CONFIG.matchAll(/\?\?\s*'(\d+)'/g)].map((match) => match[1])
    expect(fallbacks).toEqual([])
  })

  it('服务启动顺序是确定的：后端先 listen 并回写端口，前端再用它做代理目标', () => {
    // Playwright 的 webServer 是并行启动的，两条独立条目无法表达先后依赖，
    // 所以必须只有一个条目指向按序启动的 dev-stack.mjs
    expect(CONFIG).toMatch(/webServer:\s*\{/)
    expect(CONFIG).not.toMatch(/webServer:\s*\[/)
    expect(CONFIG).toContain('node dev-stack.mjs')
    expect(STACK).toContain('STUDYTRACE_E2E_VAULT_PORT_FILE')
    expect(STACK).toContain('VITE_API_PROXY_TARGET')
    // 必须是有界等待，不允许无限轮询或固定 sleep 凑时序
    expect(STACK).toMatch(/Date\.now\(\)\s*<\s*deadline/)
  })

  it('每次运行的产物目录独占，避免两个实例互相删 trace', () => {
    expect(CONFIG).toMatch(/outputDir:\s*path\.join\(tempRoot/)
    expect(CONFIG).not.toMatch(/outputDir:\s*'test-results'/)
  })

  it('补充 context 的用例复用夹具 baseURL，不再自己拼端口', () => {
    const spec = SPECS.find((item) => item.name === 'core-workflows.spec.js')
    expect(spec).toBeTruthy()
    expect(spec.source).toMatch(/browser\.newContext\(\)/)
    expect(spec.source).not.toMatch(/newContext\(\{[^}]*baseURL/)
  })

  it('后端地址取自本次运行回写的端口文件，而不是配置里静态拼出的值', () => {
    const spec = SPECS.find((item) => item.name === 'core-workflows.spec.js')
    expect(spec).toBeTruthy()
    expect(spec.source).toContain('vaultPortFile')
    expect(CONFIG).toContain('vaultPortFile')
  })

  it('没有靠加 sleep / 重试次数来掩盖竞态', () => {
    for (const spec of SPECS) {
      expect(spec.source, `tests/${spec.name} 里出现了固定 sleep`).not.toMatch(
        /waitForTimeout\(\s*\d+/,
      )
    }
    expect(CONFIG).not.toMatch(/retries:\s*\d+/)
  })
})
