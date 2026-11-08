/**
 * windowsLaunchSmoke.test.js — Windows 启动脚本的静态 smoke（ST-P1-03 §6.4）
 *
 * 计划书要求「增加至少一条 Windows 启动 smoke，或明确记录无法覆盖的风险」。
 * 真实 Windows 上跑 .bat / PowerShell 在本仓库的 CI（ubuntu-latest）和开发机（macOS）
 * 上都做不到，因此这里做**静态**校验：脚本存在、编码可解析、引用的启动入口真实存在、
 * 没有把令牌/密钥写死进命令。
 *
 * 明确记录的风险（未验证项）：.bat 在真实 cmd.exe 下的执行行为、路径含空格/中文时的
 * 引号处理、Windows 防火墙与杀软拦截，均未在 Windows 上实测。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..')

/**
 * 仓库根下真实存在的 Windows 启动脚本。
 * 注意：macOS/Linux 上的 .command 与 Windows 的 .bat 是两套文件，Windows 侧目前只有这两个；
 * 缺少「轻量启动 / 停止」的 .bat 是既存缺口，记在报告的未验证项里，不在本任务内新增脚本。
 */
const WINDOWS_LAUNCHERS = ['start.bat', '快速启动.bat']

function exists(relPath) {
  return fs.existsSync(path.join(REPO_ROOT, relPath))
}

describe('Windows 启动 smoke（静态）', () => {
  it('根 package.json 的 Windows 相关入口存在', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'))
    expect(pkg.scripts['start:production']).toContain('node src/index.js')
    expect(exists('backend/src/index.js')).toBe(true)
    expect(exists('frontend/package.json')).toBe(true)
  })

  it.each(WINDOWS_LAUNCHERS)('%s 存在且不是空文件', (relPath) => {
    expect(exists(relPath), `缺少 Windows 启动脚本 ${relPath}`).toBe(true)
    const stat = fs.statSync(path.join(REPO_ROOT, relPath))
    expect(stat.size).toBeGreaterThan(0)
  })

  it('启动脚本引用的 js 入口都真实存在', () => {
    for (const relPath of WINDOWS_LAUNCHERS) {
      const raw = fs.readFileSync(path.join(REPO_ROOT, relPath), 'latin1')
      for (const match of raw.matchAll(/([\w./\\-]+\.(?:js|mjs|cjs))/g)) {
        const candidate = match[1].replace(/\\/g, '/')
        // "Node.js" 是文档/提示文案里的产品名，不是脚本入口
        if (candidate === 'Node.js' || candidate.startsWith('node_modules')) continue
        // .bat 里是 `cd /d "%ROOT%backend" && node src/index.js`，路径相对 backend/
        const fromBackend = 'backend/' + candidate.replace(/^\.\//, '')
        expect(
          exists(candidate) || exists(candidate.replace(/^\.\//, '')) || exists(fromBackend),
          `${relPath} 引用了不存在的入口 ${candidate}（含 backend 相对路径）`,
        ).toBe(true)
      }
    }
  })

  it('启动脚本里没有写死的令牌/密钥', () => {
    const secretPattern = /(sk-[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{36}|AKIA[0-9A-Z]{16}|STUDYTRACE_PAIRING_TOKEN\s*=\s*\S{16,})/
    for (const relPath of WINDOWS_LAUNCHERS) {
      const raw = fs.readFileSync(path.join(REPO_ROOT, relPath), 'latin1')
      expect(secretPattern.test(raw), `${relPath} 疑似写死凭据`).toBe(false)
    }
  })
})
