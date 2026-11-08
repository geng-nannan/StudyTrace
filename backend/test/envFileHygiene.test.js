/**
 * envFileHygiene — 测试与 CI 不得读取真实密钥文件（C-02 守卫）
 *
 * 背景：aiWrongAnswerImages.test.js / verifyAnswer.test.js 曾 readFileSync 真实
 * backend/.auth-token，modelUnification.test.js 曾把 backend/.env 放进扫描名单。
 * 一旦断言失败，测试框架会把 actual 值打进输出，等于把密钥写进日志与审查报告。
 *
 * 判定规则：测试/CI 文件里出现「指向密钥文件的字符串字面量」即视为读取目标；
 * 确有正当用途的，必须在 MENTION_ALLOWLIST 登记并写明理由。
 *
 * 补充（二次验收 C-02）：字面量扫描抓不到「测试 require 启动模块 → 模块内部
 * dotenv.config() → 读 cwd/.env」这条传递路径，而 `npm test` 的 cwd 正是 backend/。
 * 因此另设用例直接监视 fs 读取，要求 require 启动模块全程不碰 .env。
 *
 * 输出约定：只报告「文件:行号」，绝不回显命中行内容——守卫自己也不能成为泄露通道。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const ROOT = path.resolve(__dirname, '..', '..')

// 后缀字面量拆开拼接：本文件源码里不出现完整串，避免守卫命中自己
const ENV_SUFFIX = '.' + 'env'
const TOKEN_SUFFIX = '.' + 'auth-token'

/**
 * 允许提及密钥文件名（但不真实读取）的测试文件，附理由。
 * 新增条目须说明为什么不构成对真实密钥的读取。
 */
const MENTION_ALLOWLIST = new Map([
  [
    'backend/test/auth.test.js',
    '安全测试自身：用 mkdtemp 造临时令牌文件，并反断言响应体不含令牌路径',
  ],
  [
    'backend/test/cloudAuthzBoundary.test.js',
    'ST-P0-06 授权边界：mkdtemp 临时目录下的假令牌文件，只用于验证本地配对语义，从不读真实令牌',
  ],
  [
    'backend/test/cloudModeHttpBoundary.test.js',
    'ST-P0-06 云模式端到端：mkdtemp 临时目录下的假令牌文件，仅设 STUDYTRACE_TOKEN_FILE，从不读真实令牌',
  ],
  [
    'backend/test/adaptiveAuthLimiter.test.js',
    'ST-P0-06 认证限流：mkdtemp 临时目录下的假令牌文件，仅设 STUDYTRACE_TOKEN_FILE，从不读真实令牌',
  ],
])

/** 递归收集测试与 CI 文件 */
function walk(dir, match, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, match, out)
    else if (match(entry.name)) out.push(full)
  }
  return out
}

function targets() {
  return [
    ...walk(path.join(ROOT, 'backend', 'test'), (n) => n.endsWith('.js')),
    ...walk(path.join(ROOT, 'frontend', 'src'), (n) => /\.test\.(js|jsx)$/.test(n)),
    ...walk(path.join(ROOT, '.github', 'workflows'), (n) => /\.ya?ml$/.test(n)),
  ]
}

/** 取出该行所有字符串字面量的值（不保留引号） */
function stringLiterals(line) {
  const out = []
  const re = /'([^']*)'|"([^"]*)"|`([^`]*)`/g
  let m
  while ((m = re.exec(line)) !== null) out.push(m[1] ?? m[2] ?? m[3] ?? '')
  return out
}

/** 字面量是否指向密钥文件本身（.env.example 属示例文件，不算） */
function pointsAtSecretFile(value) {
  return value.endsWith(ENV_SUFFIX) || value.endsWith(TOKEN_SUFFIX)
}

test('测试与 CI 不读取真实 .env / 令牌文件', () => {
  const offenders = []
  const files = targets().map((f) => path.relative(ROOT, f))
  for (const rel of files) {
    if (MENTION_ALLOWLIST.has(rel)) continue
    const lines = fs.readFileSync(path.join(ROOT, rel), 'utf8').split('\n')
    lines.forEach((line, i) => {
      // process.env.X / process\.env.X 是合法读取，先剔除再判定
      const cleaned = line.replace(/process\\?\.env\b/g, '')
      if (stringLiterals(cleaned).some(pointsAtSecretFile)) {
        offenders.push(`${rel}:${i + 1}`) // 只记位置，不回显内容
      }
    })
  }
  assert.deepEqual(offenders, [], '以下位置把 .env / 令牌文件当作读取目标')
})

test('登记表里的文件确实存在（避免改名后守卫静默失效）', () => {
  const missing = [...MENTION_ALLOWLIST.keys()].filter((rel) => !fs.existsSync(path.join(ROOT, rel)))
  assert.deepEqual(missing, [], '登记表引用了不存在的文件')
})

test('根 test/verify 脚本不读取真实密钥文件', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const offenders = []
  for (const [name, cmd] of Object.entries(pkg.scripts || {})) {
    if (!/^(test|verify)/.test(name)) continue
    if (stringLiterals(cmd).some(pointsAtSecretFile)) offenders.push(name)
  }
  assert.deepEqual(offenders, [], '以下 npm 脚本把 .env / 令牌文件当作读取目标')
})

test('require 启动模块不得读取仓库 .env（含 dotenv 间接路径）', () => {
  // 令牌文件先指向临时目录，避免这次 require 去读真实配对令牌
  process.env.STUDYTRACE_TOKEN_FILE = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-')),
    'local'
  )

  const ENV_PATH = new RegExp('(^|/)\\.' + 'env(?!\\.example)')
  const realRead = fs.readFileSync
  const hits = []
  fs.readFileSync = function (target, ...rest) {
    if (ENV_PATH.test(String(target))) hits.push(String(target))
    return realRead.call(this, target, ...rest)
  }
  try {
    require('../src/index.js')
  } finally {
    fs.readFileSync = realRead
  }
  assert.deepEqual(hits, [], 'require 启动模块时被读取了 .env（dotenv 必须在真正启动时才加载）')
})

test('加载真实 app 的测试必须把令牌文件指向临时目录', () => {
  // 这类测试不直接写文件名，但 require app 会触发 src 走默认令牌路径读真实文件
  const requiresApp = /require\(\s*['"]\.\.\/src\/index\.js['"]\s*\)/
  const offenders = []
  for (const rel of targets().map((f) => path.relative(ROOT, f))) {
    if (!rel.startsWith('backend/test/')) continue
    const source = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    if (!requiresApp.test(source)) continue
    // 只校验是否设置过，不校验先后顺序（顺序由 src 的 require 时机决定）
    if (!source.includes('STUDYTRACE_TOKEN_FILE')) offenders.push(rel)
  }
  assert.deepEqual(offenders, [], '以下测试加载真实 app 但未把令牌文件指向临时目录')
})
