const path = require('node:path')
const { createRequire } = require('node:module')

// The harness must always exercise local pairing, independent of any host cloud env.
process.env.SUPABASE_URL = ''
process.env.SUPABASE_ANON_KEY = ''

const backendRoot = path.resolve(__dirname, '../backend')
const backendRequire = createRequire(path.join(backendRoot, 'package.json'))
const express = backendRequire('express')
const fs = require('node:fs')
const { createAuthMiddleware } = backendRequire('./src/middleware/auth.js')
const { router: configRouter } = backendRequire('./src/routes/config.js')
const localNotesRouter = backendRequire('./src/routes/local-notes.js')

if (!process.env.STUDYTRACE_VAULT_CONFIG_FILE || !process.env.STUDYTRACE_TOKEN_FILE) {
  throw new Error('Playwright temporary vault and token paths must be configured')
}

const app = express()
const requireAuth = createAuthMiddleware({ tokenFile: process.env.STUDYTRACE_TOKEN_FILE })
app.use(express.json({ limit: '1mb' }))
const expectedToken = fs.readFileSync(process.env.STUDYTRACE_TOKEN_FILE, 'utf8').trim()
app.get('/healthz', (_req, res) => res.json({
  status: 'ok',
  tokenPathSet: Boolean(process.env.STUDYTRACE_TOKEN_FILE),
  tokenFileMatchesExpected: expectedToken === process.env.STUDYTRACE_E2E_PAIRING_TOKEN,
  tokenFileLength: expectedToken.length,
  cloudAuthConfigured: Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY),
}))
app.use('/api', (req, _res, next) => {
  const authorization = req.get('Authorization') || ''
  console.log(`[E2E vault] ${req.method} ${req.path} authorizationMatchesTempToken=${authorization === `Bearer ${expectedToken}`}`)
  next()
})
app.use('/api/config', requireAuth, configRouter)
app.use('/api/local-notes', requireAuth, localNotesRouter)

// ST-P1-07：端口 0 = 由操作系统分配空闲端口（并发运行 Playwright 时不抢端口）。
// 分配结果在 listening 回调里回写到 STUDYTRACE_E2E_VAULT_PORT_FILE，供配置与用例读取。
const port = Number(process.env.STUDYTRACE_E2E_VAULT_PORT || 0)
const server = app.listen(port, '127.0.0.1')

server.on('listening', () => {
  const { port: actualPort } = server.address()
  const portFile = process.env.STUDYTRACE_E2E_VAULT_PORT_FILE
  if (portFile) {
    fs.writeFileSync(portFile, `${actualPort}\n`, 'utf8')
  }
  console.log(`[E2E vault] listening on 127.0.0.1:${actualPort}`)
})

function shutdown() {
  server.close(() => process.exit(0))
}

process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
