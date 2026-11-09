/**
 * ST-REL-03 发布一致性守卫：版本口径、导出元数据语义、文档数字事实。
 *
 * 本文件针对发布验收时实际发现的三类漂移：
 *
 * 1. docs/ARCHITECTURE.md 把「备份导出」列为读 APP_VERSION，
 *    而 appSlice.exportAllData 里写的是 version: '2.0' —— 那是**备份 schema 版本**，
 *    不是应用版本。两者混淆会让读者以为备份里能查到应用版本。
 *    这条不修改产品行为（schema 值不动），只保证文档描述与代码事实一致。
 *
 * 2. ARCHITECTURE 的测试数字是手抄的，每次加测试就过期。
 *    这里改为读取实际测试文件数量来对照，先让「数字过期」这件事可被机器发现。
 *
 * 3. 发布文档不得把 1.1.0 写成「已发布 / 已上线 / 已打 tag」。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '../../../..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

describe('ST-REL-03 导出元数据的 version 是 schema 版本，不是应用版本', () => {
  const appSlice = read('frontend/src/store/slices/appSlice.js')

  it('exportAllData 的 version 仍是备份 schema 版本字面量，appVersion 是并列字段', () => {
    // task-34（楠批准）：备份新增 appVersion 元数据，但**不能**把 schema 版本换成应用版本。
    // 两个字段并存且语义不同：version 决定结构解析，appVersion 只记录来源版本。
    const block = appSlice.match(/exportAllData: async \(\) => \{([\s\S]*?)\n {2}\},/)
    expect(block, '找不到 exportAllData 实现').toBeTruthy()
    expect(block[1]).toMatch(/version: '2\.0'/)
    expect(block[1]).toMatch(/appVersion:\s*APP_VERSION/)
    // version 字段本身不得被换成应用版本
    expect(block[1], 'version 字段不应写成 APP_VERSION').not.toMatch(/version:\s*APP_VERSION/)
  })

  it('ARCHITECTURE 不得声称备份导出携带应用版本', () => {
    const arch = read('docs/ARCHITECTURE.md')
    const section = arch.match(/## 版本号单一真值[\s\S]*?(?=\n## )/)
    expect(section, 'ARCHITECTURE 应有版本真值小节').toBeTruthy()
    // 允许提到「导出」，但必须说明那是 schema 版本，不能说导出里读 APP_VERSION
    expect(section[0]).toMatch(/schema/)
    expect(section[0]).not.toMatch(/备份导出[^|\n]*APP_VERSION/)
  })
})

describe('ST-REL-03 ARCHITECTURE 测试数字不漂移', () => {
  const arch = read('docs/ARCHITECTURE.md')

  it('ARCHITECTURE 声明的前端测试文件数与磁盘实际数量一致', () => {
    // 不能用「vitest 报的 115」比「磁盘 116」：本文件自己就是磁盘上的一员，
    // 任何用 vitest 输出做基准的断言都会自指漂移。以磁盘为准，差 0 才算一致。
    const onDisk = countTests(path.join(ROOT, 'frontend/src/__tests__'), /\.test\.(js|jsx)$/)
    const claimed = arch.match(/\*\*\d+\*\* 用例 \/ (\d+) 个文件/)
    expect(claimed, 'ARCHITECTURE 应写前端用例/文件数').toBeTruthy()
    expect(Number(claimed[1]), '前端测试文件数与 ARCHITECTURE 声明不一致').toBe(onDisk)
  })

  it('后端条数写成正整数，且与后端测试条数声明同源可核对', () => {
    const claimed = arch.match(/\| 后端 \| \*\*(\d+)\*\* 条/)
    expect(claimed, 'ARCHITECTURE 应写后端条数').toBeTruthy()
    expect(Number(claimed[1])).toBeGreaterThan(0)
    // 后端条数由 node --test 汇总输出，无法在 jsdom 里复算；只要求文档同时给出可复核命令
    expect(arch).toMatch(/npm --prefix backend test/)
  })
})

function countTests(dir, pattern, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) countTests(full, pattern, out)
    else if (pattern.test(entry.name)) out.push(full)
  }
  return out.length
}

describe('ST-REL-03 发布口径', () => {
  it('CHANGELOG 与发布文档不宣称 1.1.0 已上线/已发布', () => {
    // 只认肯定式宣称。守卫说明、否定句（「未打 tag」「尚未发布」）不算宣称——
    // 用「已发布」硬匹配会把「未同步到 1.1.0…宣称已发布」这类描述性文字误判为违规。
    const claims = [
      /1\.1\.0[^\n]{0,30}已(?:正式)?(?:上线|发布)(?![\s\S]{0,10}(?:未|不))/,
      /1\.1\.0[^\n]{0,30}已打 ?tag/,
      /1\.1\.0[^\n]{0,30}已推送到/,
    ]
    for (const f of ['CHANGELOG.md', 'docs/ARCHITECTURE.md', 'README.md']) {
      const text = read(f)
      for (const claimsRe of claims) {
        // 逐行检查并跳过否定语境行
        const offenders = text.split('\n').filter((line) => claimsRe.test(line) && !/未|不|尚未|没有/.test(line))
        expect(offenders, f + ' 宣称 1.1.0 已发布：' + offenders.join(' | ')).toEqual([])
      }
    }
  })

  it('VISUAL-AUDIT 写明截图不进版本控制且需 STUDYTRACE_VISUAL_AUDIT=1 重新生成', () => {
    const va = read('docs/VISUAL-AUDIT.md')
    expect(va).toMatch(/截图[^\n]{0,40}不进版本控制|截图[^\n]{0,20}不纳入版本控制|截图[^\n]{0,20}gitignor/i)
    expect(va).toContain('STUDYTRACE_VISUAL_AUDIT=1')
  })
})
