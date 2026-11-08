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
 *   2. CHANGELOG 顶部有 1.1.0 条目，且措辞是「本地未发布」而非「已发布」；
 *   3. ARCHITECTURE 的版本真值表写明当前版本 1.1.0；
 *   4. 文档里不出现把 1.1.0 说成「已发布 / 已打 tag / release」的表述。
 */
import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '../../../..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
const readJson = (rel) => JSON.parse(read(rel))

const TARGET = '1.1.0'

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

  it('CHANGELOG 顶部第一条版本条目是 1.1.0 且标注本地未发布', () => {
    // 取第一个 «## » 标题行作为最新版本条目
    const firstEntry = changelog.split('\n').find((l) => l.startsWith('## '))
    expect(firstEntry, 'CHANGELOG 应有版本条目').toBeTruthy()
    expect(firstEntry).toContain(TARGET)
    expect(firstEntry).toContain('本地未发布')
    expect(firstEntry).not.toMatch(/已发布|已发布到|released/i)
  })

  it('CHANGELOG 保留历史术语：v1.0.0 仍是最近公开 tag', () => {
    // 历史语义不许被新版本覆盖，否则无法解释老版本从哪来
    expect(changelog).toContain('v1.0.0')
    expect(changelog).toContain('7cf7a1e')
  })

  it('ARCHITECTURE 版本真值表写明当前版本 1.1.0', () => {
    const section = arch.match(/## 版本号单一真值[\s\S]*?(?=\n## )/)
    expect(section, 'ARCHITECTURE 应有版本真值小节').toBeTruthy()
    expect(section[0]).toContain(TARGET)
  })

  it('文档不宣称 1.1.0 已发布或已打 tag', () => {
    const claims = /1\.1\.0[^\n]{0,30}(已发布|已打 ?tag|已推送|released)/i
    for (const file of ['CHANGELOG.md', 'docs/ARCHITECTURE.md', 'README.md']) {
      expect(read(file), file + ' 不得把 1.1.0 写成已发布').not.toMatch(claims)
    }
  })
})
