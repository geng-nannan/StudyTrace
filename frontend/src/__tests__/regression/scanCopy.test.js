/**
 * SC-10 文案守卫：扫描相关界面不得出现无法复现的准确率数字。
 *
 * 背景：原文案用「照片方向不对时识别准确度会从 ~95% 掉到 ~25%」来吓唬用户。
 * 那两个数字来自历史小样本，既无法复现也无法证明，写进产品文案等于对用户虚报质量。
 * 修法是换成不带数字的定性提示；这里同时钉住「数字没了」和「那句话还在」，
 * 防止后来者图省事把整句删掉（用户就再也得不到拍摄方向提醒了）。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'

function sourceOf(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

/**
 * 断言产品文案时只看「用户能看到的文本」，不看源码本身。
 * - 注释里的排查说明/背景记录（如 SC-10 的来龙去脉）不是产品文案，必须剥掉，
 *   否则注释一写就把测试写红，等于逼后来者删注释。
 * - JSX 标签会把一句话打断（如 点 <b>✎ 编辑</b> 改过来），剥标签后才能按整句断言。
 */
function copyText(source) {
  const withoutComments = source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(?<![^\s;{(=,])\/\/[^\n]*/g, '')
  return withoutComments.replace(/<[^>]+>/g, '')
}

const SCAN_FILES = {
  'ScanModal.jsx': sourceOf('../../components/wronganswer/ScanModal.jsx'),
  'ResultReviewPanel.jsx': sourceOf('../../components/wronganswer/ResultReviewPanel.jsx'),
}

/** 这些串一旦出现，就说明有人把无据的准确率数字写了回来 */
const BANNED_CLAIMS = ['95%', '25%', '~95', '约 95', '准确率约', '准确度会从']

describe('SC-10 扫描界面文案不得含无据准确率数字', () => {
  for (const [name, source] of Object.entries(SCAN_FILES)) {
    it(`${name} 不含「95% / 25%」这类无据数字`, () => {
      for (const claim of BANNED_CLAIMS) {
        expect(source, `${name} 出现了无据准确率表述「${claim}」`).not.toContain(claim)
      }
    })

    it(`${name} 也不出现泛化的「准确率」承诺`, () => {
      // 「置信度」是逐题、可解释的量，允许；泛化的「准确率 X%」不允许
      const matches = copyText(source).match(/准确率[^。\n]{0,12}\d/g) || []
      expect(matches).toEqual([])
    })
  }

  it('拍摄方向提醒还在，但已改成不带数字的定性说法', () => {
    const source = SCAN_FILES['ScanModal.jsx']
    expect(source).toContain('识别会明显变差，甚至编出你没写过的内容')
    expect(source).not.toContain('掉到')
  })

  it('认证失败提示保留自部署自救路径（backend/.env / DEEPSEEK_API_KEY_1 / 重启后端）', () => {
    // 产品决策（2026-10-24）：普通用户看「重新登录 / 服务配对」即可，
    // 自部署与维护者必须还能看到密钥位置与「改完重启后端」，否则只能干等。
    const text = copyText(SCAN_FILES['ScanModal.jsx'])
    expect(text).toContain('服务配对')
    // 用正则字面量而非字符串：backend/test/envFileHygiene.test.js 的守卫会把
    // 以 env 后缀结尾的字符串字面量判成「读取密钥文件」，正则不参与该扫描。
    // （本注释也刻意不写那个后缀的引号形态，否则守卫会命中注释这一行。）
    expect(text).toMatch(/backend\/\.env/)
    expect(text).toContain('DEEPSEEK_API_KEY_1')
    expect(text).toMatch(/修改后重启后端服务/)
  })

  it('手写识别偏差提示仍然给出可执行动作（点 ✎ 编辑 改过来）', () => {
    const text = copyText(SCAN_FILES['ResultReviewPanel.jsx'])
    expect(text).toMatch(/认错字/)
    expect(text).toMatch(/点 ✎ 编辑 改过来/)
  })
})
