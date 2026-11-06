/**
 * Config — 用户可配置的后端设置
 * 保存在 backend/vault-config.json，取代硬编码的 .env 变量
 */
const express = require('express')
const fs = require('fs')
const path = require('path')
const router = express.Router()

// Isolated test runners may point configuration at a temporary file so they never
// read or overwrite the user's backend/vault-config.json.
const CONFIG_PATH = process.env.STUDYTRACE_VAULT_CONFIG_FILE
  || path.join(__dirname, '..', '..', 'vault-config.json')

// 非 null 表示「配置损坏且备份失败」：损坏文件仍在原路径，写操作必须拒绝
let quarantineFailure = null

/**
 * 坏文件备份名必须唯一：写死 .corrupt 时，第二次损坏会把上一份坏文件覆盖掉
 * （而那一份可能正是用户唯一的设置记录）。已存在同名备份时追加时间戳与计数。
 */
function uniqueCorruptPath() {
  const base = `${CONFIG_PATH}.corrupt`
  if (!fs.existsSync(base)) return base
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  let candidate = `${base}.${stamp}`
  let counter = 1
  while (fs.existsSync(candidate)) candidate = `${base}.${stamp}-${counter++}`
  return candidate
}

/**
 * 配置损坏时把坏文件挪到唯一备份名再回退空配置。
 * 不能只返回 {}：下一次写入会覆盖掉坏文件，用户设置就永久不可追溯了。
 * 备份失败时置 quarantineFailure：坏文件还在原地，此时任何写入都会把它覆盖，
 * 因此后续写操作一律拒绝（见 writeConfig），宁可报错也不静默毁掉用户配置。
 */
function quarantineCorruptConfig(err) {
  const corruptPath = uniqueCorruptPath()
  try {
    fs.renameSync(CONFIG_PATH, corruptPath)
    quarantineFailure = null
    console.warn(
      `⚠️ vault-config.json 解析失败，已备份为 ${corruptPath} 并回退为默认配置: ${err.message}`
    )
  } catch (renameErr) {
    quarantineFailure = renameErr
    console.warn(
      `⚠️ vault-config.json 解析失败，且备份失败（${renameErr.message}），已回退为默认配置；` +
      `为避免覆盖损坏的原文件，后续配置写入将被拒绝: ${err.message}`
    )
  }
  return {}
}

function readConfig() {
  // 文件不存在或已恢复成合法配置时，解除写入封锁
  if (!fs.existsSync(CONFIG_PATH)) {
    quarantineFailure = null
    return {}
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
    // 合法 JSON 但不是配置对象（null / 数组 / 标量）时同样按损坏处理，
    // 否则调用方 cfg.vaultPath 会抛 TypeError。
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      // 已经确认坏文件搬不走时不再反复试搬，保持写入封锁
      if (quarantineFailure) return {}
      return quarantineCorruptConfig(new Error('配置不是 JSON 对象'))
    }
    quarantineFailure = null
    return parsed
  } catch (err) {
    // 已经确认坏文件搬不走时不再反复试搬，保持写入封锁（避免瞬时失败被下一次读「修好」）
    if (quarantineFailure) return {}
    return quarantineCorruptConfig(err)
  }
}

function writeConfig(data) {
  // 坏文件备份失败时它还在原路径上：这次写入会把它永久覆盖，必须拒绝
  if (quarantineFailure) {
    const err = new Error(
      `配置文件已损坏且无法备份（${quarantineFailure.message}），为避免覆盖原文件，已拒绝写入`
    )
    err.code = 'CONFIG_QUARANTINE_FAILED'
    throw err
  }
  // 原子写：先写同目录临时文件再 rename，避免写到一半崩溃留下半个 JSON
  // （半个 JSON + 上面的空配置回退 = 用户设置永久静默丢失）。
  const tmpPath = `${CONFIG_PATH}.${process.pid}.${Date.now()}.tmp`
  try {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true })
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8')
    fs.renameSync(tmpPath, CONFIG_PATH)
  } catch (err) {
    try {
      fs.unlinkSync(tmpPath)
    } catch (_cleanupErr) {
      // 临时文件不存在或已被移走时忽略
    }
    throw err
  }
}

/** 获取 vault 路径（config.json > 环境变量） */
function getVaultPath() {
  const cfg = readConfig()
  return cfg.vaultPath || process.env.OBSIDIAN_VAULT_PATH || ''
}

/** 读取配置 */
router.get('/vault', (_req, res) => {
  const cfg = readConfig()
  res.json({
    success: true,
    data: {
      vaultPath: cfg.vaultPath || '',
      envVaultPath: process.env.OBSIDIAN_VAULT_PATH || '',
      effectivePath: getVaultPath(),
    },
  })
})

/** 更新 vault 路径 — 必须真实存在且为目录 */
router.put('/vault', (req, res) => {
  const { vaultPath } = req.body
  if (typeof vaultPath !== 'string' || !vaultPath.trim()) {
    return res.status(400).json({ success: false, error: 'vaultPath 是必填项' })
  }
  const resolved = path.resolve(vaultPath.trim())
  // 路径必须真实存在且为目录
  if (!fs.existsSync(resolved)) {
    return res.status(400).json({ success: false, error: '路径不存在' })
  }
  if (!fs.statSync(resolved).isDirectory()) {
    return res.status(400).json({ success: false, error: '路径不是目录' })
  }
  const cfg = readConfig()
  cfg.vaultPath = resolved
  try {
    writeConfig(cfg)
  } catch (writeErr) {
    console.error('[config] 写入 vault 配置失败:', writeErr.message)
    return res.status(500).json({
      success: false,
      error: writeErr.code === 'CONFIG_QUARANTINE_FAILED'
        ? '配置文件已损坏且备份失败，为避免覆盖原文件已拒绝写入，请先手动处理 vault-config.json'
        : '配置写入失败，请检查文件权限',
      code: writeErr.code || 'CONFIG_WRITE_FAILED',
    })
  }
  res.json({ success: true, data: { vaultPath: cfg.vaultPath } })
})

module.exports = { router, getVaultPath }
