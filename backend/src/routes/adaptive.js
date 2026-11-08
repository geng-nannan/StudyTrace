/**
 * 自适应难度 API
 *
 * 现存唯一端点：POST /adaptive-difficulty/adjust（闪卡按近期正确率调档）。
 *
 * 2026-11 清理：删除了 /adaptive-path/zpd 与 /bkt/update。
 * 两者在前端与 e2e 中均零调用，且各自的实现（BFS / ZPD 过滤 / 拓扑排序 / BKT 更新）
 * 与前端 utils/graphAlgorithms.js、utils/bktFormulas.js 逐行重复，阈值已经漂移
 * （后端 ZPD 默认 [0.25, 0.75]，前端 [0.30, 0.70]）。
 * 保留它们等于长期维护两份会分叉的算法；需要时再以「单一实现」的方式加回来。
 */
const express = require('express')
const router = express.Router()
const { clientSafeMessage } = require('../utils/errorResponse.js')

/**
 * 难度调节引擎
 * @param {number} currentDifficulty 当前难度（1-5）
 * @param {number[]} recentAccuracy 近期作答正确率序列（0/1）
 * @param {[number, number]} targetBand 目标正确率区间
 */
function adjustDifficulty(currentDifficulty, recentAccuracy, targetBand) {
  const [low, high] = targetBand || [0.70, 0.85]
  const avgAccuracy = recentAccuracy.length > 0
    ? recentAccuracy.reduce((s, v) => s + v, 0) / recentAccuracy.length
    : 0.5

  let adjustedDifficulty = currentDifficulty
  let reason = ''

  if (avgAccuracy > high) {
    // 正确率太高，提高难度
    adjustedDifficulty = Math.min(5, currentDifficulty + 1)
    reason = `最近正确率均值为${Math.round(avgAccuracy * 100)}%，高于甜点区间上限，建议提高一档难度`
  } else if (avgAccuracy < low) {
    // 正确率太低，降低难度
    adjustedDifficulty = Math.max(1, currentDifficulty - 1)
    reason = `最近正确率均值为${Math.round(avgAccuracy * 100)}%，低于甜点区间下限，建议降低一档难度`
  } else {
    // 在甜点区间内
    adjustedDifficulty = currentDifficulty
    reason = `最近正确率均值为${Math.round(avgAccuracy * 100)}%，处于甜点区间，建议维持当前难度`
  }

  const confidence = 0.7 + Math.min(0.3, recentAccuracy.length / 10)
  const recommendedCardCount = Math.max(5, Math.min(30, Math.round(currentDifficulty * 3)))

  return {
    adjustedDifficulty,
    adjustmentReason: reason,
    confidence,
    recommendedCardCount,
    targetAccuracy: (low + high) / 2,
  }
}

// ==================== 入参校验（ST-AUD-006） ====================
// 本端点曾是全仓唯一零校验的路由：畸形入参直接落到 adjustDifficulty 里做
// recentAccuracy.reduce，字符串会抛 TypeError → 500，非数字元素会算出 NaN
// 并写进对用户可见的文案（「正确率均值为 NaN%」）。这里在业务之前全部挡掉。
const MAX_ACCURACY_SAMPLES = 200

function isAccuracyArray(value) {
  return Array.isArray(value)
    && value.length > 0
    && value.length <= MAX_ACCURACY_SAMPLES
    && value.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)
}

function isDifficulty(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5
}

function isTargetBand(value) {
  return Array.isArray(value)
    && value.length === 2
    && value.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)
    && value[0] < value[1]
}

/**
 * POST /adaptive-difficulty/adjust
 * 输入 nodeId + currentDifficulty + recentAccuracy → 返回建议难度
 */
router.post('/adaptive-difficulty/adjust', (req, res) => {
  try {
    const { nodeId, currentDifficulty, recentAccuracy, targetBand } = req.body

    if (nodeId === undefined || currentDifficulty === undefined || !recentAccuracy) {
      return res.status(400).json({
        code: -1,
        error: '缺少必要参数: nodeId, currentDifficulty, recentAccuracy',
      })
    }
    if (typeof nodeId !== 'string' || !nodeId.trim()) {
      return res.status(400).json({ code: -1, error: 'nodeId 必须是非空字符串' })
    }
    if (!isDifficulty(currentDifficulty)) {
      return res.status(400).json({ code: -1, error: 'currentDifficulty 必须是 1-5 的整数' })
    }
    if (!isAccuracyArray(recentAccuracy)) {
      return res.status(400).json({
        code: -1,
        error: `recentAccuracy 必须是 1-${MAX_ACCURACY_SAMPLES} 个 0-1 之间的数字`,
      })
    }
    // targetBand 可省略（走默认甜点区间）；一旦给了就必须是合法的两元素区间
    if (targetBand !== undefined && targetBand !== null && !isTargetBand(targetBand)) {
      return res.status(400).json({ code: -1, error: 'targetBand 必须是两个 0-1 之间的数字且递增' })
    }

    const result = adjustDifficulty(
      currentDifficulty,
      recentAccuracy,
      targetBand || [0.70, 0.85]
    )

    res.json({
      code: 0,
      data: {
        nodeId,
        currentDifficulty,
        ...result,
      },
    })
  } catch (err) {
    console.error('[AdaptivePath] 难度调节失败:', err)
    res.status(500).json({ code: -1, error: clientSafeMessage(err, '服务器内部错误') })
  }
})

module.exports = router
