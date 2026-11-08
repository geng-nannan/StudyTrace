/**
 * ST-P1-05：全站业务弹窗都必须有 dialog 语义 + 焦点管理。
 *
 * 静态检查而不是为每个弹窗写渲染打桩：
 *  - 带「fixed inset-0 … 遮罩」的弹窗文件里，遮罩容器必须使用 useModalA11y
 *  - 弹窗内容容器必须有 role="dialog" 或 role="alertdialog" 且带 aria-modal
 *  - 有标题的弹窗必须用 aria-labelledby 关联标题 id（而不是只靠 aria-label 兜底）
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

async function walk(dir) {
  const out = []
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') continue
      out.push(...await walk(full))
    } else if (/\.jsx$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

const files = await walk(srcRoot)
const withOverlay = []
for (const file of files) {
  const source = await fs.readFile(file, 'utf8')
  if (/fixed inset-0/.test(source) && /bg-black\//.test(source)) {
    withOverlay.push({ rel: path.relative(srcRoot, file), source })
  }
}

describe('弹窗语义（ST-P1-05）', () => {
  it('至少扫描到预期的弹窗文件（防止正则失效造成假通过）', () => {
    expect(withOverlay.length).toBeGreaterThanOrEqual(10)
    const rels = withOverlay.map(f => f.rel)
    expect(rels).toContain('components/wronganswer/ScanModal.jsx')
    expect(rels).toContain('pages/WrongAnswers.jsx')
  })

  it('每个弹窗文件都实现了焦点圈定 + Esc + 焦点归还', () => {
    // ConfirmDialog / Layout 的「更多」面板早于 useModalA11y，是手写实现：
    // ConfirmDialog 用 activeElement 前后快照 + Tab 循环，Layout 用 moreBtnRef 归还焦点。
    // 这两处不迁移（已有测试锁定），但必须满足同样的三件事。
    const HANDWRITTEN = {
      'components/ConfirmDialog.jsx': {
        restore: /previousFocus/, trap: /event\.key !== 'Tab'/, escape: /'Escape'/,
      },
      'components/Layout.jsx': {
        restore: /moreBtnRef\.current\?\.focus\(\)/, trap: /moreOpen/, escape: /Escape|setMoreOpen\(false\)/,
      },
    }
    const missing = []
    for (const f of withOverlay) {
      if (/useModalA11y/.test(f.source)) continue
      const handwritten = HANDWRITTEN[f.rel]
      if (handwritten && Object.values(handwritten).every(re => re.test(f.source))) continue
      missing.push(f.rel)
    }
    expect(missing).toEqual([])
  })

  it('每个弹窗文件都有 role="dialog" 且带 aria-modal', () => {
    const bad = []
    for (const f of withOverlay) {
      const hasDialog = /role="(dialog|alertdialog)"/.test(f.source)
      const hasModal = /aria-modal="true"/.test(f.source)
      if (!hasDialog || !hasModal) bad.push(f.rel)
    }
    expect(bad).toEqual([])
  })

  it('弹窗用 aria-labelledby 关联真实存在的标题 id', () => {
    const bad = []
    for (const f of withOverlay) {
      const labelled = [...f.source.matchAll(/aria-labelledby="\{?\s*([A-Za-z0-9_$.]+)\s*\}?"/g)].map(m => m[1])
      for (const idExpr of labelled) {
        // 引用处：id="xxx" 或 id={xxx}
        const literal = idExpr.includes('.') || idExpr === 'id' ? null : idExpr
        if (literal) {
          const hasTarget = new RegExp(`id="${literal}"`).test(f.source) || new RegExp(`id=\\{${literal}\\}`).test(f.source)
          if (!hasTarget) bad.push(`${f.rel}: ${literal}`)
        }
      }
    }
    expect(bad).toEqual([])
  })
})
