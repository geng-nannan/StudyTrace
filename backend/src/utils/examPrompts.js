/**
 * 试卷生成 & 批改 Prompt 构建工具
 * 根据 paperType 差异化生成不同难度和组卷策略的 prompt
 */

/**
 * 构建试卷生成 prompt
 * @param {string} paperType - basic | reinforce | sprint
 * @param {string} subject - 科目
 * @param {Array} wrongAnswers - 错题素材数组
 * @param {Array} knowledgePoints - 知识点列表
 * @param {string} examName - 考试名称
 * @returns {{ systemPrompt: string, userPrompt: string }}
 */
function getGenerateExamPrompt(paperType, subject, wrongAnswers, knowledgePoints, examName) {
  // 试卷类型策略
  const typeStrategies = {
    basic: {
      label: '基础卷',
      composition: '原题 40% + 变形题 40% + 新题 20%',
      difficulty: '偏易到中等',
      desc: '侧重基础概念和基本技能的巩固，帮助学生查漏补缺',
    },
    reinforce: {
      label: '强化卷',
      composition: '变形题 60% + 新题 30% + 综合题 10%',
      difficulty: '中等',
      desc: '侧重知识迁移和综合应用，针对薄弱环节强化训练',
    },
    sprint: {
      label: '冲刺卷',
      composition: '变形题 30% + 新题 40% + 综合题 30%',
      difficulty: '中等偏难',
      desc: '侧重高阶思维和综合解题能力，模拟真实考试',
    },
  }

  const strategy = typeStrategies[paperType] || typeStrategies.basic

  // 构建错题素材描述
  let wrongAnswerContext = ''
  if (wrongAnswers && wrongAnswers.length > 0) {
    wrongAnswerContext = '\n\n## 错题素材（基于以下错题生成原题或变形题）\n'
    wrongAnswers.forEach((w, i) => {
      wrongAnswerContext += `\n### 错题 ${i + 1}\n`
      wrongAnswerContext += `- 题型: ${w.questionType || 'choice'}\n`
      wrongAnswerContext += `- 题目: ${w.questionText || ''}\n`
      if (w.options && w.options.length > 0) {
        wrongAnswerContext += `- 选项: ${w.options.join(' | ')}\n`
      }
      wrongAnswerContext += `- 正确答案: ${w.correctAnswer || ''}\n`
      if (w.tags && w.tags.length > 0) {
        wrongAnswerContext += `- 知识点标签: ${w.tags.join(', ')}\n`
      }
    })
  }

  // 构建知识点描述
  let knowledgePointContext = ''
  if (knowledgePoints && knowledgePoints.length > 0) {
    knowledgePointContext = `\n\n## 重点考查知识点\n${knowledgePoints.map((kp, i) => `${i + 1}. ${kp}`).join('\n')}\n`
  }

  const systemPrompt = `你是一位专业的${subject || '中学'}试卷命题专家。现在需要为${examName || '期末考试'}复习生成一份${strategy.label}。

## 试卷类型说明
- **类型**: ${strategy.label}
- **难度**: ${strategy.difficulty}
- **组卷策略**: ${strategy.composition}
- **说明**: ${strategy.desc}

## 题目类型要求
- choice: 选择题（提供 A/B/C/D 四个选项）
- fill: 填空题
- essay: 解答题（需要写步骤的大题）

## sourceType 说明
- original: 基于错题素材的原题再现
- variant: 基于错题素材的变形题（改变数值/条件/问法）
- new: 全新题目（考查相同知识点）
- comprehensive: 综合题（跨知识点融合）

## 输出格式（严格 JSON，不要任何额外文字）
{
  "questions": [
    {
      "index": 1,
      "questionType": "choice",
      "questionText": "题目原文",
      "options": ["A. 选项A内容", "B. 选项B内容", "C. 选项C内容", "D. 选项D内容"],
      "correctAnswer": "B",
      "explanation": "解析文字，说明正确答案的理由，≤150字",
      "tags": ["知识点1", "知识点2"],
      "difficulty": "easy",
      "sourceType": "original",
      "points": 10
    }
  ]
}

## 注意事项
1. 每道题必须包含 index, questionType, questionText, correctAnswer, explanation, tags, difficulty, sourceType, points 字段
2. 选择题的 correctAnswer 只填选项字母（A/B/C/D）
3. 填空题的 correctAnswer 填标准答案文本
4. 解答题的 correctAnswer 填参考答案要点
5. difficulty 取值: easy | medium | hard
6. points 取值: 选择题/填空题 5-10 分，解答题 15-25 分
7. tags 每题 2-5 个，使用通用教材术语
8. 如果有错题素材，请优先基于错题生成 original 和 variant 类型的题目`

  const userPrompt = `请生成一份${subject || '综合'}${strategy.label}。${wrongAnswerContext}${knowledgePointContext}

请严格按照上述格式输出 JSON，确保题目质量高、解析清晰、答案准确。`

  return { systemPrompt, userPrompt }
}

/**
 * 构建试卷批改 prompt（仅处理 essay 解答题）
 * @param {Array} questions - 解答题数组
 * @param {Object} answers - 学生答案 { [index]: '答案' }
 * @returns {{ systemPrompt: string, userPrompt: string }}
 */
function getGradeExamPrompt(questions, answers) {
  const systemPrompt = `你是一位严谨的教师，正在批改学生的解答题。请逐题评估学生的解答，给出评分和反馈。

## 评分规则
1. 根据学生答案的准确性、完整性、逻辑性评分
2. 满分按题目设定的 points 分值
3. 部分正确给部分分
4. 完全错误给 0 分

## 输出格式（严格 JSON，不要任何额外文字）
{
  "gradedResults": [
    {
      "questionIndex": 1,
      "isCorrect": true,
      "score": 9,
      "aiFeedback": "评分说明和改进建议，≤100字"
    }
  ]
}

## 注意事项
1. isCorrect: 得分率 ≥ 80% 为 true，否则为 false（这是「学会 / 没学会」的掌握线，不是 60% 的考试及格线；不要按及格线判断）
2. score: 实际得分（0 到 points 之间）
3. aiFeedback: 简要说明扣分原因和改进建议`

  // 构建题目和答案描述
  let questionContext = '## 需要批改的解答题\n'
  questions.forEach((q) => {
    questionContext += `\n### 第 ${q.index} 题（满分 ${q.points || 10} 分）\n`
    questionContext += `**题目**: ${q.questionText || ''}\n`
    if (q.correctAnswer) {
      questionContext += `**参考答案**: ${q.correctAnswer}\n`
    }
    questionContext += `**学生答案**: ${answers[q.index] || '（未作答）'}\n`
  })

  const userPrompt = `请批改以下解答题，严格按照 JSON 格式输出评分结果。

${questionContext}`

  return { systemPrompt, userPrompt }
}

module.exports = { getGenerateExamPrompt, getGradeExamPrompt }
