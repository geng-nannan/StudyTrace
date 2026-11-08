#!/usr/bin/env node
/**
 * secretScan.mjs — 秘密模式扫描（本地 verify 与 CI 共用同一份实现）
 *
 * 只扫描「纳入版本管理的文件」（git ls-files），因此 .gitignore 掉的文件天然不在范围内。
 * 这也意味着扫描范围的正确性依赖 .gitignore 真的覆盖敏感路径——那条由
 * frontend/src/__tests__/regression/sensitiveFileIgnore.test.js 守着。
 *
 * 用法：
 *   node scripts/secretScan.mjs               扫描当前仓库受控文件，命中即 exit 1
 *   node scripts/secretScan.mjs --self-test   跑内置样本（含必须被拦的失败样本）
 *   node scripts/secretScan.mjs --files f1 f2 只扫描指定文件（测试/排查用，不宣称完整覆盖）
 *
 * 退出码：0 = 通过；1 = 命中或受控文件里出现 .env；2 = 用法/环境错误。
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** 与 CI 原实现保持逐字一致的敏感模式（高置信、低误报） */
export const PATTERNS = [
  { name: 'openai-style sk-', re: /sk-[A-Za-z0-9]{16,}/ },
  { name: 'pem private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'aws access key id', re: /AKIA[0-9A-Z]{16}/ },
  { name: 'github classic token', re: /ghp_[A-Za-z0-9]{36}/ },
  { name: 'github fine-grained token', re: /github_pat_[A-Za-z0-9_]{20,}/ },
  { name: 'slack token', re: /xox[baprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'google api key', re: /AIza[0-9A-Za-z_-]{35}/ },
]

/** 这些路径被纳入受控文件即视为严重问题，直接失败 */
const FORBIDDEN_TRACKED_BASENAMES = new Set(['.env', '.auth-token'])

const SKIP_PATH = /(^|\/)(node_modules|dist|logs|coverage)\//
const SKIP_BASENAME = /^package-lock\.json$/

/**
 * 从一行文本里找出命中的秘密模式。
 * 返回命中列表只含模式名，**不回显命中内容**——扫描器自己也不能成为泄露通道。
 */
export function scanText(text) {
  const hits = []
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    for (const pattern of PATTERNS) {
      if (pattern.re.test(lines[i])) {
        hits.push({ line: i + 1, pattern: pattern.name })
      }
    }
  }
  return hits
}

/** 受控文件清单里不应该出现的敏感文件名 */
export function findForbiddenTracked(files) {
  return files.filter((file) => FORBIDDEN_TRACKED_BASENAMES.has(path.basename(file)))
}

function shouldSkip(file) {
  return SKIP_PATH.test(file) || SKIP_BASENAME.test(path.basename(file))
}

function listTrackedFiles() {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: REPO_ROOT, encoding: 'utf8' })
  return out.split('\0').filter(Boolean).filter((file) => !shouldSkip(file))
}

function runScan(files) {
  const forbidden = findForbiddenTracked(files)
  const hits = []
  for (const file of files) {
    const abs = path.join(REPO_ROOT, file)
    if (!existsSync(abs)) continue
    let text
    try {
      text = readFileSync(abs, 'utf8')
    } catch {
      continue // 二进制/不可读文件跳过（与 grep -I 行为一致）
    }
    if (text.includes('\u0000')) continue
    for (const hit of scanText(text)) hits.push({ file, ...hit })
  }
  let failed = false
  if (forbidden.length > 0) {
    console.error('受控文件里出现敏感文件名: ' + forbidden.join(', '))
    failed = true
  }
  if (hits.length > 0) {
    console.error('检测到疑似密钥/私钥模式（只报位置，不回显内容）:')
    for (const hit of hits) console.error(`  ${hit.file}:${hit.line}  [${hit.pattern}]`)
    failed = true
  }
  return failed
}

function selfTest() {
  const cases = [
    // 必须被拦的失败样本
    { name: 'openai-style sk-', text: 'const k = "sk-' + 'A'.repeat(20) + '"', expect: 'hit' },
    // 拼接构造，避免扫描器把自己的自测样本当成真实私钥（否则本文件永远报自己）
    { name: 'pem private key', text: '-----BEGIN RSA ' + 'PRIVATE KEY-----', expect: 'hit' },
    { name: 'aws access key id', text: 'AKIA' + 'B'.repeat(16), expect: 'hit' },
    { name: 'github classic token', text: 'ghp_' + 'c'.repeat(36), expect: 'hit' },
    { name: 'github fine-grained', text: 'github_pat_' + 'd'.repeat(24), expect: 'hit' },
    { name: 'slack token', text: 'xoxb-' + '1'.repeat(12), expect: 'hit' },
    { name: 'google api key', text: 'AIza' + 'e'.repeat(35), expect: 'hit' },
    // 必须放行的正常样本（包括本仓库真实存在的、容易误报的写法）
    { name: 'sk- 出现在普通词里', text: 'const task = "sk-任务列表"', expect: 'clean' },
    { name: 'docs 里的占位符', text: 'VITE_SUPABASE_ANON_KEY=your-anon-key-here', expect: 'clean' },
    { name: '普通导出语句', text: 'export const AKIA = 1', expect: 'clean' },
  ]
  let failed = false
  for (const testCase of cases) {
    const actual = scanText(testCase.text).length > 0 ? 'hit' : 'clean'
    const ok = actual === testCase.expect
    if (!ok) failed = true
    console.log(`case ${ok ? 'ok' : 'FAIL'} ${testCase.name}: expect=${testCase.expect} actual=${actual}`)
  }

  // 受控文件清单里的 .env / .auth-token 必须被拦
  const trackedCaseFail = findForbiddenTracked(['frontend/src/main.jsx', 'backend/.env'])
  const trackedCasePass = findForbiddenTracked(['frontend/src/main.jsx', '.env.example'])
  const trackedEnvOk = trackedCaseFail.length === 1 && trackedCasePass.length === 0
  if (!trackedEnvOk) failed = true
  console.log(`case ${trackedEnvOk ? 'ok' : 'FAIL'} tracked-env: expect=hit actual=${trackedCaseFail.length > 0 ? 'hit' : 'clean'}`)
  console.log(`case ${trackedCasePass.length === 0 ? 'ok' : 'FAIL'} tracked-env-template: expect=clean actual=${trackedCasePass.length > 0 ? 'hit' : 'clean'}`)

  if (failed) {
    console.error('SELF-TEST FAILED')
    return 1
  }
  console.log('SELF-TEST OK')
  return 0
}

function main(argv) {
  if (argv.includes('--self-test')) return selfTest()
  const filesIndex = argv.indexOf('--files')
  const files = filesIndex >= 0 ? argv.slice(filesIndex + 1) : listTrackedFiles()
  console.log(`秘密模式检查：files: ${files.length}`)
  const failed = runScan(files)
  if (failed) return 1
  console.log(`秘密模式检查通过（扫描 ${files.length} 个文件）`)
  return 0
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  try {
    process.exit(main(process.argv.slice(2)))
  } catch (error) {
    console.error('secretScan 执行失败: ' + (error && error.message ? error.message : String(error)))
    process.exit(2)
  }
}
