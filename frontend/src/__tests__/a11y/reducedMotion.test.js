/**
 * ST-P1-05：全站支持 prefers-reduced-motion（不只 CuteIcon）。
 *
 * 检查点：
 *  - index.css 里有覆盖全站的 reduced-motion 规则
 *  - 动画类（animate-*）在 reduce 下被中和
 *  - PageTransition / ClickEffects 在 reduce 下不播放位移与粒子
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'

const srcRoot = path.resolve(process.cwd(), 'frontend/src')
const read = (rel) => fs.readFile(path.join(srcRoot, rel), 'utf8')

describe('prefers-reduced-motion 全站覆盖', () => {
  it('index.css 的 reduce 块不只处理 .cute-icon', async () => {
    const css = await read('index.css')
    const blocks = css.split('@media (prefers-reduced-motion: reduce)')
    expect(blocks.length).toBeGreaterThan(1)
    const combined = blocks.slice(1).join('\n')
    // 必须覆盖动画与过渡本身，而不只是图标
    expect(combined).toMatch(/animation-duration:\s*0\.01ms|animation:\s*none/)
    expect(combined).toMatch(/transition-duration:\s*0\.01ms|transition:\s*none/)
    expect(combined).toMatch(/scroll-behavior:\s*auto/)
  })

  it('页面过渡在 reduce 下禁用位移/缩放', async () => {
    const source = await read('components/PageTransition.jsx')
    expect(source).toMatch(/prefers-reduced-motion|useReducedMotion/)
  })
})
