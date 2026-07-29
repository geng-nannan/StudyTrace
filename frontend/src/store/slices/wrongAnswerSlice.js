/**
 * WrongAnswer Slice — 错题管理
 * 包含：wrongAnswers[], pendingImages[], scanningStatus, wrongAnswerReviewLog[]
 * 及 FSRS-5 错题复习闭环（排期复习 + 毕业机制）
 * 双重写入：Zustand state + Dexie IndexedDB
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { fsrsSchedule, getFSRSStatus } from '../../utils/fsrs.js'
import { generateId } from '../../utils/id.js'
import { deriveWrongAnswerStatus, transitionWrongAnswerStatus, TRANSITION_EVENTS, MASTERY_CONSECUTIVE_THRESHOLD } from '../../domain/wrongAnswerStatus.js'

export const createWrongAnswerSlice = (set, get) => ({
  // ==================== State ====================
  wrongAnswers: loadDataSync(STORAGE_KEYS.WRONG_ANSWERS) || [],
  pendingImages: loadDataSync(STORAGE_KEYS.PENDING_IMAGES) || [],
  wrongAnswerReviewLog: [],   // 错题复习日志（仅存于内存+localStorage，不通过INDEXEDDB）
  scanningStatus: {
    isScanning: false,
    progress: '',
    lastResult: null,
    error: null,
  },

  // ==================== Actions ====================

  /** 新增单条错题（AI 识别完成后调用） */
  addWrongAnswer: (data) => {
    const now = new Date().toISOString()
    const newRecord = {
      id: generateId(),
      subject: data.subject || '',
      questionType: data.questionType || 'choice',
      questionText: data.questionText || '',
      options: data.options || [],
      studentAnswer: data.studentAnswer || '',
      correctAnswer: data.correctAnswer || '',
      isCorrect: data.isCorrect ?? false,
      explanation: data.explanation || '',
      status: data.status || null,
      tags: data.tags || [],
      knowledgePointIds: data.knowledgePointIds || [],
      sourceName: data.sourceName || '',           // e.g. "期中考试卷"
      sourceDate: data.sourceDate || null,         // ISO date
      pageNumber: data.pageNumber || null,
      questionNumber: data.questionNumber || null,
      correctionText: data.correctionText || '',    // 订正文字
      correctionSteps: data.correctionSteps || [],  // 订正步骤 ['step1', ...]
      attempts: data.attempts || [],                 // 重做记录数组
      recurrenceCount: data.recurrenceCount || 0,
      lastAttemptAt: data.lastAttemptAt || null,
      masteredAt: data.masteredAt || null,          // 掌握时间
      variantPracticeIds: data.variantPracticeIds || [],
      confidence: data.confidence ?? 1.0,
      sourceImageId: data.sourceImageId || null,
      sourceBatchId: data.sourceBatchId || '',
      sourceType: data.sourceType || 'scan',         // 'scan' | 'exam_paper' | 'manual'
      sourcePaperId: data.sourcePaperId || null,     // 来源试卷 ID（sourceType='exam_paper' 时有值）
      flashcardId: null,
      captureSessionId: data.captureSessionId || null,
      errorType: data.errorType || null,  // Phase 4: 'concept'|'calculation'|'reading'|'forgetting'
      reviewed: data.reviewed ?? true,
      createdAt: now,
      updatedAt: now,
    }
    const updatedList = [...get().wrongAnswers, newRecord]
    set({ wrongAnswers: updatedList })
    saveDataSync(STORAGE_KEYS.WRONG_ANSWERS, updatedList)
    db.wrongAnswers.put(newRecord).catch(err => console.warn('[DB] wrongAnswers.put 失败:', err))
    // 互联升级钩子：注册新标签
    if (data.tags && data.tags.length > 0) {
      get().ensureTagsExist(data.tags)
    }
    return newRecord
  },

  /** 手动新增错题（不经过 AI 识别） */
  addManualWrongAnswer: (data) => {
    return get().addWrongAnswer({ ...data, sourceType: data.sourceType || 'manual' })
  },

  /** 创建草稿错题（状态 draft），防止同一 captureSessionId 重复创建 */
  createDraftWrongAnswer: (data) => {
    const existing = get().wrongAnswers
    const dup = data.captureSessionId
      ? existing.find(w => w.captureSessionId === data.captureSessionId)
      : null
    if (dup) return dup
    return get().addWrongAnswer({ ...data, reviewed: false, status: 'draft' })
  },

  /** 确认错题：draft → confirmed/corrected */
  confirmWrongAnswerEntry: (captureSessionId, updates) => {
    const list = get().wrongAnswers
    const idx = list.findIndex(w => w.captureSessionId === captureSessionId)
    if (idx === -1) return { success: false, error: '草稿未找到' }
    const wa = list[idx]
    const merged = { ...wa, ...updates, updatedAt: new Date().toISOString() }
    const result = transitionWrongAnswerStatus(merged, TRANSITION_EVENTS.CONFIRM)
    if (!result.success) return result
    const updatedList = [...list]
    updatedList[idx] = result.item
    set({ wrongAnswers: updatedList })
    saveDataSync(STORAGE_KEYS.WRONG_ANSWERS, updatedList)
    db.wrongAnswers.put(result.item).catch(err => console.warn('[DB] wrongAnswers.put 失败:', err))
    return result
  },

  /** 更新错题（编辑修正） */
  updateWrongAnswer: (id, updates) => {
    const updatedList = get().wrongAnswers.map(item =>
      item.id === id ? { ...item, ...updates, updatedAt: new Date().toISOString() } : item
    )
    set({ wrongAnswers: updatedList })
    saveDataSync(STORAGE_KEYS.WRONG_ANSWERS, updatedList)
    db.wrongAnswers.update(id, { ...updates, updatedAt: new Date().toISOString() })
      .catch(err => console.warn('[DB] wrongAnswers.update 失败:', err))
    // 标签联动
    if (updates.tags && updates.tags.length > 0) {
      get().ensureTagsExist(updates.tags)
    }
  },

  /** 记录错题重做 */
  recordReattempt: (id, attemptData) => {
    const item = get().wrongAnswers.find(w => w.id === id)
    if (!item) return null
    const { studentAnswer, isCorrect, timeTaken, rating, usedHint } = attemptData
    const now = new Date().toISOString()
    const attempt = {
      studentAnswer: studentAnswer || '',
      isCorrect: isCorrect ?? false,
      timeTaken: timeTaken || 0,
      rating: rating || null,
      usedHint: usedHint ?? false,
      attemptedAt: now,
    }
    const newAttempts = [...(item.attempts || []), attempt]
    const newRecurrenceCount = (item.recurrenceCount || 0) + 1
    const newCorrectCount = isCorrect && !usedHint
      ? (item.correctCount || 0) + 1
      : (item.correctCount || 0)
    get().updateWrongAnswer(id, {
      attempts: newAttempts,
      recurrenceCount: newRecurrenceCount,
      lastAttemptAt: now,
      correctCount: newCorrectCount,
    })
    return attempt
  },

  /** 提交错题复测结果（Review 会话专用入口，统一再次/困难/良好评级） */
  submitWrongAnswerReview: ({ wrongAnswerId, answerText, rating, reviewedAt, sessionId, itemId }) => {
    if (!wrongAnswerId || !answerText?.trim() || !['again', 'hard', 'good'].includes(rating)) {
      return { success: false, error: '参数校验失败：需要有效 wrongAnswerId、answerText、rating' }
    }
    const list = get().wrongAnswers
    const idx = list.findIndex(w => w.id === wrongAnswerId)
    if (idx === -1) return { success: false, error: '错题未找到' }
    const wa = list[idx]
    const status = deriveWrongAnswerStatus(wa)
    if (status !== 'corrected' && status !== 'reviewing') {
      return { success: false, error: `当前状态 ${status} 不允许复习` }
    }

    // 去重：同一 sessionId + itemId 不得重复写日志
    const log = get().wrongAnswerReviewLog || []
    const existingLog = log.find(l => l.sessionId === sessionId && l.itemId === itemId)
    if (existingLog) return { success: false, error: '该题目在本轮已提交，不可重复' }

    const now = new Date().toISOString()
    const prevConsec = wa.consecutiveCorrect ?? 0

    // rating 规则
    let nextConsec = prevConsec
    let nextReviewDate
    let graduated = wa.graduated ?? false
    let mastered = wa.mastered ?? false

    if (rating === 'again') {
      nextConsec = 0
      graduated = false
      mastered = false
      nextReviewDate = fsrsSchedule({ correct: false })
    } else if (rating === 'hard') {
      nextConsec = prevConsec + 0 // hard 不增加连续答对
      graduated = false
      mastered = false
      nextReviewDate = fsrsSchedule({ correct: true, intervalMultiplier: 0.5 })
    } else if (rating === 'good') {
      nextConsec = prevConsec + 1
      if (nextConsec >= MASTERY_CONSECUTIVE_THRESHOLD) {
        graduated = true
        mastered = true
        nextReviewDate = null
      } else {
        graduated = false
        mastered = false
        nextReviewDate = fsrsSchedule({ correct: true })
      }
    }

    // 写入日志
    const logEntry = {
      id: generateId(),
      wrongAnswerId,
      sessionId,
      itemId,
      answerText: answerText.trim(),
      rating,
      reviewedAt: reviewedAt || now,
      previousStatus: status,
      nextStatus: mastered ? 'mastered' : 'reviewing',
      nextReviewDate,
    }

    const updatedWA = {
      ...wa,
      consecutiveCorrect: nextConsec,
      graduated,
      mastered,
      masteredAt: mastered ? now : (wa.masteredAt || null),
      nextReviewDate,
      lastAttemptAt: now,
      updatedAt: now,
      reviewCount: (wa.reviewCount || 0) + 1,
    }
    updatedWA.status = deriveWrongAnswerStatus(updatedWA)

    const updatedList = [...list]
    updatedList[idx] = updatedWA
    const updatedLog = [...log, logEntry]

    set({ wrongAnswers: updatedList, wrongAnswerReviewLog: updatedLog })
    saveDataSync(STORAGE_KEYS.WRONG_ANSWERS, updatedList)
    saveDataSync('smartstudy_wrong_answer_review_log', updatedLog)
    db.wrongAnswers.put(updatedWA).catch(err => console.warn('[DB] wrongAnswers.put 失败:', err))

    return { success: true, item: updatedWA, logEntry }
  },

  /** 设置掌握状态 */
  setMastered: (id, mastered = true) => {
    const updates = mastered
      ? { masteredAt: new Date().toISOString() }
      : { masteredAt: null }
    get().updateWrongAnswer(id, updates)
  },

  /** 更新错题归因类型 */
  setErrorType: (id, errorType) => {
    get().updateWrongAnswer(id, { errorType })
  },

  /** 删除单条错题 */
  deleteWrongAnswer: (id) => {
    const updatedList = get().wrongAnswers.filter(item => item.id !== id)
    set({ wrongAnswers: updatedList })
    saveDataSync(STORAGE_KEYS.WRONG_ANSWERS, updatedList)
    db.wrongAnswers.delete(id).catch(err => console.warn('[DB] wrongAnswers.delete 失败:', err))
  },

  /** 批量删除 */
  batchDeleteWrongAnswers: (ids) => {
    const idSet = new Set(ids)
    const updatedList = get().wrongAnswers.filter(item => !idSet.has(item.id))
    set({ wrongAnswers: updatedList })
    saveDataSync(STORAGE_KEYS.WRONG_ANSWERS, updatedList)
    db.wrongAnswers.bulkDelete(ids).catch(err => console.warn('[DB] wrongAnswers.bulkDelete 失败:', err))
  },

  /** 单题转闪卡 — 调用 flashcardSlice.addFlashcard + addContentLink */
  convertToFlashcard: (wrongAnswerId) => {
    const item = get().wrongAnswers.find(w => w.id === wrongAnswerId)
    if (!item) {
      console.warn('[WrongAnswer] convertToFlashcard: 找不到错题', wrongAnswerId)
      return null
    }
    const front = item.questionText || '错题回顾'
    const back = `正确答案：${item.correctAnswer || '无'}\n\n学生答案：${item.studentAnswer || '无'}\n\n解析：${item.explanation || '暂无解析'}`
    const cardData = {
      front,
      back,
      noteId: null,
      tags: item.tags || [],
    }
    const newCard = get().addFlashcard(cardData)
    if (newCard) {
      // 更新错题记录关联闪卡 ID
      get().updateWrongAnswer(wrongAnswerId, { flashcardId: newCard.id })
      // 建立内容关联
      setTimeout(() => {
        get().addContentLink('wrongAnswer', wrongAnswerId, 'flashcard', newCard.id, 'derived')
        if (item.tags && item.tags.length > 0) {
          get().ensureTagsExist(item.tags)
        }
      }, 100)
    }
    return { flashcard: newCard }
  },

  /** 批量转闪卡 */
  batchConvertToFlashcards: (ids) => {
    return ids
      .map(id => get().convertToFlashcard(id))
      .filter(Boolean)
  },

  /** 添加离线暂存图片 */
  addPendingImage: (file, subject) => {
    const record = {
      id: generateId(),
      blob: file,
      fileName: file.name || 'unknown.jpg',
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      subject: subject || '',
      status: 'pending',
      createdAt: new Date().toISOString(),
    }
    const updatedList = [...get().pendingImages, record]
    set({ pendingImages: updatedList })
    saveDataSync(STORAGE_KEYS.PENDING_IMAGES, updatedList)
    db.pendingImages.put(record).catch(err => console.warn('[DB] pendingImages.put 失败:', err))
    return record
  },

  /** 移除暂存图片 */
  removePendingImage: (id) => {
    const updatedList = get().pendingImages.filter(item => item.id !== id)
    set({ pendingImages: updatedList })
    saveDataSync(STORAGE_KEYS.PENDING_IMAGES, updatedList)
    db.pendingImages.delete(id).catch(err => console.warn('[DB] pendingImages.delete 失败:', err))
  },

  /** 批量处理离线队列（联网后触发） */
  processPendingImages: async () => {
    const pending = get().pendingImages.filter(p => p.status === 'pending')
    if (pending.length === 0) {
      return { success: true, processed: 0 }
    }

    let processedCount = 0
    const errors = []

    for (const item of pending) {
      try {
        // Blob → base64
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.onerror = () => reject(new Error('FileReader 读取失败'))
          reader.readAsDataURL(item.blob)
        })

        const { default: aiClient } = await import('../../services/aiClient.js')
        const result = await aiClient.wrongAnswer({ images: [base64], subject: item.subject })
        if (result.success && result.data && result.data.questions) {
          result.data.questions.forEach(q => {
            get().addWrongAnswer({
              ...q,
              sourceBatchId: result.data.batchId,
            })
          })
        }

        // 标记为完成
        get().updatePendingImageStatus(item.id, 'done')
        processedCount++
      } catch (err) {
        console.error('[WrongAnswer] processPendingImages 失败:', err)
        errors.push({ id: item.id, error: err.message })
        // 标记为失败
        get().updatePendingImageStatus(item.id, 'error')
      }
    }

    return {
      success: errors.length === 0,
      processed: processedCount,
      errors: errors.length > 0 ? errors : undefined,
    }
  },

  /** 更新暂存图片状态 */
  updatePendingImageStatus: (id, status) => {
    const updatedList = get().pendingImages.map(item =>
      item.id === id ? { ...item, status } : item
    )
    set({ pendingImages: updatedList })
    saveDataSync(STORAGE_KEYS.PENDING_IMAGES, updatedList)
    db.pendingImages.update(id, { status }).catch(err => console.warn('[DB] pendingImages.update 失败:', err))
  },

  /** 设置扫描状态 */
  setScanningStatus: (updates) => {
    set({ scanningStatus: { ...get().scanningStatus, ...updates } })
  },

  /** 按 ID 查询单条 */
  getWrongAnswerById: (id) => {
    return get().wrongAnswers.find(item => item.id === id) || null
  },

  /** 按条件筛选 */
  getWrongAnswersByFilter: (filters = {}) => {
    let result = [...get().wrongAnswers]

    // 搜索（匹配题文、学生答案、标签）
    if (filters.search && filters.search.trim()) {
      const keyword = filters.search.trim().toLowerCase()
      result = result.filter(item =>
        item.questionText?.toLowerCase().includes(keyword) ||
        item.studentAnswer?.toLowerCase().includes(keyword) ||
        item.correctAnswer?.toLowerCase().includes(keyword) ||
        item.explanation?.toLowerCase().includes(keyword) ||
        (item.tags || []).some(t => t.toLowerCase().includes(keyword))
      )
    }

    // 科目筛选
    if (filters.subject) {
      result = result.filter(item => item.subject === filters.subject)
    }

    // 题型筛选
    if (filters.questionType) {
      result = result.filter(item => item.questionType === filters.questionType)
    }

    // 日期范围
    if (filters.dateRange && filters.dateRange.length === 2) {
      const [start, end] = filters.dateRange
      result = result.filter(item => {
        const d = item.createdAt
        return d >= start && d <= end
      })
    }

    // 确认状态
    if (filters.reviewed !== undefined) {
      result = result.filter(item => item.reviewed === filters.reviewed)
    }

    return result
  },

  /** 统计数据 */
  getWrongAnswerStats: () => {
    const all = get().wrongAnswers
    const now = new Date()
    const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString()
    const today = now.toISOString().split('T')[0]

    // 按科目统计
    const bySubject = {}
    // 按题型统计
    const byType = {}
    // 标签统计（用于 topTags）
    const tagCount = {}
    // 今日新增
    let todayCount = 0

    all.forEach(item => {
      // 科目
      const subj = item.subject || '未分类'
      bySubject[subj] = (bySubject[subj] || 0) + 1

      // 题型
      const type = item.questionType || 'choice'
      byType[type] = (byType[type] || 0) + 1

      // 标签
      ;(item.tags || []).forEach(tag => {
        tagCount[tag] = (tagCount[tag] || 0) + 1
      })

      // 今日新增
      if (item.createdAt && item.createdAt.startsWith(today)) {
        todayCount++
      }
    })

    // Top 10 标签
    const topTags = Object.entries(tagCount)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 10)
      .map(([name, count]) => ({ name, count }))

    // 近一周新增
    const recentWeek = all.filter(item => item.createdAt >= oneWeekAgo).length

    return {
      total: all.length,
      bySubject,
      byType,
      recentWeek,
      todayCount,
      topTags,
    }
  },

  // ==================== Phase 4: 错题归因分析 ====================

  /** 标注错题归因类型 */
  classifyError: (wrongAnswerId, errorType) => {
    const validTypes = ['concept', 'calculation', 'reading', 'forgetting']
    if (!validTypes.includes(errorType)) return
    get().updateWrongAnswer(wrongAnswerId, { errorType })
  },

  /** 获取归因统计 */
  getErrorTypeStats: () => {
    const all = get().wrongAnswers
    const stats = { concept: 0, calculation: 0, reading: 0, forgetting: 0, unclassified: 0 }
    all.forEach(item => {
      if (item.errorType && stats[item.errorType] !== undefined) {
        stats[item.errorType]++
      } else {
        stats.unclassified++
      }
    })
    // 针对性建议
    const suggestions = []
    const total = all.length || 1
    if (stats.concept / total > 0.4) suggestions.push('概念误解占比高，建议用费曼学习法深度理解核心概念')
    if (stats.calculation / total > 0.3) suggestions.push('计算失误较多，建议加强练习量和检查习惯')
    if (stats.reading / total > 0.2) suggestions.push('审题不清占一定比例，建议做题前先划关键词')
    if (stats.forgetting / total > 0.3) suggestions.push('遗忘率偏高，建议缩短复习间隔，配合闪卡巩固')
    return { ...stats, total, suggestions }
  },

  /** 从 IndexedDB 加载 */
  loadWrongAnswersFromDB: async () => {
    try {
      const wrongAnswers = await db.wrongAnswers.toArray()
      const pendingImages = await db.pendingImages.toArray()
      set({
        wrongAnswers: wrongAnswers.length > 0 ? wrongAnswers : (loadDataSync(STORAGE_KEYS.WRONG_ANSWERS) || []),
        pendingImages: pendingImages.length > 0 ? pendingImages : (loadDataSync(STORAGE_KEYS.PENDING_IMAGES) || []),
        wrongAnswerReviewLog: loadDataSync('studytrace_wa_review_log') || [],
      })
    } catch (err) {
      console.warn('[DB] loadWrongAnswersFromDB 失败:', err)
    }
  },

  // ==================== Phase 6: 错题 FSRS 复习闭环 ====================

  /** 获取待复习的错题（按 FSRS 排期过滤） */
  getDueWrongAnswerReviews: () => {
    const now = new Date()
    return get().wrongAnswers.filter(w => {
      // 已毕业的不再复习
      if (w.graduated) return false
      // 有 nextReviewDate 且未过期
      if (w.nextReviewDate) {
        return new Date(w.nextReviewDate) <= now
      }
      // 没有 nextReviewDate：如果 reviewed 为假（待确认），返回 false
      if (!w.reviewed) return false
      // 首次复习：未设置排期但已确认的错题，默认到期
      return true
    }).sort((a, b) => {
      // 按 nextReviewDate 排序
      if (a.nextReviewDate && b.nextReviewDate) {
        return new Date(a.nextReviewDate) - new Date(b.nextReviewDate)
      }
      if (a.nextReviewDate) return -1
      if (b.nextReviewDate) return 1
      return new Date(b.createdAt) - new Date(a.createdAt)
    })
  },

  /** 获取错题复习统计 */
  getWrongAnswerReviewStats: () => {
    const all = get().wrongAnswers
    const now = new Date()
    const due = get().getDueWrongAnswerReviews()
    const reviewLog = get().wrongAnswerReviewLog || []
    const today = now.toISOString().split('T')[0]

    // 已毕业的
    const graduated = all.filter(w => w.graduated)
    // 近 7 天复习过的
    const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString()
    const reviewedThisWeek = reviewLog.filter(r => r.reviewedAt >= weekAgo).length

    // 各错误类型分布
    const typeStats = { concept: 0, calculation: 0, reading: 0, forgetting: 0, unclassified: 0 }
    all.forEach(w => {
      if (w.errorType && typeStats[w.errorType] !== undefined) typeStats[w.errorType]++
      else typeStats.unclassified++
    })

    // 各科目待复习
    const dueBySubject = {}
    due.forEach(w => {
      const subj = w.subject || '未分类'
      dueBySubject[subj] = (dueBySubject[subj] || 0) + 1
    })

    return {
      total: all.length,
      due: due.length,
      graduated: graduated.length,
      graduationRate: all.length > 0 ? Math.round((graduated.length / all.length) * 100) : 0,
      reviewedThisWeek,
      todayReviews: reviewLog.filter(r => r.reviewedAt?.startsWith(today)).length,
      dueBySubject,
      typeStats,
      averageRetrievability: due.length > 0
        ? Math.round(due.reduce((sum, w) => {
            const s = getFSRSStatus(w)
            return sum + s.retrievability
          }, 0) / due.length * 100) / 100
        : 0,
    }
  },

  /**
   * 错题复习 — FSRS-5 排期算法
   * @param {string} wrongAnswerId - 错题 ID
   * @param {number|string} rating - 1-4 或 'again'|'hard'|'good'|'easy'
   */
  reviewWrongAnswer: (wrongAnswerId, rating) => {
    const item = get().wrongAnswers.find(w => w.id === wrongAnswerId)
    if (!item) return null

    const fsrsData = {
      fsrsDifficulty: item.fsrsDifficulty ?? 3.0,
      fsrsStability: item.fsrsStability ?? 1.0,
      lastReviewedAt: item.lastReviewedAt || null,
    }

    const result = fsrsSchedule(fsrsData, rating)
    const isCorrect = typeof rating === 'string'
      ? (rating === 'good' || rating === 'easy')
      : rating >= 3

    // 更新连续正确计数
    const newConsecutive = isCorrect ? (item.consecutiveCorrect || 0) + 1 : 0
    const graduated = newConsecutive >= 3

    // 更新错题记录
    const updates = {
      fsrsDifficulty: result.difficulty,
      fsrsStability: result.stability,
      lastReviewedAt: new Date().toISOString(),
      nextReviewDate: result.nextReviewDate,
      consecutiveCorrect: newConsecutive,
      reviewed: true,
      ...(graduated ? { graduated: true, graduatedAt: new Date().toISOString() } : {}),
    }
    get().updateWrongAnswer(wrongAnswerId, updates)

    // 记录复习日志
    const reviewEntry = {
      id: generateId(),
      wrongAnswerId,
      rating: result.rating,
      difficulty: result.difficulty,
      stability: result.stability,
      retrievability: result.retrievability,
      interval: result.interval,
      isCorrect,
      consecutiveCorrect: newConsecutive,
      graduated,
      reviewedAt: new Date().toISOString(),
    }
    const updatedLog = [...(get().wrongAnswerReviewLog || []), reviewEntry].slice(-500)
    set({ wrongAnswerReviewLog: updatedLog })
    saveDataSync('studytrace_wa_review_log', updatedLog)

    // 记录追加到全局 reviewLog
    const addReviewLog = get().addReviewLog
    if (addReviewLog) {
      addReviewLog({
        cardId: wrongAnswerId,
        result: rating,
        source: 'wrongAnswer',
        fsrs: {
          difficulty: result.difficulty,
          stability: result.stability,
          retrievability: result.retrievability,
          interval: result.interval,
          rating: result.rating,
        },
      })
    }

    // 毕业时触发成就检查
    if (graduated) {
      setTimeout(() => get().checkAchievements?.(), 200)
    }

    return {
      ...result,
      graduated,
      consecutiveCorrect: newConsecutive,
    }
  },

  /** 批量复习错题 */
  batchReviewWrongAnswers: (reviews) => {
    // reviews: [{id, rating}, ...]
    const results = []
    reviews.forEach(({ id, rating }) => {
      const r = get().reviewWrongAnswer(id, rating)
      if (r) results.push({ id, ...r })
    })
    return results
  },

  /** 获取某个错题的复习历史 */
  getWrongAnswerReviewHistory: (wrongAnswerId) => {
    return (get().wrongAnswerReviewLog || [])
      .filter(r => r.wrongAnswerId === wrongAnswerId)
      .sort((a, b) => new Date(b.reviewedAt) - new Date(a.reviewedAt))
  },

  /** 获取错题趋势数据（近 N 天每日复习数 + 正确率） */
  getWrongAnswerTrend: (days = 30) => {
    const reviewLog = get().wrongAnswerReviewLog || []
    const result = []
    const now = new Date()

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now)
      d.setDate(d.getDate() - i)
      const dateStr = d.toISOString().split('T')[0]
      const dayReviews = reviewLog.filter(r => r.reviewedAt?.startsWith(dateStr))
      result.push({
        date: dateStr,
        total: dayReviews.length,
        correct: dayReviews.filter(r => r.isCorrect).length,
        accuracy: dayReviews.length > 0
          ? Math.round((dayReviews.filter(r => r.isCorrect).length / dayReviews.length) * 100)
          : 0,
      })
    }
    return result
  },

  /** 重置错题复习状态（取消毕业） */
  resetWrongAnswerReview: (wrongAnswerId) => {
    get().updateWrongAnswer(wrongAnswerId, {
      fsrsDifficulty: 3.0,
      fsrsStability: 1.0,
      lastReviewedAt: null,
      nextReviewDate: null,
      consecutiveCorrect: 0,
      graduated: false,
      graduatedAt: null,
    })
  },

  /** 毕业检查 — 基于 attempts + FSRS 状态 */
  shouldGraduate: (item) => {
    if (!item) return false
    // FSRS 条件：已确认
    if (item.reviewed !== true) return false
    const attempts = item.attempts || []
    if (attempts.length === 0) return false
    // 条件 1: 至少 1 次延迟复试（正确 && !usedHint && timeTaken > 30）
    const hasDelayedRetest = attempts.some(a =>
      a.isCorrect === true && !a.usedHint && (a.timeTaken || 0) > 30
    )
    if (!hasDelayedRetest) return false
    // 条件 2: 最近 2 次连续尝试必须正确
    const lastTwo = attempts.slice(-2)
    if (lastTwo.length < 2 || !lastTwo.every(a => a.isCorrect === true)) return false
    // 条件 3: 最近一次没有使用提示
    if (lastTwo[lastTwo.length - 1].usedHint) return false
    return true
  },
})
