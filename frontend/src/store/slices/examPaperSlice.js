/**
 * ExamPaper Slice — 试卷管理（考试复习闭环）
 * 包含：examPapers[], pendingExamRequests[], 生成/批改/回写全链路
 * 双重写入：Zustand state + localStorage(saveDataSync) + Dexie IndexedDB
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { toLocalDateKey, parseLocalDate } from '../../utils/date.js'
import { generateId } from '../../utils/id.js'
import { DEFAULT_QUESTION_POINTS } from '../../domain/scoring.js'

/** 每日生成试卷上限 */
const DAILY_GENERATE_LIMIT = 5

/** 试卷类型 → 中文名 */
export const PAPER_TYPE_LABELS = {
  basic: '基础卷',
  reinforce: '强化卷',
  sprint: '冲刺卷',
}

/** 试卷类型 → 色彩 */
export const PAPER_TYPE_COLORS = {
  basic: '#3b82f6',      // 蓝色
  reinforce: '#f97316',   // 橙色
  sprint: '#ef4444',      // 红色
}

/** 试卷状态 → 中文 */
export const PAPER_STATUS_LABELS = {
  draft: '待作答',
  in_progress: '作答中',
  reviewing: '批改中',
  graded: '已批改',
  grading_error: '批改未完成·待复核',
}

/**
 * 批改失败原因码（ST-AUD-020）
 * AI_UNAVAILABLE   — AI 评委不可用（超时/401/网络/后端报错）
 * INVALID_AI_RESULT — AI 返回的评分结构不可信（缺题、多题、重复、越界、非数字）
 * INTERNAL_ERROR    — 批改流程自身异常
 */
export const GRADING_ERROR_CODES = {
  AI_UNAVAILABLE: 'AI_UNAVAILABLE',
  INVALID_AI_RESULT: 'INVALID_AI_RESULT',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
}

export function validateGeneratedExamQuestions(questions, expectedCount) {
  if (!Array.isArray(questions) || questions.length !== expectedCount) return false
  const seen = new Set()
  return questions.every((question, position) => {
    if (!question || typeof question !== 'object' || Array.isArray(question)) return false
    if (!Number.isInteger(question.index) || question.index !== position + 1 || seen.has(question.index)) return false
    seen.add(question.index)
    if (!['choice', 'fill', 'essay'].includes(question.questionType)) return false
    if (typeof question.questionText !== 'string' || !question.questionText.trim()) return false
    if (typeof question.correctAnswer !== 'string' || !question.correctAnswer.trim()) return false
    if (typeof question.explanation !== 'string' || !Array.isArray(question.tags) || question.tags.some(tag => typeof tag !== 'string')) return false
    if (!['easy', 'medium', 'hard'].includes(question.difficulty)) return false
    if (!['original', 'variant', 'new', 'comprehensive'].includes(question.sourceType)) return false
    if (typeof question.points !== 'number' || !Number.isFinite(question.points) || question.points <= 0 || question.points > 100) return false
    if (question.questionType === 'choice' && (!Array.isArray(question.options) || question.options.length < 2 ||
      question.options.some(option => typeof option !== 'string' || !option.trim()))) return false
    return true
  })
}

/**
 * 判分结果是否已确认（ST-AUD-020）
 *
 * 只有「已确认」的判分结果才允许进入派生学习状态（错题回写、掌握度、成就）。
 * 未确认 = 依赖不可靠的 AI 估分（失败兜底的一半分、越界被拒的分数等），
 * 这类结果只能作为参考分展示，且来源标记必须一路保留。
 * 历史数据没有 confirmed 字段，视为已确认（保持向后兼容）。
 */
export function isConfirmedGradingResult(gr) {
  if (!gr) return false
  if (gr.confirmed === false) return false
  if (gr.needsReview === true) return false
  return true
}

/**
 * 校验 AI 评分结果（ST-AUD-020）
 * 题号必须在试卷内、不能重复、不能漏题，分数必须是 0..maxScore 的有限数。
 * @returns {{ok: true} | {ok: false, code: string, message: string}}
 */
function validateAiGradedResults(gradedResults, essayQuestions) {
  const invalid = (message) => ({ ok: false, code: GRADING_ERROR_CODES.INVALID_AI_RESULT, message })
  if (!Array.isArray(gradedResults)) return invalid('AI 未返回 gradedResults 数组')

  const questionByIndex = new Map(essayQuestions.map(q => [q.index, q]))
  const seen = new Set()
  for (const gr of gradedResults) {
    if (!gr || typeof gr !== 'object') return invalid('AI 返回了无效的评分项')
    const idx = gr.questionIndex
    const question = questionByIndex.get(idx)
    if (!question) return invalid(`AI 返回了试卷中不存在的题号 ${String(idx)}`)
    if (seen.has(idx)) return invalid(`AI 对第 ${idx} 题重复评分`)
    seen.add(idx)
    const maxScore = question.points || DEFAULT_QUESTION_POINTS
    if (typeof gr.score !== 'number' || !Number.isFinite(gr.score)) {
      return invalid(`AI 对第 ${idx} 题的分数不是有效数字`)
    }
    if (gr.score < 0 || gr.score > maxScore) {
      return invalid(`AI 对第 ${idx} 题的分数 ${gr.score} 超出 0~${maxScore} 范围`)
    }
  }
  if (seen.size !== essayQuestions.length) {
    return invalid(`AI 漏评：解答题 ${essayQuestions.length} 题，实际返回 ${seen.size} 题`)
  }
  return { ok: true }
}

/** 判分结果指纹 — 用于掌握度等派生写入的幂等判断 */
function gradingFingerprint(results) {
  return results
    .map(gr => `${gr.questionIndex}|${gr.isCorrect ? 1 : 0}|${gr.score}|${gr.studentAnswer ?? ''}`)
    .sort()
    .join(';')
}

/**
 * 客观题前端判分
 * @param {string} questionType - choice | fill | essay
 * @param {string} correctAnswer - 正确答案
 * @param {string} studentAnswer - 学生答案
 * @returns {boolean}
 */
function gradeObjectiveQuestion(questionType, correctAnswer, studentAnswer) {
  if (!studentAnswer || !correctAnswer) return false
  if (questionType === 'choice') {
    // 选择题：比较选项字母（A/B/C/D），忽略大小写和空格
    const normCorrect = correctAnswer.trim().toUpperCase().charAt(0)
    const normStudent = studentAnswer.trim().toUpperCase().charAt(0)
    return normCorrect === normStudent
  }
  if (questionType === 'fill') {
    // 填空题：trim 后比较，忽略大小写
    return correctAnswer.trim().toLowerCase() === studentAnswer.trim().toLowerCase()
  }
  // essay 题不在这里判
  return false
}

export const createExamPaperSlice = (set, get) => ({
  // ==================== State ====================
  examPapers: [],
  examPapersPagination: {
    currentPage: 1,
    pageSize: 30,
    totalCount: 0,
    hasMore: false,
  },
  examPaperSummary: { totalCount: 0, gradedCount: 0, pendingCount: 0, avgScoreRate: 0, thisWeekCompleted: 0 },
  examPaperSummaryStatus: 'idle',
  examPaperSummaryError: null,
  pendingExamRequests: [],
  examPaperGenerating: false,
  examPaperGrading: false,
  dailyGenerateCount: loadDataSync('smartstudy_daily_generate_count') || 0,
  dailyGenerateDate: loadDataSync('smartstudy_daily_generate_date') || '',

  // ==================== CRUD Actions ====================

  /** 新增试卷记录（双写 Zustand + localStorage + Dexie） */
  addExamPaper: (data) => {
    const now = new Date().toISOString()
    const newRecord = {
      id: data.id || generateId(),
      examId: data.examId || null,
      name: data.name || `${PAPER_TYPE_LABELS[data.paperType] || '试卷'} - ${new Date().toLocaleDateString('zh-CN')}`,
      paperType: data.paperType || 'basic',
      subject: data.subject || '',
      questions: (data.questions || []).map(q => ({ ...q, knowledgePointIds: q.knowledgePointIds || [] })),
      answers: data.answers || {},
      score: data.score ?? null,
      totalScore: data.totalScore || 0,
      gradedResults: data.gradedResults || [],
      status: data.status || 'draft',
      generatedAt: data.generatedAt || now,
      startedAt: data.startedAt || null,
      completedAt: data.completedAt || null,
      gradedAt: data.gradedAt || null,
      timeSpent: data.timeSpent ?? null,
      sourceConfig: data.sourceConfig || { wrongAnswerIds: [], questionCount: 0, difficulty: 'medium' },
    }
    const updatedList = [...get().examPapers, newRecord]
    set({ examPapers: updatedList })
    db.examPapers.put(newRecord).catch(err => console.warn('[DB] examPapers.put 失败:', err))
    return newRecord
  },

  /** 更新试卷 */
  updateExamPaper: (id, updates) => {
    const updatedList = get().examPapers.map(item =>
      item.id === id ? { ...item, ...updates } : item
    )
    set({ examPapers: updatedList })
    db.examPapers.update(id, updates).catch(err => console.warn('[DB] examPapers.update 失败:', err))
  },

  /** 删除试卷 */
  deleteExamPaper: (id) => {
    const updatedList = get().examPapers.filter(item => item.id !== id)
    set({ examPapers: updatedList })
    db.examPapers.delete(id).catch(err => console.warn('[DB] examPapers.delete 失败:', err))
  },

  /** 按 ID 查询 */
  getExamPaperById: (id) => {
    return get().examPapers.find(item => item.id === id) || null
  },

  /** 按考试查询 */
  getExamPapersByExam: (examId) => {
    return get().examPapers.filter(item => item.examId === examId)
  },

  /** 按状态查询 */
  getExamPapersByStatus: (status) => {
    return get().examPapers.filter(item => item.status === status)
  },

  /** 按科目查询 */
  getExamPapersBySubject: (subject) => {
    return get().examPapers.filter(item => item.subject === subject)
  },

  // ==================== 生成试卷 ====================

  /** 检查每日生成限制 */
  checkDailyLimit: () => {
    get()._resetDailyCountIfNeeded()
    const count = get().dailyGenerateCount
    return count < DAILY_GENERATE_LIMIT
  },

  /** 跨天重置每日计数 */
  _resetDailyCountIfNeeded: () => {
    const today = toLocalDateKey()
    if (get().dailyGenerateDate !== today) {
      set({ dailyGenerateCount: 0, dailyGenerateDate: today })
      saveDataSync('smartstudy_daily_generate_count', 0)
      saveDataSync('smartstudy_daily_generate_date', today)
    }
  },

  /**
   * 生成试卷 — 调用后端 AI 接口
   * @param {Object} config - { examId, paperType, subject, questionCount, wrongAnswerIds }
   * @returns {Promise<Object|null>} 试卷记录
   */
  generateExamPaper: async (config) => {
    const { examId = null, paperType = 'basic', subject = '', questionCount = 10, wrongAnswerIds = [] } = config

    // 检查每日限制
    get()._resetDailyCountIfNeeded()
    if (!get().checkDailyLimit()) {
      console.warn('[ExamPaper] 今日生成次数已达上限')
      // 加入离线队列
      get().addPendingExamRequest(config)
      return null
    }

    set({ examPaperGenerating: true })

    try {
      // 读取错题库素材
      const wrongAnswers = wrongAnswerIds.length > 0
        ? get().wrongAnswers.filter(w => wrongAnswerIds.includes(w.id))
        : get().wrongAnswers.filter(w => w.subject === subject).slice(0, 15)

      // 提取知识点
      const knowledgePoints = [...new Set(wrongAnswers.flatMap(w => w.tags || []))].slice(0, 20)

      // 获取考试名称
      const exam = examId ? get().exams.find(e => e.id === examId) : null
      const examName = exam ? exam.name : ''

      const { default: aiClient } = await import('../../services/aiClient.js')
      const result = await aiClient.generateExam({
        paperType,
        subject,
        questionCount,
        wrongAnswers: wrongAnswers.map(w => ({
          questionType: w.questionType,
          questionText: w.questionText,
          options: w.options,
          correctAnswer: w.correctAnswer,
          tags: w.tags,
        })),
        knowledgePoints,
        examName,
      })

      if (!result.success || !result.data || !result.data.questions) {
        throw new Error(result.error || 'AI 生成试卷失败')
      }
      const expectedCount = Math.min(Math.max(Number(questionCount) || 10, 5), 30)
      if (!validateGeneratedExamQuestions(result.data.questions, expectedCount)) {
        throw new Error('AI 返回的试卷结构无效，未保存试卷，请重试')
      }

      // 计算总分
      const totalScore = result.data.questions.reduce((sum, q) => sum + (q.points || DEFAULT_QUESTION_POINTS), 0)

      // 创建试卷记录
      const paper = get().addExamPaper({
        examId,
        name: `${PAPER_TYPE_LABELS[paperType] || '试卷'} - ${subject || '综合'} - ${new Date().toLocaleDateString('zh-CN')}`,
        paperType,
        subject,
        questions: result.data.questions,
        totalScore,
        status: 'draft',
        sourceConfig: {
          wrongAnswerIds,
          questionCount,
          difficulty: paperType,
        },
      })

      // 更新每日计数
      const newCount = get().dailyGenerateCount + 1
      set({ dailyGenerateCount: newCount })
      saveDataSync('smartstudy_daily_generate_count', newCount)

      // 注册题目中的标签
      const allTags = new Set()
      result.data.questions.forEach(q => {
        (q.tags || []).forEach(t => allTags.add(t))
      })
      if (allTags.size > 0) {
        get().ensureTagsExist([...allTags])
      }

      return paper
    } catch (err) {
      console.error('[ExamPaper] generateExamPaper 失败:', err)
      // 离线时加入队列
      get().addPendingExamRequest(config)
      throw err
    } finally {
      set({ examPaperGenerating: false })
    }
  },

  // ==================== 作答 & 批改 ====================

  /** 开始作答 */
  startExamPaper: (id) => {
    get().updateExamPaper(id, {
      status: 'in_progress',
      startedAt: new Date().toISOString(),
    })
  },

  /**
   * 提交试卷 — 设置状态后触发批改
   * @param {string} id - 试卷ID
   * @param {Object} answers - { [questionIndex]: '学生答案' }
   */
  submitExamPaper: async (id, answers) => {
    get().updateExamPaper(id, {
      status: 'reviewing',
      completedAt: new Date().toISOString(),
      answers,
    })

    // 计算用时
    const paper = get().getExamPaperById(id)
    if (paper && paper.startedAt) {
      const timeSpent = Math.round((new Date() - new Date(paper.startedAt)) / 1000)
      get().updateExamPaper(id, { timeSpent })
    }

    // 触发批改
    await get().gradeExamPaper(id)
  },

  /**
   * 批改试卷 — 客观题前端判分 + 解答题后端 AI 评分
   * 编排：前端判分 → AI评分（含结果校验）→ writeBackWrongAnswers → updateMasteryFromExam → checkAchievements
   *
   * ST-AUD-020：AI 失败或返回不可信结果时，试卷进入 grading_error（待人工复核），
   * 绝不伪装成 graded，也不写回错题/更新掌握度/触发成就；
   * 已经确定的客观题成绩保留，解答题只留「未确认参考分」供展示。
   */
  gradeExamPaper: async (id) => {
    set({ examPaperGrading: true })
    try {
      const paper = get().getExamPaperById(id)
      if (!paper) {
        console.warn('[ExamPaper] gradeExamPaper: 找不到试卷', id)
        return
      }

      const questions = paper.questions || []
      const answers = paper.answers || {}

      // 1. 客观题前端判分（choice / fill）——结果确定，无条件保留
      const objectiveResults = []
      const essayQuestions = []
      questions.forEach(q => {
        const studentAnswer = answers[q.index] || ''
        if (q.questionType === 'choice' || q.questionType === 'fill') {
          const isCorrect = gradeObjectiveQuestion(q.questionType, q.correctAnswer, studentAnswer)
          objectiveResults.push({
            questionIndex: q.index,
            questionType: q.questionType,
            isCorrect,
            score: isCorrect ? (q.points || DEFAULT_QUESTION_POINTS) : 0,
            maxScore: q.points || DEFAULT_QUESTION_POINTS,
            studentAnswer,
            correctAnswer: q.correctAnswer,
            aiFeedback: '',
            source: 'objective',
            confirmed: true,
          })
        } else if (q.questionType === 'essay') {
          essayQuestions.push(q)
        }
      })

      // 2. 解答题后端 AI 评分（失败/结果不可信 → failure，不静默接受）
      let failure = null
      const essayResults = []
      if (essayQuestions.length > 0) {
        try {
          const { default: aiClient } = await import('../../services/aiClient.js')
          const result = await aiClient.gradeExam({
            questions: essayQuestions.map(q => ({
              index: q.index,
              questionText: q.questionText,
              correctAnswer: q.correctAnswer,
              points: q.points || DEFAULT_QUESTION_POINTS,
            })),
            answers: essayQuestions.reduce((acc, q) => {
              acc[q.index] = answers[q.index] || ''
              return acc
            }, {}),
          })

          if (!result || !result.success || !result.data) {
            failure = {
              code: GRADING_ERROR_CODES.AI_UNAVAILABLE,
              message: (result && result.error) || 'AI 评分失败',
            }
          } else {
            const check = validateAiGradedResults(result.data.gradedResults, essayQuestions)
            if (!check.ok) {
              failure = { code: check.code, message: check.message }
            } else {
              result.data.gradedResults.forEach(gr => {
                const question = essayQuestions.find(q => q.index === gr.questionIndex)
                essayResults.push({
                  questionIndex: gr.questionIndex,
                  questionType: 'essay',
                  isCorrect: gr.isCorrect === true,
                  score: gr.score,
                  maxScore: question?.points || DEFAULT_QUESTION_POINTS,
                  studentAnswer: answers[gr.questionIndex] || '',
                  correctAnswer: question?.correctAnswer || '',
                  aiFeedback: gr.aiFeedback || '',
                  isReferenceScore: true,
                  confirmed: true,
                  source: 'ai',
                })
              })
            }
          }
        } catch (err) {
          console.error('[ExamPaper] AI 评分失败:', err)
          failure = {
            code: GRADING_ERROR_CODES.AI_UNAVAILABLE,
            message: err?.message || 'AI 评分请求失败',
          }
        }
      }

      // 3a. AI 不可用 / 结果不可信 → grading_error，且不产生任何派生学习状态
      if (failure) {
        const referenceResults = essayQuestions.map(q => {
          const studentAnswer = answers[q.index] || ''
          const hasAnswer = studentAnswer.trim().length > 0
          const isUnavailable = failure.code === GRADING_ERROR_CODES.AI_UNAVAILABLE
          return {
            questionIndex: q.index,
            questionType: 'essay',
            isCorrect: false,
            // 非空作答给一半分仅作展示用参考分，未确认、不计入成绩与学习记录
            score: hasAnswer ? Math.round((q.points || DEFAULT_QUESTION_POINTS) * 0.5) : 0,
            maxScore: q.points || DEFAULT_QUESTION_POINTS,
            studentAnswer,
            correctAnswer: q.correctAnswer,
            aiFeedback: isUnavailable
              ? 'AI 评分暂时不可用，默认给一半参考分（未确认，不计入学习记录）'
              : `AI 评分结果无效：${failure.message}（未确认参考分，待人工复核）`,
            isReferenceScore: true,
            confirmed: false,
            needsReview: true,
            source: isUnavailable ? 'ai_unavailable_estimate' : 'invalid_ai_result',
          }
        })

        const gradedResults = [...objectiveResults, ...referenceResults]
        const objectiveScore = objectiveResults.reduce((sum, gr) => sum + (gr.score || 0), 0)
        const referenceScore = gradedResults.reduce((sum, gr) => sum + (gr.score || 0), 0)
        const gradingError = { ...failure, at: new Date().toISOString() }

        get().updateExamPaper(id, {
          status: 'grading_error',
          requiresReview: true,
          gradingError,
          score: objectiveScore,          // 只计已确认的客观题成绩
          referenceScore,                 // 含未确认估分，仅供展示
          gradedResults,
          gradedAt: null,
        })

        if (get().triggerDebouncedSync) get().triggerDebouncedSync()

        return {
          success: false,
          status: 'grading_error',
          gradingError,
          totalScore: objectiveScore,
          objectiveScore,
          referenceScore,
          correctCount: objectiveResults.filter(gr => gr.isCorrect).length,
          wrongCount: objectiveResults.filter(gr => !gr.isCorrect).length,
          gradedResults,
        }
      }

      // 3b. 全部确认 → 正常的已批改链路
      const gradedResults = [...objectiveResults, ...essayResults]
      const totalScore = gradedResults.reduce((sum, gr) => sum + (gr.score || 0), 0)
      const correctCount = gradedResults.filter(gr => gr.isCorrect).length
      const wrongCount = gradedResults.length - correctCount

      // 4. 更新试卷记录
      get().updateExamPaper(id, {
        status: 'graded',
        score: totalScore,
        referenceScore: null,
        requiresReview: false,
        gradingError: null,
        gradedResults,
        gradedAt: new Date().toISOString(),
      })

      // 5. 错题回写
      get().writeBackWrongAnswers(id)

      // 6. 掌握度更新
      get().updateMasteryFromExam(id)

      // 7. 检查成就
      setTimeout(() => get().checkAchievements(), 200)

      // 8. 触发云同步
      if (get().triggerDebouncedSync) get().triggerDebouncedSync()

      return { success: true, status: 'graded', totalScore, correctCount, wrongCount, gradedResults }
    } catch (err) {
      console.error('[ExamPaper] gradeExamPaper 失败:', err)
      // ST-AUD-020：批改流程自身异常时也不能伪装成 graded，
      // 置为待人工复核且同样不产生派生学习状态
      get().updateExamPaper(id, {
        status: 'grading_error',
        requiresReview: true,
        gradingError: {
          code: GRADING_ERROR_CODES.INTERNAL_ERROR,
          message: err?.message || '批改过程异常',
          at: new Date().toISOString(),
        },
        gradedAt: null,
      })
    } finally {
      set({ examPaperGrading: false })
    }
  },

  /**
   * 错题回写 — 遍历做错题目，调用 addWrongAnswer
   *
   * ST-AUD-020：
   *  - 只有「已确认」的判分结果才进入错题库，未确认的 AI 估分一律跳过
   *    （否则未经确认的参考分会冒充 confidence=1.0/reviewed=true 推进复习计划）
   *  - 幂等：同一份试卷的同一道题已回写过就不再重复写入
   * @param {string} paperId - 试卷ID
   */
  writeBackWrongAnswers: (paperId) => {
    const paper = get().getExamPaperById(paperId)
    if (!paper || !paper.gradedResults) return

    const confirmedResults = paper.gradedResults.filter(isConfirmedGradingResult)
    if (confirmedResults.length === 0) return

    const questions = paper.questions || []
    const writtenInThisPass = new Set()

    confirmedResults.forEach(gr => {
      if (gr.isCorrect) return
      const question = questions.find(q => q.index === gr.questionIndex)
      if (!question) return
      // 幂等：同一道题（同试卷 + 同题干）只回写一次
      const alreadyWritten = writtenInThisPass.has(question.questionText)
        || get().wrongAnswers.some(w => w.sourcePaperId === paperId && w.questionText === question.questionText)
      if (alreadyWritten) return
      writtenInThisPass.add(question.questionText)

      get().addWrongAnswer({
        subject: paper.subject,
        questionType: question.questionType,
        questionText: question.questionText,
        options: question.options || [],
        studentAnswer: gr.studentAnswer || '',
        correctAnswer: question.correctAnswer || gr.correctAnswer || '',
        isCorrect: false,
        explanation: question.explanation || '',
        tags: question.tags || [],
        confidence: 1.0,
        reviewed: true,
        sourceType: 'exam_paper',
        sourcePaperId: paperId,
      })
    })
  },

  /**
   * 掌握度更新 — 遍历批改结果，正确+5%/错误-10%/首次答对未学习设40%
   * 通过更新关联闪卡的 correctCount 和 intervalLevel 来间接影响掌握度
   * （掌握度 = correctRatio*0.4 + levelRatio*0.6，其中 ratio = value/5）
   *
   * ST-AUD-020：
   *  - 只有「已确认」的判分结果参与统计（未确认估分不推进掌握度）
   *  - 幂等：同一份判分结果只应用一次增量（重试不叠加）
   * @param {string} paperId - 试卷ID
   */
  updateMasteryFromExam: (paperId) => {
    const paper = get().getExamPaperById(paperId)
    if (!paper || !paper.gradedResults) return

    const confirmedResults = paper.gradedResults.filter(isConfirmedGradingResult)
    if (confirmedResults.length === 0) return

    const fingerprint = gradingFingerprint(confirmedResults)
    if (paper.masterySyncKey === fingerprint) return

    const questions = paper.questions || []
    // 按 tag 统计正确率
    const tagStats = {}
    confirmedResults.forEach(gr => {
      const question = questions.find(q => q.index === gr.questionIndex)
      if (!question) return
      ;(question.tags || []).forEach(tag => {
        if (!tagStats[tag]) tagStats[tag] = { correct: 0, total: 0 }
        tagStats[tag].total++
        if (gr.isCorrect) tagStats[tag].correct++
      })
    })

    // 更新相关闪卡的复习状态（通过 tag 关联）
    // 正确 → correctCount+1, intervalLevel+1（间接提升掌握度约+5%~12%）
    // 错误 → intervalLevel-1（间接降低掌握度约-12%）
    // 首次答对未学习(correctCount==0 && intervalLevel==0) → 设 correctCount=2, intervalLevel=2（≈40%）
    Object.entries(tagStats).forEach(([tag, stats]) => {
      const rate = stats.total > 0 ? stats.correct / stats.total : 0
      // 找到这个 tag 相关的闪卡
      const relatedCards = get().flashcards.filter(c => (c.tags || []).includes(tag))
      relatedCards.forEach(card => {
        const currentCorrect = card.correctCount || 0
        const currentLevel = card.intervalLevel || 0

        if (currentCorrect === 0 && currentLevel === 0 && rate > 0) {
          // 首次答对未学习：设 40%（correctCount=2, intervalLevel=2 → 0.4*0.4+0.6*0.4 = 0.40）
          get().updateFlashcard(card.id, { correctCount: 2, intervalLevel: 2 })
        } else if (rate >= 0.5) {
          // 正确率 ≥50%：+5%（增加 correctCount 和 intervalLevel）
          get().updateFlashcard(card.id, {
            correctCount: currentCorrect + 1,
            intervalLevel: Math.min(5, currentLevel + 1),
          })
        } else {
          // 正确率 <50%：-10%（降低 intervalLevel）
          get().updateFlashcard(card.id, {
            intervalLevel: Math.max(0, currentLevel - 1),
          })
        }
      })
    })

    // ST-P0-04b：把每题已确认的 isCorrect 接进 BKT 主链路。
    // 只认 isConfirmedGradingResult 的结果；未评分 / 评分失败 / needsReview 一律不写。
    // 轮次用「试卷 id + 判分指纹」：同一份判分结果重复批改 → eventId 不变 → 不二次推进。
    if (typeof get().recordConfirmedAnswer === 'function') {
      const entries = confirmedResults.map(gr => {
        const question = questions.find(q => q.index === gr.questionIndex)
        return {
          source: 'examPaper',
          itemId: `${paperId}:q${gr.questionIndex}`,
          round: `${paperId}:${fingerprint}`,
          isCorrect: gr.isCorrect === true ? true : gr.isCorrect === false ? false : null,
          knowledgePointIds: question?.knowledgePointIds || [],
        }
      })
      if (entries.length > 0) get().recordConfirmedAnswer(entries)
    }

    // 记录已应用增量，保证同一份判分结果重复批改时不叠加（幂等）
    get().updateExamPaper(paperId, {
      masterySyncKey: fingerprint,
      masterySyncAt: new Date().toISOString(),
    })
  },

  // ==================== 考试计划 ====================

  /**
   * 生成考试计划 — 纯计算，根据 examDate 倒推
   * >=14天→basic, 7-14天→reinforce, 3-7天→sprint, <3天→无建议
   * @param {string} examId - 考试ID
   * @returns {Array} 计划数组
   */
  generateExamPlan: (examId) => {
    const exam = get().exams.find(e => e.id === examId)
    if (!exam) return []

    const now = new Date()
    now.setHours(0, 0, 0, 0)
    const examDate = parseLocalDate(exam.examDate)
    examDate.setHours(0, 0, 0, 0)
    const daysLeft = Math.round((examDate - now) / 86400000)

    const existingPapers = get().getExamPapersByExam(examId)
    const plan = []

    if (daysLeft > 14) {
      plan.push({
        paperType: 'basic',
        suggestedDate: toLocalDateKey(new Date(Date.now() + 14 * 86400000)),
        daysLeft,
        hasExistingPaper: existingPapers.some(p => p.paperType === 'basic'),
      })
    }
    if (daysLeft > 7 && daysLeft <= 14) {
      plan.push({
        paperType: 'reinforce',
        suggestedDate: toLocalDateKey(new Date(Date.now() + 7 * 86400000)),
        daysLeft,
        hasExistingPaper: existingPapers.some(p => p.paperType === 'reinforce'),
      })
    }
    if (daysLeft > 3 && daysLeft <= 7) {
      plan.push({
        paperType: 'sprint',
        suggestedDate: toLocalDateKey(new Date(Date.now() + 3 * 86400000)),
        daysLeft,
        hasExistingPaper: existingPapers.some(p => p.paperType === 'sprint'),
      })
    }
    if (daysLeft < 3) {
      // 临近考试，不建议新生成
      plan.push({
        paperType: 'sprint',
        suggestedDate: null,
        daysLeft,
        hasExistingPaper: existingPapers.some(p => p.paperType === 'sprint'),
        message: '考试临近，建议复习已有试卷',
      })
    }

    return plan
  },

  /**
   * 自动生成当前阶段试卷
   * @param {string} examId - 考试ID
   */
  autoGenerateForExam: async (examId) => {
    const plan = get().generateExamPlan(examId)
    const exam = get().exams.find(e => e.id === examId)
    if (!exam) return null

    // 找到第一个未生成的计划项
    const todoItem = plan.find(p => !p.hasExistingPaper && p.suggestedDate)
    if (!todoItem) {
      console.log('[ExamPaper] 当前阶段试卷已存在或无需生成')
      return null
    }

    // 获取该科目错题
    const subjectWrongAnswers = get().wrongAnswers.filter(w => w.subject === exam.subject)
    const wrongAnswerIds = subjectWrongAnswers.slice(0, 20).map(w => w.id)

    return get().generateExamPaper({
      examId,
      paperType: todoItem.paperType,
      subject: exam.subject,
      questionCount: 10,
      wrongAnswerIds,
    })
  },

  // ==================== 离线队列 ====================

  /** 添加离线试卷生成请求 */
  addPendingExamRequest: (config) => {
    const record = {
      id: generateId(),
      config,
      createdAt: new Date().toISOString(),
    }
    const updatedList = [...get().pendingExamRequests, record]
    set({ pendingExamRequests: updatedList })
    saveDataSync(STORAGE_KEYS.PENDING_EXAM_REQUESTS, updatedList)
    db.pendingExamRequests.put(record).catch(err => console.warn('[DB] pendingExamRequests.put 失败:', err))
    return record
  },

  /** 处理离线队列 — 联网重试 */
  processPendingExamRequests: async () => {
    const pending = [...get().pendingExamRequests]
    if (pending.length === 0) {
      return { success: true, processed: 0 }
    }

    let processedCount = 0
    const errors = []

    for (const item of pending) {
      try {
        await get().generateExamPaper(item.config)
        // 成功后移除
        const updatedList = get().pendingExamRequests.filter(p => p.id !== item.id)
        set({ pendingExamRequests: updatedList })
        saveDataSync(STORAGE_KEYS.PENDING_EXAM_REQUESTS, updatedList)
        db.pendingExamRequests.delete(item.id).catch(() => {})
        processedCount++
      } catch (err) {
        console.error('[ExamPaper] processPendingExamRequests 失败:', err)
        errors.push({ id: item.id, error: err.message })
      }
    }

    return {
      success: errors.length === 0,
      processed: processedCount,
      errors: errors.length > 0 ? errors : undefined,
    }
  },

  // ==================== 从 IndexedDB 加载 ====================

  /** 从 Dexie 加载试卷数据到 state（分页，首次最多 30 条） */
  loadExamPapersFromDB: async () => {
    try {
      const pageSize = 30
      const totalCount = await db.examPapers.count()
      const examPapers = await db.examPapers
        .orderBy('generatedAt')
        .reverse()
        .limit(pageSize)
        .toArray()
      const pendingExamRequests = await db.pendingExamRequests.toArray()
      set({
        examPapers: examPapers.length > 0 ? examPapers : (loadDataSync(STORAGE_KEYS.EXAM_PAPERS) || []),
        examPapersPagination: {
          currentPage: 1,
          pageSize,
          totalCount,
          hasMore: totalCount > pageSize,
        },
        pendingExamRequests: pendingExamRequests.length > 0 ? pendingExamRequests : (loadDataSync(STORAGE_KEYS.PENDING_EXAM_REQUESTS) || []),
      })
      return { success: true, source: 'indexedDB' }
    } catch (err) {
      console.warn('[DB] loadExamPapersFromDB 失败:', err)
      set({
        examPapers: loadDataSync(STORAGE_KEYS.EXAM_PAPERS) || [],
        pendingExamRequests: loadDataSync(STORAGE_KEYS.PENDING_EXAM_REQUESTS) || [],
      })
      return { success: true, source: 'fallback' }
    }
  },

  /** 加载更多试卷 */
  loadMoreExamPapers: async () => {
    const pagination = get().examPapersPagination || { currentPage: 1, pageSize: 30, totalCount: 0, hasMore: false }
    if (!pagination.hasMore) return { success: false, error: '无更多数据' }
    const nextPage = pagination.currentPage + 1
    const pageSize = pagination.pageSize || 30
    const existing = get().examPapers
    const existingIds = new Set(existing.map(p => p.id))
    try {
      const more = await db.examPapers
        .orderBy('generatedAt')
        .reverse()
        .offset((nextPage - 1) * pageSize)
        .limit(pageSize)
        .toArray()
      const newItems = more.filter(p => !existingIds.has(p.id))
      set({
        examPapers: [...existing, ...newItems],
        examPapersPagination: {
          ...pagination,
          currentPage: nextPage,
          hasMore: (nextPage * pageSize) < pagination.totalCount,
        },
      })
      return { success: true, count: newItems.length }
    } catch (err) {
      console.warn('[DB] loadMoreExamPapers 失败:', err)
      return { success: false, error: err.message }
    }
  },

  /** 重新加载试卷 */
  reloadExamPapers: async () => {
    try {
      const pageSize = 30
      const totalCount = await db.examPapers.count()
      const examPapers = await db.examPapers
        .orderBy('generatedAt')
        .reverse()
        .limit(pageSize)
        .toArray()
      set({
        examPapers,
        examPapersPagination: { currentPage: 1, pageSize, totalCount, hasMore: totalCount > pageSize },
      })
    } catch (err) {
      console.warn('[DB] reloadExamPapers 失败，保留旧列表:', err)
      // 保留旧列表
    }
  },

  /** 按主键从 IndexedDB 读取单张试卷（异常向上抛；真正不存在返回 null） */
  loadExamPaperById: async (id) => {
    const record = await db.examPapers.get(id)
    if (record) {
      // 按 ID 合并进 Store（数据库版本覆盖旧值，不重复追加）
      const existing = get().examPapers
      const idx = existing.findIndex(p => p.id === id)
      if (idx >= 0) {
        const updated = [...existing]
        updated[idx] = record
        set({ examPapers: updated })
      } else {
        set({ examPapers: [...existing, record] })
      }
    }
    return record || null
  },

  /** 从数据库获取试卷全量统计摘要 */
  loadExamPaperSummaryFromDB: async () => {
    const all = await db.examPapers.toArray()
    const now = new Date()
    const oneWeekAgo = new Date(now.getTime() - 7 * 86400000).toISOString()
    const graded = all.filter(p => p.status === 'graded')
    const avgScoreRate = graded.length > 0
      ? Math.round(graded.reduce((sum, p) => sum + (p.totalScore > 0 ? (p.score / p.totalScore) : 0), 0) / graded.length * 100)
      : 0
    const summary = {
      totalCount: all.length,
      gradedCount: graded.length,
      pendingCount: all.filter(p => p.status === 'draft' || p.status === 'in_progress').length,
      avgScoreRate,
      thisWeekCompleted: graded.filter(p => p.completedAt && p.completedAt >= oneWeekAgo).length,
    }
    set({
      examPaperSummary: summary,
      examPaperSummaryStatus: 'loaded',
      examPaperSummaryError: null,
    })
    return { success: true, source: 'indexedDB', summary }
  },

  // ==================== 统计辅助 ====================

  /** 获取试卷统计数据 */
  getExamPaperStats: () => {
    const all = get().examPapers
    const graded = all.filter(p => p.status === 'graded')
    const avgScore = graded.length > 0
      ? Math.round(graded.reduce((sum, p) => sum + (p.score / p.totalScore || 0), 0) / graded.length * 100)
      : 0

    const now = new Date()
    const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()
    const thisWeekCompleted = graded.filter(p => p.completedAt && p.completedAt >= oneWeekAgo).length

    return {
      total: all.length,
      graded: graded.length,
      pending: all.filter(p => p.status === 'draft' || p.status === 'in_progress').length,
      avgScoreRate: avgScore,
      thisWeekCompleted,
    }
  },

  /** 导出常量（供组件使用） */
  _paperTypeLabels: PAPER_TYPE_LABELS,
  _paperTypeColors: PAPER_TYPE_COLORS,
  _paperStatusLabels: PAPER_STATUS_LABELS,
})
