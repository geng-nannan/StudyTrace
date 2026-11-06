/**
 * AI 元信息路由：健康检查 + 每周学习洞察。
 *
 * 从 routes/ai.js 拆出，含唯一的模块级可变状态 servedModelCache（?probe=1 探测结果，
 * 缓存 10 分钟）。它只在本模块内读写，不存在跨模块共享。
 */
const express = require('express')
const router = express.Router()
const {
  axios,
  DEEPSEEK_API_URL,
  DEEPSEEK_MODEL,
  UNIFIED_MODEL,
  modelConfigWarning,
  requestSignal,
  raceWithSignal,
  acquirePermit,
  busyError,
  callDeepSeekWithDedupe,
  keyPool,
} = require('../../lib/deepseek.js')
const { clientSafeMessage, safeErrorSummary } = require('../../utils/errorResponse.js')
const { sendBusyIfNeeded } = require('./shared.js')

// ==================== 健康检查：本地探活（ST-SEC-002/004） ====================
// 不再向 DeepSeek 发真实请求；上游连通性由 Key 配置与业务调用时自证。
// 真实上游探测仅限管理员在受控环境手动执行。
// servedModel 探测（ST-PLAN-20260922 Step 2.3）：仅显式 ?probe=1（管理员测试连接）触发，
// 结果缓存 10 分钟，用于发现服务端模型路由漂移；常规探活路径零上游调用。
const SERVED_MODEL_TTL = 10 * 60 * 1000
let servedModelCache = { value: null, at: 0 }

/**
 * 上游探测（仅 ?probe=1）：
 * - 成功结果缓存 10 分钟（既有语义）
 * - ST-AUD-007：探测同样要过全局并发预算；预算满 → busyError（不触达上游）
 * - ST-AUD-008：客户端断开/到点即中断探测
 */
async function probeServedModel(signal = null) {
  if (servedModelCache.value && Date.now() - servedModelCache.at < SERVED_MODEL_TTL) {
    return { servedModel: servedModelCache.value, cached: true }
  }
  const permit = await acquirePermit(signal)
  if (!permit.ok) {
    console.warn('[/ai/health] 并发预算已满，跳过上游探测')
    throw busyError('AI 服务当前排队已满，已跳过上游探测')
  }
  let slot = null
  try {
    slot = await keyPool.acquire(15000, signal)
    const response = await raceWithSignal(axios.post(
      `${DEEPSEEK_API_URL}/chat/completions`,
      { model: UNIFIED_MODEL, messages: [{ role: 'user', content: 'ping' }], max_tokens: 1 },
      {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${slot.key}`,
        },
        timeout: 20000,
        // P1-4：探测同样不跟随重定向，防止 Authorization 头被带到别的主机
        maxRedirects: 0,
        ...(signal ? { signal } : {}),
      }
    ), signal)
    const served = response.data?.model || null
    if (served) servedModelCache = { value: served, at: Date.now() }
    keyPool.release(slot, true)
    slot = null
    return { servedModel: served, cached: false }
  } finally {
    if (slot) keyPool.release(slot, false)
    permit.release()
  }
}

router.get('/ai/health', async (req, res) => {
  const signal = requestSignal(req, res)
  const keysConfigured = keyPool.total
  if (keysConfigured === 0) {
    return res.status(503).json({
      success: false,
      status: 'unavailable',
      message: '后端已启动，但未配置 DeepSeek API Key',
      hint: '请在 backend/.env 中配置 DEEPSEEK_API_KEY',
      keysConfigured: 0,
    })
  }

  const modelWarning = modelConfigWarning()
  const payload = {
    success: true,
    status: modelWarning ? 'degraded' : 'ok',
    message: modelWarning
      ? '后端服务正常，但 DEEPSEEK_MODEL 不是统一目标模型（实际请求仍固定为统一目标）'
      : '后端服务正常（本地探活，未调用上游）',
    keysConfigured,
    model: UNIFIED_MODEL, // 实际请求使用的模型（请求级不变量）
    configuredModel: DEEPSEEK_MODEL, // 环境变量值，仅用于诊断
    unifiedModel: UNIFIED_MODEL,
    ...(modelWarning ? { modelWarning } : {}),
  }

  if (req.query.probe === '1') {
    try {
      const probe = await probeServedModel(signal)
      payload.servedModel = probe.servedModel
      payload.servedModelCached = probe.cached

      // 一律以硬性目标 UNIFIED_MODEL 为判定基准：配置值只用于诊断，不作基准（C-01）
      if (!probe.servedModel) {
        payload.success = false
        payload.status = 'model_unverified'
        payload.modelMatch = null
        payload.message = '上游未回报实际服务模型，无法确认模型一致性'
        payload.hint = `请核对上游可用性后重试；目标模型为 ${UNIFIED_MODEL}（DEEPSEEK_MODEL 仅用于诊断）`
        return res.status(503).json(payload)
      }

      const drifted = probe.servedModel !== UNIFIED_MODEL
      payload.modelMatch = !drifted
      if (drifted) {
        payload.success = false
        payload.status = 'model_mismatch'
        payload.message = `上游实际服务模型 ${probe.servedModel}，与统一目标 ${UNIFIED_MODEL} 不一致`
        payload.hint = `请核对上游路由；必要时把 backend/.env 的 DEEPSEEK_MODEL 固定为 ${UNIFIED_MODEL}`
        return res.status(503).json(payload)
      }
      payload.message = `后端服务正常（已探测上游 servedModel：${probe.servedModel}）`
    } catch (err) {
      console.error('[/ai/health] 上游探测失败:', safeErrorSummary(err))
      payload.success = false
      payload.modelMatch = null
      payload.servedModel = null
      payload.servedModelCached = false
      // 预算已满与「探测失败」必须能区分：前者是限流，不是模型不一致（ST-AUD-007）
      if (err.code === 'AI_BUSY') {
        payload.status = 'busy'
        payload.message = 'AI 服务当前排队已满，已跳过上游探测'
        payload.hint = '请稍后重试；常规探活（不带 probe=1）不受影响'
        return res.status(503).json(payload)
      }
      payload.status = 'model_unverified'
      payload.message = '上游探测失败，无法确认模型一致性'
      payload.hint = `请确认 Key 与网络后重试；目标模型为 ${UNIFIED_MODEL}`
      return res.status(503).json(payload)
    }
  }

  res.json(payload)
})

// ==================== Phase 4: AI 周报元认知洞察 ====================
router.post('/ai/weekly-insight', async (req, res) => {
  const signal = requestSignal(req, res)
  try {
    const { studyData } = req.body
    if (!studyData) return res.status(400).json({ error: '缺少学习数据' })

    const systemPrompt = `你是一位学习教练。根据提供的学习汇总生成200字以内的复盘建议。
只陈述输入数据明确支持的事实；没有时段数据时，不推测最高效学习时段；没有错题类型或原因数据时，不推断错误归因。
证据不足时，直接说明目前只能看到哪些汇总指标，并给出一条低风险的下一步建议。不要编造数字、原因或学习习惯。直接返回文本。`
    const messages = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: JSON.stringify(studyData).slice(0, 3000) },
    ]
    // 缓存交给统一的 callDeepSeekWithDedupe：键是完整 messages 的 SHA-256（含 studyData），
    // 且受 TTL / 条数 / 字节上限约束。不得再按 weekStart 直读直写 aiCache（C-05）：
    // 那样会让同周不同数据串用同一份洞察，并绕过容量控制导致 Map 无界增长。
    const insight = await callDeepSeekWithDedupe(messages, { temperature: 0.3, max_tokens: 800, signal })
    res.json({ insight })
  } catch (err) {
    // 上游失败不得返回看似成功的「AI 洞察」：与其余 AI 端点一致，返回非成功状态（C-03）
    console.error('[weekly-insight] 失败:', safeErrorSummary(err))
    if (sendBusyIfNeeded(res, err)) return
    res.status(500).json({ error: clientSafeMessage(err, '生成学习洞察失败，请稍后重试') })
  }
})

module.exports = router
