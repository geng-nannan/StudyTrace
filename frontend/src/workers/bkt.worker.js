/**
 * BKT (Bayesian Knowledge Tracing) Web Worker
 * 
 * 消息协议:
 *   主线程 → Worker:
 *     { type: 'updateBKT', payload: { nodeId, isCorrect, currentParams, flowScore? } }
 *     { type: 'initCold', payload: { nodeId, easeFactor, interval } }
 *     { type: 'calibrateFlow', payload: { nodeId, pT, flowScore } }
 *     { type: 'batchUpdate', payload: { items: [{ nodeId, isCorrect, currentParams }] } }
 *   
 *   Worker → 主线程:
 *     { type: 'updateResult', payload: { nodeId, updatedParams, pLDelta } }
 *     { type: 'initResult', payload: { nodeId, params } }
 *     { type: 'calibrateResult', payload: { nodeId, pT, calibrationFactor } }
 *     { type: 'batchResult', payload: { results: [...] } }
 *     { type: 'error', payload: { message } }
 */

// ===================== BKT 核心公式 =====================

/** BKT 默认参数 */
const BKT_DEFAULTS = {
  pL0: 0.50,
  pT: 0.15,
  pG: 0.10,
  pS: 0.08,
}

/**
 * SM-2 ease factor → BKT P(L₀) 映射
 */
function sm2ToBktPrio(easeFactor, interval) {
  if (easeFactor >= 2.5) {
    return { pL0: 0.70, pT: 0.12, pG: 0.05, pS: 0.05 }
  } else if (easeFactor >= 1.8) {
    return { pL0: 0.50, pT: 0.15, pG: 0.08, pS: 0.08 }
  } else if (easeFactor >= 1.3) {
    return { pL0: 0.35, pT: 0.18, pG: 0.12, pS: 0.10 }
  } else {
    return { pL0: 0.15, pT: 0.20, pG: 0.15, pS: 0.12 }
  }
}

/**
 * BKT 后验更新: 答对
 * P(L | correct) = P(L) × (1 - P(S)) / [P(L) × (1 - P(S)) + (1 - P(L)) × P(G)]
 */
function posteriorCorrect(pL, pS, pG) {
  const numerator = pL * (1 - pS)
  const denominator = numerator + (1 - pL) * pG
  return denominator === 0 ? pL : numerator / denominator
}

/**
 * BKT 后验更新: 答错
 * P(L | incorrect) = P(L) × P(S) / [P(L) × P(S) + (1 - P(L)) × (1 - P(G))]
 */
function posteriorIncorrect(pL, pS, pG) {
  const numerator = pL * pS
  const denominator = numerator + (1 - pL) * (1 - pG)
  return denominator === 0 ? pL : numerator / denominator
}

/**
 * 学习转移: P(L_new) = P(L_old) + (1 - P(L_old)) × P(T)
 */
function learningTransition(pL, pT) {
  return pL + (1 - pL) * pT
}

/**
 * 心流得分 → P(T) 校准
 */
function calibratePTWithFlow(pT, flowScore) {
  if (flowScore >= 80) {
    return Math.min(0.30, pT * 1.15)
  } else if (flowScore >= 60) {
    return pT
  } else if (flowScore >= 40) {
    return Math.max(0.05, pT * 0.90)
  } else {
    return Math.max(0.03, pT * 0.85)
  }
}

// ===================== 消息处理 =====================

self.onmessage = function (e) {
  const { type, payload } = e.data

  try {
    switch (type) {
      case 'updateBKT': {
        const { nodeId, isCorrect, currentParams, flowScore } = payload
        const params = {
          pL0: currentParams.pL0 ?? BKT_DEFAULTS.pL0,
          pT: currentParams.pT ?? BKT_DEFAULTS.pT,
          pG: currentParams.pG ?? BKT_DEFAULTS.pG,
          pS: currentParams.pS ?? BKT_DEFAULTS.pS,
          pL: currentParams.pL ?? currentParams.pL0 ?? BKT_DEFAULTS.pL0,
        }
        const pLBefore = params.pL

        // 后验更新
        let pLPosterior
        if (isCorrect) {
          pLPosterior = posteriorCorrect(params.pL, params.pS, params.pG)
        } else {
          pLPosterior = posteriorIncorrect(params.pL, params.pS, params.pG)
        }

        // 心流校准 P(T)
        let pTCalibrated = params.pT
        if (flowScore !== undefined && flowScore !== null) {
          pTCalibrated = calibratePTWithFlow(params.pT, flowScore)
        }

        // 学习转移
        const pLNew = learningTransition(pLPosterior, pTCalibrated)

        const updatedParams = {
          pL0: params.pL0,
          pT: pTCalibrated,
          pG: params.pG,
          pS: params.pS,
          pL: Math.max(0.01, Math.min(0.99, pLNew)),
          totalAttempts: (currentParams.totalAttempts || 0) + 1,
          totalCorrect: (currentParams.totalCorrect || 0) + (isCorrect ? 1 : 0),
          updatedAt: new Date().toISOString(),
        }

        self.postMessage({
          type: 'updateResult',
          payload: {
            nodeId,
            updatedParams,
            pLDelta: updatedParams.pL - pLBefore,
          },
        })
        break
      }

      case 'initCold': {
        const { nodeId, easeFactor, interval } = payload
        const priors = sm2ToBktPrio(easeFactor || 2.5, interval || 0)
        const params = {
          ...priors,
          pL: priors.pL0,
          sm2EaseFactor: easeFactor,
          sm2Interval: interval,
          totalAttempts: 0,
          totalCorrect: 0,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
        self.postMessage({
          type: 'initResult',
          payload: { nodeId, params },
        })
        break
      }

      case 'calibrateFlow': {
        const { nodeId, pT, flowScore } = payload
        const calibratedPT = calibratePTWithFlow(pT, flowScore)
        const calibrationFactor = pT > 0 ? calibratedPT / pT : 1.0
        self.postMessage({
          type: 'calibrateResult',
          payload: { nodeId, pT: calibratedPT, calibrationFactor },
        })
        break
      }

      case 'batchUpdate': {
        const { items } = payload
        const results = items.map(item => {
          const params = {
            pL0: item.currentParams.pL0 ?? BKT_DEFAULTS.pL0,
            pT: item.currentParams.pT ?? BKT_DEFAULTS.pT,
            pG: item.currentParams.pG ?? BKT_DEFAULTS.pG,
            pS: item.currentParams.pS ?? BKT_DEFAULTS.pS,
            pL: item.currentParams.pL ?? item.currentParams.pL0 ?? BKT_DEFAULTS.pL0,
          }
          const pLBefore = params.pL

          let pLPosterior
          if (item.isCorrect) {
            pLPosterior = posteriorCorrect(params.pL, params.pS, params.pG)
          } else {
            pLPosterior = posteriorIncorrect(params.pL, params.pS, params.pG)
          }

          let pTCalibrated = params.pT
          if (item.flowScore !== undefined && item.flowScore !== null) {
            pTCalibrated = calibratePTWithFlow(params.pT, item.flowScore)
          }

          const pLNew = learningTransition(pLPosterior, pTCalibrated)

          return {
            nodeId: item.nodeId,
            updatedParams: {
              pL0: params.pL0,
              pT: pTCalibrated,
              pG: params.pG,
              pS: params.pS,
              pL: Math.max(0.01, Math.min(0.99, pLNew)),
              totalAttempts: (item.currentParams.totalAttempts || 0) + 1,
              totalCorrect: (item.currentParams.totalCorrect || 0) + (item.isCorrect ? 1 : 0),
              updatedAt: new Date().toISOString(),
            },
            pLDelta: Math.max(0.01, Math.min(0.99, pLNew)) - pLBefore,
          }
        })

        self.postMessage({
          type: 'batchResult',
          payload: { results },
        })
        break
      }

      default:
        self.postMessage({
          type: 'error',
          payload: { message: `未知消息类型: ${type}` },
        })
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      payload: { message: err.message || 'Worker 内部错误' },
    })
  }
}
