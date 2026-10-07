/**
 * ExamPaper Slice 单元测试 — 试卷管理（考试复习闭环）
 * 覆盖：CRUD、查询、generateExamPlan、checkDailyLimit、
 *       writeBackWrongAnswers、updateMasteryFromExam、gradeExamPaper
 */
import { describe, it, expect, beforeEach, vi, beforeAll } from 'vitest'
import { create } from 'zustand'
import { createExamPaperSlice } from '../../store/slices/examPaperSlice.js'
import { createWrongAnswerSlice } from '../../store/slices/wrongAnswerSlice.js'
import { saveDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { toLocalDateKey } from '../../utils/date.js'

// ==================== Mocks ====================

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn((key) => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    NOTES: 'smartstudy_notes_v2',
    FLASHCARDS: 'smartstudy_flashcards_v3',
    FOLDERS: 'smartstudy_folders',
    REVIEW_LOG: 'smartstudy_review_logs',
    SETTINGS: 'smartstudy_settings',
    POMODORO_LOG: 'smartstudy_pomodoro_log',
    STUDY_HEATMAP: 'smartstudy_study_heatmap',
    STREAK: 'smartstudy_streak_v2',
    DAILY_GOALS: 'smartstudy_daily_goals',
    STUDY_TIME: 'smartstudy_study_time_v2',
    CARD_TAGS: 'smartstudy_card_tags',
    STARRED_CARDS: 'smartstudy_starred_cards',
    EXAMS: 'smartstudy_exams',
    CYCLE_LOGS: 'smartstudy_cycle_logs_v2',
    CONTENT_LINKS: 'smartstudy_content_links_v2',
    GLOBAL_TAGS: 'smartstudy_global_tags_v2',
    MIGRATION_V2: 'smartstudy_migration_v2',
    AI_ASSISTANT_ENABLED: 'smartstudy_ai_assistant_enabled',
    MASTERY_MILESTONES: 'smartstudy_mastery_milestones_v2',
    WRONG_ANSWERS: 'smartstudy_wrong_answers_v1',
    PENDING_IMAGES: 'smartstudy_pending_images_v1',
    EXAM_PAPERS: 'smartstudy_exam_papers_v1',
    PENDING_EXAM_REQUESTS: 'smartstudy_pending_exam_requests_v1',
  },
}))

vi.mock('../../db/db.js', () => ({
  db: {
    examPapers: {
      put: vi.fn(() => Promise.resolve()),
      update: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
    pendingExamRequests: {
      put: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
    wrongAnswers: {
      put: vi.fn(() => Promise.resolve()),
      update: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
    pendingImages: {
      put: vi.fn(() => Promise.resolve()),
      delete: vi.fn(() => Promise.resolve()),
    },
  },
}))

vi.mock('../../config/env.js', () => ({
  env: { apiBase: 'http://localhost:3001/api' },
}))

// ==================== Test Store Factory ====================

function createTestStore(overrides = {}) {
  return create((set, get) => ({
    ...createExamPaperSlice(set, get),
    ...createWrongAnswerSlice(set, get),
    // Mock cross-slice dependencies
    checkAchievements: vi.fn(),
    ensureTagsExist: vi.fn(),
    updateFlashcard: vi.fn((id, updates) => {
      const cards = get().flashcards
      const idx = cards.findIndex(c => c.id === id)
      if (idx >= 0) {
        cards[idx] = { ...cards[idx], ...updates }
        set({ flashcards: [...cards] })
      }
    }),
    addFlashcard: vi.fn((data) => {
      const card = {
        id: 'fc_' + Date.now() + Math.random().toString(36).slice(2),
        front: data.front || '',
        back: data.back || '',
        tags: data.tags || [],
        correctCount: 0,
        intervalLevel: 0,
        ...data,
      }
      set({ flashcards: [...get().flashcards, card] })
      return card
    }),
    addContentLink: vi.fn(),
    // State
    exams: [],
    wrongAnswers: [],
    flashcards: [],
    ...overrides,
  }))
}

// ==================== Helper: build a question ====================

function makeChoiceQuestion(index, correctAnswer = 'B', points = 10, tags = ['数学']) {
  return {
    index,
    questionType: 'choice',
    questionText: `第${index}题：选择正确答案`,
    options: ['A. 选项一', 'B. 选项二', 'C. 选项三', 'D. 选项四'],
    correctAnswer,
    explanation: '解析说明',
    tags,
    difficulty: 'easy',
    sourceType: 'new',
    points,
  }
}

function makeFillQuestion(index, correctAnswer = '光合作用', points = 10, tags = ['生物']) {
  return {
    index,
    questionType: 'fill',
    questionText: `第${index}题：填空`,
    options: [],
    correctAnswer,
    explanation: '解析',
    tags,
    difficulty: 'medium',
    sourceType: 'new',
    points,
  }
}

function makeEssayQuestion(index, correctAnswer = '参考答案要点', points = 15, tags = ['语文']) {
  return {
    index,
    questionType: 'essay',
    questionText: `第${index}题：解答题`,
    options: [],
    correctAnswer,
    explanation: '解析',
    tags,
    difficulty: 'hard',
    sourceType: 'new',
    points,
  }
}

// ==================== Tests ====================

describe('createExamPaperSlice', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
  })

  // ==================== CRUD ====================

  describe('addExamPaper', () => {
    it('应正常添加试卷记录并返回完整对象', () => {
      const paper = useStore.getState().addExamPaper({
        examId: 'exam1',
        name: '基础卷 - 数学',
        paperType: 'basic',
        subject: '数学',
        questions: [makeChoiceQuestion(1)],
        totalScore: 100,
      })

      expect(paper.id).toBeTruthy()
      expect(paper.examId).toBe('exam1')
      expect(paper.name).toBe('基础卷 - 数学')
      expect(paper.paperType).toBe('basic')
      expect(paper.subject).toBe('数学')
      expect(paper.status).toBe('draft')
      expect(paper.questions.length).toBe(1)
      expect(paper.generatedAt).toBeTruthy()
      expect(useStore.getState().examPapers.length).toBe(1)
    })

    it('应在未提供 id 时自动生成 id', () => {
      const paper = useStore.getState().addExamPaper({ paperType: 'basic' })
      expect(paper.id).toBeTruthy()
      expect(typeof paper.id).toBe('string')
    })

    it('应使用默认值填充缺失字段', () => {
      const paper = useStore.getState().addExamPaper({})
      expect(paper.paperType).toBe('basic')
      expect(paper.subject).toBe('')
      expect(paper.questions).toEqual([])
      expect(paper.answers).toEqual({})
      expect(paper.score).toBeNull()
      expect(paper.totalScore).toBe(0)
      expect(paper.gradedResults).toEqual([])
      expect(paper.status).toBe('draft')
      expect(paper.sourceConfig).toEqual({ wrongAnswerIds: [], questionCount: 0, difficulty: 'medium' })
    })

    it('应写到 Zustand state 和 IndexedDB（不再双写 localStorage）', () => {
      useStore.getState().addExamPaper({ paperType: 'basic', subject: '数学' })
      expect(db.examPapers.put).toHaveBeenCalled()
      expect(useStore.getState().examPapers.length).toBe(1)
      // 验证不再写 localStorage 全量数组
      const calls = vi.mocked(saveDataSync).mock.calls
      const examPaperCall = calls.find(c => c[0] === STORAGE_KEYS.EXAM_PAPERS)
      expect(examPaperCall).toBeFalsy()
    })

    it('应写入 IndexedDB (Dexie)', () => {
      useStore.getState().addExamPaper({ paperType: 'basic' })
      expect(db.examPapers.put).toHaveBeenCalled()
    })
  })

  describe('updateExamPaper', () => {
    it('应更新指定试卷的字段', () => {
      const paper = useStore.getState().addExamPaper({ paperType: 'basic', status: 'draft' })
      useStore.getState().updateExamPaper(paper.id, { status: 'in_progress', score: 85 })
      const updated = useStore.getState().getExamPaperById(paper.id)
      expect(updated.status).toBe('in_progress')
      expect(updated.score).toBe(85)
    })

    it('应保留未更新的字段', () => {
      const paper = useStore.getState().addExamPaper({ paperType: 'basic', subject: '数学', name: '测试卷' })
      useStore.getState().updateExamPaper(paper.id, { status: 'graded' })
      const updated = useStore.getState().getExamPaperById(paper.id)
      expect(updated.paperType).toBe('basic')
      expect(updated.subject).toBe('数学')
      expect(updated.name).toBe('测试卷')
    })
  })

  describe('deleteExamPaper', () => {
    it('应删除指定试卷', () => {
      const p1 = useStore.getState().addExamPaper({ paperType: 'basic' })
      const p2 = useStore.getState().addExamPaper({ paperType: 'sprint' })
      useStore.getState().deleteExamPaper(p1.id)
      expect(useStore.getState().examPapers.length).toBe(1)
      expect(useStore.getState().getExamPaperById(p1.id)).toBeNull()
      expect(useStore.getState().getExamPaperById(p2.id)).toBeTruthy()
    })
  })

  // ==================== Queries ====================

  describe('getExamPaperById', () => {
    it('应返回匹配 id 的试卷', () => {
      const paper = useStore.getState().addExamPaper({ paperType: 'basic', subject: '数学' })
      const result = useStore.getState().getExamPaperById(paper.id)
      expect(result).toBeTruthy()
      expect(result.id).toBe(paper.id)
    })

    it('应在找不到时返回 null', () => {
      expect(useStore.getState().getExamPaperById('nonexistent')).toBeNull()
    })
  })

  describe('getExamPapersByExam', () => {
    it('应返回指定考试的所有试卷', () => {
      useStore.getState().addExamPaper({ examId: 'exam1', paperType: 'basic' })
      useStore.getState().addExamPaper({ examId: 'exam1', paperType: 'sprint' })
      useStore.getState().addExamPaper({ examId: 'exam2', paperType: 'basic' })
      const result = useStore.getState().getExamPapersByExam('exam1')
      expect(result.length).toBe(2)
      expect(result.every(p => p.examId === 'exam1')).toBe(true)
    })
  })

  describe('getExamPapersByStatus', () => {
    it('应返回指定状态的试卷', () => {
      useStore.getState().addExamPaper({ paperType: 'basic', status: 'draft' })
      useStore.getState().addExamPaper({ paperType: 'sprint', status: 'graded' })
      useStore.getState().addExamPaper({ paperType: 'reinforce', status: 'draft' })
      const drafts = useStore.getState().getExamPapersByStatus('draft')
      const graded = useStore.getState().getExamPapersByStatus('graded')
      expect(drafts.length).toBe(2)
      expect(graded.length).toBe(1)
    })
  })

  describe('getExamPapersBySubject', () => {
    it('应返回指定科目的试卷', () => {
      useStore.getState().addExamPaper({ paperType: 'basic', subject: '数学' })
      useStore.getState().addExamPaper({ paperType: 'sprint', subject: '语文' })
      useStore.getState().addExamPaper({ paperType: 'reinforce', subject: '数学' })
      const mathPapers = useStore.getState().getExamPapersBySubject('数学')
      expect(mathPapers.length).toBe(2)
      expect(mathPapers.every(p => p.subject === '数学')).toBe(true)
    })
  })

  // ==================== generateExamPlan ====================

  describe('generateExamPlan', () => {
    it('考前20天应建议 basic 卷', () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 20)
      useStore.setState({
        exams: [{ id: 'exam1', name: '期末考试', examDate: toLocalDateKey(futureDate), subject: '数学' }],
      })

      const plan = useStore.getState().generateExamPlan('exam1')
      expect(plan.length).toBeGreaterThanOrEqual(1)
      const basicItem = plan.find(p => p.paperType === 'basic')
      expect(basicItem).toBeTruthy()
      expect(basicItem.daysLeft).toBeGreaterThanOrEqual(14)
      expect(basicItem.suggestedDate).toBeTruthy()
    })

    it('考前10天应建议 reinforce 卷', () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 10)
      useStore.setState({
        exams: [{ id: 'exam1', name: '期末考试', examDate: toLocalDateKey(futureDate), subject: '数学' }],
      })

      const plan = useStore.getState().generateExamPlan('exam1')
      const reinforceItem = plan.find(p => p.paperType === 'reinforce')
      expect(reinforceItem).toBeTruthy()
      expect(reinforceItem.daysLeft).toBeGreaterThanOrEqual(7)
      expect(reinforceItem.daysLeft).toBeLessThanOrEqual(14)
    })

    it('考前5天应建议 sprint 卷', () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 5)
      useStore.setState({
        exams: [{ id: 'exam1', name: '期末考试', examDate: toLocalDateKey(futureDate), subject: '数学' }],
      })

      const plan = useStore.getState().generateExamPlan('exam1')
      const sprintItem = plan.find(p => p.paperType === 'sprint' && p.suggestedDate)
      expect(sprintItem).toBeTruthy()
      expect(sprintItem.daysLeft).toBeGreaterThanOrEqual(3)
      expect(sprintItem.daysLeft).toBeLessThanOrEqual(7)
    })

    it('考前2天应返回 sprint 建议但不生成新卷（suggestedDate 为 null）', () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 2)
      useStore.setState({
        exams: [{ id: 'exam1', name: '期末考试', examDate: toLocalDateKey(futureDate), subject: '数学' }],
      })

      const plan = useStore.getState().generateExamPlan('exam1')
      expect(plan.length).toBeGreaterThanOrEqual(1)
      const sprintItem = plan.find(p => p.paperType === 'sprint')
      expect(sprintItem).toBeTruthy()
      expect(sprintItem.suggestedDate).toBeNull()
      expect(sprintItem.message).toBeTruthy()
      expect(sprintItem.daysLeft).toBeLessThan(3)
    })

    it('考试不存在时应返回空数组', () => {
      const plan = useStore.getState().generateExamPlan('nonexistent')
      expect(plan).toEqual([])
    })

    it('应正确标记已存在试卷 (hasExistingPaper)', () => {
      const futureDate = new Date()
      futureDate.setDate(futureDate.getDate() + 20)
      useStore.setState({
        exams: [{ id: 'exam1', name: '期末考试', examDate: toLocalDateKey(futureDate), subject: '数学' }],
      })
      // 先添加一份 basic 卷
      useStore.getState().addExamPaper({ examId: 'exam1', paperType: 'basic', subject: '数学' })

      const plan = useStore.getState().generateExamPlan('exam1')
      const basicItem = plan.find(p => p.paperType === 'basic')
      expect(basicItem.hasExistingPaper).toBe(true)
    })
  })

  // ==================== checkDailyLimit ====================

  describe('checkDailyLimit', () => {
    it('初始状态应允许生成（计数 < 5）', () => {
      expect(useStore.getState().checkDailyLimit()).toBe(true)
    })

    it('达到5次后应禁止生成', () => {
      useStore.setState({ dailyGenerateCount: 5, dailyGenerateDate: toLocalDateKey() })
      expect(useStore.getState().checkDailyLimit()).toBe(false)
    })

    it('4次时仍应允许生成', () => {
      useStore.setState({ dailyGenerateCount: 4, dailyGenerateDate: toLocalDateKey() })
      expect(useStore.getState().checkDailyLimit()).toBe(true)
    })

    it('跨天应重置计数为0并允许生成', () => {
      const yesterday = new Date()
      yesterday.setDate(yesterday.getDate() - 1)
      useStore.setState({
        dailyGenerateCount: 5,
        dailyGenerateDate: toLocalDateKey(yesterday),
      })
      // checkDailyLimit 内部调用 _resetDailyCountIfNeeded
      expect(useStore.getState().checkDailyLimit()).toBe(true)
      expect(useStore.getState().dailyGenerateCount).toBe(0)
      expect(useStore.getState().dailyGenerateDate).toBe(toLocalDateKey())
    })
  })

  // ==================== writeBackWrongAnswers ====================

  describe('writeBackWrongAnswers', () => {
    it('应将做错的题目回写到错题库，sourceType 为 exam_paper', () => {
      const questions = [
        makeChoiceQuestion(1, 'B', 10, ['代数']),
        makeChoiceQuestion(2, 'A', 10, ['几何']),
      ]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic',
        subject: '数学',
        questions,
        answers: { 1: 'B', 2: 'C' }, // 第2题答错
      })

      // 手动设置 gradedResults（第1题正确，第2题错误）
      useStore.getState().updateExamPaper(paper.id, {
        gradedResults: [
          { questionIndex: 1, questionType: 'choice', isCorrect: true, score: 10, studentAnswer: 'B', correctAnswer: 'B' },
          { questionIndex: 2, questionType: 'choice', isCorrect: false, score: 0, studentAnswer: 'C', correctAnswer: 'A' },
        ],
      })

      useStore.getState().writeBackWrongAnswers(paper.id)

      const wrongAnswers = useStore.getState().wrongAnswers
      expect(wrongAnswers.length).toBe(1) // 只有第2题做错
      expect(wrongAnswers[0].sourceType).toBe('exam_paper')
      expect(wrongAnswers[0].sourcePaperId).toBe(paper.id)
      expect(wrongAnswers[0].subject).toBe('数学')
      expect(wrongAnswers[0].questionType).toBe('choice')
      expect(wrongAnswers[0].studentAnswer).toBe('C')
      expect(wrongAnswers[0].correctAnswer).toBe('A')
      expect(wrongAnswers[0].isCorrect).toBe(false)
    })

    it('不应回写答对的题目', () => {
      const questions = [makeChoiceQuestion(1, 'B')]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'B' },
      })
      useStore.getState().updateExamPaper(paper.id, {
        gradedResults: [
          { questionIndex: 1, questionType: 'choice', isCorrect: true, score: 10, studentAnswer: 'B', correctAnswer: 'B' },
        ],
      })
      useStore.getState().writeBackWrongAnswers(paper.id)
      expect(useStore.getState().wrongAnswers.length).toBe(0)
    })

    it('试卷不存在时应安全返回', () => {
      expect(() => useStore.getState().writeBackWrongAnswers('nonexistent')).not.toThrow()
    })

    it('应回写所有做错的题目（多题）', () => {
      const questions = [
        makeChoiceQuestion(1, 'A'),
        makeChoiceQuestion(2, 'B'),
        makeFillQuestion(3, '光合作用'),
      ]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '综合', questions,
        answers: { 1: 'C', 2: 'D', 3: '呼吸作用' }, // 全错
      })
      useStore.getState().updateExamPaper(paper.id, {
        gradedResults: [
          { questionIndex: 1, isCorrect: false, score: 0, studentAnswer: 'C', correctAnswer: 'A' },
          { questionIndex: 2, isCorrect: false, score: 0, studentAnswer: 'D', correctAnswer: 'B' },
          { questionIndex: 3, isCorrect: false, score: 0, studentAnswer: '呼吸作用', correctAnswer: '光合作用' },
        ],
      })
      useStore.getState().writeBackWrongAnswers(paper.id)
      expect(useStore.getState().wrongAnswers.length).toBe(3)
      expect(useStore.getState().wrongAnswers.every(w => w.sourceType === 'exam_paper')).toBe(true)
    })
  })

  // ==================== updateMasteryFromExam ====================

  describe('updateMasteryFromExam', () => {
    it('首次答对未学习的卡片应设 correctCount=2, intervalLevel=2（约40%掌握度）', () => {
      // 准备：一张全新闪卡（correctCount=0, intervalLevel=0）
      useStore.setState({
        flashcards: [{ id: 'fc1', tags: ['代数'], correctCount: 0, intervalLevel: 0 }],
      })
      const questions = [makeChoiceQuestion(1, 'B', 10, ['代数'])]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'B' },
      })
      // 全对 → rate=1.0 > 0，首次答对未学习
      useStore.getState().updateExamPaper(paper.id, {
        gradedResults: [{ questionIndex: 1, isCorrect: true, score: 10 }],
      })

      useStore.getState().updateMasteryFromExam(paper.id)

      const card = useStore.getState().flashcards.find(c => c.id === 'fc1')
      expect(card.correctCount).toBe(2)
      expect(card.intervalLevel).toBe(2)
    })

    it('正确率 >= 50% 时应增加 correctCount 和 intervalLevel', () => {
      useStore.setState({
        flashcards: [{ id: 'fc1', tags: ['代数'], correctCount: 3, intervalLevel: 2 }],
      })
      // 2题对1题 → rate=0.5
      const questions = [
        makeChoiceQuestion(1, 'A', 10, ['代数']),
        makeChoiceQuestion(2, 'B', 10, ['代数']),
      ]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'A', 2: 'C' },
      })
      useStore.getState().updateExamPaper(paper.id, {
        gradedResults: [
          { questionIndex: 1, isCorrect: true, score: 10 },
          { questionIndex: 2, isCorrect: false, score: 0 },
        ],
      })

      useStore.getState().updateMasteryFromExam(paper.id)

      const card = useStore.getState().flashcards.find(c => c.id === 'fc1')
      expect(card.correctCount).toBe(4) // 3+1
      expect(card.intervalLevel).toBe(3) // 2+1
    })

    it('正确率 < 50% 时应降低 intervalLevel', () => {
      useStore.setState({
        flashcards: [{ id: 'fc1', tags: ['几何'], correctCount: 3, intervalLevel: 4 }],
      })
      // 2题全错 → rate=0 < 0.5
      const questions = [
        makeChoiceQuestion(1, 'A', 10, ['几何']),
        makeChoiceQuestion(2, 'B', 10, ['几何']),
      ]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'C', 2: 'D' },
      })
      useStore.getState().updateExamPaper(paper.id, {
        gradedResults: [
          { questionIndex: 1, isCorrect: false, score: 0 },
          { questionIndex: 2, isCorrect: false, score: 0 },
        ],
      })

      useStore.getState().updateMasteryFromExam(paper.id)

      const card = useStore.getState().flashcards.find(c => c.id === 'fc1')
      expect(card.intervalLevel).toBe(3) // 4-1
    })

    it('intervalLevel 不应低于0', () => {
      useStore.setState({
        flashcards: [{ id: 'fc1', tags: ['几何'], correctCount: 1, intervalLevel: 0 }],
      })
      const questions = [makeChoiceQuestion(1, 'A', 10, ['几何'])]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'B' },
      })
      useStore.getState().updateExamPaper(paper.id, {
        gradedResults: [{ questionIndex: 1, isCorrect: false, score: 0 }],
      })

      useStore.getState().updateMasteryFromExam(paper.id)

      const card = useStore.getState().flashcards.find(c => c.id === 'fc1')
      expect(card.intervalLevel).toBe(0) // max(0, 0-1) = 0
    })

    it('intervalLevel 不应超过5', () => {
      useStore.setState({
        flashcards: [{ id: 'fc1', tags: ['代数'], correctCount: 5, intervalLevel: 5 }],
      })
      const questions = [makeChoiceQuestion(1, 'A', 10, ['代数'])]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'A' },
      })
      useStore.getState().updateExamPaper(paper.id, {
        gradedResults: [{ questionIndex: 1, isCorrect: true, score: 10 }],
      })

      useStore.getState().updateMasteryFromExam(paper.id)

      const card = useStore.getState().flashcards.find(c => c.id === 'fc1')
      expect(card.intervalLevel).toBe(5) // min(5, 5+1) = 5
    })

    it('无关联闪卡时不应报错', () => {
      const questions = [makeChoiceQuestion(1, 'A', 10, ['未知标签'])]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'A' },
      })
      useStore.getState().updateExamPaper(paper.id, {
        gradedResults: [{ questionIndex: 1, isCorrect: true, score: 10 }],
      })
      expect(() => useStore.getState().updateMasteryFromExam(paper.id)).not.toThrow()
    })
  })

  // ==================== gradeExamPaper ====================

  describe('gradeExamPaper — 客观题判分', () => {
    it('选择题：答案匹配应判正确（忽略大小写和空格）', async () => {
      const questions = [makeChoiceQuestion(1, 'B')]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: ' b ' },
      })
      const result = await useStore.getState().gradeExamPaper(paper.id)

      expect(result.correctCount).toBe(1)
      expect(result.wrongCount).toBe(0)
      expect(result.totalScore).toBe(10)

      const updated = useStore.getState().getExamPaperById(paper.id)
      expect(updated.status).toBe('graded')
      expect(updated.gradedResults[0].isCorrect).toBe(true)
      expect(updated.gradedResults[0].score).toBe(10)
    })

    it('选择题：答案不匹配应判错误', async () => {
      const questions = [makeChoiceQuestion(1, 'A')]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'C' },
      })
      const result = await useStore.getState().gradeExamPaper(paper.id)

      expect(result.correctCount).toBe(0)
      expect(result.wrongCount).toBe(1)
      expect(result.totalScore).toBe(0)
      expect(result.gradedResults[0].isCorrect).toBe(false)
      expect(result.gradedResults[0].score).toBe(0)
    })

    it('填空题：trim 后匹配应判正确（忽略大小写）', async () => {
      const questions = [makeFillQuestion(1, 'Photosynthesis')]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '生物', questions, answers: { 1: ' photosynthesis ' },
      })
      const result = await useStore.getState().gradeExamPaper(paper.id)

      expect(result.correctCount).toBe(1)
      expect(result.gradedResults[0].isCorrect).toBe(true)
    })

    it('填空题：内容不匹配应判错误', async () => {
      const questions = [makeFillQuestion(1, '光合作用')]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '生物', questions, answers: { 1: '呼吸作用' },
      })
      const result = await useStore.getState().gradeExamPaper(paper.id)

      expect(result.correctCount).toBe(0)
      expect(result.gradedResults[0].isCorrect).toBe(false)
    })

    it('未作答的题目应判错误（score=0）', async () => {
      const questions = [makeChoiceQuestion(1, 'A')]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: {},
      })
      const result = await useStore.getState().gradeExamPaper(paper.id)

      expect(result.correctCount).toBe(0)
      expect(result.gradedResults[0].isCorrect).toBe(false)
      expect(result.gradedResults[0].score).toBe(0)
    })

    it('多题混合判分应正确计算总分', async () => {
      const questions = [
        makeChoiceQuestion(1, 'A', 10),
        makeChoiceQuestion(2, 'B', 10),
        makeFillQuestion(3, '北京', 10),
      ]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '综合', questions,
        answers: { 1: 'A', 2: 'C', 3: '北京' }, // 对2错1
      })
      const result = await useStore.getState().gradeExamPaper(paper.id)

      expect(result.correctCount).toBe(2)
      expect(result.wrongCount).toBe(1)
      expect(result.totalScore).toBe(20) // 10+10+0
    })

    it('批改后应触发错题回写（做错的题进入错题库）', async () => {
      const questions = [makeChoiceQuestion(1, 'A')]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'B' },
      })
      await useStore.getState().gradeExamPaper(paper.id)

      // 做错的题应该回写到错题库
      const wrongAnswers = useStore.getState().wrongAnswers
      expect(wrongAnswers.length).toBe(1)
      expect(wrongAnswers[0].sourceType).toBe('exam_paper')
    })

    it('批改后应触发成就检查', async () => {
      const questions = [makeChoiceQuestion(1, 'A')]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '数学', questions, answers: { 1: 'A' },
      })
      await useStore.getState().gradeExamPaper(paper.id)

      // checkAchievements 通过 setTimeout 调用，等待一下
      await new Promise(r => setTimeout(r, 300))
      expect(useStore.getState().checkAchievements).toHaveBeenCalled()
    })
  })

  describe('gradeExamPaper — 解答题 AI 评分', () => {
    it('解答题应调用后端 AI 评分接口', async () => {
      // Mock fetch
      const mockFetch = vi.fn(() =>
        Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () => Promise.resolve({
            success: true,
            data: {
              gradedResults: [
                { questionIndex: 1, isCorrect: true, score: 13, aiFeedback: '回答很好' },
              ],
            },
          }),
        })
      )
      global.fetch = mockFetch

      const questions = [makeEssayQuestion(1, '参考答案', 15)]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '语文', questions, answers: { 1: '学生答案内容' },
      })
      await useStore.getState().gradeExamPaper(paper.id)

      expect(mockFetch).toHaveBeenCalledTimes(1)
      const fetchCall = mockFetch.mock.calls[0]
      expect(fetchCall[0]).toContain('/ai/grade-exam')

      const updated = useStore.getState().getExamPaperById(paper.id)
      expect(updated.status).toBe('graded')
      expect(updated.gradedResults[0].questionType).toBe('essay')
      expect(updated.gradedResults[0].score).toBe(13)
      expect(updated.gradedResults[0].aiFeedback).toBe('回答很好')
      expect(updated.gradedResults[0].isReferenceScore).toBe(true)
    })

    it('AI 评分失败时应给一半参考分，但标记为未确认且状态为 grading_error（ST-AUD-020）', async () => {
      // Mock fetch 失败
      global.fetch = vi.fn(() => Promise.reject(new Error('Network error')))

      const questions = [makeEssayQuestion(1, '参考答案', 20)]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '语文', questions, answers: { 1: '学生写了答案' },
      })
      await useStore.getState().gradeExamPaper(paper.id)

      const updated = useStore.getState().getExamPaperById(paper.id)
      expect(updated.gradedResults[0].score).toBe(10) // 20 * 0.5 = 10（仅参考）
      expect(updated.gradedResults[0].isReferenceScore).toBe(true)
      expect(updated.gradedResults[0].confirmed).toBe(false)
      expect(updated.gradedResults[0].aiFeedback).toContain('AI 评分暂时不可用')
      // 未经确认的估分不得伪装成已批改，也不得推进学习状态
      expect(updated.status).toBe('grading_error')
      expect(updated.requiresReview).toBe(true)
      expect(updated.score).toBe(0) // 没有已确认成绩
      expect(useStore.getState().wrongAnswers.length).toBe(0)
    })

    it('AI 评分失败且未作答时应给0分', async () => {
      global.fetch = vi.fn(() => Promise.reject(new Error('Network error')))

      const questions = [makeEssayQuestion(1, '参考答案', 20)]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '语文', questions, answers: {},
      })
      await useStore.getState().gradeExamPaper(paper.id)

      const updated = useStore.getState().getExamPaperById(paper.id)
      expect(updated.gradedResults[0].score).toBe(0)
      expect(updated.status).toBe('grading_error')
    })
  })

  describe('gradeExamPaper — 边界情况', () => {
    it('试卷不存在时应安全返回', async () => {
      await expect(useStore.getState().gradeExamPaper('nonexistent')).resolves.toBeUndefined()
    })

    it('客观题 + 解答题混合应正确编排', async () => {
      const mockFetch = vi.fn(() =>
        Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () => Promise.resolve({
            success: true,
            data: {
              gradedResults: [
                { questionIndex: 2, isCorrect: false, score: 5, aiFeedback: '部分正确' },
              ],
            },
          }),
        })
      )
      global.fetch = mockFetch

      const questions = [
        makeChoiceQuestion(1, 'A', 10),
        makeEssayQuestion(2, '参考答案', 15),
      ]
      const paper = useStore.getState().addExamPaper({
        paperType: 'basic', subject: '综合', questions,
        answers: { 1: 'A', 2: '学生解答' },
      })
      const result = await useStore.getState().gradeExamPaper(paper.id)

      // 客观题1题正确(10分) + 解答题1题(5分) = 15分
      expect(result.totalScore).toBe(15)
      expect(result.correctCount).toBe(1) // 只有客观题正确
      expect(result.gradedResults.length).toBe(2)
    })
  })

  // ==================== startExamPaper ====================

  describe('startExamPaper', () => {
    it('应将状态设为 in_progress 并记录开始时间', () => {
      const paper = useStore.getState().addExamPaper({ paperType: 'basic', status: 'draft' })
      useStore.getState().startExamPaper(paper.id)
      const updated = useStore.getState().getExamPaperById(paper.id)
      expect(updated.status).toBe('in_progress')
      expect(updated.startedAt).toBeTruthy()
    })
  })

  // ==================== getExamPaperStats ====================

  describe('getExamPaperStats', () => {
    it('应正确统计试卷数据', () => {
      useStore.getState().addExamPaper({ paperType: 'basic', status: 'draft', totalScore: 100 })
      useStore.getState().addExamPaper({ paperType: 'sprint', status: 'graded', score: 80, totalScore: 100, completedAt: new Date().toISOString() })
      useStore.getState().addExamPaper({ paperType: 'reinforce', status: 'graded', score: 90, totalScore: 100, completedAt: new Date().toISOString() })

      const stats = useStore.getState().getExamPaperStats()
      expect(stats.total).toBe(3)
      expect(stats.graded).toBe(2)
      expect(stats.pending).toBe(1)
      expect(stats.avgScoreRate).toBe(85) // (0.8 + 0.9) / 2 * 100 = 85
    })

    it('无已批改试卷时平均分应为0', () => {
      useStore.getState().addExamPaper({ paperType: 'basic', status: 'draft' })
      const stats = useStore.getState().getExamPaperStats()
      expect(stats.avgScoreRate).toBe(0)
    })
  })

  // ==================== addPendingExamRequest ====================

  describe('addPendingExamRequest', () => {
    it('应将请求加入离线队列', () => {
      const record = useStore.getState().addPendingExamRequest({ paperType: 'basic', subject: '数学' })
      expect(record.id).toBeTruthy()
      expect(record.config.paperType).toBe('basic')
      expect(record.createdAt).toBeTruthy()
      expect(useStore.getState().pendingExamRequests.length).toBe(1)
    })
  })
})
