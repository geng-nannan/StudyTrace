/**
 * versionSingleSource — 版本号单一真值（计划书 ST-P1-02）
 *
 * 复现的冲突（修复前）：同一个仓库里三个前端位置各写一个版本号——
 *   components/Layout.jsx  侧边栏写着 v2.0.0
 *   pages/Settings.jsx     「关于」显示 1.1.0
 *   pages/Settings.jsx     诊断输出 metadata 写 2.0.0
 * 而 frontend/package.json 是 1.0.0。用户在不同界面看到三个不同的版本号，
 * 备份/诊断导出里记录的版本也无法与发布版本对账。
 *
 * 规格：
 *   - 唯一真值 = frontend/package.json 的 version，构建期注入 __APP_VERSION__；
 *   - 所有界面与导出元数据统一从 src/config/version.js 读取；
 *   - 源码中不得再出现版本号字面量（本测试用扫描方式守住这条）。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { APP_VERSION } from '../../config/version.js'

/** vitest 的 cwd 落在仓库根（--root 只改根目录，不改 cwd）。必须精确取 frontend/ 的 package.json：
 *  根 package.json 没有 version 字段，误读会让守卫静默失效。 */
const FRONTEND_ROOT = [path.resolve(process.cwd(), 'frontend'), process.cwd()]
  .find((dir) => {
    const file = path.join(dir, 'package.json')
    if (!fs.existsSync(file)) return false
    return typeof JSON.parse(fs.readFileSync(file, 'utf8')).version === 'string'
  })
if (!FRONTEND_ROOT) throw new Error('找不到含 version 字段的 frontend/package.json')
const SRC = path.join(FRONTEND_ROOT, 'src')
const PKG = JSON.parse(fs.readFileSync(path.join(FRONTEND_ROOT, 'package.json'), 'utf8'))

/** 递归收集 src 下的业务源码（排除测试目录与本测试自身） */
function collectSources(dir = SRC, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue
      collectSources(full, out)
    } else if (/\.(js|jsx)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

describe('版本单一真值', () => {
  it('APP_VERSION 与 frontend/package.json 完全一致', () => {
    expect(APP_VERSION).toBe(PKG.version)
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/)
  })

  it('业务源码中不再硬编码任何版本号字面量', () => {
    // 覆盖三类写法：'1.2.3' / "v2.0.0"（引号内带 v）/ JSX 文本或裸写的 v2.0.0
    const versionLiteral = /(['"`])v?\d+\.\d+\.\d+\1|\bv\d+\.\d+\.\d+\b/
    const offenders = []
    for (const file of collectSources()) {
      if (path.basename(file) === 'version.js') continue
      const rel = path.relative(SRC, file)
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (versionLiteral.test(line)) offenders.push(rel + ':' + (i + 1))
      })
    }
    expect(offenders, '以下位置硬编码版本号，应改用 config/version.js').toEqual([])
  })

  it('Layout 侧边栏与 Settings 关于/诊断共用同一个版本值', async () => {
    const layout = fs.readFileSync(path.join(SRC, 'components', 'Layout.jsx'), 'utf8')
    const settings = fs.readFileSync(path.join(SRC, 'pages', 'Settings.jsx'), 'utf8')
    for (const [name, src] of [['Layout.jsx', layout], ['Settings.jsx', settings]]) {
      expect(src, name + ' 应从 config/version.js 引入版本').toMatch(
        /import\s*\{[^}]*APP_VERSION(_LABEL)?[^}]*\}\s*from\s*['"][^'"]*config\/version(\.js)?['"]/
      )
      expect(src, name + ' 不得再出现硬编码版本').not.toMatch(/['"`]v?\d+\.\d+\.\d+['"`]/)
    }
  })
})