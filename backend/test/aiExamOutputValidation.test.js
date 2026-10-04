const test = require('node:test')
const assert = require('node:assert/strict')

const aiRouter = require('../src/routes/ai.js')
const { validateGeneratedExamQuestions, validateGradedExamResults } = aiRouter

const question = (index, updates = {}) => ({
  index,
  questionType: 'choice',
  questionText: `题目 ${index}`,
  options: ['A. 甲', 'B. 乙', 'C. 丙', 'D. 丁'],
  correctAnswer: 'A',
  explanation: '解析',
  tags: ['数学'],
  difficulty: 'medium',
  sourceType: 'new',
  points: 10,
  ...updates,
})

test('试卷生成输出必须满足请求题数与完整题目结构', () => {
  const valid = validateGeneratedExamQuestions([question(1), question(2)], 2)
  assert.equal(valid.ok, true)
  assert.equal(valid.questions.length, 2)

  for (const [rows, expected] of [
    [[question(1)], 2],
    [[question(1), question(1)], 2],
    [[question(1, { questionText: '  ' })], 1],
    [[question(1, { correctAnswer: '' })], 1],
    [[question(1, { points: '10' })], 1],
    [[question(1, { options: [] })], 1],
    [[question(1, { tags: '数学' })], 1],
  ]) {
    assert.equal(validateGeneratedExamQuestions(rows, expected).ok, false)
  }
})

test('试卷批改输出必须完整、无重复题号且分数和类型有效', () => {
  const questions = [
    { index: 1, points: 10 },
    { index: 2, points: 15 },
  ]
  const valid = validateGradedExamResults([
    { questionIndex: 1, score: 8, isCorrect: true, aiFeedback: '正确' },
    { questionIndex: 2, score: 12, isCorrect: false },
  ], questions)
  assert.equal(valid.ok, true)
  assert.equal(valid.gradedResults[1].aiFeedback, '')

  const results = [
    [{ questionIndex: 1, score: 8, isCorrect: true }],
    [{ questionIndex: 1, score: 8, isCorrect: true }, { questionIndex: 1, score: 8, isCorrect: true }],
    [{ questionIndex: 1, score: 8, isCorrect: true }, { questionIndex: 3, score: 8, isCorrect: true }],
    [{ questionIndex: 1, score: 11, isCorrect: true }, { questionIndex: 2, score: 8, isCorrect: true }],
    [{ questionIndex: 1, score: '8', isCorrect: true }, { questionIndex: 2, score: 8, isCorrect: true }],
    [{ questionIndex: 1, score: 8, isCorrect: 'yes' }, { questionIndex: 2, score: 8, isCorrect: true }],
    [{ questionIndex: 1, score: 8, isCorrect: true, aiFeedback: {} }, { questionIndex: 2, score: 8, isCorrect: true }],
  ]
  for (const result of results) assert.equal(validateGradedExamResults(result, questions).ok, false)
})
