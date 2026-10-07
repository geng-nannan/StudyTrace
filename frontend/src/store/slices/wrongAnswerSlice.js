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
import { toLocalDateKey } from '../../utils/date.js'
import { deriveWrongAnswerStatus, transitionWrongAnswerStatus, TRANSITION_EVENTS, MASTERY_CONSECUTIVE_THRESHOLD, isWrongAnswerDue } from '../../domain/wrongAnswerStatus.js'

/**
 * 获取当前连续正确序列（只读，纯函数）。
 *
 * 规则：
 * 1. 按 attemptedAt 升序排列。
 * 2. 找到最近一次 isCorrect !== true 的日志。
 * 3. 只保留该错误之后的连续正确日志。
 * 4. sessionId 必须字符串且长度≥4，否则不计入。
 * 5. attemptedAt.slice(0,10) 必须匹配 YYYY-MM-DD，否则不计入。
 *
 * @param {Array} logs - 全部日志（已从DB+localStorage加载）
 * @param {string} wrongAnswerId
 * @param {Object} [currentAttempt] - 本次日志
 * @returns {{ sequence: Array, consecutiveCorrect: number, uniqueSessions: number, uniqueDates: number }}
 */
export function getCurrentCorrectReviewSequence(logs, wrongAnswerId, currentAttempt = null) {
  const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

  // 收集该错题所有日志
  const all = (logs || []).filter(l => l.wrongAnswerId === wrongAnswerId)

  // 加入本次日志
  const combined = currentAttempt
    ? [...all, { ...currentAttempt, attemptedAt: currentAttempt.attemptedAt || new Date().toISOString() }]
    : [...all]

  // 按 attemptedAt 升序
  combined.sort((a, b) => {
    const ta = a.attemptedAt || a.reviewedAt || ''
    const tb = b.attemptedAt || b.reviewedAt || ''
    return ta.localeCompare(tb)
  })

  // 找到最后一次 isCorrect !== true
  let lastErrorIdx = -1
  for (let i = combined.length - 1; i >= 0; i--) {
    if (combined[i].isCorrect !== true) {
      lastErrorIdx = i
      break
    }
  }

  // 截取错误之后的连续正确日志
  const sequence = combined.slice(lastErrorIdx + 1).filter(l => l.isCorrect === true)

  // 过滤有效 sessionId 和日期
  const validSessions = new Set()
  const validDates = new Set()

  for (const entry of sequence) {
    const sid = entry.sessionId || ''
    const dateStr = (entry.attemptedAt || entry.reviewedAt || '').slice(0, 10)

    if (typeof sid === 'string' && sid.length >= 4) {
      validSessions.add(sid)
    }
    if (DATE_RE.test(dateStr)) {
      validDates.add(dateStr)
    }
  }

  return {
    sequence,
    consecutiveCorrect: sequence.length,
    uniqueSessions: validSessions.size,
    uniqueDates: validDates.size,
  }
}

const WRONG_ANSWER_REVIEW_LOG_KEY = 'smartstudy_wrong_answer_review_log'
const LEGACY_WRONG_ANSWER_REVIEW_LOG_KEY = 'studytrace_wa_review_log'

function loadWrongAnswerReviewLog() {
  // 优先级：canonical LS > legacy LS
  // 禁止 legacy 覆盖 canonical
  const canonical = loadDataSync(WRONG_ANSWER_REVIEW_LOG_KEY)
  const legacy = loadDataSync(LEGACY_WRONG_ANSWER_REVIEW_LOG_KEY)

  // 先按来源排序：canonical 在前，legacy 在后
  const canonicalArr = Array.isArray(canonical) ? canonical : []
  const legacyArr = Array.isArray(legacy) ? legacy : []

  // 为 canonical 和 legacy 设置来源标记
  const withSource = [
    ...canonicalArr.map(e => ({ ...e, _source: 'canonical' })),
    ...legacyArr.map(e => ({ ...e, _source: 'legacy' })),
  ]

  // 去重：相同 id/匹配 key 保留优先级高的（canonical > legacy）
  const unique = new Map()
  for (const entry of withSource) {
    const key = entry.id
      || `${entry.wrongAnswerId || 'unknown'}:${entry.reviewedAt || 'unknown'}:${entry.rating || ''}`
    // 已有 canonical 时，不再覆盖
    const existing = unique.get(key)
    if (existing && existing._source === 'canonical') continue
    unique.set(key, entry)
  }

  // 只在去重后排序
  return [...unique.values()]
    .map(({ _source, ...rest }) => rest)
    .sort((a, b) => String(a.reviewedAt || '').localeCompare(String(b.reviewedAt || '')))
    .slice(-500)
}

async function loadReviewLogsFromDB() {
  try {
    // 优先级：IndexedDB > canonical LS > legacy LS
    const dbLogs = await db.reviewLogs
      .where('source')
      .equals('wrongAnswer')
      .toArray()

    const canonical = loadDataSync(WRONG_ANSWER_REVIEW_LOG_KEY)
    const legacy = loadDataSync(LEGACY_WRONG_ANSWER_REVIEW_LOG_KEY)

    // 按来源标记并按优先级排序
    const withSource = [
      ...(Array.isArray(dbLogs) ? dbLogs.map(e => ({ ...e, _src: 'db' })) : []),
      ...(Array.isArray(canonical) ? canonical.map(e => ({ ...e, _src: 'canonical' })) : []),
      ...(Array.isArray(legacy) ? legacy.map(e => ({ ...e, _src: 'legacy' })) : []),
    ]

    // 来源优先级去重
    const seenId = new Set()
    const seenSession = new Set()
    const seenAttempt = new Set()
    const result = []

    for (const entry of withSource) {
      const idKey = entry.id || ''
      const sessionKey = entry.wrongAnswerId && entry.sessionId
        ? `${entry.wrongAnswerId}:${entry.sessionId}`
        : ''
      const attemptKey = entry.wrongAnswerId && entry.attemptedAt
        ? `${entry.wrongAnswerId}:${entry.attemptedAt}`
        : ''

      if (idKey && seenId.has(idKey)) continue
      if (sessionKey && seenSession.has(sessionKey)) continue
      if (attemptKey && seenAttempt.has(attemptKey)) continue

      if (idKey) seenId.add(idKey)
      if (sessionKey) seenSession.add(sessionKey)
      if (attemptKey) seenAttempt.add(attemptKey)

      const { _src, ...clean } = entry
      result.push(clean)
    }

    // 只在去重后排序
    return result.sort((a, b) =>
      String(a.attemptedAt || a.reviewedAt || '').localeCompare(String(b.attemptedAt || b.reviewedAt || ''))
    ).slice(-1000)
  } catch {
    return loadWrongAnswerReviewLog()
  }
}

export const createWrongAnswerSlice = (set, get) => ({
  // ==================== State ====================
  wrongAnswers: [],
  wrongAnswersPagination: {
    currentPage: 1,
    pageSize: 50,
    totalCount: 0,
    hasMore: false,
  },
  wrongAnswerSummary: { totalCount: 0, graduatedCount: 0, dueCount: 0 },
  wrongAnswerSummaryStatus: 'idle',
  wrongAnswerSummaryError: null,
  pendingImages: [], // 仅存元数据，blob 存储在 IndexedDB
  wrongAnswerReviewLog: [], // 错题复习日志（db.reviewLogs + localStorage 合并）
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
      // 客观评分（解答题）：得分 / 满分 / 得分率分档 / 得分点逐条判定
      score: typeof data.score === 'number' ? data.score : null,
      maxScore: typeof data.maxScore === 'number' ? data.maxScore : null,
      verdict: data.verdict || null,
      scorePoints: Array.isArray(data.scorePoints) ? data.scorePoints : [],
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
    db.wrongAnswers.put(result.item).catch(err => console.warn('[DB] wrongAnswers.put 失败:', err))
    return result
  },

  /** 更新错题（编辑修正） */
  updateWrongAnswer: (id, updates) => {
    const updatedList = get().wrongAnswers.map(item =>
      item.id === id ? { ...item, ...updates, updatedAt: new Date().toISOString() } : item
    )
    set({ wrongAnswers: updatedList })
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

  /** 提交错题复测结果（异步 DB 事务，sessionId 必填） */
  submitWrongAnswerReview: async ({ wrongAnswerId, answerText, rating, reviewedAt, sessionId, itemId, isCorrect, selfAssessed }) => {
    if (!wrongAnswerId || !answerText?.trim() || !['again', 'hard', 'good', 'easy'].includes(rating)) {
      return { success: false, error: '参数校验失败：需要有效 wrongAnswerId、answerText、rating' }
    }
    if (!sessionId || typeof sessionId !== 'string' || sessionId.length < 4) {
      return { success: false, error: 'sessionId 必填且长度≥4' }
    }
    const list = get().wrongAnswers
    const idx = list.findIndex(w => w.id === wrongAnswerId)
    if (idx === -1) return { success: false, error: '错题未找到' }
    const wa = list[idx]
    const status = deriveWrongAnswerStatus(wa)
    if (status !== 'corrected' && status !== 'reviewing') {
      return { success: false, error: `当前状态 ${status} 不允许复习` }
    }

    const log = get().wrongAnswerReviewLog || []
    const now = new Date().toISOString()
    const today = now.slice(0, 10)
    const prevConsec = wa.consecutiveCorrect ?? 0

    // ── 真实正确判定 ──
    // 客观题：isCorrect 由 gradeObjectiveAnswer 产生（传入的参数）
    // 主观题：自评 good/easy 视为真实正确
    // 其余情况，通过 rating 判断：good/easy 为正确
    const actuallyCorrect = selfAssessed
      ? (rating === 'good' || rating === 'easy')
      : (isCorrect !== null && isCorrect !== undefined) ? isCorrect : (rating === 'good' || rating === 'easy')

    // 客观题：正确后用 rating 选择间隔；错误自动 again
    const effectiveRating = (!actuallyCorrect && !selfAssessed) ? 'again' : rating

    // ── 构造 FSRS 数据 ──
    const fsrsData = {
      fsrsDifficulty: wa.fsrsDifficulty ?? 3,
      fsrsStability: wa.fsrsStability ?? 1,
      lastReviewedAt: wa.lastReviewedAt ?? null,
    }

    // ── 计算 FSRS 排期 ──
    const schedule = fsrsSchedule(fsrsData, effectiveRating)

    // ── 当前连续正确序列（使用纯函数） ──
    const currentAttemptEntry = {
      wrongAnswerId,
      sessionId,
      isCorrect: actuallyCorrect,
      attemptedAt: now,
      rating: effectiveRating,
    }
    const seq = getCurrentCorrectReviewSequence(log, wrongAnswerId, currentAttemptEntry)

    let nextConsec = actuallyCorrect ? seq.consecutiveCorrect : 0
    let graduated = false
    let mastered = false
    let nextReviewDate = schedule.nextReviewDate

    // ── 掌握判定 ──
    if (actuallyCorrect && effectiveRating !== 'again' &&
        seq.consecutiveCorrect >= MASTERY_CONSECUTIVE_THRESHOLD &&
        seq.uniqueSessions >= 3 && seq.uniqueDates >= 3) {
      graduated = true
      mastered = true
      nextReviewDate = null
    }
    if (effectiveRating === 'again') {
      nextConsec = 0
    }

    // 验证 nextReviewDate 类型
    if (nextReviewDate !== null && typeof nextReviewDate !== 'string') {
      console.warn('[WA] nextReviewDate 不是字符串，重置为 null')
      nextReviewDate = null
    }

    // 掌握状态必须覆盖旧 reviewing
    const finalStatus = mastered ? 'mastered' : 'reviewing'
    const logId = `wa-review:${wrongAnswerId}:${sessionId}`
    const logEntry = {
      id: logId,
      wrongAnswerId,
      questionType: wa.questionType,
      answerText: answerText.trim(),
      normalizedAnswer: answerText.trim(),
      correctAnswer: wa.correctAnswer || '',
      isCorrect: actuallyCorrect,
      selfAssessed: selfAssessed === true,
      rating: effectiveRating,
      scheduledFor: wa.nextReviewDate || null,
      attemptedAt: now,
      durationMs: 0,
      sessionId,
      reviewedAt: reviewedAt || now,
      previousStatus: status,
      nextStatus: finalStatus,
      nextReviewDate,
      source: 'wrongAnswer',
      reviewTime: now,
      timestamp: now,
    }

    const updatedWA = {
      ...wa,
      fsrsDifficulty: schedule.difficulty,
      fsrsStability: schedule.stability,
      consecutiveCorrect: nextConsec,
      graduated,
      mastered,
      masteredAt: mastered ? now : null,
      nextReviewDate,
      lastAttemptAt: now,
      lastReviewedAt: now,
      updatedAt: now,
      reviewCount: (wa.reviewCount || 0) + 1,
      status: finalStatus,
      attempts: [...(wa.attempts || []), {
        studentAnswer: answerText.trim(),
        isCorrect: actuallyCorrect,
        timeTaken: 0,
        rating: effectiveRating,
        selfAssessed: selfAssessed === true,
        attemptedAt: now,
      }],
    }

    // 数据库事务（重复检查在事务内完成）
    try {
      if (typeof db.transaction === 'function') {
        await db.transaction('rw', db.wrongAnswers, db.reviewLogs, async () => {
          // 事务内去重检查
          const existing = await db.reviewLogs
            .where('[wrongAnswerId+sessionId]')
            .equals([wrongAnswerId, sessionId])
            .first()
          if (existing) throw new Error('DUPLICATE')
          await db.wrongAnswers.put(updatedWA)
          await db.reviewLogs.add(logEntry)
        })
      } else {
        if (db.reviewLogs && typeof db.reviewLogs.where === 'function') {
          const existing = await db.reviewLogs
            .where('[wrongAnswerId+sessionId]')
            .equals([wrongAnswerId, sessionId])
            .first()
          if (existing) return { success: false, error: '该题目在本轮已提交，不可重复' }
        }
        await db.wrongAnswers.put(updatedWA)
        if (db.reviewLogs && typeof db.reviewLogs.add === 'function') {
          await db.reviewLogs.add(logEntry)
        } else if (db.reviewLogs && typeof db.reviewLogs.put === 'function') {
          await db.reviewLogs.put(logEntry)
        }
      }
      // 事务成功后才更新 Store（不再写入 localStorage）
      const updatedList = [...list]
      updatedList[idx] = updatedWA
      const updatedLog = [...log, logEntry]
      set({ wrongAnswers: updatedList, wrongAnswerReviewLog: updatedLog })
      return { success: true, item: updatedWA, logEntry }
    } catch (dbErr) {
      if (dbErr.message === 'DUPLICATE') {
        return { success: false, error: '该题目在本轮已提交，不可重复' }
      }
      console.error('[DB] 事务失败，回退所有状态:', dbErr)
      return { success: false, error: '数据库写入失败，请重试' }
    }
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
  deleteWrongAnswer: async (id) => {
    try {
      await db.wrongAnswers.delete(id)
      const updatedList = get().wrongAnswers.filter(item => item.id !== id)
      set({ wrongAnswers: updatedList })
      get().invalidateDashboardSummary?.()
      return { ok: true }
    } catch (err) {
      console.warn('[DB] wrongAnswers.delete 失败:', err)
      return { ok: false, error: '删除失败，记录已保留' }
    }
  },

  /** 批量删除 */
  batchDeleteWrongAnswers: async (ids) => {
    try {
      await db.wrongAnswers.bulkDelete(ids)
      const idSet = new Set(ids)
      const updatedList = get().wrongAnswers.filter(item => !idSet.has(item.id))
      set({ wrongAnswers: updatedList })
      get().invalidateDashboardSummary?.()
      return { ok: true }
    } catch (err) {
      console.warn('[DB] wrongAnswers.bulkDelete 失败:', err)
      return { ok: false, error: '删除失败，记录已保留' }
    }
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
  /** 将完整 pendingImage 记录转换为元数据（去除 blob） */
  toPendingImageMetadata: (record) => ({
    id: record.id,
    fileName: record.fileName,
    mimeType: record.mimeType,
    size: record.size,
    subject: record.subject || '',
    status: record.status || 'pending',
    createdAt: record.createdAt,
  }),

  addPendingImage: async (file, subject) => {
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
    // 先确保持久化成功，再把元数据暴露给 UI，避免刷新后静默丢图。
    await db.pendingImages.put(record)
    // Zustand 只保存元数据，禁止 blob 进入 store
    const meta = get().toPendingImageMetadata(record)
    const updatedList = [...get().pendingImages, meta]
    set({ pendingImages: updatedList })
    return record
  },

  /** 移除暂存图片 */
  removePendingImage: async (id) => {
    await db.pendingImages.delete(id)
    const updatedList = get().pendingImages.filter(item => item.id !== id)
    set({ pendingImages: updatedList })
  },

  /** 批量处理离线队列（联网后触发）— 串行读取 Blob，不保留 base64 引用 */
  processPendingImages: async () => {
    const pending = get().pendingImages.filter(p => p.status === 'pending')
    if (pending.length === 0) {
      return { success: true, processed: 0 }
    }

    let processedCount = 0
    const errors = []

    for (const item of pending) {
      try {
        // 从 IndexedDB 按需读取单条完整记录（含 Blob）
        const fullRecord = await db.pendingImages.get(item.id)
        if (!fullRecord || !fullRecord.blob) {
          get().updatePendingImageStatus(item.id, 'error')
          errors.push({ id: item.id, error: '图片数据未找到' })
          continue
        }

        // Blob → base64（单张转换，不全部加载到内存）
        const base64 = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.onerror = () => reject(new Error('FileReader 读取失败'))
          reader.readAsDataURL(fullRecord.blob)
        })

        const { default: aiClient } = await import('../../services/aiClient.js')
        const result = await aiClient.wrongAnswer({ images: [base64], subject: item.subject })
        if (!result.success || !Array.isArray(result.data?.questions) || result.data.questions.length === 0) {
          throw new Error(result.error || '图片识别未返回有效错题')
        }

        result.data.questions.forEach(q => {
          get().addWrongAnswer({
            ...q,
            sourceBatchId: result.data.batchId,
          })
        })

        // AI 明确成功后再删除完整图片和内存元数据。
        await get().removePendingImage(item.id)
        processedCount++
      } catch (err) {
        console.error('[WrongAnswer] processPendingImages 失败:', err)
        errors.push({ id: item.id, error: err.message })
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
    const today = toLocalDateKey(now)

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
      if (item.createdAt && toLocalDateKey(new Date(item.createdAt)) === today) {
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

  /** 从 IndexedDB 加载（分页，首次最多 50 条） */
  loadWrongAnswersFromDB: async () => {
    try {
      const pagination = get().wrongAnswersPagination || { currentPage: 1, pageSize: 50, totalCount: 0, hasMore: false }
      const pageSize = pagination.pageSize || 50

      const totalCount = await db.wrongAnswers.count()
      const wrongAnswers = await db.wrongAnswers
        .orderBy('createdAt')
        .reverse()
        .limit(pageSize)
        .toArray()

      // 加载 pendingImages 元数据（不含 blob）
      const pendingImageMeta = []
      await db.pendingImages.each(record => {
        pendingImageMeta.push(get().toPendingImageMetadata(record))
      })
      set({
        wrongAnswers: wrongAnswers.length > 0 ? wrongAnswers : (loadDataSync(STORAGE_KEYS.WRONG_ANSWERS) || []),
        wrongAnswersPagination: {
          currentPage: 1,
          pageSize,
          totalCount,
          hasMore: totalCount > pageSize,
        },
        pendingImages: pendingImageMeta,
        wrongAnswerReviewLog: await loadReviewLogsFromDB(),
      })
      return { success: true, source: 'indexedDB' }
    } catch (err) {
      console.warn('[DB] loadWrongAnswersFromDB 失败:', err)
      // 兼容回退：localStorage
      set({
        wrongAnswers: loadDataSync(STORAGE_KEYS.WRONG_ANSWERS) || [],
        wrongAnswerReviewLog: loadWrongAnswerReviewLog(),
      })
      return { success: true, source: 'fallback' }
    }
  },

  /** 加载更多错题（分页追加，按 ID 去重） */
  loadMoreWrongAnswers: async () => {
    const pagination = get().wrongAnswersPagination || { currentPage: 1, pageSize: 50, totalCount: 0, hasMore: false }
    if (!pagination.hasMore) return { success: false, error: '无更多数据' }
    const nextPage = pagination.currentPage + 1
    const pageSize = pagination.pageSize || 50
    const existing = get().wrongAnswers
    const existingIds = new Set(existing.map(w => w.id))

    try {
      const more = await db.wrongAnswers
        .orderBy('createdAt')
        .reverse()
        .offset((nextPage - 1) * pageSize)
        .limit(pageSize)
        .toArray()

      const newItems = more.filter(w => !existingIds.has(w.id))
      set({
        wrongAnswers: [...existing, ...newItems],
        wrongAnswersPagination: {
          ...pagination,
          currentPage: nextPage,
          hasMore: (nextPage * pageSize) < pagination.totalCount,
        },
      })
      return { success: true, count: newItems.length }
    } catch (err) {
      console.warn('[DB] loadMoreWrongAnswers 失败:', err)
      return { success: false, error: err.message }
    }
  },

  /** 重新加载错题（使用未包装 helper，不先清空） */
  reloadWrongAnswers: async () => {
    const oldItems = get().wrongAnswers
    const oldPagination = get().wrongAnswersPagination || {}
    try {
      const { items, totalCount, hasMore } = await get().fetchWrongAnswerPage({ page: 1 })
      set({
        wrongAnswers: items,
        wrongAnswersPagination: { currentPage: 1, pageSize: 50, totalCount, hasMore },
      })
      return { success: true, count: items.length }
    } catch (err) {
      console.warn('[DB] reloadWrongAnswers 失败，保留旧列表:', err)
      return { success: false, error: err.message }
    }
  },

  /** 分页查询 helper（未包装，用于 reload/loadMore 共享） */
  fetchWrongAnswerPage: async ({ page = 1, pageSize = 50 } = {}) => {
    try {
      const totalCount = await db.wrongAnswers.count()
      const items = await db.wrongAnswers
        .orderBy('createdAt')
        .reverse()
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .toArray()
      return { items, totalCount, hasMore: (page * pageSize) < totalCount }
    } catch (err) {
      throw err
    }
  },

  /** 从 Dexie 按主键加载单条错题（异常向上抛；真正不存在返回 null） */
  loadWrongAnswerById: async (id) => {
    const record = await db.wrongAnswers.get(id)
    if (record) {
      // 按 ID 合并进 Store（数据库版本覆盖旧值）
      const existing = get().wrongAnswers
      const idx = existing.findIndex(w => w.id === id)
      if (idx >= 0) {
        const updated = [...existing]
        updated[idx] = record
        set({ wrongAnswers: updated })
      } else {
        set({ wrongAnswers: [...existing, record] })
      }
    }
    return record || null
  },

  /** 从 Dexie 直接查询全部到期错题（按 ID 合并进 Store） */
  loadDueWrongAnswersFromDB: async () => {
    const now = new Date()
    const all = await db.wrongAnswers.toArray()
    const due = all.filter(w => isWrongAnswerDue(w, now))
    // 按 ID 合并进 Store，确保第 51 条等分页外记录可被复习
    if (due.length > 0) {
      const existing = get().wrongAnswers || []
      const map = new Map(existing.map(w => [w.id, w]))
      for (const record of due) map.set(record.id, record)
      set({ wrongAnswers: [...map.values()] })
    }
    return due
  },

  /** 从 Dexie 获取错题统计摘要（使用 filter，不用 where('graduated').equals） */
  loadWrongAnswerSummaryFromDB: async () => {
    try {
      const all = await db.wrongAnswers.toArray()
      const totalCount = all.length
      const graduatedCount = all.filter(w => w.graduated === true).length
      const now = new Date()
      const dueCount = all.filter(w => isWrongAnswerDue(w, now)).length
      const summary = { totalCount, graduatedCount, dueCount }
      set({
        wrongAnswerSummary: summary,
        wrongAnswerSummaryStatus: 'loaded',
        wrongAnswerSummaryError: null,
      })
      return { success: true, source: 'indexedDB', summary }
    } catch (err) {
      set({ wrongAnswerSummaryStatus: 'error', wrongAnswerSummaryError: err.message })
      throw err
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
    const today = toLocalDateKey(now)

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
      todayReviews: reviewLog.filter(r => r.reviewedAt && toLocalDateKey(new Date(r.reviewedAt)) === today).length,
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
      const dateStr = toLocalDateKey(d)
      const dayReviews = reviewLog.filter(r => r.reviewedAt && toLocalDateKey(new Date(r.reviewedAt)) === dateStr)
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
