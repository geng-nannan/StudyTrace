/**
 * Local Notes — Obsidian vault Markdown 笔记读写
 * 在 vault 下创建 StudyTrace/ 子目录存放笔记
 * 所有文件操作通过 safeNotePath 校验，防止路径穿越。
 */
const express = require('express')
const fs = require('fs')
const path = require('path')
const router = express.Router()
const { getVaultPath } = require('./config.js')
const { validateNoteId, resolveSafeNotePath, checkFileSafety, safeFmValue } = require('../utils/safeNotePath.js')
const { clientSafeMessage } = require('../utils/errorResponse.js')

function getNotesDir() {
  const vaultPath = getVaultPath()
  return vaultPath ? path.join(vaultPath, 'StudyTrace') : null
}

// 确保笔记目录存在（只创建 StudyTrace 子目录，不创建 vault 根）
function ensureDir() {
  const dir = getNotesDir()
  if (!dir) return false
  // 检查 vault 路径真实存在
  const vaultPath = getVaultPath()
  if (!fs.existsSync(vaultPath) || !fs.statSync(vaultPath).isDirectory()) {
    return false
  }
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return true
}

/** 文件名 → note id（去掉 .md 后缀） */
function fileToId(filename) {
  return filename.replace(/\.md$/, '')
}

/** 读取 .md 文件并解析 frontmatter */
function parseNote(filepath) {
  const content = fs.readFileSync(filepath, 'utf-8')
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
  let frontmatter = {}
  let body = content
  if (match) {
    try {
      match[1].split('\n').forEach(line => {
        const sep = line.indexOf(':')
        if (sep > 0) {
          const key = line.slice(0, sep).trim()
          let val = line.slice(sep + 1).trim()
          if (val.startsWith('[') && val.endsWith(']')) {
            val = val.slice(1, -1).split(',').map(s => s.trim().replace(/^"/, '').replace(/"$/, ''))
          } else {
            val = val.replace(/^"/, '').replace(/"$/, '')
          }
          frontmatter[key] = val
        }
      })
    } catch {}
    body = match[2].trim()
  }
  return { frontmatter, body, raw: content }
}

/** 构建 frontmatter 字符串 */
function buildFrontmatter(meta) {
  let fm = '---\n'
  if (meta.title) fm += `title: ${safeFmValue(meta.title)}\n`
  if (meta.tags && meta.tags.length > 0) fm += `tags: [${meta.tags.map(t => safeFmValue(t)).join(', ')}]\n`
  if (meta.knowledgePointIds && meta.knowledgePointIds.length > 0) {
    fm += `knowledgePointIds: [${meta.knowledgePointIds.map(k => safeFmValue(k)).join(', ')}]\n`
  }
  if (meta.subject) fm += `subject: ${safeFmValue(meta.subject)}\n`
  if (meta.createdAt) fm += `createdAt: ${safeFmValue(meta.createdAt)}\n`
  fm += '---\n'
  return fm
}

/** 列出所有笔记 */
router.get('/', (_req, res) => {
  if (!getVaultPath() || !ensureDir()) {
    return res.json({ success: true, data: [], vaultPath: null })
  }
  try {
    const notesDir = getNotesDir()
    const files = fs.readdirSync(notesDir).filter(f => f.endsWith('.md'))
    const notes = files.map(f => {
      const idCheck = validateNoteId(fileToId(f))
      if (!idCheck.valid) return null
      const filepath = path.join(notesDir, f)
      // 跳过符号链接
      const safety = checkFileSafety(filepath)
      if (!safety.exists || safety.isSymlink) return null
      const stat = fs.statSync(filepath)
      const { frontmatter, body } = parseNote(filepath)
      return {
        id: fileToId(f),
        title: frontmatter.title || fileToId(f),
        tags: Array.isArray(frontmatter.tags) ? frontmatter.tags : (frontmatter.tags ? [frontmatter.tags] : []),
        knowledgePointIds: Array.isArray(frontmatter.knowledgePointIds) ? frontmatter.knowledgePointIds : [],
        subject: frontmatter.subject || '',
        content: body,
        createdAt: frontmatter.createdAt || stat.birthtime.toISOString(),
        updatedAt: stat.mtime.toISOString(),
      }
    }).filter(Boolean)
    res.json({ success: true, data: notes })
  } catch (err) {
    console.error('[local-notes]', err.message)
    res.status(500).json({ success: false, error: clientSafeMessage(err, '笔记操作失败，请稍后重试') })
  }
})

/** 获取单篇笔记 */
router.get('/:id', (req, res) => {
  if (!getVaultPath()) return res.status(400).json({ success: false, error: 'Vault 路径未配置' })

  const safe = resolveSafeNotePath(getVaultPath(), req.params.id)
  if (!safe.ok) return res.status(safe.status).json({ success: false, error: safe.error })

  const safety = checkFileSafety(safe.filepath)
  if (!safety.exists) return res.status(404).json({ success: false, error: '笔记不存在' })
  if (safety.isSymlink) return res.status(400).json({ success: false, error: '不允许访问符号链接' })

  try {
    const { frontmatter, body } = parseNote(safe.filepath)
    const stat = fs.statSync(safe.filepath)
    res.json({
      success: true,
      data: {
        id: req.params.id,
        title: frontmatter.title || req.params.id,
        tags: Array.isArray(frontmatter.tags) ? frontmatter.tags : (frontmatter.tags ? [frontmatter.tags] : []),
        knowledgePointIds: Array.isArray(frontmatter.knowledgePointIds) ? frontmatter.knowledgePointIds : [],
        subject: frontmatter.subject || '',
        content: body,
        createdAt: frontmatter.createdAt || stat.birthtime.toISOString(),
        updatedAt: stat.mtime.toISOString(),
      },
    })
  } catch (err) {
    console.error('[local-notes]', err.message)
    res.status(500).json({ success: false, error: clientSafeMessage(err, '笔记操作失败，请稍后重试') })
  }
})

/** 创建笔记（原子写入：临时文件 → rename） */
router.post('/', (req, res) => {
  if (!getVaultPath()) return res.status(400).json({ success: false, error: 'Vault 路径未配置' })
  if (!ensureDir()) return res.status(400).json({ success: false, error: 'Vault 目录不可用' })

  const { id, title, content, tags, knowledgePointIds, subject } = req.body

  // 客户端传了 id 但非法 → 400，不得静默替换
  if (id !== undefined && id !== null && !validateNoteId(id).valid) {
    return res.status(400).json({ success: false, error: 'client id 格式无效' })
  }

  // 优先由服务端生成 ID
  const noteId = id ? id : `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

  const safer = resolveSafeNotePath(getVaultPath(), noteId)
  if (!safer.ok) return res.status(safer.status || 400).json({ success: false, error: safer.error })

  // 文件已存在 → 409
  if (fs.existsSync(safer.filepath)) {
    return res.status(409).json({ success: false, error: '笔记已存在' })
  }

  const fm = buildFrontmatter({
    title: title || noteId,
    tags: tags || [],
    knowledgePointIds: knowledgePointIds || [],
    subject: subject || '',
    createdAt: new Date().toISOString(),
  })
  const fullContent = fm + (content || '')

  // 原子写入：同目录临时文件 → rename，防止写入中断产生残缺文件
  const tmpPath = safer.filepath + '.tmp.' + Date.now()
  try {
    fs.writeFileSync(tmpPath, fullContent, 'utf-8')
    fs.renameSync(tmpPath, safer.filepath)
    res.json({ success: true, data: { id: noteId } })
  } catch (err) {
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath) } catch {}
    console.error('[local-notes]', err.message)
    res.status(500).json({ success: false, error: clientSafeMessage(err, '笔记写入失败，请稍后重试') })
  }
})

/** 更新笔记（原子写入：同目录临时文件 → rename） */
router.put('/:id', (req, res) => {
  if (!getVaultPath()) return res.status(400).json({ success: false, error: 'Vault 路径未配置' })

  const safe = resolveSafeNotePath(getVaultPath(), req.params.id)
  if (!safe.ok) return res.status(safe.status).json({ success: false, error: safe.error })

  // 文件不存在 → 404
  if (!fs.existsSync(safe.filepath)) {
    return res.status(404).json({ success: false, error: '笔记不存在' })
  }

  // 与 GET/DELETE 一致：拒绝符号链接，不读取链接目标也不把链接覆盖成普通文件
  if (checkFileSafety(safe.filepath).isSymlink) {
    return res.status(400).json({ success: false, error: '不允许访问符号链接' })
  }

  const { title, content, tags, knowledgePointIds, subject } = req.body
  // 读取原有 frontmatter 保留 createdAt
  let existingFm = {}
  if (fs.existsSync(safe.filepath)) {
    const parsed = parseNote(safe.filepath)
    existingFm = parsed.frontmatter
  }
  const fm = buildFrontmatter({
    title: title || existingFm.title || req.params.id,
    tags: tags || existingFm.tags || [],
    knowledgePointIds: knowledgePointIds || existingFm.knowledgePointIds || [],
    subject: subject || existingFm.subject || '',
    createdAt: existingFm.createdAt || new Date().toISOString(),
  })
  const fullContent = fm + (content || '')

  // 原子写入：同目录临时文件 → rename
  const tmpPath = safe.filepath + '.tmp.' + Date.now()
  try {
    fs.writeFileSync(tmpPath, fullContent, 'utf-8')
    fs.renameSync(tmpPath, safe.filepath)
    res.json({ success: true })
  } catch (err) {
    // 清理临时文件
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath) } catch {}
    console.error('[local-notes]', err.message)
    res.status(500).json({ success: false, error: clientSafeMessage(err, '笔记写入失败，请稍后重试') })
  }
})

/** 删除笔记 — 只允许删除 StudyTrace/*.md，不跟随符号链接 */
router.delete('/:id', (req, res) => {
  if (!getVaultPath()) return res.status(400).json({ success: false, error: 'Vault 路径未配置' })

  const safe = resolveSafeNotePath(getVaultPath(), req.params.id)
  if (!safe.ok) return res.status(safe.status).json({ success: false, error: safe.error })

  const safety = checkFileSafety(safe.filepath)
  if (safety.isSymlink) return res.status(400).json({ success: false, error: '不允许删除符号链接' })

  if (fs.existsSync(safe.filepath)) fs.unlinkSync(safe.filepath)
  res.json({ success: true })
})

module.exports = router
