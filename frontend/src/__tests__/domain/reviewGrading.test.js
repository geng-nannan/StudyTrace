/**
 * reviewGrading — 选择题判分单元测试
 */
import { describe, it, expect } from 'vitest'
import {
  gradeObjectiveAnswer,
  isObjectiveQuestion,
  normalizeAnswer,
  normalizeChoiceAnswer,
} from '../../domain/reviewGrading.js'

describe('isObjectiveQuestion', () => {
  it('choice 为客观题', () => expect(isObjectiveQuestion('choice')).toBe(true))
  it('fill 为客观题', () => expect(isObjectiveQuestion('fill')).toBe(true))
  it('essay 为主观题', () => expect(isObjectiveQuestion('essay')).toBe(false))
})

describe('normalizeAnswer', () => {
  it('首尾空格', () => expect(normalizeAnswer('  A  ')).toBe('a'))
  it('连续空白', () => expect(normalizeAnswer('A   B')).toBe('a b'))
  it('全角半角', () => expect(normalizeAnswer('Ａ')).toBe('a'))
  it('全角空格', () => expect(normalizeAnswer('A　B')).toBe('a b'))
  it('英文大小写', () => expect(normalizeAnswer('Apple')).toBe('apple'))
  it('空字符串', () => expect(normalizeAnswer('')).toBe(''))
})

describe('normalizeChoiceAnswer', () => {
  const options = ['A. 苹果', 'B. 香蕉', 'C. 橘子', 'D. 葡萄']

  it('A → a', () => {
    const s = normalizeChoiceAnswer('A', options)
    expect([...s]).toEqual(['a'])
  })
  it('a → a', () => {
    const s = normalizeChoiceAnswer('a', options)
    expect([...s]).toEqual(['a'])
  })
  it('A. → a', () => {
    const s = normalizeChoiceAnswer('A.', options)
    expect([...s]).toEqual(['a'])
  })
  it('A,C → {a,c}', () => {
    const s = normalizeChoiceAnswer('A,C', options)
    expect([...s].sort()).toEqual(['a', 'c'])
  })
  it('C A → {a,c}', () => {
    const s = normalizeChoiceAnswer('C A', options)
    expect([...s].sort()).toEqual(['a', 'c'])
  })
  it('苹果 → a（通过 options 映射）', () => {
    const s = normalizeChoiceAnswer('苹果', options)
    expect([...s]).toEqual(['a'])
  })
  it('空字符串 → 空集合', () => {
    const s = normalizeChoiceAnswer('', options)
    expect(s.size).toBe(0)
  })
})

describe('gradeObjectiveAnswer', () => {
  const q = (overrides = {}) => ({
    questionType: 'choice',
    correctAnswer: 'A',
    options: ['A. 苹果', 'B. 香蕉', 'C. 橘子', 'D. 葡萄'],
    ...overrides,
  })

  it('A / A → true', () => {
    expect(gradeObjectiveAnswer(q(), 'A')).toBe(true)
  })
  it('A / a → true', () => {
    expect(gradeObjectiveAnswer(q(), 'a')).toBe(true)
  })
  it('A / B → false', () => {
    expect(gradeObjectiveAnswer(q(), 'B')).toBe(false)
  })
  it('A,C / C,A → true', () => {
    expect(gradeObjectiveAnswer(q({ correctAnswer: 'A,C' }), 'C,A')).toBe(true)
  })
  it('A,C / A,B → false', () => {
    expect(gradeObjectiveAnswer(q({ correctAnswer: 'A,C' }), 'A,B')).toBe(false)
  })
  it('苹果（选项文本匹配）→ true', () => {
    expect(gradeObjectiveAnswer(q(), '苹果')).toBe(true)
  })
  it('Apple / Apple → true（fill 类型）', () => {
    expect(gradeObjectiveAnswer(
      { questionType: 'fill', correctAnswer: 'Apple' },
      'Apple'
    )).toBe(true)
  })
  it('Apple / Apricot → false（fill 类型）', () => {
    expect(gradeObjectiveAnswer(
      { questionType: 'fill', correctAnswer: 'Apple' },
      'Apricot'
    )).toBe(false)
  })
  it('空答案 → false', () => {
    expect(gradeObjectiveAnswer(q(), '')).toBe(false)
    expect(gradeObjectiveAnswer(q(), '   ')).toBe(false)
  })
  it('essay → false', () => {
    expect(gradeObjectiveAnswer(
      { questionType: 'essay', correctAnswer: 'anything' },
      'anything'
    )).toBe(false)
  })
  it('A,C → 顺序无关 true', () => {
    expect(gradeObjectiveAnswer(q({ correctAnswer: 'A,C' }), 'A,C')).toBe(true)
    expect(gradeObjectiveAnswer(q({ correctAnswer: 'A,C' }), 'C,A')).toBe(true)
  })
  it('A. / B → false', () => {
    expect(gradeObjectiveAnswer(q(), 'A,B')).toBe(false)
  })
})
