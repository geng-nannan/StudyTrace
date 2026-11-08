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


// ==================== ST-P0-03: grade-exam 分数与正误一致性 ====================

test('ST-P0-03 grade-exam: 模型自报 isCorrect 与得分离散时按项目规则重算', () => {
  const questions = [{ index: 1, points: 20 }]
  const cases = [
    [4, true, false],    // 20% 得分却报正确
    [5, true, false],    // 25%
    [12, true, false],   // 60% 是旧及格线口径，不得再判正确
    [15.9, true, false], // 79.5% 仍不足 80%
    [16, false, true],   // 80% 恰好达标却报错误
    [20, false, true],   // 满分却报错误
    [0, true, false],    // 0 分却报正确
  ]
  for (const [score, modelSays, expected] of cases) {
    const r = validateGradedExamResults([{ questionIndex: 1, score, isCorrect: modelSays }], questions)
    assert.equal(r.ok, true)
    assert.equal(r.gradedResults[0].score, score, '分数本身合法, 不应被改写')
    assert.equal(r.gradedResults[0].isCorrect, expected,
      '得分 ' + score + '/20: isCorrect 应以得分率规则为准, 而非模型自报 ' + modelSays)
  }
})

test('ST-P0-03 grade-exam: 模型自报与规则一致时不改变结果', () => {
  const r = validateGradedExamResults([
    { questionIndex: 1, score: 16, isCorrect: true },
    { questionIndex: 2, score: 0, isCorrect: false },
  ], [{ index: 1, points: 20 }, { index: 2, points: 10 }])
  assert.equal(r.ok, true)
  assert.equal(r.gradedResults[0].isCorrect, true)
  assert.equal(r.gradedResults[1].isCorrect, false)
})

test('ST-P0-03 grade-exam: 重算规则与 grading.js 的解答题阈值一致', () => {
  const { normalizeGrading } = require('../src/utils/grading.js')
  const questions = [{ index: 1, points: 20 }]
  for (const score of [0, 1, 5, 11.9, 12, 15.9, 16, 17, 20]) {
    const r = validateGradedExamResults([{ questionIndex: 1, score, isCorrect: true }], questions)
    const expected = normalizeGrading({ questionType: 'essay', score, maxScore: 20 }).isCorrect
    assert.equal(r.gradedResults[0].isCorrect, expected, '得分 ' + score + '/20 的 isCorrect 应与 grading.js 一致')
  }
})

test('ST-P0-03 grade-exam: 分数上限/非法数值/缺题等既有边界仍被拒绝', () => {
  const questions = [{ index: 1, points: 10 }, { index: 2, points: 15 }]
  const two = (first) => [first, { questionIndex: 2, score: 15, isCorrect: true }]
  assert.equal(validateGradedExamResults(two({ questionIndex: 1, score: 10, isCorrect: true }), questions).ok, true, '满分合法')
  assert.equal(validateGradedExamResults(two({ questionIndex: 1, score: 10.1, isCorrect: true }), questions).ok, false, '超出上限必须拒绝')
  assert.equal(validateGradedExamResults(two({ questionIndex: 1, score: -1, isCorrect: false }), questions).ok, false, '负分必须拒绝')
  assert.equal(validateGradedExamResults(two({ questionIndex: 1, score: NaN, isCorrect: true }), questions).ok, false, 'NaN 必须拒绝')
  assert.equal(validateGradedExamResults(two({ questionIndex: 1, score: '8', isCorrect: true }), questions).ok, false, '字符串分数必须拒绝')
  assert.equal(validateGradedExamResults(two({ questionIndex: 1, score: 5, isCorrect: 'true' }), questions).ok, false, '非布尔 isCorrect 必须拒绝')
  assert.equal(validateGradedExamResults([{ questionIndex: 1, score: 5, isCorrect: false }], questions).ok, false, '缺题必须拒绝')
})



// ==================== task-8: grade-exam 与 grading.js 同用 80% 边界 ====================

test('task-8 grade-exam: 0.79 / 0.80 / 0.85 边界与 grading.js 完全一致', () => {
  const { normalizeGrading } = require('../src/utils/grading.js')
  const questions = [{ index: 1, questionType: 'essay', points: 100 }]
  const cases = [[79, false], [80, true], [85, true], [84.9, true], [59, false], [60, false]]
  for (const [score, expected] of cases) {
    const r = validateGradedExamResults([{ questionIndex: 1, score, isCorrect: !expected }], questions)
    assert.equal(r.ok, true)
    assert.equal(r.gradedResults[0].isCorrect, expected, '得分 ' + score + '/100 应判 ' + expected)
    const g = normalizeGrading({ questionType: 'essay', score, maxScore: 100 }).isCorrect
    assert.equal(g, expected, 'grading.js 同分应给同一结论')
  }
})

test('task-8 grade-exam: 客观题不受 80% 阈值影响（采信得分是否为正）', () => {
  const questions = [
    { index: 1, questionType: 'choice', points: 5 },
    { index: 2, questionType: 'fill', points: 5 },
  ]
  const r = validateGradedExamResults([
    { questionIndex: 1, score: 1, isCorrect: false },
    { questionIndex: 2, score: 0, isCorrect: true },
  ], questions)
  assert.equal(r.ok, true)
  assert.equal(r.gradedResults[0].isCorrect, true, '客观题有分即对，不套 80% 阈值')
  assert.equal(r.gradedResults[1].isCorrect, false)
})
