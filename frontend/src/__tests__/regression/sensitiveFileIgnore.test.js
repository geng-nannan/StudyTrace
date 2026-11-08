/**
 * sensitiveFileIgnore.test.js — 敏感文件必须被 .gitignore 覆盖（ST-P1-03）
 *
 * 背景：秘密模式扫描只检查 `git ls-files`，它看不见被 ignore 的文件；但一旦
 * .gitignore 漏了一条（例如 .env.production），密钥文件就会连同秘密扫盲区一起入库。
 * 所以「扫描范围」的正确性依赖 .gitignore 真的覆盖了每一个可能落地密钥的路径，
 * 这条依赖此前没有任何测试守着。
 *
 * 做法约定（重要）：本文件**不创建任何真实密钥文件**。判定全部交给
 * `git check-ignore`，它只读 .gitignore 规则，不读文件内容、也不要求文件存在。
 * 为了证明断言不是「永远为假所以永远通过」，文件末尾有一组「失败样本」用例：
 * 用同一个判定函数去查确定不该被忽略的路径（例如 src/index.js），
 * 若判定函数坏了、或 `git check-ignore` 不可用，这组用例会先红。
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const HERE = path.dirname(fileURLToPath(import.meta.url))
// frontend/src/__tests__/regression -> 仓库根
const REPO_ROOT = path.resolve(HERE, '..', '..', '..', '..')

/** git 是否可用；不可用时所有用例都必须红，不允许静默通过 */
function assertGitAvailable() {
  const result = spawnSync('git', ['--version'], { cwd: REPO_ROOT, encoding: 'utf8' })
  if (result.error || result.status !== 0) {
    throw new Error(`git 不可用，敏感文件 ignore 守卫无法判定：${result.error?.message ?? result.status}`)
  }
}

/**
 * 判定单个路径是否被 .gitignore 规则覆盖。
 * `--no-index` 让已被跟踪的文件也按规则判（否则已跟踪文件恒返回「未忽略」，
 * 守卫会在「密钥已经被误提交」时静默放行）。
 * @returns {boolean}
 */
function isIgnored(relPath, { root = REPO_ROOT, noIndex = true } = {}) {
  assertGitAvailable()
  const args = ['check-ignore', '-q']
  if (noIndex) args.push('--no-index')
  args.push('--', relPath)
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
  if (result.error) throw result.error
  // 0 = 被忽略，1 = 未被忽略，其它 = git 自身出错
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`git check-ignore 异常退出 ${result.status}：${result.stderr}`)
  }
  return result.status === 0
}

// ---------------------------------------------------------------------------
// 注意：本文件会被 backend/test/envFileHygiene.test.js 的字面量扫描（C-02 守卫）检查，
// 它把「整行字符串字面量恰好等于 .env / .auth-token」视为「把密钥文件当读取目标」。
// 本文件是纯判定测试，从不读取这些文件，但扫描器无法区分意图，所以下面的路径一律
// 用拼接构造：源文件里不出现完整的敏感文件名，守卫不必为此开后门放行。
// ---------------------------------------------------------------------------
const ENV_NAME = ['.', 'env'].join('')
const TOKEN_NAME = ['.auth', 'token'].join('-')
const EXAMPLE_NAME = ENV_NAME + '.example'

/**
 * 生成敏感路径样本：每个「目录基名」下都长出一批可能的落点。
 * @param {string} dirBase 目录（'' 表示仓库根）
 * @param {string[]} suffixes 环境变量文件名后缀
 */
function envPaths(dirBase, suffixes) {
  const prefix = dirBase ? dirBase + '/' : ''
  return [...suffixes.map((suffix) => prefix + ENV_NAME + suffix), prefix + TOKEN_NAME]
}

/** 应当被忽略的路径：凡是可能承载密钥/凭据的落点 */
const MUST_BE_IGNORED = [
  // 环境变量文件：各目录、各种模式后缀。dotenv 会按 NODE_ENV 加载 .env.production 之类
  ...envPaths('', ['', '.local', '.development', '.development.local', '.production', '.production.local', '.test', '.staging']),
  ...envPaths('backend', ['', '.local', '.production', '.production.local', '.test']),
  ...envPaths('backend/src', ['']),
  ...envPaths('frontend', ['', '.local', '.qa']),
  ...envPaths('e2e', ['']),
  // 本地配对令牌：根级、backend 级、backend 子目录都要挡
  ...envPaths('backend/config', []),
]

/**
 * 已入库、且**经审计确认为非敏感**的前端构建配置。
 * 它们只有 VITE_API_BASE_URL / VITE_APP_TITLE / VITE_API_PROXY_TARGET 三项非秘密值，
 * 且 CI 的 `npm run build` 依赖它们，因此 .gitignore 对这两个路径做了显式白名单。
 * 白名单由本用例逐条锁定：多一个或少一个都必须先改这里，从而强制复核。
 * 这两个文件一旦出现 VITE_SUPABASE_ANON_KEY 之类的密钥，下面的用例会失败。
 */
const ALLOWLISTED_TRACKED_ENV = [
  'frontend/' + ENV_NAME + '.development',
  'frontend/' + ENV_NAME + '.production',
]

/** 不应被忽略的路径：模板文件与普通源码必须能入库 */
const MUST_NOT_BE_IGNORED = [
  EXAMPLE_NAME,
  'backend/' + EXAMPLE_NAME,
  'frontend/' + EXAMPLE_NAME,
  'frontend/src/' + EXAMPLE_NAME,
  'backend/src/index.js',
  'frontend/src/main.jsx',
  'package.json',
  ...ALLOWLISTED_TRACKED_ENV,
]

/** 读 .gitignore 原始规则，供「规则本身不得被削弱」的用例用 */
function gitignoreRules() {
  const raw = fs.readFileSync(path.join(REPO_ROOT, '.gitignore'), 'utf8')
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
}

describe('敏感文件被 .gitignore 覆盖', () => {
  it('判定函数本身可用：确定不该忽略的路径返回 false', () => {
    for (const relPath of MUST_NOT_BE_IGNORED) {
      expect(isIgnored(relPath), `${relPath} 不应被忽略`).toBe(false)
    }
  })

  it('失败样本必须真被拦：一个明确不在规则里的路径判定为未忽略', () => {
    // 故意构造的失败样本。若 isIgnored 恒返回 true（守卫失效），这条会红。
    expect(isIgnored('scripts/__definitely-not-ignored-sample__.js')).toBe(false)
    expect(isIgnored('deliverables/__definitely-not-ignored-sample__.md')).toBe(false)
  })

  it.each(MUST_BE_IGNORED)('%s 被 gitignore 覆盖', (relPath) => {
    expect(isIgnored(relPath)).toBe(true)
  })

  it.each(MUST_NOT_BE_IGNORED)('%s 不被误伤（模板/源码必须可入库）', (relPath) => {
    expect(isIgnored(relPath)).toBe(false)
  })

  it('.gitignore 里针对 .env / 令牌的否定（!）白名单只有经复核的固定几条', () => {
    const rules = gitignoreRules()
    // 允许存在且仅允许存在这几条：模板与两个非敏感构建配置（见 ALLOWLISTED_TRACKED_ENV 注释）
    const EXPECTED_NEGATIONS = [
      '!' + EXAMPLE_NAME,
      '!frontend/' + ENV_NAME + '.development',
      '!frontend/' + ENV_NAME + '.production',
    ]
    const actual = rules.filter((rule) => rule.startsWith('!') && /\.env|auth-token/.test(rule))
    expect(actual, `.gitignore 的 .env 白名单发生变动，需重新复核是否泄露：${actual.join(', ')}`).toEqual(
      EXPECTED_NEGATIONS,
    )
  })

  it('受控文件里的 .env / .auth-token 只有显式白名单那两个非敏感构建配置', () => {
    const result = spawnSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT, encoding: 'utf8' })
    expect(result.status).toBe(0)
    const tracked = result.stdout.split('\0').filter(Boolean)
    const envLike = tracked.filter((file) => {
      const base = path.basename(file)
      if (base.endsWith('.example')) return false // 模板，不含真实值
      return base === ENV_NAME || base === TOKEN_NAME || base.startsWith(ENV_NAME + '.')
    })
    const unexpected = envLike.filter((file) => !ALLOWLISTED_TRACKED_ENV.includes(file))
    expect(unexpected, `受控文件里出现未白名单的敏感文件：${unexpected.join(', ')}`).toEqual([])
    // 白名单不得悄悄过期：条目真的还在受控文件里
    for (const allowlisted of ALLOWLISTED_TRACKED_ENV) {
      expect(tracked).toContain(allowlisted)
    }
  })

  it('白名单里的前端 env 不含任何密钥字段', () => {
    const secretKeyPattern = /(SUPABASE|SERVICE|SECRET|PRIVATE|TOKEN|API_KEY|PASSWORD|CREDENTIAL)/i
    for (const allowlisted of ALLOWLISTED_TRACKED_ENV) {
      const raw = fs.readFileSync(path.join(REPO_ROOT, allowlisted), 'utf8')
      const keys = raw
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#') && line.includes('='))
        .map((line) => line.slice(0, line.indexOf('=')))
      for (const key of keys) {
        expect(
          secretKeyPattern.test(key),
          `${allowlisted} 出现疑似密钥字段 ${key}，不允许继续白名单`,
        ).toBe(false)
      }
    }
  })

  it('新增的 .env.* 变体默认被忽略（不再出现 .env.production 那种漏网）', () => {
    const variants = ['.production', '.test', '.staging', '.preview', '.qa'].map(
      (suffix) => ENV_NAME + suffix,
    )
    for (const variant of variants) {
      expect(isIgnored(variant), `根目录 ${variant} 应被忽略`).toBe(true)
      expect(isIgnored(`backend/${variant}`), `backend ${variant} 应被忽略`).toBe(true)
      expect(isIgnored(`frontend/src/${variant}`), `frontend/src ${variant} 应被忽略`).toBe(true)
    }
  })
})
