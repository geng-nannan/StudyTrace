/**
 * notesFirstPaintCost.test.js — Notes 首屏冷启动成本守卫（ST-P1-07 验收收尾）
 *
 * 复现到的红项：firstPaintSmoke 的 Notes 页在慢机器上 20s 超时，其余 6 页通过。
 * 实测分解（本机，vitest/jsdom）：
 *   冷 import Notes.jsx            ≈ 818ms
 *   其中 @phosphor-icons/react 桶  ≈ 744ms   ← 单一主因
 *   NoteCompletionGuide 冷 import  ≈ 650–712ms（它 import 的正是上面那个桶）
 *   GlobalTagSelector              ≈ 178ms（同样来自图标桶）
 *   实际 render()                  ≈ 27ms
 *   断言命中                       ≈ 5ms
 *   兄弟页 Planner / Reflections    ≈ 24ms / 19ms
 * 结论：Notes 的首屏成本几乎全部来自「一次性把 7000+ 图标的桶模块编译并求值」，
 * 与组件自身渲染无关。机器越慢这段越线性放大，于是只有 Notes 撞到超时。
 *
 * 修法：Notes 及其依赖里改用按图标的子路径导入（@phosphor-icons/react/dist/icons/X），
 * 冷 import 与图标总数无关。本文件守住「Notes 的导入图里不得再出现图标桶」。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..', '..')

/** 收集某个模块及其（相对路径）依赖的闭包 */
function importClosure(entryRelative, seen = new Set()) {
  const entry = path.resolve(SRC, entryRelative)
  if (seen.has(entry) || !fs.existsSync(entry)) return seen
  seen.add(entry)
  const source = fs.readFileSync(entry, 'utf8')
  const specifiers = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1])
  for (const specifier of specifiers) {
    if (!specifier.startsWith('.')) continue
    const resolved = path.resolve(path.dirname(entry), specifier)
    // 允许省略扩展名，也允许指向目录（index.js / index.jsx）
    const candidates = [
      resolved,
      `${resolved}.js`,
      `${resolved}.jsx`,
      path.join(resolved, 'index.js'),
      path.join(resolved, 'index.jsx'),
    ]
    const hit = candidates.find((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile())
    if (hit) importClosure(path.relative(SRC, hit), seen)
  }
  return seen
}

/** 把闭包里每个文件读出来，返回 { 相对路径: 源码 } */
function closureSources(entryRelative) {
  const files = importClosure(entryRelative)
  const out = {}
  for (const file of files) out[path.relative(SRC, file)] = fs.readFileSync(file, 'utf8')
  return out
}

/** icon 桶的导入写法：from '@phosphor-icons/react'（不含 /dist/... 子路径） */
function barrelImports(source) {
  return [...source.matchAll(/from\s+['"]@phosphor-icons\/react['"]/g)].length
}

describe('Notes 首屏不加载图标桶', () => {
  it('Notes.jsx 自身不再从图标桶导入', () => {
    const source = fs.readFileSync(path.join(SRC, 'pages', 'Notes.jsx'), 'utf8')
    expect(barrelImports(source)).toBe(0)
    // 必须用按图标的子路径导入，保证成本与图标总数无关
    expect(source).toMatch(/@phosphor-icons\/react\/dist\/icons\//)
  })

  it('Notes 的静态依赖闭包里没有任何文件导入图标桶', () => {
    const sources = closureSources('pages/Notes.jsx')
    // 闭包必须真的扫到了依赖，否则「没命中」没有意义
    expect(Object.keys(sources).length).toBeGreaterThan(5)
    const offenders = Object.entries(sources)
      .filter(([, text]) => barrelImports(text) > 0)
      .map(([rel]) => rel)
    expect(offenders, `这些依赖仍在导入图标桶（冷启动会被拖慢）：${offenders.join(', ')}`).toEqual([])
  })

  it('失败样本必须真被拦：一个导入图标桶的探针文件会被检出', () => {
    // 故意构造的失败样本：证明上面的判定不是「永远为空」
    const probe = "import { Notebook } from '@phosphor-icons/react'\n"
    expect(barrelImports(probe)).toBe(1)
    // 子路径写法不算命中
    expect(barrelImports("import { Notebook } from '@phosphor-icons/react/dist/icons/Notebook'")).toBe(0)
  })
})
