/**
 * ST-P1-01 文档端口与一级导航守卫。
 *
 * 背景（计划书 §1.3 发现 7）：docs/PRODUCT.md 的「五个一级入口」写的是一套导航
 * （今日学习 / 知识库 / 今日复习 / 错题库 / 学习进展），实际侧边栏是另一套
 * （今日 / 知识库 / 错题库 / 费曼学习 / 学习反思）。文档说谎比没文档更糟：
 * 新用户按文档去点「今日复习」，界面上根本没有这个入口。
 *
 * 本文件钉住三件可机器验证的事实，防止文档再次漂移：
 * 1. docs/PRODUCT.md 的一级入口表与 Layout.jsx 的 navItems 一致（顺序与路径）；
 * 2. README 里写的端口与脚本实际约定的端口一致（开发 3000/3001、轻量生产 3001）；
 * 3. 根 package.json 有 engines 约束，且 README 声明的 Node 版本落在约束内。
 *
 * 只断言「文档 ↔ 代码」的一致性，不断言产品规则本身。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

// 不能依赖 process.cwd()：用 --root 跑测试时 cwd 是调用目录，不是 <repo>/frontend。
// import.meta.dirname 已是本文件所在目录 .../frontend/src/__tests__/regression，
// 再往上 4 级（__tests__ → src → frontend → 仓库根）就是仓库根。
const ROOT = path.resolve(import.meta.dirname, '../../../..')
const read = (rel) => readFileSync(path.resolve(ROOT, rel), 'utf8')

/**
 * 从 Layout.jsx 抽出 navItems 的 [{ path, label }]，label 可能是 PRODUCT_TERMS 常量
 *
 * ST-P1-04：navItems 已迁移到 components/navigation.js（桌面/移动/更多面板共用一份），
 * Layout.jsx 改为 import。守卫因此改读新文件；仍在 Layout.jsx 里找不到就说明
 * 有人又分叉了导航配置，这里直接报错而不是静默通过。
 */
function sidebarNav() {
  const layoutSrc = read('frontend/src/components/Layout.jsx')
  if (!layoutSrc.includes("./navigation.js")) {
    throw new Error('Layout.jsx 应从 components/navigation.js 导入导航配置')
  }
  const src = read('frontend/src/components/navigation.js')
  const block = src.match(/export const NAV_ITEMS = Object\.freeze\(\[([\s\S]*?)\n\]\)/)
  if (!block) throw new Error('navigation.js 里找不到 NAV_ITEMS')
  const terms = read('frontend/src/config/product.js')
  const termMap = {}
  for (const m of terms.matchAll(/^\s*(\w+): '([^']+)',/gm)) termMap[m[1]] = m[2]
  const items = []
  for (const line of block[1].split('\n')) {
    const m = line.match(/path:\s*'([^']+)'.*?label:\s*(?:PRODUCT_TERMS\.(\w+)|'([^']+)')/)
    if (!m) continue
    items.push({ path: m[1], label: m[3] ?? termMap[m[2]] })
  }
  return items
}

describe('ST-P1-01 docs/PRODUCT.md 一级入口与侧边栏一致', () => {
  it('入口表的路径与顺序等于 Layout.jsx navItems', () => {
    const nav = sidebarNav()
    expect(nav.length).toBeGreaterThan(0)

    const doc = read('docs/PRODUCT.md')
    // 标题与小节内允许有说明文字，第一段以 | 开头的连续行就是入口表
    const table = doc.match(/## 五个一级入口\n([\s\S]*?)(?=\n## )/)
    if (!table) throw new Error('PRODUCT.md 缺少「五个一级入口」小节')

    const tableLines = table[1].split('\n').filter((l) => l.startsWith('|'))
    const rows = tableLines
      .map((l) => l.match(/^\|\s*([^|]+?)\s*\|\s*\x60([^\x60]+)\x60\s*\|/))
      .filter(Boolean)
      .map((m) => ({ entry: m[1], path: m[2] }))

    expect(rows.map((r) => r.path)).toEqual(nav.map((n) => n.path))
    // 入口显示名必须就是侧边栏那个词，否则用户按文档找不到入口
    for (let i = 0; i < rows.length; i++) {
      expect(rows[i].entry, `第 ${i + 1} 个入口名应与侧边栏标签一致`).toBe(nav[i].label)
    }
  })

  it('文档不得把已下线的一级入口写成侧边栏入口', () => {
    const nav = sidebarNav()
    const paths = nav.map((n) => n.path)
    // /review 与 /analytics 仍有路由，但已不是一级导航入口
    expect(paths).not.toContain('/review')
    expect(paths).not.toContain('/analytics')
  })
})

describe('ST-P1-01 文档端口与脚本一致', () => {
  const readme = read('README.md')

  it('README 的开发模式端口与 vite 配置 / 后端默认端口一致', () => {
    const vite = read('frontend/vite.config.js')
    const vitePort = vite.match(/server:\s*{[\s\S]*?port:\s*(\d+)/)
    expect(vitePort, 'vite.config.js 应显式声明 server.port').toBeTruthy()
    expect(readme).toContain(`127.0.0.1:${vitePort[1]}`)

    const backendEnv = read('backend/.env.example')
    const apiPort = backendEnv.match(/^PORT=(\d+)$/m)
    expect(apiPort, '.env.example 应声明 PORT').toBeTruthy()
    expect(readme).toContain(`127.0.0.1:${apiPort[1]}`)
  })

  it('README 的轻量生产端口与启动脚本一致', () => {
    const light = read('轻量启动.command')
    const portLine = light.match(/PORT="\$\{PORT:-(\d+)\}"/)
    expect(portLine, '轻量启动.command 应有 PORT 默认值').toBeTruthy()
    expect(readme).toContain(`127.0.0.1:${portLine[1]}`)
  })

  it('README 不再用会踩 IPv6 代理歧义的 localhost 地址作为访问入口', () => {
    // vite dev server 默认只监听 ::1，localhost 可能解析成 127.0.0.1 而连不上
    expect(readme).not.toMatch(/http:\/\/localhost:\d+/)
  })
})

describe('ST-P1-01 Node 版本约束一致', () => {
  it('根 package.json 声明 engines 且包含 README 写明的实测 Node 主版本', () => {
    const pkg = JSON.parse(read('package.json'))
    expect(pkg.engines, '根 package.json 应有 engines').toBeTruthy()
    expect(pkg.engines.node, 'engines.node 应是非空的版本范围').toMatch(/\d+/)

    // README 承诺「仅在 Node vX 上实测」，这个 X 必须真的落在 engines 范围内
    const readmeText = read('README.md')
    const m = readmeText.match(/Node(?:\.js)? v?(\d+)[^\n]{0,40}(实测|验证)/)
    expect(m, 'README 应写明实测过的 Node 主版本').toBeTruthy()
    const testedMajor = Number(m[1])

    const minMajor = Number((pkg.engines.node.match(/(\d+)/) || [])[1])
    expect(testedMajor).toBeGreaterThanOrEqual(minMajor)
  })
})
