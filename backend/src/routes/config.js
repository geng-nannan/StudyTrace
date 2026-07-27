/**
 * Config — 用户可配置的后端设置
 * 保存在 backend/vault-config.json，取代硬编码的 .env 变量
 */
const express = require('express')
const fs = require('fs')
const path = require('path')
const router = express.Router()

const CONFIG_PATH = path.join(__dirname, '..', '..', 'vault-config.json')

function readConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'))
    }
  } catch {}
  return {}
}

function writeConfig(data) {
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(data, null, 2), 'utf-8')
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

/** 更新 vault 路径 */
router.put('/vault', (req, res) => {
  const { vaultPath } = req.body
  if (vaultPath === undefined) {
    return res.status(400).json({ success: false, error: 'vaultPath 是必填项' })
  }
  const cfg = readConfig()
  cfg.vaultPath = vaultPath.trim()
  writeConfig(cfg)
  res.json({ success: true, data: { vaultPath: cfg.vaultPath } })
})

module.exports = { router, getVaultPath }
