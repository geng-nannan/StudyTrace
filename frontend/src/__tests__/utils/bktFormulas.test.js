/**
 * BKT Formulas tests — 4-parameter Bayesian Knowledge Tracing
 */
import { describe, it, expect } from 'vitest'
import {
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
} from '../../utils/bktFormulas.js'

describe('BKT_DEFAULTS', () => {
  it('should have all required parameters', () => {
    expect(BKT_DEFAULTS).toHaveProperty('pL0')
    expect(BKT_DEFAULTS).toHaveProperty('pT')
    expect(BKT_DEFAULTS).toHaveProperty('pG')
    expect(BKT_DEFAULTS).toHaveProperty('pS')
    expect(BKT_DEFAULTS).toHaveProperty('pL')
  })

  it('should have valid probability ranges', () => {
    expect(BKT_DEFAULTS.pL0).toBeGreaterThan(0)
    expect(BKT_DEFAULTS.pL0).toBeLessThan(1)
    expect(BKT_DEFAULTS.pG).toBeLessThan(0.5)
    expect(BKT_DEFAULTS.pS).toBeLessThan(0.5)
  })
})

describe('sm2ToBktPrio', () => {
  it('should return high priors for easeFactor >= 2.5', () => {
    const result = sm2ToBktPrio(2.5)
    expect(result.pL0).toBe(0.70)
    expect(result.pG).toBe(0.05)
  })

  it('should return medium priors for easeFactor 1.8-2.5', () => {
    const result = sm2ToBktPrio(2.0)
    expect(result.pL0).toBe(0.50)
  })

  it('should return low priors for easeFactor 1.3-1.8', () => {
    const result = sm2ToBktPrio(1.5)
    expect(result.pL0).toBe(0.35)
  })

  it('should return very low priors for easeFactor < 1.3', () => {
    const result = sm2ToBktPrio(1.0)
    expect(result.pL0).toBe(0.15)
  })
})

describe('posteriorCorrect', () => {
  it('should increase P(L) after correct answer', () => {
    const result = posteriorCorrect(0.5, 0.08, 0.10)
    expect(result).toBeGreaterThan(0.5)
  })

  it('should decrease P(L) after incorrect answer', () => {
    const result = posteriorIncorrect(0.5, 0.08, 0.10)
    expect(result).toBeLessThan(0.5)
  })

  it('should return pL when denominator is zero', () => {
    const result = posteriorCorrect(0, 0, 0)
    expect(result).toBe(0)
  })
})

describe('learningTransition', () => {
  it('should increase P(L) after learning', () => {
    const result = learningTransition(0.5, 0.15)
    expect(result).toBeGreaterThan(0.5)
  })

  it('should not exceed 0.99', () => {
    const result = learningTransition(0.99, 0.5)
    expect(result).toBeLessThanOrEqual(0.99)
  })

  it('should not go below 0.01', () => {
    const result = learningTransition(0.01, 0)
    expect(result).toBeGreaterThanOrEqual(0.01)
  })
})

describe('calcBKTUpdate', () => {
  it('should increase P(L) for correct answer', () => {
    const { pLNew } = calcBKTUpdate(BKT_DEFAULTS, true)
    expect(pLNew).toBeGreaterThan(BKT_DEFAULTS.pL)
  })

  it('should decrease P(L) for incorrect answer', () => {
    const { pLNew } = calcBKTUpdate(BKT_DEFAULTS, false)
    expect(pLNew).toBeLessThan(BKT_DEFAULTS.pL)
  })
})

describe('calibratePTWithFlow', () => {
  it('should increase P(T) for high flow score', () => {
    const base = 0.15
    const calibrated = calibratePTWithFlow(base, 85)
    expect(calibrated).toBeGreaterThan(base)
  })

  it('should not change P(T) for medium flow score', () => {
    const base = 0.15
    const calibrated = calibratePTWithFlow(base, 65)
    expect(calibrated).toBe(base)
  })

  it('should decrease P(T) for low flow score', () => {
    const base = 0.15
    const calibrated = calibratePTWithFlow(base, 35)
    expect(calibrated).toBeLessThan(base)
  })

  it('should cap P(T) at 0.30', () => {
    const calibrated = calibratePTWithFlow(0.28, 90)
    expect(calibrated).toBeLessThanOrEqual(0.30)
  })

  it('should floor P(T) at 0.03', () => {
    const calibrated = calibratePTWithFlow(0.04, 20)
    expect(calibrated).toBeGreaterThanOrEqual(0.03)
  })
})

describe('initBKTParams', () => {
  it('should return default params when no overrides', () => {
    const params = initBKTParams()
    expect(params.pL0).toBe(BKT_DEFAULTS.pL0)
    expect(params.pL).toBe(BKT_DEFAULTS.pL0)
    expect(params.totalAttempts).toBe(0)
  })

  it('should accept overrides', () => {
    const params = initBKTParams({ pL0: 0.7, pT: 0.2 })
    expect(params.pL0).toBe(0.7)
    expect(params.pT).toBe(0.2)
  })
})

describe('getMasteryProbability', () => {
  it('should return pL from params', () => {
    expect(getMasteryProbability({ pL: 0.75 })).toBe(0.75)
  })

  it('should fall back to pL0', () => {
    expect(getMasteryProbability({ pL0: 0.6 })).toBe(0.6)
  })

  it('should use default if nothing provided', () => {
    expect(getMasteryProbability({})).toBe(BKT_DEFAULTS.pL0)
  })
})

describe('isMastered', () => {
  it('should return true when P(L) >= 0.85', () => {
    expect(isMastered({ pL: 0.9 })).toBeTruthy()
  })

  it('should return false when P(L) < 0.85', () => {
    expect(isMastered({ pL: 0.5 })).toBeFalsy()
  })

  it('should use custom threshold', () => {
    expect(isMastered({ pL: 0.75 }, 0.7)).toBeTruthy()
  })
})
