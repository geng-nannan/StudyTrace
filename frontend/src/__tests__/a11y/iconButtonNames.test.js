/**
 * 可访问性回归：图标按钮必须有可访问名。
 *
 * 复现的缺陷（2026-12-04 查实）：
 *  9 个「关闭 / 移除」类图标按钮只有 ✕ / × / &times; 字面量，没有任何可访问名。
 *  屏幕阅读器只念「按钮」，用户不知道它做什么；多个同类按钮并存时更无法区分
 *  （例如错题详情里每个已选知识点后面的 ✕、标签选择器里每个标签的 ×）。
 *
 * 本文件做静态断言：pages/ 与 components/ 下所有内容为 ✕ / × / &times; 的 <button>
 * 必须带 aria-label。这样以后新增裸 ✕ 会被直接拦下，而不是等人工走查发现。
 *
 * 为什么用静态扫描而不是渲染断言：渲染这些按钮需要逐页打桩 store / mock，
 * 脆弱且昂贵；字面量 + aria-label 的配对关系用正则就能可靠判定。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs/promises'
import fsSync from 'node:fs'
import path from 'node:path'

const srcRoot = (() => {
  const fromRepoRoot = path.resolve(process.cwd(), 'frontend/src')
  const fromFrontend = path.resolve(process.cwd(), 'src')
  if (fsSync.existsSync(fromRepoRoot)) return fromRepoRoot
  if (fsSync.existsSync(fromFrontend)) return fromFrontend
  throw new Error('找不到 frontend/src（cwd=' + process.cwd() + '）')
})()

const CLOSE_GLYPHS = ['✕', '×', '&times;']

/** 递归收集 pages/ 与 components/ 下的 jsx 文件（跳过 __tests__） */
async function collectJsx(dir) {
  const out = []
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.name === '__tests__' || e.name === 'node_modules') continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...await collectJsx(full))
    else if (/\.jsx$/.test(e.name)) out.push(full)
  }
  return out
}

/**
 * 找出「内容只有关闭字面量、且没有 aria-label」的 button。
 * 从 <button 开始，读到对应的 </button>，判断其中是否只有字面量内容。
 */
/**
 * 找出「内容只有关闭字面量、且没有 aria-label」的 button。
 *
 * 不用正则切 attrs：JSX 里 onClick={() => foo()} 的 '=>' 会让任何基于 '>' 的正则
 * 误判边界（实测连踩三个坑：[^>]* 被截断、(?:[^>]|=>)* 让 body 错位、
 * (?<!=-)> 因 '=> ' 中间有空格而反向失效）。
 * 这里手写扫描：只有前面不是 '=' 的 '>' 才算标签结束。
 */
function findUnlabeledCloseButtons(source, rel) {
  const problems = []
  let i = 0
  while (true) {
    const open = source.indexOf('<button', i)
    if (open === -1) break
    // 找到 attrs 真正的结束 '>'：跳过 '=>' 里的 '>'
    let tagEnd = -1
    for (let j = open + 7; j < source.length; j++) {
      if (source[j] === '>' && source[j - 1] !== '=') { tagEnd = j; break }
    }
    if (tagEnd === -1) break
    const close = source.indexOf('</button>', tagEnd)
    if (close === -1) break
    const attrs = source.slice(open + 7, tagEnd)
    const body = source.slice(tagEnd + 1, close).trim()
    i = close + 9
    if (!CLOSE_GLYPHS.includes(body)) continue
    if (/aria-label\s*=/.test(attrs)) continue
    const line = source.slice(0, open).split('\n').length
    problems.push(`${rel}:${line}  ${body}`)
  }
  return problems
}

describe('图标按钮可访问名', () => {
  it('pages/ 与 components/ 下关闭类图标按钮全部带 aria-label', async () => {
    const dirs = [path.join(srcRoot, 'pages'), path.join(srcRoot, 'components')]
    const files = (await Promise.all(dirs.map(collectJsx))).flat()
    expect(files.length).toBeGreaterThan(20)

    const problems = []
    for (const file of files) {
      const source = await fs.readFile(file, 'utf8')
      const rel = path.relative(srcRoot, file)
      problems.push(...findUnlabeledCloseButtons(source, rel))
    }

    expect(problems).toEqual([])
  })

  it('移除类按钮的 aria-label 要带上被操作对象名，而不是笼统的「移除」', async () => {
    // 多个同类按钮并存时，笼统的 label 读屏器无法区分——这是本轮修的一个重点。
    const checks = [
      ['pages/WrongAnswerDetail.jsx', /aria-label=\{`移除知识点 \$\{node\.label\}`\}/],
      ['components/tags/GlobalTagSelector.jsx', /aria-label=\{`移除标签 \$\{tag\.name\}`\}/],
      ['components/wronganswer/ScanModal.jsx', /aria-label=\{`移除图片 \$\{file\.name\}`\}/],
    ]
    for (const [rel, pattern] of checks) {
      const source = await fs.readFile(path.join(srcRoot, rel), 'utf8')
      expect({ rel, hasNamedLabel: pattern.test(source) }).toEqual({ rel, hasNamedLabel: true })
    }
  })

  it('ScanModal 的图片操作按钮键盘 focus 时必须显形（原先 opacity-0 只靠 hover）', async () => {
    const source = await fs.readFile(path.join(srcRoot, 'components/wronganswer/ScanModal.jsx'), 'utf8')
    // 三个按钮（旋转 / 移除 / 校边）都曾因 opacity-0 + group-hover 导致键盘完全不可达
    const focusRevealCount = (source.match(/focus:opacity-100/g) || []).length
    expect(focusRevealCount).toBeGreaterThanOrEqual(3)
  })
})
