/**
 * examPrompts 单元测试 — 后端 Prompt 模板测试
 * 验证 getGenerateExamPrompt（3种 paperType 不同比例）和 getGradeExamPrompt（仅 essay）
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { createRequire } from 'node:module'

// 使用 Node createRequire 加载 CommonJS 后端模块
const require = createRequire(import.meta.url)
const { getGenerateExamPrompt, getGradeExamPrompt } =
  require('../../../../backend/src/utils/examPrompts.js')

// ==================== Tests ====================

describe('getGenerateExamPrompt', () => {
  const sampleWrongAnswers = [
    {
      questionType: 'choice',
      questionText: '2+2=?',
      options: ['A. 3', 'B. 4', 'C. 5', 'D. 6'],
      correctAnswer: 'B',
      tags: ['加法', '基础运算'],
    },
  ]
  const sampleKnowledgePoints = ['一元二次方程', '函数图像']

  describe('返回结构', () => {
    it('应返回 { systemPrompt, userPrompt } 对象', () => {
      const result = getGenerateExamPrompt('basic', '数学', sampleWrongAnswers, sampleKnowledgePoints, '期末考试')
      expect(result).toHaveProperty('systemPrompt')
      expect(result).toHaveProperty('userPrompt')
      expect(typeof result.systemPrompt).toBe('string')
      expect(typeof result.userPrompt).toBe('string')
      expect(result.systemPrompt.length).toBeGreaterThan(0)
      expect(result.userPrompt.length).toBeGreaterThan(0)
    })
  })

  describe('basic 卷（基础卷）', () => {
    it('应包含基础卷策略：原题40% + 变形题40% + 新题20%', () => {
      const result = getGenerateExamPrompt('basic', '数学', sampleWrongAnswers, sampleKnowledgePoints)
      expect(result.systemPrompt).toContain('基础卷')
      expect(result.systemPrompt).toContain('原题 40%')
      expect(result.systemPrompt).toContain('变形题 40%')
      expect(result.systemPrompt).toContain('新题 20%')
    })

    it('应包含偏易到中等的难度描述', () => {
      const result = getGenerateExamPrompt('basic', '数学')
      expect(result.systemPrompt).toContain('偏易到中等')
    })

    it('应包含基础巩固的说明', () => {
      const result = getGenerateExamPrompt('basic', '数学')
      expect(result.systemPrompt).toContain('基础概念')
      expect(result.systemPrompt).toContain('查漏补缺')
    })
  })

  describe('reinforce 卷（强化卷）', () => {
    it('应包含强化卷策略：变形题60% + 新题30% + 综合题10%', () => {
      const result = getGenerateExamPrompt('reinforce', '数学')
      expect(result.systemPrompt).toContain('强化卷')
      expect(result.systemPrompt).toContain('变形题 60%')
      expect(result.systemPrompt).toContain('新题 30%')
      expect(result.systemPrompt).toContain('综合题 10%')
    })

    it('应包含中等难度描述', () => {
      const result = getGenerateExamPrompt('reinforce', '数学')
      expect(result.systemPrompt).toContain('中等')
    })

    it('应包含知识迁移和综合应用的说明', () => {
      const result = getGenerateExamPrompt('reinforce', '数学')
      expect(result.systemPrompt).toContain('知识迁移')
      expect(result.systemPrompt).toContain('综合应用')
    })
  })

  describe('sprint 卷（冲刺卷）', () => {
    it('应包含冲刺卷策略：变形题30% + 新题40% + 综合题30%', () => {
      const result = getGenerateExamPrompt('sprint', '数学')
      expect(result.systemPrompt).toContain('冲刺卷')
      expect(result.systemPrompt).toContain('变形题 30%')
      expect(result.systemPrompt).toContain('新题 40%')
      expect(result.systemPrompt).toContain('综合题 30%')
    })

    it('应包含中等偏难难度描述', () => {
      const result = getGenerateExamPrompt('sprint', '数学')
      expect(result.systemPrompt).toContain('中等偏难')
    })

    it('应包含高阶思维和综合解题能力的说明', () => {
      const result = getGenerateExamPrompt('sprint', '数学')
      expect(result.systemPrompt).toContain('高阶思维')
      expect(result.systemPrompt).toContain('综合解题能力')
    })
  })

  describe('三种卷型策略不同', () => {
    it('basic 和 reinforce 的组卷策略应不同', () => {
      const basicResult = getGenerateExamPrompt('basic', '数学')
      const reinforceResult = getGenerateExamPrompt('reinforce', '数学')
      expect(basicResult.systemPrompt).not.toEqual(reinforceResult.systemPrompt)
    })

    it('reinforce 和 sprint 的组卷策略应不同', () => {
      const reinforceResult = getGenerateExamPrompt('reinforce', '数学')
      const sprintResult = getGenerateExamPrompt('sprint', '数学')
      expect(reinforceResult.systemPrompt).not.toEqual(sprintResult.systemPrompt)
    })

    it('basic 和 sprint 的组卷策略应不同', () => {
      const basicResult = getGenerateExamPrompt('basic', '数学')
      const sprintResult = getGenerateExamPrompt('sprint', '数学')
      expect(basicResult.systemPrompt).not.toEqual(sprintResult.systemPrompt)
    })
  })

  describe('错题素材和知识点', () => {
    it('有错题素材时应包含错题上下文', () => {
      const result = getGenerateExamPrompt('basic', '数学', sampleWrongAnswers, [])
      expect(result.userPrompt).toContain('错题素材')
      expect(result.userPrompt).toContain('2+2=?')
      expect(result.userPrompt).toContain('B. 4')
    })

    it('无错题素材时不应包含错题上下文', () => {
      const result = getGenerateExamPrompt('basic', '数学', [], [])
      expect(result.userPrompt).not.toContain('错题素材')
    })

    it('有知识点时应包含知识点列表', () => {
      const result = getGenerateExamPrompt('basic', '数学', [], sampleKnowledgePoints)
      expect(result.userPrompt).toContain('重点考查知识点')
      expect(result.userPrompt).toContain('一元二次方程')
      expect(result.userPrompt).toContain('函数图像')
    })

    it('无知识点时不应包含知识点列表', () => {
      const result = getGenerateExamPrompt('basic', '数学', [], [])
      expect(result.userPrompt).not.toContain('重点考查知识点')
    })
  })

  describe('科目和考试名称', () => {
    it('应在 prompt 中包含科目名称', () => {
      const result = getGenerateExamPrompt('basic', '物理')
      expect(result.systemPrompt).toContain('物理')
    })

    it('应在 prompt 中包含考试名称', () => {
      const result = getGenerateExamPrompt('basic', '数学', [], [], '期中考试')
      expect(result.systemPrompt).toContain('期中考试')
    })

    it('无科目时应使用默认值', () => {
      const result = getGenerateExamPrompt('basic', '')
      expect(result.systemPrompt).toContain('中学')
    })
  })

  describe('无效 paperType 应回退到 basic', () => {
    it('无效类型应使用 basic 策略', () => {
      const result = getGenerateExamPrompt('invalid_type', '数学')
      expect(result.systemPrompt).toContain('基础卷')
      expect(result.systemPrompt).toContain('原题 40%')
    })
  })

  describe('JSON 输出格式说明', () => {
    it('systemPrompt 应包含 JSON 输出格式说明', () => {
      const result = getGenerateExamPrompt('basic', '数学')
      expect(result.systemPrompt).toContain('questions')
      expect(result.systemPrompt).toContain('questionType')
      expect(result.systemPrompt).toContain('correctAnswer')
      expect(result.systemPrompt).toContain('sourceType')
      expect(result.systemPrompt).toContain('points')
    })

    it('应包含 sourceType 的四种类型说明', () => {
      const result = getGenerateExamPrompt('basic', '数学')
      expect(result.systemPrompt).toContain('original')
      expect(result.systemPrompt).toContain('variant')
      expect(result.systemPrompt).toContain('new')
      expect(result.systemPrompt).toContain('comprehensive')
    })
  })
})

describe('getGradeExamPrompt', () => {
  describe('返回结构', () => {
    it('应返回 { systemPrompt, userPrompt } 对象', () => {
      const questions = [{ index: 1, questionText: '论述题', correctAnswer: '参考', points: 15 }]
      const answers = { 1: '学生答案' }
      const result = getGradeExamPrompt(questions, answers)
      expect(result).toHaveProperty('systemPrompt')
      expect(result).toHaveProperty('userPrompt')
      expect(typeof result.systemPrompt).toBe('string')
      expect(typeof result.userPrompt).toBe('string')
    })
  })

  describe('评分规则', () => {
    it('systemPrompt 应包含评分规则说明', () => {
      const result = getGradeExamPrompt([], {})
      expect(result.systemPrompt).toContain('评分规则')
      expect(result.systemPrompt).toContain('准确性')
      expect(result.systemPrompt).toContain('完整性')
      expect(result.systemPrompt).toContain('逻辑性')
    })

    it('应说明满分按 points 分值', () => {
      const result = getGradeExamPrompt([], {})
      expect(result.systemPrompt).toContain('points')
    })

    it('应说明部分正确给部分分', () => {
      const result = getGradeExamPrompt([], {})
      expect(result.systemPrompt).toContain('部分正确给部分分')
    })

    it('应说明完全错误给0分', () => {
      const result = getGradeExamPrompt([], {})
      expect(result.systemPrompt).toContain('完全错误给 0 分')
    })
  })

  describe('JSON 输出格式', () => {
    it('应包含 gradedResults 格式说明', () => {
      const result = getGradeExamPrompt([], {})
      expect(result.systemPrompt).toContain('gradedResults')
      expect(result.systemPrompt).toContain('isCorrect')
      expect(result.systemPrompt).toContain('score')
      expect(result.systemPrompt).toContain('aiFeedback')
    })

    it('应说明 isCorrect 判定标准（得分率 >= 80%）', () => {
      const result = getGradeExamPrompt([], {})
      expect(result.systemPrompt).toContain('80%')
    })
  })

  describe('题目和答案上下文', () => {
    it('userPrompt 应包含题目内容', () => {
      const questions = [
        { index: 1, questionText: '请论述牛顿第一定律', correctAnswer: '参考答案', points: 20 },
      ]
      const answers = { 1: '学生写的答案' }
      const result = getGradeExamPrompt(questions, answers)
      expect(result.userPrompt).toContain('牛顿第一定律')
      expect(result.userPrompt).toContain('学生写的答案')
      expect(result.userPrompt).toContain('20')
    })

    it('应包含每题的满分分值', () => {
      const questions = [
        { index: 1, questionText: '题1', points: 15 },
        { index: 2, questionText: '题2', points: 20 },
      ]
      const result = getGradeExamPrompt(questions, {})
      expect(result.userPrompt).toContain('15')
      expect(result.userPrompt).toContain('20')
    })

    it('未作答的题应标注"未作答"', () => {
      const questions = [{ index: 1, questionText: '题1', correctAnswer: '答案', points: 10 }]
      const answers = {}
      const result = getGradeExamPrompt(questions, answers)
      expect(result.userPrompt).toContain('未作答')
    })

    it('应包含参考答案', () => {
      const questions = [{ index: 1, questionText: '题1', correctAnswer: '标准答案内容', points: 10 }]
      const result = getGradeExamPrompt(questions, { 1: '学生答案' })
      expect(result.userPrompt).toContain('参考答案')
      expect(result.userPrompt).toContain('标准答案内容')
    })
  })

  describe('多题处理', () => {
    it('应正确处理多道解答题', () => {
      const questions = [
        { index: 1, questionText: '论述题1', correctAnswer: '答案1', points: 15 },
        { index: 2, questionText: '论述题2', correctAnswer: '答案2', points: 20 },
        { index: 3, questionText: '论述题3', correctAnswer: '答案3', points: 10 },
      ]
      const answers = { 1: '学生答案1', 2: '学生答案2', 3: '学生答案3' }
      const result = getGradeExamPrompt(questions, answers)
      expect(result.userPrompt).toContain('论述题1')
      expect(result.userPrompt).toContain('论述题2')
      expect(result.userPrompt).toContain('论述题3')
    })
  })
})
