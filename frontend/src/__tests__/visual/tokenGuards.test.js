/**
 * ST-P1-06 视觉一致性守卫测试。
 *
 * 这些断言锁定「同类组件必须来自同一处」与「不新增技术债」，
 * 不是覆盖率凑数：每条都对应 docs/VISUAL-AUDIT.md 里登记过的漂移项。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'

// cwd 会随调用方式变化（仓库根 / frontend 目录）：两种根都试，找不到就明确失败。
const srcRoot = (() => {
  const fromRepoRoot = path.resolve(process.cwd(), 'frontend/src')
  const fromFrontend = path.resolve(process.cwd(), 'src')
  if (fsSync.existsSync(fromRepoRoot)) return fromRepoRoot
  if (fsSync.existsSync(fromFrontend)) return fromFrontend
  throw new Error('找不到 frontend/src（cwd=' + process.cwd() + '）')
})()
const read = (rel) => fs.readFile(path.join(srcRoot, rel), 'utf8')

async function walkJsx(dir) {
  const out = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue
      out.push(...await walkJsx(full))
    } else if (/\.jsx$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

describe('设计 token 层', () => {
  it('index.css 定义最小 token：圆角 / 阴影 / 层级 / 控件高度', async () => {
    const css = await read('index.css')
    expect(css).toMatch(/--st-radius-(sm|md|lg|xl):/)
    expect(css).toMatch(/--st-shadow-(sm|md|lg):/)
    expect(css).toMatch(/--st-z-(dropdown|overlay|modal|toast):/)
    expect(css).toMatch(/--st-control-h-(sm|md|lg):/)
  })

  it('token 只覆盖品牌主色之外的结构性取值，不定义新品牌色', async () => {
    const css = await read('index.css')
    const tokenBlock = css.match(/:root\s*\{[\s\S]*?\}/)?.[0] || ''
    // 已有的字体 token 保留；新增 token 不得引入新的色相变量覆盖 primary
    expect(tokenBlock).not.toMatch(/--st-color-primary/)
    expect(tokenBlock).not.toMatch(/--st-brand/)
  })
})

describe('共享组件只能有一个来源', () => {
  it('空态统一走 GuidedEmptyState，禁止页面自己拼裸「暂无数据」块', async () => {
    const files = await walkJsx(srcRoot)
    const offenders = []
    for (const file of files) {
      if (file.includes('/components/guidance/')) continue
      if (file.includes('__tests__')) continue
      const src = await fs.readFile(file, 'utf8')
      // 「什么都没有」的单行提示且没有引导动作 → 应该用 GuidedEmptyState
      if (/<p[^>]*>\s*暂无数据\s*<\/p>/.test(src)) {
        offenders.push(path.relative(srcRoot, file))
      }
    }
    expect(offenders).toEqual([])
  })

  it('加载态统一使用 LoadingSpinner / Skeleton，不各自转圈', async () => {
    const files = await walkJsx(srcRoot)
    const offenders = []
    for (const file of files) {
      const rel = path.relative(srcRoot, file)
      // 共享加载组件自身与被它替换过的调用点是唯一合法来源
      if (rel.startsWith('components/LoadingSpinner') || rel.startsWith('components/Skeleton')) continue
      if (rel.startsWith('components/shared/InlineSpinner')) continue
      const src = await fs.readFile(file, 'utf8')
      // 同一文件内手写两处以上 animate-spin → 应改用共享的 InlineSpinner。
      // 只剩一处（按钮里的单次转圈）不阻塞：它不构成「同类组件两种表现」。
      const spins = (src.match(/animate-spin/g) || []).length
      if (spins > 1) offenders.push({ rel, spins })
    }
    expect(offenders).toEqual([])
  })
})

describe('技术债守卫', () => {
  it('!important 只允许出现在 index.css 的深色模式覆盖里，且总量不增长', async () => {
    const files = await walkJsx(srcRoot)
    const jsxWithImportant = []
    for (const file of files) {
      const src = await fs.readFile(file, 'utf8')
      if (/!important/.test(src)) jsxWithImportant.push(path.relative(srcRoot, file))
    }
    expect(jsxWithImportant).toEqual([])

    const css = await read('index.css')
    // 只统计真实的 CSS 声明行（`属性: 值 !important;`），
    // 不把注释里提到 !important 的文字算进去——否则写文档说明会推高计数。
    const declarations = css
      .split('\n')
      .filter(line => /^\s*[a-z-]+\s*:.*!important\s*;?\s*$/i.test(line))
    // 2026-11-08 盘点值 46；阈值不上调，只许持平或下降。
    expect(declarations.length).toBeLessThanOrEqual(46)
  })

  it('z-index 层级不出现新的散落魔数（只允许 token 与已登记的几档）', async () => {
    const css = await read('index.css')
    expect(css).toMatch(/--st-z-modal/)
    // 组件里不得出现 z-[9999] 之类的拦截式层级
    const files = await walkJsx(srcRoot)
    const offenders = []
    for (const file of files) {
      const src = await fs.readFile(file, 'utf8')
      if (/z-\[(?:[3-9]\d{3,})\]/.test(src)) offenders.push(path.relative(srcRoot, file))
    }
    expect(offenders).toEqual([])
  })
})

describe('按钮一致性', () => {
  it('主按钮尺寸来自同一组 token，不再出现 4 种以上主按钮内边距', async () => {
    const files = await walkJsx(srcRoot)
    const paddings = new Set()
    for (const file of files) {
      if (path.relative(srcRoot, file).startsWith('components/shared/')) continue
      const src = await fs.readFile(file, 'utf8')
      const matches = src.match(/className="[^"]*bg-primary text-white[^"]*"/g) || []
      for (const m of matches) {
        const pad = m.match(/\bpx-\d+(?:\.\d+)? py-\d+(?:\.\d+)?/)?.[0]
        if (pad) paddings.add(pad)
      }
    }
    // 允许的三档（对应 --st-control-h-*）：
    //   小号 px-4 py-2  / 中号 px-4 py-2.5、px-5 py-2.5 / 全宽 py-2.5
    // 盘点基线是 6 种，见 docs/VISUAL-AUDIT.md §3。
    const allowed = new Set(['px-4 py-2', 'px-4 py-2.5', 'px-5 py-2.5', 'py-2.5'])
    const unexpected = [...paddings].filter(p => !allowed.has(p)).sort()
    expect(unexpected).toEqual([])
  })
})
