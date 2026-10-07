/**
 * 回归：使用 toast.* 的文件必须真的拿到 useToast()
 *
 * 背景：Notes.jsx 曾在没有任何 import/声明的情况下调用 toast.success/error/warning/info，
 * 这些交互触发时抛 ReferenceError，且不影响构建，容易被漏掉。
 * 该测试扫描页面与组件源码，防止同类问题再次混入。
 */
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/** vitest 的 jsdom 环境里 import.meta.url 不是 file://，用 cwd 定位源码根 */
const SRC = [join(process.cwd(), 'src'), join(process.cwd(), 'frontend', 'src')]
  .find(dir => existsSync(dir))

function collectJsxFiles(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === '__tests__' || entry === 'node_modules') continue
      collectJsxFiles(full, acc)
    } else if (entry.endsWith('.jsx')) {
      acc.push(full)
    }
  }
  return acc
}

describe('toast 使用规范', () => {
  const files = collectJsxFiles(SRC)

  it('扫描范围覆盖页面与组件源码', () => {
    expect(files.length).toBeGreaterThan(10)
  })

  it('每个使用 toast.* 的文件都引入了 useToast', () => {
    const offenders = files
      .filter(file => {
        const code = readFileSync(file, 'utf8')
        if (!/\btoast\s*\./.test(code)) return false
        return !(/useToast/.test(code) && /from\s+['"][^'"]*ToastProvider/.test(code))
      })
      .map(file => relative(SRC, file))

    expect(offenders).toEqual([])
  })
})
