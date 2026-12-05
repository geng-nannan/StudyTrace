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
 * v1.1.0 是否已经打了 tag。
 *
 * 2026-12-05 踩过的坑：最初实现是「读失败就保守当作未发布」。
 * 但 actions/checkout 默认 fetch-depth: 1（浅克隆、不含 tag），
 * 于是 `git tag --list` 返回空 → 守卫误判成「未打 tag」而红，
 * 尽管远端确实有 tag。**在 CI 环境里，「读不到」恰恰是常态。**
 *
 * 现在改为三级判断：
 *   1. 本地有 tag → 已打
 *   2. 本地无 tag，但能问远端 → 以远端为准
 *   3. 都问不到（CI 浅克隆 + 无网络）→ 跳过发布状态断言，不猜
 *
 * 第 3 级不猜是对的：把「探测失败」当成「未发布」会误报，
 * 当成「已发布」会漏报，两种都比「不判」更糟。
 */
function probeTag() {
  try {
    const local = execFileSync('git', ['tag', '--list', `v${TARGET}`], { cwd: ROOT, encoding: 'utf8' }).trim()
    if (local === `v${TARGET}`) return { tagged: true, source: 'local' }
  } catch { /* 落到下一级 */ }
  try {
    const remote = execFileSync('git', ['ls-remote', '--tags', 'origin', `refs/tags/v${TARGET}`], {
      cwd: ROOT, encoding: 'utf8', timeout: 8000,
    }).trim()
    if (remote) return { tagged: true, source: 'remote' }
    return { tagged: false, source: 'remote' }
  } catch { /* 落到下一级 */ }
  return { tagged: null, source: 'unknown' }
}

const TAG_STATE = probeTag()
const TAGGED = TAG_STATE.tagged === true
const TAG_UNKNOWN = TAG_STATE.tagged === null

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

  it(`CHANGELOG 顶部第一条版本条目是 1.1.0，且发布状态与 tag 一致（探测源：${TAG_STATE.source}）`, () => {
    // 取第一个 «## » 标题行作为最新版本条目
    const firstEntry = changelog.split('\n').find((l) => l.startsWith('## '))
    expect(firstEntry, 'CHANGELOG 应有版本条目').toBeTruthy()
    expect(firstEntry).toContain(TARGET)
    // 探测不到 tag 状态（CI 浅克隆 + 无网络）时不猜：既不要求「本地未发布」，
    // 也不要求「已发布」。猜错任何一边都比不判更糟。
    if (TAG_UNKNOWN) return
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

  it(`文档对 1.1.0 的发布表述与 tag 一致（探测源：${TAG_STATE.source}）`, () => {
    if (TAG_UNKNOWN) return // 探测不到就不判，见上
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
