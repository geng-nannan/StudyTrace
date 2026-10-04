/**
 * bindHost — 监听地址安全基线守卫（ST-SEC-001 回归防护）
 *
 * 背景（2026-09-24 实障）：index.js 曾用 `process.env.HOST` 读取监听地址，
 * 而 HOST 在 macOS/zsh 等环境里常被预设为机器主机名（如 xxx.local）。
 * 后果有两条：
 *   1) 绑定主机名触发 mDNS 解析，启动挂起、端口永不就绪；
 *   2) 若解析成功，服务会绑到局域网地址，绕过「默认只听回环」的安全基线。
 *
 * 本测试以源码静态断言固化：必须使用项目专属变量名 STUDYTRACE_HOST。
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')

// 令牌文件改指临时目录：本用例 require 真实 app，不得因此读到真实配对令牌（C-02）
process.env.STUDYTRACE_TOKEN_FILE = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'st-token-')),
  'local'
)

const source = fs.readFileSync(path.resolve(__dirname, '../src/index.js'), 'utf8')

test('index.js 不得读取裸 process.env.HOST（会被系统环境变量污染）', () => {
  assert.equal(
    /process\.env\.HOST\b/.test(source),
    false,
    '发现 process.env.HOST —— macOS/zsh 常预设该变量为主机名，会绕过回环绑定基线'
  )
})

test('index.js 使用项目专属变量 STUDYTRACE_HOST，且缺省回环', () => {
  assert.match(source, /process\.env\.STUDYTRACE_HOST/)
  // 取定义行（含 process.env.STUDYTRACE_HOST），而非注释中的提及
  const line = source.split('\n').find(l => l.includes('process.env.STUDYTRACE_HOST'))
  assert.ok(line, '未找到 STUDYTRACE_HOST 定义行')
  assert.match(line, /'127\.0\.0\.1'/, `缺省值必须是回环地址，实际：${line.trim()}`)
})

test('监听地址逐地址绑定（s.listen(PORT, bindHost)）', () => {
  assert.match(source, /s\.listen\(PORT,\s*bindHost/)
})

test('绑定主机名时给出 DNS 解析风险警告', () => {
  assert.match(source, /不是 IP 地址/, '缺少主机名绑定警告文案')
})

test('回环场景同时监听 IPv4 与 IPv6 回环（localhost 解析歧义兜底）', () => {
  // 2026-09-24：浏览器把 localhost 解析为 ::1 时，只监听 IPv4 会导致
  // 「页面能打开、上传/接口 Failed to fetch」。回环双栈是修复的核心。
  const { resolveBindHosts } = require('../src/index.js')

  assert.deepEqual(resolveBindHosts('127.0.0.1'), ['127.0.0.1', '::1'])
  assert.deepEqual(resolveBindHosts('localhost'), ['127.0.0.1', '::1'])

  // 非回环地址保持单一绑定，绝不擅自扩面
  assert.deepEqual(resolveBindHosts('0.0.0.0'), ['0.0.0.0'])
  assert.deepEqual(resolveBindHosts('192.168.1.10'), ['192.168.1.10'])
})

test('监听创建走 http.createServer(app) 且支持多地址', () => {
  assert.match(source, /http\.createServer\(app\)/)
  assert.match(source, /resolveBindHosts\(HOST\)/)
  assert.match(source, /servers\.push\(s\)/)
})
