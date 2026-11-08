/**
 * e2eProxyBypass.test.js — E2E 对回环目标强制绕过代理（ST-P1-07 验收追加项）
 *
 * 背景：验收环境的 shell 带 HTTP(S)_PROXY。e2e 全程只访问 127.0.0.1，但
 *   - Playwright 的 webServer 探活与后端请求走 Node http 栈 → 被代理劫持，探活永远失败；
 *   - Chromium 会读环境代理 → 页面与 /api 请求全打向代理导致超时。
 * 本机没有代理变量，所以此前测不出来；验收环境一跑就红。
 *
 * 本文件既做静态守卫（脚本里必须有真实的 bypass 赋值，不许只写在注释里），
 * 也直接调用 run-playwright.mjs 导出的函数验证合并语义。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LOOPBACK_HOSTS, loopbackEnv, withLoopbackBypass } from '../../../../e2e/run-playwright.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const E2E = path.join(REPO_ROOT, 'e2e')
const read = (rel) => fs.readFileSync(path.join(E2E, rel), 'utf8')

const RUNNER = read('run-playwright.mjs')
const STACK = read('dev-stack.mjs')
const CONFIG = read('playwright.config.js')

/** 去掉注释，避免「只在注释里写了 bypass」也算通过 */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

describe('回环目标强制绕过代理', () => {
  it('回环名单包含 127.0.0.1 / localhost / ::1', () => {
    expect(LOOPBACK_HOSTS).toEqual(expect.arrayContaining(['127.0.0.1', 'localhost', '::1']))
  })

  it('合并 bypass 时保留用户已有条目并去重', () => {
    const merged = withLoopbackBypass('corp.internal, 127.0.0.1')
    expect(merged.split(',')).toEqual(expect.arrayContaining(['corp.internal', '127.0.0.1', 'localhost', '::1']))
    // 不重复
    expect(merged.split(',').filter((entry) => entry === '127.0.0.1')).toHaveLength(1)
  })

  it('空值时也能生成完整 bypass', () => {
    expect(withLoopbackBypass(undefined)).toBe('127.0.0.1,localhost,::1')
    expect(withLoopbackBypass('')).toBe('127.0.0.1,localhost,::1')
  })

  it('loopbackEnv 同时设置 NO_PROXY 与 no_proxy，且不清掉原有代理变量', () => {
    const env = loopbackEnv({ HTTP_PROXY: 'http://proxy:8080', NO_PROXY: 'corp.internal' })
    expect(env.NO_PROXY).toContain('127.0.0.1')
    expect(env.no_proxy).toBe(env.NO_PROXY)
    expect(env.NO_PROXY).toContain('corp.internal')
    // 代理变量本身保留（用户可能确实需要它访问外部资源）
    expect(env.HTTP_PROXY).toBe('http://proxy:8080')
  })

  it('run-playwright.mjs 拉起的 Playwright 子进程带 bypass（不是只写注释）', () => {
    const code = stripComments(RUNNER)
    expect(code).toContain('loopbackEnv()')
    expect(code).toMatch(/env:\s*\{[\s\S]{0,200}\.\.\.loopbackEnv\(\)/)
  })

  it('dev-stack.mjs 的两个子进程都拿到同一份带 bypass 的环境', () => {
    const code = stripComments(STACK)
    // 先由 loopbackEnv() 造出共享环境（其中已含 NO_PROXY/no_proxy，由上面的用例证明）
    expect(code).toMatch(/const\s+baseEnv\s*=\s*loopbackEnv\(\)/)
    expect(code).toContain("from './run-playwright.mjs'")
    // 后端与前端各有一处 env 绑定，且都基于 baseEnv
    const backendEnv = code.match(/spawnChild\([^)]*vault-test-server\.cjs[\s\S]{0,160}?env:\s*baseEnv/)
    const frontendEnv = code.match(/spawnChild\([\s\S]{0,240}?env:\s*\{\s*\.\.\.baseEnv/)
    expect(backendEnv, '后端子进程没有绑定 baseEnv').toBeTruthy()
    expect(frontendEnv, '前端子进程没有继承 baseEnv').toBeTruthy()
  })

  it('配置文件自身进程也设置 NO_PROXY（webServer 探活跑在这个进程里）', () => {
    const code = stripComments(CONFIG)
    expect(code).toMatch(/NO_PROXY/)
    // 实际写法是按 key 循环赋值：process.env[key] = ...
    expect(code).toMatch(/process\.env\[key\]\s*=\s*current\.join\(/)
    expect(code).toMatch(/no_proxy/)
  })

  it('端口只解析一次并写回环境变量（否则各 worker 会各分配一个端口）', () => {
    const code = stripComments(CONFIG)
    expect(code).toMatch(/process\.env\[envName\]\s*=\s*String\(/)
  })

  it('浏览器上下文显式声明 bypass，且默认为 direct://', () => {
    const code = stripComments(CONFIG)
    expect(code).toMatch(/bypass:\s*'127\.0\.0\.1,localhost,::1'/)
    expect(code).toContain('direct://')
    expect(code).toMatch(/launchOptions:\s*browserProxyOptions\(\)/)
  })

  it('bypass 声明在可执行代码里，而不是只出现在注释中', () => {
    for (const [name, source] of [
      ['run-playwright.mjs', RUNNER],
      ['dev-stack.mjs', STACK],
      ['playwright.config.js', CONFIG],
    ]) {
      const code = stripComments(source)
      // dev-stack 通过 import 复用 loopbackEnv，不重复写字面量；
      // 因此判据是「引用了 loopbackEnv 或直接出现 bypass 标识」
      const hasRealBypass =
        code.includes('loopbackEnv') || code.includes('NO_PROXY') || code.includes('no_proxy') || code.includes('bypass')
      expect(hasRealBypass, `${name} 的可执行代码里没有回环 bypass`).toBe(true)
    }
  })
})
