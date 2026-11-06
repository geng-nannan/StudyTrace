/**
 * 源码守卫的共用读取器。
 *
 * 背景：ai 路由从单文件拆成 routes/ai.js（门面）+ routes/ai/*.js（子模块）+
 * prompts/*.js（提示词）之后，所有「读源码字符串做断言」的守卫都必须跟着扫目录，
 * 否则要么直接红（找不到文件里的声明），要么更糟——扫到空内容后静默通过。
 *
 * 约定：每处守卫都要用这里的函数，不要自己拼路径。
 */
const fs = require('node:fs')
const path = require('node:path')

const BACKEND_ROOT = path.join(__dirname, '..')
const SRC = path.join(BACKEND_ROOT, 'src')

function readIfExists(absPath) {
  try {
    return fs.readFileSync(absPath, 'utf8')
  } catch {
    return null
  }
}

function listJsFiles(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
      .map((entry) => path.join(dir, entry.name))
      .sort()
  } catch {
    return []
  }
}

/**
 * ai 路由的全部源码落点：门面文件 + routes/ai/ 下所有子模块。
 * @returns {Array<{rel: string, source: string, lines: string[]}>}
 */
function readAiRouteSources() {
  const files = [path.join(SRC, 'routes', 'ai.js'), ...listJsFiles(path.join(SRC, 'routes', 'ai'))]
  return files
    .map((abs) => ({ abs, source: readIfExists(abs) }))
    .filter((item) => item.source !== null)
    .map(({ abs, source }) => ({
      rel: path.relative(BACKEND_ROOT, abs),
      source,
      lines: source.split('\n'),
    }))
}

/**
 * 提示词源码落点：src/prompts/ 下所有 .js（含既有的 paired.js / examPrompts.js）。
 * @returns {Array<{rel: string, source: string, lines: string[]}>}
 */
function readPromptSources() {
  return listJsFiles(path.join(SRC, 'prompts')).map((abs) => {
    const source = readIfExists(abs) || ''
    return { rel: path.relative(BACKEND_ROOT, abs), source, lines: source.split('\n') }
  })
}

/** 路由 + 提示词的合并文本，用于「整段关键词」类断言 */
function readAiAllText() {
  return [...readAiRouteSources(), ...readPromptSources()].map((f) => f.source).join('\n')
}

/** 依次读取若干相对路径，缺失的文件直接跳过（返回已存在的） */
function readRelFiles(rels) {
  return rels
    .map((rel) => ({ rel, source: readIfExists(path.join(BACKEND_ROOT, rel)) }))
    .filter((item) => item.source !== null)
    .map(({ rel, source }) => ({ rel, source, lines: source.split('\n') }))
}

module.exports = {
  BACKEND_ROOT,
  readAiRouteSources,
  readPromptSources,
  readAiAllText,
  readRelFiles,
}
