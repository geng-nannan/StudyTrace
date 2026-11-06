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

/**
 * 笔记文件编码（NCL-34）。
 *
 * 历史实现一律 `readFileSync(path, 'utf-8')`：GBK/GB18030 笔记读出来是乱码，
 * 而 PUT 会把整篇重新拼好再按 UTF-8 写回——一次「只改标签」的保存就能把正文
 * 变成不可逆的替换字符。这里做两件事：
 *   1. 读：严格 UTF-8 解码失败时回退 GB18030，界面至少显示正确内容；
 *   2. 写：源文件不是 UTF-8 就拒绝（415），绝不猜测性转码。
 * 不引入 iconv-lite：Node 24 自带完整 ICU，TextDecoder 支持 gb18030；
 * 而 TextEncoder 只能编 UTF-8，转回去必须加依赖，风险大于收益——直接拒绝更安全。
 */
const UTF8_STRICT = new TextDecoder('utf-8', { fatal: true })
const GB18030 = new TextDecoder('gb18030')

function decodeNoteBuffer(buf) {
  // BOM 由 TextDecoder 处理（默认不保留），不会污染 frontmatter 识别
  try {
    return { text: UTF8_STRICT.decode(buf), encoding: 'utf-8' }
  } catch {
    return { text: GB18030.decode(buf), encoding: 'gb18030' }
  }
}

/** 读取笔记文件并识别编码；不存在时抛 ENOENT，由调用方转成 404 */
function readNoteFile(filepath) {
  const { text, encoding } = decodeNoteBuffer(fs.readFileSync(filepath))
  return { text, encoding }
}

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

function isStringArray(value) {
  return Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim().length > 0)
}

function validateArrayInputs(res, fields) {
  for (const [field, value] of Object.entries(fields)) {
    if (value !== undefined && !isStringArray(value)) {
      res.status(400).json({ success: false, error: `${field} 必须是字符串数组` })
      return false
    }
  }
  return true
}

/**
 * frontmatter 围栏匹配：兼容 LF 与 CRLF（Obsidian 在 Windows 上会写 CRLF）。
 * 只匹配 \n 会让 CRLF 笔记解析失败——标题退回文件 ID、正文里混进 YAML，
 * 写回时还会再套一层围栏（C-04 CRLF）。
 */
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/

/** 解析已解码的笔记文本（纯函数，PUT 复用同一份内容，避免二次读盘） */
function parseNoteText(content) {
  const match = content.match(FRONTMATTER_RE)
  let frontmatter = {}
  let body = content
  if (match) {
    try {
      match[1].split(/\r?\n/).forEach(line => {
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
    } catch { /* frontmatter 解析失败：当作没有 frontmatter，正文照常返回 */ }
    body = content.slice(match[0].length).trim()
  }
  return { frontmatter, body, raw: content }
}

/** 读取 .md 文件并解析 frontmatter（附带源文件编码） */
function parseNote(filepath) {
  const { text, encoding } = readNoteFile(filepath)
  return { ...parseNoteText(text), encoding }
}

/** 构建 frontmatter 字符串 */
function buildFrontmatter(meta) {
  let fm = '---\n'
  if (meta.title) fm += `title: ${safeFmValue(meta.title)}\n`
  if (meta.category) fm += `category: ${safeFmValue(meta.category)}\n`
  if (meta.tags && meta.tags.length > 0) fm += `tags: [${meta.tags.map(t => safeFmValue(t)).join(', ')}]\n`
  if (meta.knowledgePointIds && meta.knowledgePointIds.length > 0) {
    fm += `knowledgePointIds: [${meta.knowledgePointIds.map(k => safeFmValue(k)).join(', ')}]\n`
  }
  if (meta.subject) fm += `subject: ${safeFmValue(meta.subject)}\n`
  if (meta.createdAt) fm += `createdAt: ${safeFmValue(meta.createdAt)}\n`
  fm += '---\n'
  return fm
}

/** 取出原始 frontmatter 文本（不含 --- 围栏）；没有 frontmatter 时返回 null */
function extractFrontmatterText(raw) {
  const m = raw.match(FRONTMATTER_RE)
  return m ? m[1] : null
}

/** 取出正文原文（不 trim，避免改动用户空行与缩进） */
function extractBody(raw) {
  const m = raw.match(FRONTMATTER_RE)
  return m ? raw.slice(m[0].length) : raw
}

/** 文件实际使用的换行风格：写回时保持原样，不把 CRLF 变成 LF */
function detectEol(raw) {
  return raw.includes('\r\n') ? '\r\n' : '\n'
}

/** 序列化单个值：空数组/空串 → null（表示删除该键，与旧 buildFrontmatter "空则不写"一致） */
function serializeFmValue(value) {
  if (Array.isArray(value)) {
    return value.length === 0 ? null : `[${value.map(v => safeFmValue(v)).join(', ')}]`
  }
  if (value === undefined || value === null || value === '') return null
  return safeFmValue(value)
}

/**
 * 最小改写 frontmatter：只替换 / 插入 / 删除指定顶层键，
 * 其余字节（未知键、嵌套结构、注释、原始顺序）原样保留。
 *
 * 与 buildFrontmatter 的区别：后者会重建整块，把 aliases、cssclasses 等用户字段丢掉。
 */
function upsertFrontmatterText(fmText, updates, eol = '\n') {
  const lines = fmText === null ? [] : fmText.split(/\r?\n/)
  for (const [key, value] of Object.entries(updates)) {
    const idx = lines.findIndex(l => l.startsWith(`${key}:`))
    const serialized = serializeFmValue(value)

    if (serialized === null) {
      if (idx >= 0) {
        lines.splice(idx, 1)
        // 连带删除该键的缩进续行（块状列表 / 嵌套块），避免留下孤儿行
        while (idx < lines.length && /^\s+\S/.test(lines[idx])) lines.splice(idx, 1)
      }
      continue
    }

    if (idx >= 0) {
      lines[idx] = `${key}: ${serialized}`
      let j = idx + 1
      while (j < lines.length && /^\s+\S/.test(lines[j])) lines.splice(j, 1)
    } else {
      lines.push(`${key}: ${serialized}`)
    }
  }
  return lines.join(eol)
}

/** 列出所有笔记 */
router.get('/', (_req, res) => {
  const vaultPath = getVaultPath()
  // 未配置 vault：本地模式本就不可用，返回空列表但显式标注，别让前端误以为「没有笔记」
  if (!vaultPath) {
    return res.json({ success: true, data: [], vaultPath: null, localModeAvailable: false })
  }
  // 已配置但目录不可用（路径写错/磁盘未挂载/权限不足）：这是故障，不是空库
  if (!ensureDir()) {
    return res.status(503).json({
      success: false,
      code: 'VAULT_UNAVAILABLE',
      error: 'Vault 目录不可用：路径不存在或无法访问，请到设置页检查',
      vaultPath,
    })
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
        category: frontmatter.category || '',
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
        category: frontmatter.category || '',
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

  const { id, title, content, tags, knowledgePointIds, subject, category } = req.body || {}
  if (!validateArrayInputs(res, { tags, knowledgePointIds })) return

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
    category: category || '',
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
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath) } catch { /* 清理失败不影响错误返回 */ }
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

  const { title, content, tags, knowledgePointIds, subject, category } = req.body || {}
  if (!validateArrayInputs(res, { tags, knowledgePointIds })) return
  // 类型闸门（NCL-33）：content 只接受字符串。null 在下面走 `content !== undefined` 分支后
  // 会被模板字符串写成文本 "null"，把用户正文覆盖成字符串 null 却返回 200。
  // 校验放在读文件之前：请求被拒时磁盘上不留任何改动。
  if (content !== undefined && typeof content !== 'string') {
    return res.status(400).json({ success: false, error: 'content 必须是字符串' })
  }
  // 编码闸门（NCL-34）：非 UTF-8 笔记一旦按 UTF-8 重写，正文会被替换字符永久覆盖。
  // 这里在写盘之前拒绝，磁盘上不留任何改动；读接口仍返回正确解码的内容。
  const { text: raw, encoding: sourceEncoding } = readNoteFile(safe.filepath)
  if (sourceEncoding !== 'utf-8') {
    return res.status(415).json({
      success: false,
      code: 'NOTE_ENCODING_UNSUPPORTED',
      error: `这篇笔记的编码是 ${sourceEncoding}，不是 UTF-8。为避免损坏原文，本次修改未保存；请在 Obsidian 中另存为 UTF-8 后重试。`,
    })
  }
  const existingFm = parseNoteText(raw).frontmatter

  // 只更新"请求里出现"的字段；未出现的字段保持文件原状，不会被重建覆盖
  const updates = {}
  if (!existingFm.createdAt) updates.createdAt = new Date().toISOString()
  if (title !== undefined) updates.title = title || req.params.id
  if (category !== undefined) updates.category = category || ''
  if (tags !== undefined) updates.tags = tags
  if (knowledgePointIds !== undefined) updates.knowledgePointIds = knowledgePointIds
  if (subject !== undefined) updates.subject = subject || ''

  const fmText = upsertFrontmatterText(extractFrontmatterText(raw), updates, detectEol(raw))
  // 未提供 content 时保留原正文：绝不能用空串覆盖用户内容
  const body = content !== undefined ? content : extractBody(raw)
  const eol = detectEol(raw)
  const fullContent = `---${eol}${fmText}${eol}---${eol}${body}`

  // 原子写入：同目录临时文件 → rename
  const tmpPath = safe.filepath + '.tmp.' + Date.now()
  try {
    fs.writeFileSync(tmpPath, fullContent, 'utf-8')
    fs.renameSync(tmpPath, safe.filepath)
    res.json({ success: true })
  } catch (err) {
    // 清理临时文件
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath) } catch { /* 清理失败不影响错误返回 */ }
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
