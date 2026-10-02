/**
 * AI 接口资源上限（漏洞补缺书 ST-SEC-003）
 *
 * 职责：
 * 1. 请求体字段硬上限校验（字符串长度 / 数组长度 / 总大小）
 * 2. 错题识别图片校验（张数 / MIME 白名单 / 单张解码大小 / 批次总大小）
 * 3. 全局并发信号量 + 队列上限（超限快速 429，不进入模型调用）
 * 4. 请求规范化哈希（SHA-256，缓存/去重 Key 不保留原始 Base64）
 */
const crypto = require('crypto')

function readBoundedIntegerEnv(name, fallback, min, max) {
  const raw = process.env[name]
  const text = raw === undefined || raw === null ? '' : String(raw).trim()
  const parsed = /^\d+$/.test(text) ? Number(text) : NaN
  const valid = Number.isSafeInteger(parsed) && parsed >= min && parsed <= max
  const value = valid ? parsed : fallback
  if (text && !valid) {
    console.warn(`[AI config] ${name} 超出有效整数范围，使用安全默认值`)
  }
  return value
}

const LIMITS = {
  /** 单个字符串字段上限（64KB） */
  maxStringLength: 64 * 1024,
  /** 单个数组字段上限 */
  maxArrayLength: 50,
  /** 默认 JSON body 上限（与 index.js 的 jsonDefault parser 保持一致） */
  maxTotalJsonBytes: 2 * 1024 * 1024,
  /**
   * 错题识别专用 body 上限（与 index.js 的 jsonLarge parser 保持一致）
   * 20MB base64 ≈ 15MB 解码后字节，高于 images 批次上限 12MB，
   * 使 validateImages 成为图片的有效裁决层（错误信息对用户可读）。
   */
  maxTotalJsonBytesLarge: 20 * 1024 * 1024,
  images: {
    maxCount: 5,
    allowedMime: ['image/png', 'image/jpeg', 'image/webp'],
    maxDecodedBytesPerImage: 4 * 1024 * 1024,
    maxDecodedBytesTotal: 12 * 1024 * 1024,
  },
  concurrency: {
    maxConcurrent: readBoundedIntegerEnv('AI_MAX_CONCURRENT', 4, 1, 64),
    maxQueue: readBoundedIntegerEnv('AI_MAX_QUEUE', 20, 0, 500),
  },
  /** 上游调用超时（从 300s 收紧为 120s，可用环境变量覆盖） */
  upstreamTimeoutMs: readBoundedIntegerEnv('AI_UPSTREAM_TIMEOUT_MS', 120000, 1000, 600000),
  /** 缓存总字节上限 */
  cacheMaxBytes: 5 * 1024 * 1024,
  cacheMaxEntries: 100,
  cacheTtlMs: 10 * 60 * 1000,
}

/** 深度上限，防御超深嵌套 JSON */
const MAX_DEPTH = 16

/**
 * 对规范化请求做 SHA-256（缓存/去重 Key 不保留原文，尤其不含 Base64）
 */
function hashRequest(obj) {
  return crypto.createHash('sha256').update(JSON.stringify(obj)).digest('hex')
}

/**
 * 通用载荷扫描：字符串长度、数组长度、嵌套深度、总字节数
 *
 * @param {object} body
 * @param {object} [options]
 * @param {number} [options.maxBytes] 总字节上限，默认与 jsonDefault parser 对齐（2MB）
 * @param {string[]} [options.exemptKeys] 豁免键名：命中键的整棵子树跳过字段级检查
 *   （64KB 字符串 / 数组长度 / 嵌套深度），仅入口处的总字节上限仍然生效。
 *   仅供 /ai/wrong-answer 的 images 使用——base64 data URL 天然超过 64KB，
 *   其真实防线是 validateImages（张数 / MIME / 单张 4MB / 批次 12MB）。
 * @returns {{ok: true} | {ok: false, status: number, code: string, message: string}}
 */
function scanPayload(body, { maxBytes = LIMITS.maxTotalJsonBytes, exemptKeys = [] } = {}) {
  let jsonBytes = 0
  try {
    jsonBytes = Buffer.byteLength(JSON.stringify(body) || '', 'utf8')
  } catch (_err) {
    return fail(400, 'PAYLOAD_INVALID', '请求体无法解析')
  }
  if (jsonBytes > maxBytes) {
    return fail(413, 'PAYLOAD_TOO_LARGE', `请求体超过 ${Math.floor(maxBytes / 1024)}KB 上限，请缩减内容后重试`)
  }

  const exempt = exemptKeys.length > 0 ? new Set(exemptKeys) : null
  const overflow = walk(body, 0, exempt)
  if (overflow) {
    if (overflow.type === 'string') {
      return fail(413, 'PAYLOAD_TOO_LARGE', `字段内容超过 ${Math.floor(LIMITS.maxStringLength / 1024)}KB 上限，请缩减后重试`)
    }
    if (overflow.type === 'array') {
      return fail(413, 'PAYLOAD_TOO_LARGE', `数组字段超过 ${LIMITS.maxArrayLength} 项上限`)
    }
    if (overflow.type === 'depth') {
      return fail(413, 'PAYLOAD_TOO_LARGE', '请求嵌套过深')
    }
  }
  return { ok: true }
}

function walk(node, depth, exemptKeys) {
  if (depth > MAX_DEPTH) return { type: 'depth' }
  if (typeof node === 'string') {
    return Buffer.byteLength(node, 'utf8') > LIMITS.maxStringLength ? { type: 'string' } : null
  }
  if (Array.isArray(node)) {
    if (node.length > LIMITS.maxArrayLength) return { type: 'array' }
    for (const item of node) {
      const hit = walk(item, depth + 1, exemptKeys)
      if (hit) return hit
    }
    return null
  }
  if (node && typeof node === 'object') {
    for (const key of Object.keys(node)) {
      // 豁免键：整棵子树不做字段级检查（总字节上限已在 scanPayload 入口把关）
      if (exemptKeys && exemptKeys.has(key)) continue
      const hit = walk(node[key], depth + 1, exemptKeys)
      if (hit) return hit
    }
  }
  return null
}

/**
 * 错题识别图片校验：data URL 格式 + MIME 白名单 + 解码大小
 * @param {string[]} images base64 data URL 数组
 */
function validateImages(images) {
  if (!Array.isArray(images) || images.length === 0) {
    return fail(400, 'IMAGES_REQUIRED', '请至少上传一张试卷图片')
  }
  if (images.length > LIMITS.images.maxCount) {
    return fail(413, 'TOO_MANY_IMAGES', `单次最多上传 ${LIMITS.images.maxCount} 张图片`)
  }

  let totalDecoded = 0
  for (let i = 0; i < images.length; i++) {
    const dataUrl = images[i]
    if (typeof dataUrl !== 'string') {
      return fail(400, 'IMAGE_FORMAT_INVALID', `第 ${i + 1} 张图片格式不正确`)
    }
    const match = /^data:([a-z]+\/[a-z0-9+.-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl)
    if (!match) {
      return fail(415, 'IMAGE_FORMAT_INVALID', `第 ${i + 1} 张图片必须是 data:image/...;base64 格式`)
    }
    const mime = match[1].toLowerCase()
    if (!LIMITS.images.allowedMime.includes(mime)) {
      return fail(415, 'IMAGE_MIME_NOT_ALLOWED', `第 ${i + 1} 张图片类型 ${mime} 不受支持，请使用 PNG/JPG/WebP`)
    }
    const decodedBytes = Buffer.byteLength(Buffer.from(match[2], 'base64'))
    if (decodedBytes > LIMITS.images.maxDecodedBytesPerImage) {
      return fail(
        413,
        'IMAGE_TOO_LARGE',
        `第 ${i + 1} 张图片超过 ${Math.floor(LIMITS.images.maxDecodedBytesPerImage / 1024 / 1024)}MB 上限，请压缩后重试`
      )
    }
    totalDecoded += decodedBytes
    if (totalDecoded > LIMITS.images.maxDecodedBytesTotal) {
      return fail(413, 'IMAGES_TOTAL_TOO_LARGE', '图片总大小超出单次请求上限，请减少张数或压缩')
    }
  }
  return { ok: true, totalDecodedBytes: totalDecoded }
}

/**
 * 全局并发信号量：限制同时在途的模型调用数；队列满则立即拒绝
 */
class AiSemaphore {
  constructor({ maxConcurrent = LIMITS.concurrency.maxConcurrent, maxQueue = LIMITS.concurrency.maxQueue } = {}) {
    this.maxConcurrent = maxConcurrent
    this.maxQueue = maxQueue
    this.active = 0
    this.queue = []
  }

  /** @returns {{ok: true, release: Function} | {ok: false, status: 429}} */
  tryAcquire() {
    if (this.active < this.maxConcurrent) {
      this.active += 1
      return { ok: true, release: () => this.release() }
    }
    if (this.queue.length >= this.maxQueue) {
      return { ok: false, status: 429 }
    }
    return new Promise((resolve) => {
      this.queue.push(resolve)
    }).then((granted) => {
      if (granted) {
        return { ok: true, release: () => this.release() }
      }
      return { ok: false, status: 429 }
    })
  }

  release() {
    const next = this.queue.shift()
    if (next) {
      next(true) // 直接移交名额，active 保持不变
      return
    }
    this.active = Math.max(0, this.active - 1)
  }

  /** 测试/运维观测用 */
  drain() {
    for (const resolve of this.queue.splice(0)) resolve(false)
    this.active = 0
  }

  get stats() {
    return { active: this.active, queued: this.queue.length }
  }
}

function fail(status, code, message) {
  return { ok: false, status, code, message }
}

module.exports = {
  LIMITS,
  readBoundedIntegerEnv,
  hashRequest,
  scanPayload,
  validateImages,
  AiSemaphore,
}
