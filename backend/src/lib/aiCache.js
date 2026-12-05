/**
 * AI 响应缓存（2026-12-05 从 lib/deepseek.js 抽出）
 *
 * 抽出的范围只是**纯缓存读写**，不含请求去重：
 * `callDeepSeekWithDedupe` 同时依赖缓存函数与 `callDeepSeek`，而 `callDeepSeek`
 * 又要用缓存写入——双向耦合，硬抽会形成循环依赖。所以去重部分留在 deepseek.js，
 * 等 callDeepSeek 自身拆分时一并处理。
 *
 * 安全约束（ST-SEC-003，原样保留）：
 *   - Key 为规范化请求的 SHA-256（不保留原文 / Base64）
 *   - 含图片的请求一律不缓存（messagesContainImages 无法判定时也按含敏感处理）
 *   - 缓存有 TTL、条数上限与总字节上限
 */
const { LIMITS, hashRequest } = require('../utils/aiLimits.js')

const aiCache = new Map()
const CACHE_TTL = LIMITS.cacheTtlMs

/** 消息中是否包含图片（多模态 content 数组含 image_url） */
function messagesContainImages(messages) {
  try {
    const raw = JSON.stringify(messages)
    return raw.includes('"image_url"')
  } catch (_err) {
    return true // 无法判定时按含敏感内容处理，不缓存
  }
}

function getCachedResponse(messages) {
  const key = hashRequest(messages)
  const cached = aiCache.get(key)
  if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
    console.log('[AI Cache] 命中缓存，直接返回')
    return cached.response
  }
  // 过期则删除
  if (cached) {
    aiCache.delete(key)
  }
  return null
}

function setCacheResponse(messages, response) {
  const key = hashRequest(messages)
  let sizeBytes = 0
  try {
    sizeBytes = Buffer.byteLength(JSON.stringify(response) || '', 'utf8')
  } catch (_err) {
    return // 不可序列化的响应不缓存
  }
  if (sizeBytes > LIMITS.cacheMaxBytes) return // 单条超上限不缓存
  aiCache.set(key, { response, timestamp: Date.now(), sizeBytes })
  // 淘汰：先按条数，再按总字节
  while (aiCache.size > LIMITS.cacheMaxEntries) {
    aiCache.delete(aiCache.keys().next().value)
  }
  let totalBytes = 0
  for (const entry of aiCache.values()) totalBytes += entry.sizeBytes || 0
  while (totalBytes > LIMITS.cacheMaxBytes && aiCache.size > 1) {
    const oldest = aiCache.keys().next().value
    const evicted = aiCache.get(oldest)
    totalBytes -= evicted?.sizeBytes || 0
    aiCache.delete(oldest)
  }
}

/**
 * 让某次请求的缓存失效（只删这一条 key）。
 *
 * 为什么需要：缓存写入发生在 callDeepSeekWithDedupe 的 then 里，早于路由的
 * JSON 解析与结构校验。模型偶发返回不可解析内容时，坏响应会留在缓存里，
 * 用户不改输入点重试会命中同一份坏内容，10 分钟内必然再次失败。
 *
 * 约束：用与读写缓存**完全同一份** messages 计算 hash；不动 TTL、容量、
 * 去重语义与 key 生成方式，也不做全量清空。
 */
function invalidateCachedResponse(messages) {
  try {
    aiCache.delete(hashRequest(messages))
  } catch (_err) {
    // 失效失败不应影响错误响应本身
  }
}

module.exports = {
  aiCache,
  messagesContainImages,
  getCachedResponse,
  setCacheResponse,
  invalidateCachedResponse,
}
