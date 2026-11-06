/**
 * BKT (Bayesian Knowledge Tracing) Formula Functions
 * Pure functions shared between main thread and Web Workers
 */

/** Default BKT parameters */
export const BKT_DEFAULTS = {
  pL0: 0.50,
  pT: 0.15,
  pG: 0.10,
  pS: 0.08,
  pL: 0.50,
}

/**
 * SM-2 ease factor → BKT P(L₀) prior mapping
 * @param {number} easeFactor - SM-2 ease factor (1.3-2.5+)
 * @param {number} [interval] - SM-2 interval (unused currently, reserved for future)
 * @returns {{ pL0: number, pT: number, pG: number, pS: number }}
 */
// eslint-disable-next-line no-unused-vars -- interval 预留给 SM-2 间隔参与先验计算
export function sm2ToBktPrio(easeFactor, interval = 0) {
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
 * BKT posterior update: correct answer
 * P(L | correct) = P(L) × (1 - P(S)) / [P(L) × (1 - P(S)) + (1 - P(L)) × P(G)]
 * @param {number} pL - current mastery probability
 * @param {number} pS - slip probability
 * @param {number} pG - guess probability
 * @returns {number} posterior P(L)
 */
export function posteriorCorrect(pL, pS, pG) {
  const numerator = pL * (1 - pS)
  const denominator = numerator + (1 - pL) * pG
  return denominator === 0 ? pL : numerator / denominator
}

/**
 * BKT posterior update: incorrect answer
 * P(L | incorrect) = P(L) × P(S) / [P(L) × P(S) + (1 - P(L)) × (1 - P(G))]
 * @param {number} pL - current mastery probability
 * @param {number} pS - slip probability
 * @param {number} pG - guess probability
 * @returns {number} posterior P(L)
 */
export function posteriorIncorrect(pL, pS, pG) {
  const numerator = pL * pS
  const denominator = numerator + (1 - pL) * (1 - pG)
  return denominator === 0 ? pL : numerator / denominator
}

/**
 * Learning transition: P(L_new) = P(L_old) + (1 - P(L_old)) × P(T)
 * @param {number} pL - posterior P(L) after evidence
 * @param {number} pT - learning probability
 * @returns {number} new P(L)
 */
export function learningTransition(pL, pT) {
  return Math.max(0.01, Math.min(0.99, pL + (1 - pL) * pT))
}

/**
 * BKT full update cycle for a single attempt
 * @param {Object} params - { pL, pS, pG, pT }
 * @param {boolean} isCorrect
 * @returns {{ pLPosterior: number, pLNew: number }}
 */
export function calcBKTUpdate(params, isCorrect) {
  const pL = params.pL ?? BKT_DEFAULTS.pL
  const pS = params.pS ?? BKT_DEFAULTS.pS
  const pG = params.pG ?? BKT_DEFAULTS.pG
  const pT = params.pT ?? BKT_DEFAULTS.pT

  const pLPosterior = isCorrect
    ? posteriorCorrect(pL, pS, pG)
    : posteriorIncorrect(pL, pS, pG)

  const pLNew = learningTransition(pLPosterior, pT)

  return { pLPosterior, pLNew }
}

/**
 * Flow score → P(T) calibration
 * @param {number} pT - current learning probability
 * @param {number} flowScore - flow score 0-100
 * @returns {number} calibrated P(T)
 */
export function calibratePTWithFlow(pT, flowScore) {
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

/**
 * Initialize BKT params from defaults
 * @param {Object} [overrides]
 * @returns {{ pL0: number, pT: number, pG: number, pS: number, pL: number,
 *             totalAttempts: number, totalCorrect: number,
 *             createdAt: string, updatedAt: string }}
 */
export function initBKTParams(overrides = {}) {
  return {
    pL0: overrides.pL0 ?? BKT_DEFAULTS.pL0,
    pT: overrides.pT ?? BKT_DEFAULTS.pT,
    pG: overrides.pG ?? BKT_DEFAULTS.pG,
    pS: overrides.pS ?? BKT_DEFAULTS.pS,
    pL: overrides.pL ?? overrides.pL0 ?? BKT_DEFAULTS.pL0,
    totalAttempts: 0,
    totalCorrect: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Get BKT mastery probability for a node
 * @param {Object} params - BKT params { pL }
 * @returns {number} P(L)
 */
export function getMasteryProbability(params) {
  return params.pL ?? params.pL0 ?? BKT_DEFAULTS.pL0
}

/**
 * Check if node is mastered based on BKT threshold
 * @param {Object} params - BKT params
 * @param {number} [threshold=0.85] - mastery threshold
 * @returns {boolean}
 */
export function isMastered(params, threshold = 0.85) {
  return getMasteryProbability(params) >= threshold
}

export default {
  BKT_DEFAULTS,
  sm2ToBktPrio,
  posteriorCorrect,
  posteriorIncorrect,
  learningTransition,
  calcBKTUpdate,
  calibratePTWithFlow,
  initBKTParams,
  getMasteryProbability,
  isMastered,
}
