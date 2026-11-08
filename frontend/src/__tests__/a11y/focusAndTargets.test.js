/**
 * ST-P1-05：键盘焦点可见性与触屏目标尺寸的静态检查。
 *
 * 这里检查的是「退化回归」而不是完整人工走查：
 *  - 焦点：全站必须有 :focus-visible 兜底规则，否则只写了 focus:outline-none
 *    的按钮在键盘操作时完全看不出焦点在哪。
 *  - 触屏：图标按钮（无文字内容）必须有最小 24×24 尺寸约束。
 *
 * 真实浏览器里的键盘走查结果见 docs/A11Y.md「键盘人工走查记录」。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'

// cwd 会随调用方式变化（仓库根 / frontend 目录）：npm run verify 在 frontend 下跑，
// npx --prefix frontend 在仓库根跑。两种根都试，找不到就明确失败。
const srcRoot = (() => {
  const fromRepoRoot = path.resolve(process.cwd(), 'frontend/src')
  const fromFrontend = path.resolve(process.cwd(), 'src')
  if (fsSync.existsSync(fromRepoRoot)) return fromRepoRoot
  if (fsSync.existsSync(fromFrontend)) return fromFrontend
  throw new Error('找不到 frontend/src（cwd=' + process.cwd() + '）')
})()
const read = (rel) => fs.readFile(path.join(srcRoot, rel), 'utf8')

describe('键盘焦点可见性', () => {
  it('index.css 提供全站 :focus-visible 兜底（含深色模式）', async () => {
    const css = await read('index.css')
    expect(css).toMatch(/:focus-visible/)
    // 兜底必须覆盖交互元素，而不是只给 .focus-ring 一个类
    expect(css).toMatch(/:where\(a, button, input, select, textarea/)
    // 深色背景上 #4f46e5 对比度不够，必须有单独的深色变体
    expect(css).toMatch(/\.dark[^{]*:focus-visible/)
  })

  it('reduced-motion 下焦点轮廓不能被压掉', async () => {
    const css = await read('index.css')
    // 只看每个 @media (prefers-reduced-motion: reduce) 块内部（括号配对）
    const reduceBodies = []
    let idx = css.indexOf('@media (prefers-reduced-motion: reduce)')
    while (idx !== -1) {
      const openBrace = css.indexOf('{', idx)
      let depth = 0
      let end = openBrace
      for (let i = openBrace; i < css.length; i++) {
        if (css[i] === '{') depth++
        else if (css[i] === '}') {
          depth--
          if (depth === 0) { end = i; break }
        }
      }
      reduceBodies.push(css.slice(openBrace, end))
      idx = css.indexOf('@media (prefers-reduced-motion: reduce)', end)
    }
    expect(reduceBodies.length).toBeGreaterThan(0)
    for (const body of reduceBodies) {
      expect(body).not.toMatch(/outline:\s*none/)
    }
  })
})

describe('触屏目标尺寸', () => {
  it('页面里没有裸的「✕」关闭按钮缺少 aria-label', async () => {
    const offenders = []
    const walk = async (dir) => {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) {
          if (entry.name === '__tests__') continue
          await walk(full)
        } else if (/\.jsx$/.test(entry.name)) {
          const src = await fs.readFile(full, 'utf8')
          const buttons = src.match(/<button\b[\s\S]*?<\/button>/g) || []
          for (const btn of buttons) {
            const text = btn.replace(/<[^>]+>/g, '').trim()
            if (text === '✕' && !/aria-label=/.test(btn)) {
              offenders.push(path.relative(srcRoot, full))
            }
          }
        }
      }
    }
    await walk(srcRoot)
    expect([...new Set(offenders)]).toEqual([])
  })

  it('index.css 提供 .tap-target 最小 24×24 约束', async () => {
    const css = await read('index.css')
    expect(css).toMatch(/\.tap-target/)
    expect(css).toMatch(/min-width:\s*24px/)
    expect(css).toMatch(/min-height:\s*24px/)
  })
})
