/**
 * Local Notes — Obsidian vault Markdown 笔记读写
 * 在 vault 下创建 StudyTrace/ 子目录存放笔记
 */
const express = require('express')
const fs = require('fs')
const path = require('path')
const router = express.Router()
const { getVaultPath } = require('./config.js')

function getNotesDir() {
  const vaultPath = getVaultPath()
  return vaultPath ? path.join(vaultPath, 'StudyTrace') : null
}

// 确保笔记目录存在
function ensureDir() {
  const dir = getNotesDir()
  if (!dir) return false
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
  if (meta.title) fm += `title: "${meta.title}"\n`
  if (meta.tags && meta.tags.length > 0) fm += `tags: [${meta.tags.map(t => `"${t}"`).join(', ')}]\n`
  if (meta.knowledgePointIds && meta.knowledgePointIds.length > 0) {
    fm += `knowledgePointIds: [${meta.knowledgePointIds.map(k => `"${k}"`).join(', ')}]\n`
  }
  if (meta.subject) fm += `subject: "${meta.subject}"\n`
  if (meta.createdAt) fm += `createdAt: "${meta.createdAt}"\n`
  fm += '---\n'
  return fm
}

/** 列出所有笔记 */
router.get('/', (_req, res) => {
  if (!getVaultPath() || !ensureDir()) {
    return res.json({ success: true, data: [], vaultPath: null })
  }
  try {
    const files = fs.readdirSync(getNotesDir()).filter(f => f.endsWith('.md'))
    const notes = files.map(f => {
      const filepath = path.join(getNotesDir(), f)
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
    })
    res.json({ success: true, data: notes, vaultPath: getVaultPath() })
  } catch (err) {
    res.status(500).json({ success: false, error: err.message })
  }
})

/** 获取单篇笔记 */
router.get('/:id', (req, res) => {
  if (!getVaultPath()) return res.status(400).json({ success: false, error: 'OBSIDIAN_getVaultPath() 未配置' })
  ensureDir()
  const filepath = path.join(getNotesDir(), req.params.id + '.md')
  if (!fs.existsSync(filepath)) return res.status(404).json({ success: false, error: '笔记不存在' })
  try {
    const { frontmatter, body } = parseNote(filepath)
    const stat = fs.statSync(filepath)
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
    res.status(500).json({ success: false, error: err.message })
  }
})

/** 创建笔记 */
router.post('/', (req, res) => {
  if (!getVaultPath()) return res.status(400).json({ success: false, error: 'OBSIDIAN_getVaultPath() 未配置' })
  ensureDir()
  const { id, title, content, tags, knowledgePointIds, subject } = req.body
  const noteId = id || Date.now().toString(36)
  const fm = buildFrontmatter({ title: title || noteId, tags: tags || [], knowledgePointIds: knowledgePointIds || [], subject: subject || '', createdAt: new Date().toISOString() })
  const fullContent = fm + (content || '')
  const filepath = path.join(getNotesDir(), noteId + '.md')
  fs.writeFileSync(filepath, fullContent, 'utf-8')
  res.json({ success: true, data: { id: noteId } })
})

/** 更新笔记 */
router.put('/:id', (req, res) => {
  if (!getVaultPath()) return res.status(400).json({ success: false, error: 'OBSIDIAN_getVaultPath() 未配置' })
  ensureDir()
  const filepath = path.join(getNotesDir(), req.params.id + '.md')
  const { title, content, tags, knowledgePointIds, subject } = req.body
  // 读取原有 frontmatter 保留 createdAt
  let existingFm = {}
  if (fs.existsSync(filepath)) {
    const parsed = parseNote(filepath)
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
  fs.writeFileSync(filepath, fullContent, 'utf-8')
  res.json({ success: true })
})

/** 删除笔记 */
router.delete('/:id', (req, res) => {
  if (!getVaultPath()) return res.status(400).json({ success: false, error: 'OBSIDIAN_getVaultPath() 未配置' })
  const filepath = path.join(getNotesDir(), req.params.id + '.md')
  if (fs.existsSync(filepath)) fs.unlinkSync(filepath)
  res.json({ success: true })
})

module.exports = router
