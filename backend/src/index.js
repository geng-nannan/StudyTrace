const express = require('express')
const cors = require('cors')
const helmet = require('helmet')
const rateLimit = require('express-rate-limit')
const compression = require('compression')
const morgan = require('morgan')
require('dotenv').config()

const app = express()
const PORT = process.env.PORT || 3001

// ==================== 安全：Helmet 安全头 ====================
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https:'],
        connectSrc: ["'self'"],
      },
    },
    hsts: {
      maxAge: 31536000, // 1 year
      includeSubDomains: true,
    },
  })
)

// ==================== 安全：CORS 白名单 ====================
const allowedOrigins = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  process.env.FRONTEND_URL,
].filter(Boolean)

app.use(
  cors({
    origin: (origin, callback) => {
      // 允许无 origin（同源请求、Postman 等）
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true)
      } else {
        console.warn(`[CORS] Blocked origin: ${origin}`)
        callback(new Error('CORS 策略拒绝：来源不在白名单中'))
      }
    },
    credentials: true,
  })
)

// ==================== 性能：压缩响应 ====================
app.use(compression())

// ==================== 性能：请求超时 ====================
const timeout = require('connect-timeout')
app.use('/api', timeout('180s'))

// ==================== 日志：Morgan 请求日志 ====================
if (process.env.NODE_ENV !== 'production') {
  app.use(morgan('dev')) // 开发环境：彩色日志
} else {
  app.use(morgan('combined')) // 生产环境：详细日志
}

// ==================== 请求 ID 中间件 ====================
app.use((req, _res, next) => {
  req.id = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}`
  next()
})

// ==================== 解析请求体（替换 body-parser）====================
app.use(express.json({ limit: '10mb' }))
app.use(express.urlencoded({ extended: true, limit: '10mb' }))

// ==================== 限流：AI 接口防滥用（三 Key 模式） ====================
// 轻量接口（问答/费曼评测等）
const lightLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 40,
  message: { error: '请求过于频繁，请稍后再试' },
  standardHeaders: true,
  legacyHeaders: false,
})

// 重量接口（图谱生成/闪卡生成/思维导图）
const heavyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  message: { error: '图谱生成请求过于频繁，请 3 秒后再试' },
  standardHeaders: true,
  legacyHeaders: false,
})

// ==================== 路由 ====================
// 健康检查（不限流）
app.use('/', require('./routes/health.js'))

// AI 接口（分类限流）
app.use('/api/ai/quiz', lightLimiter)
app.use('/api/ai/feynman-review', lightLimiter)
app.use('/api/ai/generate-graph', heavyLimiter)
app.use('/api/ai/flashcards', heavyLimiter)
app.use('/api/ai/mindmap', heavyLimiter)
app.use('/api/ai/wrong-answer', heavyLimiter)
app.use('/api/ai/generate-exam', heavyLimiter)
app.use('/api/ai/grade-exam', heavyLimiter)
app.use('/api', require('./routes/ai.js'))

// PathFlow 自适应引擎接口（分类限流）
const adaptiveLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { error: '自适应路径请求过于频繁，请稍后再试' },
  standardHeaders: true,
  legacyHeaders: false,
})
app.use('/api/adaptive-path', adaptiveLimiter)
app.use('/api/adaptive-difficulty', adaptiveLimiter)
app.use('/api/bkt', adaptiveLimiter)
app.use('/api/flow-sessions', adaptiveLimiter)
app.use('/api/energy-profile', adaptiveLimiter)
app.use('/api', require('./routes/adaptive.js'))

// Obsidian vault 本地笔记（读写 .md 文件）
app.use('/api/local-notes', require('./routes/local-notes.js'))

// 可配置的后端设置（vault 路径等）
app.use('/api/config', require('./routes/config.js').router)

// ==================== 404 处理 ====================
app.use((_req, res) => {
  res.status(404).json({ error: '接口不存在' })
})

// ==================== 统一错误处理中间件 ====================
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  const status = err.status || 500
  // 把 connect-timeout 的英文错译成正文中文
  let message = err.message || '服务器内部错误'
  if (message.includes('Response timeout') || message.includes('timeout')) {
    message = '请求超时，AI 服务响应时间过长，请稍后重试或减少生成内容量'
  }

  console.error(`[Error] ${req.id} ${req.method} ${req.url}`, err)

  res.status(status).json({
    error: message,
    requestId: req.id,
    ...(process.env.NODE_ENV !== 'production' && { stack: err.stack }),
  })
})

// ==================== 启动服务器 ====================
const server = app.listen(PORT, () => {
  console.log(`✅ StudyTrace 后端服务已启动`)
  console.log(`   - 端口：${PORT}`)
  console.log(`   - 环境：${process.env.NODE_ENV || 'development'}`)
  console.log(`   - 进程 ID：${process.pid}`)
  console.log(`   - 开始时间：${new Date().toLocaleString('zh-CN')}`)

  // 启动后 2 秒打印 API Key 诊断信息
  setTimeout(() => {
    console.log('[Diagnostic] === API Key 诊断 ===')
    const key1 = process.env.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY_1
    console.log('[Diagnostic] KEY1 已加载:', key1 ? `是 (${key1.substring(0, 12)}...)` : '否')
    const key2Valid = process.env.DEEPSEEK_API_KEY_2 && process.env.DEEPSEEK_API_KEY_2 !== 'sk-your-key-2'
    console.log('[Diagnostic] KEY2 已加载:', key2Valid ? '是' : '否（占位符或未配置）')
    const key3Valid = process.env.DEEPSEEK_API_KEY_3 && process.env.DEEPSEEK_API_KEY_3 !== 'sk-your-key-3'
    console.log('[Diagnostic] KEY3 已加载:', key3Valid ? '是' : '否（占位符或未配置）')
    const key4Valid = process.env.DEEPSEEK_API_KEY_4 && process.env.DEEPSEEK_API_KEY_4 !== 'sk-your-key-4'
    console.log('[Diagnostic] KEY4 已加载:', key4Valid ? '是' : '否（占位符或未配置）')
    console.log('[Diagnostic] 模型:', process.env.DEEPSEEK_MODEL || 'deepseek-v4-flash')
    console.log('[Diagnostic] API 地址:', process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com')
  }, 2000)
})

// ==================== 优雅关闭 ====================
const gracefulShutdown = (signal) => {
  console.log(`\n收到 ${signal}，开始优雅关闭...`)

  server.close(() => {
    console.log('✅ HTTP 服务器已关闭')
    process.exit(0)
  })

  // 强制关闭（5 秒后）
  setTimeout(() => {
    console.error('⚠️ 强制关闭（5秒超时）')
    process.exit(1)
  }, 5000)
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))

// 未捕获的 Promise 拒绝
process.on('unhandledRejection', (reason, promise) => {
  console.error('⚠️ 未处理的 Promise 拒绝：', reason)
})

// 未捕获的异常
process.on('uncaughtException', (err) => {
  console.error('⚠️ 未捕获的异常：', err)
  gracefulShutdown('uncaughtException')
})

module.exports = app
