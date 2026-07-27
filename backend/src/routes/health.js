const express = require('express')
const router = express.Router()
const os = require('os')
const process = require('process')

/**
 * 健康检查接口（增强版）
 * GET /health
 *
 * 返回：
 * - status: 服务状态
 * - timestamp: 当前时间戳
 * - uptime: 进程运行时长（秒）
 * - memory: 内存使用情况
 * - cpu: CPU 负载（1/5/15分钟平均）
 * - env: 运行环境
 */
router.get('/health', (_req, res) => {
  const memUsage = process.memoryUsage()
  const loadAvg = os.loadavg?.() || [0, 0, 0]

  res.json({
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
  })
})

module.exports = router
