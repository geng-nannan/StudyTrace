/**
 * safeNotePath — Obsidian vault 笔记路径安全校验
 *
 * 防止路径穿越、符号链接、非法字符等安全风险。
 * 所有 local-notes 路由必须通过此模块解析文件路径。
 */
const fs = require('fs')
const path = require('path')

const NOTE_ID_RE = /^[A-Za-z0-9_-]{1,128}$/
const MAX_ID_LENGTH = 128

/**
 * 校验 note ID 格式。
 * @param {string} id
 * @returns {{ valid: boolean, reason?: string }}
 */
function validateNoteId(id) {
  if (!id || typeof id !== 'string') {
    return { valid: false, reason: 'id 必填' }
  }
  if (id.length > MAX_ID_LENGTH) {
    return { valid: false, reason: `id 长度超过 ${MAX_ID_LENGTH}` }
  }
  if (!NOTE_ID_RE.test(id)) {
    return { valid: false, reason: 'id 只允许字母、数字、下划线、连字符' }
  }
  if (/^[_-]+$/.test(id)) {
    return { valid: false, reason: 'id 不能仅由分隔符组成' }
  }
  return { valid: true }
}

/**
 * 安全解析笔记文件路径。
 * 确保最终路径在 vault/StudyTrace 目录内，且不是符号链接。
 *
 * @param {string} vaultPath - vault 根路径
 * @param {string} noteId - 笔记 ID
 * @returns {{ ok: true, filepath: string, notesDir: string } | { ok: false, error: string, status?: number }}
 */
function resolveSafeNotePath(vaultPath, noteId) {
  if (!vaultPath || typeof vaultPath !== 'string') {
    return { ok: false, error: 'Vault 路径未配置', status: 400 }
  }

  const idCheck = validateNoteId(noteId)
  if (!idCheck.valid) {
    return { ok: false, error: `无效的笔记 ID: ${idCheck.reason}`, status: 400 }
  }

  // resolve 到绝对路径
  const vaultReal = path.resolve(vaultPath)
  const notesDir = path.resolve(vaultReal, 'StudyTrace')
  const fullPath = path.resolve(notesDir, `${noteId}.md`)

  // 检查最终路径仍在 StudyTrace 目录内
  if (path.relative(notesDir, fullPath).startsWith('..')) {
    return { ok: false, error: '路径越界', status: 400 }
  }

  // 检查文件以 .md 结尾
  if (!fullPath.endsWith('.md')) {
    return { ok: false, error: '仅支持 .md 文件', status: 400 }
  }

  // 验证 StudyTrace 目录（如果存在）不是符号链接
  if (fs.existsSync(notesDir)) {
    const notesStat = fs.lstatSync(notesDir)
    if (notesStat.isSymbolicLink()) {
      return { ok: false, error: 'StudyTrace 目录不能是符号链接', status: 400 }
    }
    // realpath 后仍须在 vault 内
    try {
      const vaultResolved = fs.realpathSync(vaultReal)
      const notesResolved = fs.realpathSync(notesDir)
      if (!notesResolved.startsWith(vaultResolved + path.sep) && notesResolved !== vaultResolved) {
        return { ok: false, error: 'StudyTrace 真实路径不在 vault 内', status: 400 }
      }
    } catch {
      // realpath 失败时继续使用 resolve 结果
    }
  }

  return { ok: true, filepath: fullPath, notesDir }
}

/**
 * 检查文件是否存在且不是符号链接。
 */
function checkFileSafety(filepath) {
  try {
    const stat = fs.lstatSync(filepath)
    return { exists: true, isSymlink: stat.isSymbolicLink() }
  } catch {
    return { exists: false, isSymlink: false }
  }
}

/** 安全转义 frontmatter 值（清理 \r\n 和双引号） */
function safeFmValue(val) {
  if (val === null || val === undefined) return '""'
  const s = String(val).replace(/[\r\n]+/g, ' ').replace(/"/g, '\\"')
  return `"${s}"`
}

module.exports = { validateNoteId, resolveSafeNotePath, checkFileSafety, safeFmValue, NOTE_ID_RE }
