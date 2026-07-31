function normalizeOrigin(origin) {
  return typeof origin === 'string' ? origin.replace(/\/+$/, '') : ''
}

function createAllowedOrigins({ port = 3001, frontendUrl } = {}) {
  return new Set(
    [
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      `http://localhost:${port}`,
      `http://127.0.0.1:${port}`,
      frontendUrl,
    ]
      .map(normalizeOrigin)
      .filter(Boolean)
  )
}

function createCorsOriginValidator(allowedOrigins) {
  return (origin, callback) => {
    if (!origin || allowedOrigins.has(normalizeOrigin(origin))) {
      callback(null, true)
      return
    }

    console.warn(`[CORS] Blocked origin: ${origin}`)
    callback(new Error('CORS 策略拒绝：来源不在白名单中'))
  }
}

module.exports = {
  createAllowedOrigins,
  createCorsOriginValidator,
  normalizeOrigin,
}
