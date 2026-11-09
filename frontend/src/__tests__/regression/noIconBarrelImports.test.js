/**
 * noIconBarrelImports.test.js — 全 src 禁止图标桶导入（ST-P1-07 收口）
 *
 * 背景：`@phosphor-icons/react` 是 7000+ 图标的桶模块。从它导入任何一个图标，
 * 都会把整包的编译与求值成本带到该模块（本机冷加载实测 ≈900ms）。
 * 慢机器上线性放大，曾导致 Notes 首屏 20s 超时（ST-P1-07 首次定位）。
 * 单图标子路径导入（`@phosphor-icons/react/dist/icons/X`）的成本与图标总数无关。
 *
 * 本守卫把规则从「Notes 的依赖闭包」**扩大到整个 src**：
 * 任何源码文件只要从桶导入就红。测试文件本身不受限（探针需要构造反例）。
 *
 * 反证：本文件自带一条用例，临时写入一个桶导入探针文件，断言守卫能检出它，
 * 然后删除。没有这一步，「全仓库 0 命中」可能只是扫描器没工作。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..', '..')
const BARREL = /from\s+['"]@phosphor-icons\/react['"]/

/** 递归收集 src 下所有源码文件（排除测试目录） */
function collectSourceFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue
      collectSourceFiles(full, out)
    } else if (/\.(js|jsx)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

describe('全 src 禁止图标桶导入', () => {
  it('扫描器确实扫到了源码文件（防止空目录导致假绿）', () => {
    const files = collectSourceFiles(SRC)
    expect(files.length).toBeGreaterThan(50)
  })

  it('没有任何源码文件从 @phosphor-icons/react 桶导入', () => {
    const offenders = collectSourceFiles(SRC)
      .filter((file) => BARREL.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(SRC, file))
    expect(offenders, `这些文件仍在从图标桶导入：${offenders.join(', ')}`).toEqual([])
  })

  it('反证：临时新增一个桶导入确实会被检出', () => {
    const probePath = path.join(SRC, 'zz-barrel-probe.js')
    fs.writeFileSync(probePath, "import { Notebook } from '@phosphor-icons/react'\nexport default 1\n", 'utf8')
    try {
      const offenders = collectSourceFiles(SRC).filter((file) => BARREL.test(fs.readFileSync(file, 'utf8')))
      expect(offenders.length).toBe(1)
      expect(path.relative(SRC, offenders[0])).toBe('zz-barrel-probe.js')
    } finally {
      fs.rmSync(probePath, { force: true })
    }
    // 清理后必须回到 0，证明反例不是把错误永久留在仓库里
    const after = collectSourceFiles(SRC).filter((file) => BARREL.test(fs.readFileSync(file, 'utf8')))
    expect(after).toEqual([])
  })

  it('子路径写法不被误判为桶导入', () => {
    expect(BARREL.test("import { Notebook } from '@phosphor-icons/react/dist/icons/Notebook'")).toBe(false)
    expect(BARREL.test("import { Notebook } from '@phosphor-icons/react'")).toBe(true)
  })
})
