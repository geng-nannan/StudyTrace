/**
 * ST-P1-05 可访问性：表单可访问名回归。
 *
 * 现状缺陷（本文件先失败）：
 *   Auth / WrongAnswers 手动录入 的 <label> 没有 htmlFor，input 也没有 id / aria-label，
 *   屏幕阅读器读不到字段名。
 *
 * 这里只读源码做静态断言，避免为「每个输入框」写一套脆弱的渲染打桩。
 * 渲染级验证由 axe 套件（a11y/axe*.test.jsx）负责。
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

/** 统计 <label> 里没有 htmlFor 的数量 */
function countOrphanLabels(source) {
  const labels = source.match(/<label\b[^>]*>/g) || []
  return labels.filter(tag => !/htmlFor=/.test(tag)).length
}

describe('表单可访问名（ST-P1-05）', () => {
  it('Auth 登录/注册表单的 label 全部关联到控件', async () => {
    const source = await read('pages/Auth.jsx')
    expect(countOrphanLabels(source)).toBe(0)
  })

  it('WrongAnswers 手动录入表单的 label 全部关联到控件', async () => {
    const source = await read('pages/WrongAnswers.jsx')
    expect(countOrphanLabels(source)).toBe(0)
  })

  it('Notes / Flashcards / Settings 搜索与筛选控件有可访问名', async () => {
    for (const rel of ['pages/Notes.jsx', 'pages/Flashcards.jsx', 'pages/Settings.jsx']) {
      const source = await read(rel)
      expect({ rel, orphans: countOrphanLabels(source) }).toEqual({ rel, orphans: 0 })
    }
  })
})
