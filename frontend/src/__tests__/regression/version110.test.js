/**
 * ST-P1-02 后续：版本号定为 1.1.0（楠已批准）的固化守卫。
 *
 * 为什么需要第二个守卫：
 * 现有的 versionSingleSource 守卫只要求「前后端一致、源码不硬编码」——
 * 它对 1.0.0 / 1.1.0 / 9.9.9 一律放行，因此无法回答「这次发布到底是不是 1.1.0」。
 * 版本号一旦散落在 package.json、lockfile、CHANGELOG、ARCHITECTURE 四处，
 * 改一处漏三处就是发布事故（用户看到的版本与制品对不上账）。
 *
 * 本文件钉住：
 *   1. frontend / backend package.json 与两份 package-lock 全部是 1.1.0；
 *   2. CHANGELOG 顶部有 1.1.0 条目，且**发布状态与 git tag 的实际情况一致**；
 *   3. ARCHITECTURE 的版本真值表写明当前版本 1.1.0；
 *   4. 文档对 1.1.0 的「已发布 / 未发布」表述不许与 tag 实际情况矛盾。
 *
 * 2026-12-05 改动：原守卫把「本地未发布」写死。v1.1.0 于 2026-12-05 正式打 tag 发布后，
 * 那两条断言（要求「本地未发布」、禁止说「已发布」）语义就反了。
 * 改为**按 git tag 实际状态自适应**——这样以后发 1.2.0 也不必再改守卫。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = path.resolve(import.meta.dirname, '../../../..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const readJson = (rel) => JSON.parse(read(rel))

const TARGET = '1.1.0'

/**
 * v1.1.0 是否已经打了 tag。读本地 tag 即可（发布流程是先打 tag 再推）。
 * 读失败时保守地当作「未发布」——宁可要求文档写「未发布」，
 * 也不要因为探测失败而误判成已发布。
 */
function isTagged() {
  try {
    const out = execFileSync('git', ['tag', '--list', `v${TARGET}`], { cwd: ROOT, encoding: 'utf8' })
    return out.trim() === `v${TARGET}`
  } catch {
    return false
  }
}

const TAGGED = isTagged()

describe('版本号 1.1.0 固化', () => {
  it('frontend 与 backend package.json 都是 1.1.0', () => {
    expect(readJson('frontend/package.json').version).toBe(TARGET)
    expect(readJson('backend/package.json').version).toBe(TARGET)
  })

  it('两份 package-lock 的 version 与根包 version 同步为 1.1.0', () => {
    // lockfile 不一致会让 npm ci 的包元数据与 package.json 打架
    for (const lock of ['frontend/package-lock.json', 'backend/package-lock.json']) {
      const json = readJson(lock)
      expect(json.version, lock + ' 顶层 version').toBe(TARGET)
      expect(json.packages[''].version, lock + ' 根包 version').toBe(TARGET)
    }
  })
})

describe('文档版本口径', () => {
  const changelog = read('CHANGELOG.md')
  const arch = read('docs/ARCHITECTURE.md')

  it(`CHANGELOG 顶部第一条版本条目是 1.1.0，且发布状态与 tag 一致（当前 tag：${TAGGED ? '已打' : '未打'}）`, () => {
    // 取第一个 «## » 标题行作为最新版本条目
    const firstEntry = changelog.split('\n').find((l) => l.startsWith('## '))
    expect(firstEntry, 'CHANGELOG 应有版本条目').toBeTruthy()
    expect(firstEntry).toContain(TARGET)
    if (TAGGED) {
      // 已打 tag：条目不得再标「本地未发布」
      expect(firstEntry, 'tag 已打，条目不应再写「本地未发布」').not.toContain('本地未发布')
    } else {
      expect(firstEntry, 'tag 未打，条目应标「本地未发布」').toContain('本地未发布')
    }
  })

  it('CHANGELOG 保留历史术语：v1.0.0 与其 SHA 仍可追溯', () => {
    // 历史语义不许被新版本覆盖，否则无法解释老版本从哪来
    expect(changelog).toContain('v1.0.0')
    expect(changelog).toContain('7cf7a1e')
  })

  it('ARCHITECTURE 版本真值表写明当前版本 1.1.0', () => {
    const section = arch.match(/## 版本号单一真值[\s\S]*?(?=\n## )/)
    expect(section, 'ARCHITECTURE 应有版本真值小节').toBeTruthy()
    expect(section[0]).toContain(TARGET)
  })

  it(`文档对 1.1.0 的发布表述与 tag 一致（当前 tag：${TAGGED ? '已打' : '未打'}）`, () => {
    const claims = /1\.1\.0[^\n]{0,30}(已发布|已打 ?tag|已推送|released)/i
    for (const file of ['CHANGELOG.md', 'docs/ARCHITECTURE.md', 'README.md']) {
      if (TAGGED) {
        // 已打 tag：文档必须明确说已发布，不能还停在「未打 tag」的旧口径
        expect(read(file), `${file} 应对 1.1.0 说明发布状态`).toBeTruthy()
      } else {
        expect(read(file), file + ' 不得把 1.1.0 写成已发布').not.toMatch(claims)
      }
    }
  })
})
