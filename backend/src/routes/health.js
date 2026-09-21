const express = require('express')
const os = require('os')
const process = require('process')
const router = express.Router()

/**
 * 公开探活（ST-SEC-004 收窄）：只返回最小信息
 * GET /health → { status, timestamp }
 * 内存/CPU/版本等诊断信息移至 GET /api/admin/diagnostics（需认证）
 */
router.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: Date.now() })
})

/**
 * 完整诊断信息（仅供受保护的管理端点使用）
 */
function collectDiagnostics() {
  const memUsage = process.memoryUsage()
  const loadAvg = os.loadavg?.() || [0, 0, 0]
  return {
    status: 'ok',
    timestamp: Date.now(),
    uptime: Math.floor(process.uptime()),
    memory: {
      rss: `${(memUsage.rss / 1024 / 1024).toFixed(2)} MB`,
      heapUsed: `${(memUsage.heapUsed / 1024 / 1024).toFixed(2)} MB`,
      heapTotal: `${(memUsage.heapTotal / 1024 / 1024).toFixed(2)} MB`,
    },
    cpu: {
      loadAvg1: loadAvg[0].toFixed(2),
      loadAvg5: loadAvg[1].toFixed(2),
      loadAvg15: loadAvg[2].toFixed(2),
    },
    env: process.env.NODE_ENV || 'development',
    version: require('../../package.json').version || '1.0.0',
  }
}

module.exports = router
module.exports.collectDiagnostics = collectDiagnostics
