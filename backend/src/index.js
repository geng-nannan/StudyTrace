const express = require('express')
const http = require('http')
const cors = require('cors')
const helmet = require('helmet')
const { rateLimit, MemoryStore } = require('express-rate-limit')
const compression = require('compression')
const morgan = require('morgan')
const {
  createAllowedOrigins,
  createCorsOriginValidator,
} = require('./utils/corsPolicy.js')
// ST-AUD-021：错误响应脱敏策略（是否允许暴露调试细节）与其他模块共用同一判定
const { exposeErrorDetails, safeErrorSummary, stripAbsolutePaths } = require('./utils/errorResponse.js')
// 仅在真正启动服务时加载 .env：被测试 require 时（require.main 是测试文件）
// 不得读取仓库里的 .env（C-02）。所有启动入口都是 `node src/index.js`：
// npm start / start.command / 快速启动.bat / 轻量启动.command 都满足 require.main === module。
if (require.main === module) {
  // 先保存已设置的 NODE_ENV（轻量启动时通过 shell 传入），不让 .env 覆盖
  const _envNodeEnv = process.env.NODE_ENV
  require('dotenv').config()
  if (_envNodeEnv && _envNodeEnv !== process.env.NODE_ENV) {
    process.env.NODE_ENV = _envNodeEnv
  }
}

const app = express()
const PORT = process.env.PORT || 3001
// 安全基线（漏洞补缺书 ST-SEC-001）：默认只监听回环地址。
// 局域网/公网暴露必须显式设置 STUDYTRACE_HOST（如 0.0.0.0），且以完成统一认证为前提。
//
// 注意：这里刻意不读裸 HOST —— 它在 macOS/zsh 等环境里常被预设为机器主机名
// （如 xxx.local），一旦生效会（1）触发 mDNS 解析导致启动挂起，
// （2）把服务绑到局域网地址，绕过「默认只听回环」的安全基线。
const HOST = process.env.STUDYTRACE_HOST || '127.0.0.1'

// ==================== 安全：Helmet 安全头 ====================
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'"],
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        'connect-src': ["'self'"],
        'worker-src': ["'self'", 'blob:'],
        'font-src': ["'self'", 'data:'],
        'object-src': ["'none'"],
        'base-uri': ["'self'"],
        'frame-ancestors': ["'none'"],
      },
    },
    hsts: {
      maxAge: 31536000,
      includeSubDomains: true,
    },
  })
)

// ==================== 安全：CORS 白名单 ====================
const allowedOrigins = createAllowedOrigins({
  port: PORT,
  frontendUrl: process.env.FRONTEND_URL,
})

app.use(
  cors({
    origin: createCorsOriginValidator(allowedOrigins),
    credentials: true,
  })
)

// ==================== 性能：压缩响应 ====================
app.use(compression())

// ==================== 性能：请求超时 ====================
const timeout = require('connect-timeout')
app.use('/api', timeout('180s'))

// ==================== 日志：Morgan 请求日志（ST-SEC-004：URL 去掉 query，防敏感参数入日志） ====================
morgan.token('urlClean', (req) => (req.originalUrl || req.url || '').split('?')[0])
const logFormat = ':method :urlClean :status :res[content-length] - :response-time ms'
app.use(morgan(logFormat))

// ==================== 请求 ID 中间件 ====================
// runWithRequestId 用 AsyncLocalStorage 绑定：并发请求各自持有自己的 id，
// 后续所有 logger 调用自动带上，无需在每个调用点手动传参。
// （2026-12-05：最初用模块级单值，并发时会串号——串号比没有 id 更糟。）
const { runWithRequestId } = require('./utils/logger.js')
app.use((req, res, next) => {
  req.id = `${Date.now()}-${Math.random().toString(36).substring(2, 8)}`
  // 回传响应头：前端报错时可直接报出 requestId，不必翻日志猜
  res.setHeader('X-Request-Id', req.id)
  runWithRequestId(req.id, next)
})

// Authenticate AI requests before parsing their bodies. The wrong-answer
// endpoint accepts up to 20 MB, so unauthenticated requests must not incur
// JSON parsing work first.
const { createAuthMiddleware, requireHostAdmin } = require('./middleware/auth.js')
const requireAuth = createAuthMiddleware()

// ST-P0-06：认证入口独立限流。
// requireAuth 排在所有业务限流器之前，且云模式下每个未命中缓存的请求都要打一次
// Supabase /auth/v1/user。没有独立限流时，伪造 token 的洪泛在缓存未命中时
// 会逐一放大成上游请求。这里按来源 IP 限制认证尝试速率，独立于业务限流配额。
//
// 注意（复核项 1 修正）：这里**不再 skip 无 Authorization 的请求**。
// 之前的 skip 把「完全不带凭证」的流量排除在配额之外，恰好放过了最容易发起的
// 那类洪泛——实测无凭证打 200 次 adaptive 端点全是 401、零 429。
// 无凭证请求虽然不碰上游，但同样消耗连接、JSON 解析与错误日志，
// 且它是绕过认证最廉价的方式，必须和带凭证的尝试共用同一份额度。
const authAttemptLimiterStore = new MemoryStore()
const authAttemptLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  // 显式注入 MemoryStore：v8 不再从 limiter 上暴露 store，
  // 测试需要拿到它才能清空配额窗口、让各用例互不污染。
  store: authAttemptLimiterStore,
  message: { error: '认证尝试过于频繁，请稍后再试', code: 'AUTH_RATE_LIMITED' },
})
// 把配额存储暴露给测试：用例之间需要清空窗口才能互不污染。
// 生产路径不使用这个键，仅影响 app 的本地设置表。
app.set('authAttemptLimiterStore', authAttemptLimiterStore)
app.use('/api/ai', authAttemptLimiter)
app.use('/api/local-notes', authAttemptLimiter)
app.use('/api/config', authAttemptLimiter)
app.use('/api/admin', authAttemptLimiter)
// /api/adaptive-difficulty 此前只挂 requireAuth（复核项 1）：
// 该前缀的认证尝试完全不占配额，无凭证/伪造凭证可无限制地打。
// 对齐其它受保护前缀，同样先过认证入口限流。
app.use('/api/adaptive-difficulty', authAttemptLimiter)
// ST-P0-06：host 私域资源（全局 vault 配置 / 本地笔记 / 诊断）在认证之后
// 再过一个独立的管理员闸门。认证只回答「你是谁」；本地配对令牌恒等于 host
// 持有者（单机语义不变），云端登录用户默认全部拒绝，只有显式 allowlist 放行。
const requireHost = requireHostAdmin()
app.use('/api/ai', requireAuth)
// 写盘/自适应前缀同样在 body parser 之前鉴权（缺口报告 P2-13 补强）：
// requireAuth 只读 Authorization 头（auth.js:130-136），不碰 req.body，前移安全。
// 否则未认证请求会先把最大 2MB 的 JSON 解析完才被拒，且后续限流器挂在 requireAuth
// 之后，未认证流量永远不占配额（实测 2MB ×45 全部 401、零 429）。
app.use('/api/local-notes', requireAuth, requireHost)
app.use('/api/config', requireAuth, requireHost)
app.use('/api/adaptive-difficulty', requireAuth)

// ==================== 解析请求体（ST-SEC-003 收紧上限）====================
// 默认 2MB；仅错题识别（多模态图片）放宽到 20MB。移除未使用的 urlencoded 解析。
// 20MB 是「请求体（base64）」上限：base64 膨胀 4/3，20MB 请求体 ≈ 15MB 解码后字节，
// 高于 validateImages 的批次上限 12MB——让 validateImages 成为图片的有效裁决层，
// 否则合法大图会被 body parser 以笼统的「请求内容过大」拒掉。
// 图片本身的张数/单张 4MB/批次 12MB 上限一个都未放宽。
const jsonDefault = express.json({ limit: '2mb' })
const jsonLarge = express.json({ limit: '20mb' })
// 图片型端点：错题单批识别与「答题卡 + 原卷」双来源识别都带 base64 图片，
// 必须走 20MB parser，否则合法照片会在 body parser 层被笼统拒绝
const LARGE_BODY_PATHS = new Set(['/api/ai/wrong-answer', '/api/ai/wrong-answer-paired'])
app.use((req, res, next) => {
  if (req.method === 'POST' && LARGE_BODY_PATHS.has(req.path)) {
    return jsonLarge(req, res, next)
  }
  return jsonDefault(req, res, next)
})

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
// 健康检查（不限流；ST-SEC-004 整改时收窄暴露面）
app.use('/', require('./routes/health.js'))

// ==================== 安全：统一认证（ST-SEC-001/002） ====================
// 云模式校验 Supabase JWT；本地模式使用 backend/.auth-token 配对令牌。
// 认证必须发生在业务处理与上游 Key 调用之前。
const { scanPayload, validateImages, guardOptionsForPath } = require('./utils/aiLimits.js')

// ST-SEC-003：AI 输入守卫——字段长度/数组长度/总大小硬上限，图片附加校验
//
// 错题识别（唯一多模态端点）的图片单独处理，三层必须自洽：
//   1. body parser —— jsonLarge 20MB（图片请求体上限）
//   2. scanPayload —— body 上限与之对齐，并豁免 images 的 64KB 字段上限
//   3. validateImages —— 图片的真实防线：≤5 张、PNG/JPG/WebP、单张 4MB、批次 12MB
// 注意：aiInputGuard 挂载在 '/api/ai'，Express 已剥离挂载前缀，
// 因此这里的 req.path 是 '/wrong-answer'（不是 '/ai/wrong-answer'）。
function aiInputGuard(req, res, next) {
  const isWrongAnswer = req.path === '/wrong-answer'
  const isWrongAnswerPaired = req.path === '/wrong-answer-paired'
  // 端点级策略集中在 aiLimits.guardOptionsForPath：错题图片放宽总量并豁免 images，
  // /flashcards 给 noteContent 专属字节预算，其余端点沿用全局 64KB / 2MB。
  const check = scanPayload(req.body, guardOptionsForPath(req.path))
  if (!check.ok) {
    return res.status(check.status).json({ error: check.message, code: check.code })
  }
  if (isWrongAnswer && req.body && Array.isArray(req.body.images)) {
    const imageCheck = validateImages(req.body.images)
    if (!imageCheck.ok) {
      return res.status(imageCheck.status).json({ error: imageCheck.message, code: imageCheck.code })
    }
  }
  // 「答题卡 + 原卷」有两批图：逐批校验，错误信息里指明是哪一批
  if (isWrongAnswerPaired && req.body) {
    for (const [key, label] of [['originImages', '原卷图片'], ['sheetImages', '答题卡图片']]) {
      if (!Array.isArray(req.body[key])) continue
      const imageCheck = validateImages(req.body[key])
      if (!imageCheck.ok) {
        return res.status(imageCheck.status).json({
          error: `${label}：${imageCheck.message}`,
          code: imageCheck.code,
        })
      }
    }
  }
  next()
}

// AI 接口（认证 → 输入守卫 → 分类限流 → 业务）
app.use('/api/ai', aiInputGuard)
app.use('/api/ai/quiz', lightLimiter)

// 受保护的管理诊断端点（ST-SEC-004：诊断信息从公开健康检查移到此处）
// ST-P0-06：诊断用独立管理员授权，不复用 requireAuth。
// 「已登录」≠「管理员」：普通云用户即便 JWT 有效也必须 403。
const { collectDiagnostics } = require('./routes/health.js')
app.get('/api/admin/diagnostics', requireAuth, requireHost, (req, res) => {
  const data = collectDiagnostics()
  // 云模式响应不得携带 host 绝对路径（diagnostics 目前不含路径，
  // 但字段会演进；这里做一次兜底清洗，避免将来无意泄漏）。
  res.json({ success: true, data: redactHostPaths(data, req) })
})

/**
 * 云身份下清洗 host 绝对路径。
 * 本地配对用户（单机桌面端）需要看到真实路径排障，保持原样。
 */
function redactHostPaths(value, req) {
  const isLocalOwner = req && req.session && req.session.kind === 'local'
  if (isLocalOwner) return value
  const walk = (node) => {
    if (typeof node === 'string') {
      // 命中绝对路径特征的片段替换为占位符
      return node.replace(/(?:[A-Za-z]:\\|\/)(?:[^\s'"]+[\\/])+[^\s'"]+/g, '[host-path]')
    }
    if (Array.isArray(node)) return node.map(walk)
    if (node && typeof node === 'object') {
      const out = {}
      for (const [key, item] of Object.entries(node)) out[key] = walk(item)
      return out
    }
    return node
  }
  return walk(value)
}
// 上游探测（?probe=1）单独限流（ST-AUD-007）：只有它会真正打上游，
// 反复点击/脚本轮询会把额度打满；常规探活零上游调用，用 skip 排除在外，
// 不影响前端既有的高频连通性检查。
const probeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 6,
  message: { error: '上游探测过于频繁，请稍后再试' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.query.probe !== '1',
})
app.use('/api/ai/health', probeLimiter)
app.use('/api/ai/feynman-review', lightLimiter)
app.use('/api/ai/weekly-insight', lightLimiter)
app.use('/api/ai/verify-answer', lightLimiter)
// 精确评分一次要跑 3 轮上游调用，按重量级限流
app.use('/api/ai/regrade', heavyLimiter)
app.use('/api/ai/generate-graph', heavyLimiter)
app.use('/api/ai/flashcards', heavyLimiter)
app.use('/api/ai/organize-note', heavyLimiter)
app.use('/api/ai/classify-notes', heavyLimiter)
app.use('/api/ai/mindmap', heavyLimiter)
app.use('/api/ai/wrong-answer', heavyLimiter)
// Express 的 app.use 前缀匹配按路径段边界，'/api/ai/wrong-answer' 匹配不到 '-paired'，必须单独挂
app.use('/api/ai/wrong-answer-paired', heavyLimiter)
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
// 认证已在 body parser 之前完成（见文件上部），这里只挂限流：
// 未认证请求到不了这里，不会消耗限流配额。
app.use('/api/adaptive-difficulty', adaptiveLimiter)
// adaptive.js 只剩真实实现：/adaptive-difficulty/adjust。
// zpd、bkt/update、flow-sessions、energy-profile 均已删除（前端零调用，且算法与前端重复）。
app.use('/api', require('./routes/adaptive.js'))

// 写盘路由独立限流（缺口报告 P2-13）：这两组都直接落盘，且 JSON body parser
// 早于鉴权执行，所以各给一份独立计数器；每次调用生成新实例 = 各自配额。
// 只约束写方法，GET/HEAD/OPTIONS 不占配额（读不落盘）。
function writeOnlyLimiter(message) {
  return rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => !['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method),
  })
}

// Obsidian vault 本地笔记（读写 .md 文件；鉴权见 ST-SEC-001）
app.use(
  '/api/local-notes',
  writeOnlyLimiter('笔记写入过于频繁，请稍后再试'),
  require('./routes/local-notes.js')
)

// 可配置的后端设置（vault 路径等；鉴权见 ST-SEC-001）
app.use(
  '/api/config',
  writeOnlyLimiter('配置写入过于频繁，请稍后再试'),
  require('./routes/config.js').router
)

// ==================== 生产环境静态文件托管 ====================
const path = require('path')
const distDir = path.resolve(__dirname, '../../frontend/dist')
const fs = require('fs')
if (fs.existsSync(distDir)) {
  // 优先通过 express.static 匹配真实文件
  app.use(express.static(distDir))
  // SPA fallback：非 API 路径返回 index.html
  app.use((req, res, next) => {
    const isApiPath = req.path === '/api' || req.path.startsWith('/api/')
    const isFileRequest = path.extname(req.path) !== ''
    if (isApiPath || req.path.startsWith('/_') || isFileRequest || req.method !== 'GET') return next()
    res.sendFile(path.join(distDir, 'index.html'))
  })
} else if (process.env.NODE_ENV === 'production') {
  console.warn('⚠️ frontend/dist 不存在，请先执行 npm run build')
}

// ==================== 404 处理 ====================
app.use((_req, res) => {
  res.status(404).json({ error: '接口不存在' })
})

// ==================== 统一错误处理中间件（ST-SEC-004 脱敏 / ST-AUD-021） ====================
// 调试细节（原始 message、堆栈）只在「development + 回环监听」下返回。
// 非 production 但由 STUDYTRACE_HOST 绑到非回环地址时，与 production 同样处理：
// 只返回稳定提示 + requestId，堆栈/绝对路径只进服务端日志。
// 抽成工厂函数：监听地址在启动时确定，同时也便于用不同地址构造实例做测试。
function createErrorHandler(host) {
  return function errorHandler(err, req, res, _next) {
    const status = err.status || 500
    const debug = exposeErrorDetails(host)
    // 把 connect-timeout 的英文错译成正文中文（此提示是本地固定文案，不含内部细节）
    let message = err.message || '服务器内部错误'
    let stableMessage = false
    if (message.includes('Response timeout') || message.includes('timeout')) {
      message = '请求超时，AI 服务响应时间过长，请稍后重试或减少生成内容量'
      stableMessage = true
    }
    if (err.type === 'entity.too.large' || status === 413) {
      message = '请求内容过大，请缩减后重试'
      stableMessage = true
    }
    if (!debug) {
      // 5xx：原始 message 可能含堆栈/绝对路径/上游原文，一律换成通用提示
      if (status >= 500 && !stableMessage) message = '服务器内部错误，请稍后重试'
      // 4xx（如 body parser 的解析错误）保留可读提示，但清掉绝对路径
      message = stripAbsolutePaths(message)
    }

    const logUrl = (req.originalUrl || req.url || '').split('?')[0]
    console.error(`[Error] ${req.id} ${req.method} ${logUrl}`, safeErrorSummary(err))

    res.status(status).json({
      error: message,
      requestId: req.id,
      ...(debug && { stack: err.stack }),
    })
  }
}

app.use(createErrorHandler(HOST))

// ==================== 启动服务器 ====================
// 直接运行（node src/index.js / npm start）时才监听端口；
// 被测试 require 时只导出 app，不绑定端口。
function onListen() {
  console.log(`✅ StudyTrace 后端服务已启动`)
  console.log(`   - 端口：${PORT}`)
  console.log(`   - 建议访问：http://127.0.0.1:${PORT}（写死 IPv4，避开 localhost 的 IPv6 解析歧义）`)
  console.log(`   - 环境：${process.env.NODE_ENV || 'development'}`)
  console.log(`   - 进程 ID：${process.pid}`)
  console.log(`   - 开始时间：${new Date().toLocaleString('zh-CN')}`)
  if (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY) {
    console.log('   - 认证：云模式（Supabase JWT）')
  } else {
    console.log('   - 认证：本地配对模式')
    console.log('   - 配对令牌：backend/.auth-token（复制到前端 设置 → 高级 → 服务配对 完成一次配对）')
  }
  if (!process.env.NODE_ENV) {
    console.warn('⚠️ 未设置 NODE_ENV，按 development 运行：错误响应会包含调试堆栈。生产/局域网部署必须显式设置 NODE_ENV=production')
  }
  if (HOST !== '127.0.0.1' && HOST !== 'localhost') {
    console.warn(
      `⚠️ 当前监听非回环地址 ${HOST}（由 STUDYTRACE_HOST 设置），局域网/公网设备可访问本服务。请确认已完成统一认证整改（docs/漏洞补缺书.md ST-SEC-001/002）`
    )
  }
  // 绑定主机名（非 IP / localhost）会触发 DNS/mDNS 解析，可能启动缓慢甚至挂起
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(HOST) && !['localhost', '::1', '::'].includes(HOST)) {
    console.warn(
      `⚠️ STUDYTRACE_HOST="${HOST}" 不是 IP 地址，绑定主机名可能因 DNS 解析导致启动缓慢，建议改用 127.0.0.1 或 0.0.0.0`
    )
  }

  // 启动后 2 秒打印 API Key 诊断信息
  setTimeout(() => {
    console.log('[Diagnostic] === API Key 诊断 ===')
    const key1 = process.env.DEEPSEEK_API_KEY || process.env.DEEPSEEK_API_KEY_1
    console.log('[Diagnostic] KEY1 已加载:', key1 ? '是' : '否')
    const key2Valid = process.env.DEEPSEEK_API_KEY_2 && process.env.DEEPSEEK_API_KEY_2 !== 'sk-your-key-2'
    console.log('[Diagnostic] KEY2 已加载:', key2Valid ? '是' : '否（占位符或未配置）')
    const key3Valid = process.env.DEEPSEEK_API_KEY_3 && process.env.DEEPSEEK_API_KEY_3 !== 'sk-your-key-3'
    console.log('[Diagnostic] KEY3 已加载:', key3Valid ? '是' : '否（占位符或未配置）')
    const key4Valid = process.env.DEEPSEEK_API_KEY_4 && process.env.DEEPSEEK_API_KEY_4 !== 'sk-your-key-4'
    console.log('[Diagnostic] KEY4 已加载:', key4Valid ? '是' : '否（占位符或未配置）')
    console.log('[Diagnostic] 模型:', process.env.DEEPSEEK_MODEL || 'deepseek-flash')
    console.log('[Diagnostic] API 地址:', process.env.DEEPSEEK_API_URL || 'https://api.deepseek.com')
  }, 2000)
}

// ==================== 监听（回环双栈） ====================
// 2026-09-24 实例：/etc/hosts 中 localhost 同时映射 127.0.0.1 与 ::1，
// 浏览器可能优先解析到 ::1；若服务只监听 IPv4，会出现「页面能打开、
// 上传/接口却 Failed to fetch」的诡异故障（叠加系统代理未绕过 localhost 时更明显）。
// 因此回环场景同时监听 127.0.0.1 与 ::1 —— 两者都属回环，不扩大暴露面。
function resolveBindHosts(host) {
  if (host === '127.0.0.1' || host === 'localhost') return ['127.0.0.1', '::1']
  return [host]
}

const servers = []
if (require.main === module) {
  let announced = false
  const announceOnce = () => {
    if (announced) return
    announced = true
    onListen()
  }
  for (const bindHost of resolveBindHosts(HOST)) {
    const s = http.createServer(app)
    s.on('error', (err) => {
      // 单地址绑定失败（端口冲突 / 系统禁用 IPv6）只告警，不影响另一地址可用
      console.warn(`⚠️ 监听 ${bindHost}:${PORT} 失败：${err.code || err.message}`)
    })
    s.listen(PORT, bindHost, () => {
      console.log(`   - 监听：${bindHost}:${PORT}`)
      announceOnce()
    })
    servers.push(s)
  }
}

// ==================== 优雅关闭 ====================
const gracefulShutdown = (signal) => {
  console.log(`\n收到 ${signal}，开始优雅关闭...`)

  if (servers.length === 0) {
    process.exit(0)
  }

  let closed = 0
  const onClosed = () => {
    closed += 1
    if (closed >= servers.length) {
      console.log('✅ HTTP 服务器已关闭')
      process.exit(0)
    }
  }
  servers.forEach(s => s.close(onClosed))

  // 强制关闭（5 秒后）
  setTimeout(() => {
    console.error('⚠️ 强制关闭（5秒超时）')
    process.exit(1)
  }, 5000)
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))

// 未捕获的 Promise 拒绝
process.on('unhandledRejection', (reason) => {
  console.error('⚠️ 未处理的 Promise 拒绝：', safeErrorSummary(reason))
})

// 未捕获的异常
process.on('uncaughtException', (err) => {
  console.error('⚠️ 未捕获的异常：', safeErrorSummary(err))
  gracefulShutdown('uncaughtException')
})

module.exports = app
// 供测试断言回环双栈决策（不影响 app 本身的导出）
module.exports.resolveBindHosts = resolveBindHosts
// 供测试用不同监听地址构造错误处理实例（ST-AUD-021）
module.exports.createErrorHandler = createErrorHandler