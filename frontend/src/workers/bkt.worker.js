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

import { BKT_DEFAULTS, sm2ToBktPrio, posteriorCorrect, posteriorIncorrect, learningTransition, calibratePTWithFlow } from '../utils/bktFormulas.js'

// ===================== 消息处理 =====================

self.onmessage = function (e) {
  const { type, payload } = e.data

  try {
    switch (type) {
      case 'updateBKT': {
        const { nodeId, isCorrect, currentParams, flowScore, eventId } = payload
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

        // ST-P0-04b：主线程若已算出最终参数（replace=true），Worker 只负责回传，不再二次推进
        const updatedParams = payload.replace && currentParams.replacedParams
          ? currentParams.replacedParams
          : {
            pL0: params.pL0,
            pT: pTCalibrated,
            pG: params.pG,
            pS: params.pS,
            pL: Math.max(0.01, Math.min(0.99, pLNew)),
            totalAttempts: (currentParams.totalAttempts || 0) + 1,
            totalCorrect: (currentParams.totalCorrect || 0) + (isCorrect ? 1 : 0),
            updatedAt: new Date().toISOString(),
          }

        // ST-P0-04：pLBefore / eventType 显式回传，主线程不必靠「写入后相减」反推方向
        self.postMessage({
          type: 'updateResult',
          payload: {
            nodeId,
            updatedParams,
            pLBefore,
            pLDelta: updatedParams.pL - pLBefore,
            eventType: isCorrect ? 'correct' : 'incorrect',
            eventId: eventId ?? null,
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
          // ST-P0-04b：预计算路径（finalParams）直接回传，避免主线程与 Worker 双算
          if (item.finalParams) {
            const current = item.currentParams || {}
            const pLBefore = current.pL ?? current.pL0 ?? BKT_DEFAULTS.pL0
            return {
              nodeId: item.nodeId,
              pLBefore,
              updatedParams: item.finalParams,
              pLDelta: item.finalParams.pL - pLBefore,
              eventType: item.isCorrect ? 'correct' : 'incorrect',
              eventId: item.eventId ?? null,
            }
          }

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
            pLBefore,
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
            eventType: item.isCorrect ? 'correct' : 'incorrect',
            eventId: item.eventId ?? null,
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
