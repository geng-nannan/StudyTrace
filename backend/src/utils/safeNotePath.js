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
  // 拒绝仅由分隔符组成的 id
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
 * @returns {{ ok: true, filepath: string } | { ok: false, error: string, status?: number }}
 */
function resolveSafeNotePath(vaultPath, noteId) {
  // 1. 校验 vaultPath
  if (!vaultPath || typeof vaultPath !== 'string') {
    return { ok: false, error: 'Vault 路径未配置', status: 400 }
  }

  // 2. 校验 noteId
  const idCheck = validateNoteId(noteId)
  if (!idCheck.valid) {
    return { ok: false, error: `无效的笔记 ID: ${idCheck.reason}`, status: 400 }
  }

  // 3. 用 path.resolve 解析绝对路径
  const notesDir = path.resolve(vaultPath, 'StudyTrace')
  const fullPath = path.resolve(notesDir, `${noteId}.md`)

  // 4. 检查最终路径仍在 StudyTrace 目录内
  if (path.relative(notesDir, fullPath).startsWith('..')) {
    return { ok: false, error: '路径越界', status: 400 }
  }

  // 5. 检查文件是否以 .md 结尾
  if (!fullPath.endsWith('.md')) {
    return { ok: false, error: '仅支持 .md 文件', status: 400 }
  }

  return { ok: true, filepath: fullPath }
}

/**
 * 检查文件是否存在且不是符号链接。
 * 用于读/写前的安全确认。
 *
 * @param {string} filepath
 * @returns {{ exists: boolean, isSymlink: boolean }}
 */
function checkFileSafety(filepath) {
  try {
    const stat = fs.lstatSync(filepath)
    return { exists: true, isSymlink: stat.isSymbolicLink() }
  } catch {
    return { exists: false, isSymlink: false }
  }
}

module.exports = { validateNoteId, resolveSafeNotePath, checkFileSafety, NOTE_ID_RE }
