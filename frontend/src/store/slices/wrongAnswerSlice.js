/**
 * WrongAnswer Slice — 错题管理
 * 包含：wrongAnswers[], pendingImages[], scanningStatus, wrongAnswerReviewLog[]
 * 及 FSRS-5 错题复习闭环（排期复习 + 毕业机制）
 * 双重写入：Zustand state + Dexie IndexedDB
 */
import { saveDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { fsrsSchedule } from '../../utils/fsrs.js'
import { generateId } from '../../utils/id.js'
import {
  deriveWrongAnswerStatus,
  transitionWrongAnswerStatus,
  TRANSITION_EVENTS,
  MASTERY_CONSECUTIVE_THRESHOLD,
  // CONTRACT-v2 §1 / §4：内容确认状态、统计资格与复习资格
  WRONG_ANSWER_STATUS,
} from '../../domain/wrongAnswerStatus.js'

/**
 * 标签调色板镜像（与 store/slices/learningSlice.js 的 TAG_COLORS 保持一致）。
 * 不跨 slice 导入以避免循环依赖；仅用于 saveScanBatch 事务内新建标签时着色。
 */
import {
  TAG_COLOR_PALETTE,
  SCAN_INTENT_RULES,
  normalizeThreeState,
  nonEmptyText,
  getCurrentCorrectReviewSequence,
} from './wrong-answer/shared.js'
import { createWrongAnswerReviewActions } from './wrong-answer/review.js'
import { createWrongAnswerStatsActions } from './wrong-answer/stats.js'

// 兼容既有导入路径（该函数历史上从本文件导出）
export { getCurrentCorrectReviewSequence } from './wrong-answer/shared.js'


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
      // 阅读材料（语文/英语阅读题原文）：与题干分开存，复习时必须先看到材料才能作答
      passageText: data.passageText || '',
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

  /**
   * 原子保存一个扫描批次（CONTRACT-v2 §3 / 场景 A03 / A05）。
   *
   * - 稳定 ID：调用方传入 item.id（形如 `${batchId}-wa-${index}`）；同 ID 已存在则覆盖更新，不新增，重复点击最多一条。
   * - 原子：一次 db.transaction('rw', db.wrongAnswers, db.tags) 写入全部记录与新增标签；
   *   事务抛错 → 不改内存、不注册标签，返回 { ok:false, code:'DB_WRITE_FAILED' }。
   * - 事务成功后才 set({ wrongAnswers }) 并 ensureTagsExist。
   *
   * @param {Object} params
   * @param {Array}  params.items   待保存记录（已带稳定 id 与三态 isCorrect）
   * @param {string} params.intent  'draft' | 'wrong_answer' | 'practice'
   * @param {string} params.batchId 批次 ID
   * @returns {Promise<{ ok: boolean, savedIds: string[], error?: string, code?: string }>}
   */
  saveScanBatch: async ({ items, intent, batchId } = {}) => {
    const rule = SCAN_INTENT_RULES[intent]
    if (!rule) {
      return { ok: false, savedIds: [], code: 'INVALID_ITEMS', error: '保存失败：intent 仅支持 draft / wrong_answer / practice' }
    }
    if (!Array.isArray(items) || items.length === 0) {
      return { ok: false, savedIds: [], code: 'INVALID_ITEMS', error: '保存失败：没有可保存的题目' }
    }

    // ── 入口校验：稳定 ID 必填；wrong_answer / practice 的判定必须明确 ──
    const ids = items.map(item => (item && typeof item.id === 'string' ? item.id.trim() : ''))
    const missingIdIdx = ids.findIndex(id => !id)
    if (missingIdIdx !== -1) {
      return { ok: false, savedIds: [], code: 'INVALID_ITEMS', error: `保存失败：第 ${missingIdIdx + 1} 题缺少稳定 ID` }
    }
    if (rule.isCorrect === 'must-false') {
      const idx = items.findIndex(item => item.isCorrect !== false)
      if (idx !== -1) {
        return { ok: false, savedIds: [], code: 'INVALID_ITEMS', error: `保存失败：第 ${idx + 1} 题尚未判定为答错，请先核对或改为「保存待核对」` }
      }
    }
    if (rule.isCorrect === 'must-true') {
      const idx = items.findIndex(item => item.isCorrect !== true)
      if (idx !== -1) {
        return { ok: false, savedIds: [], code: 'INVALID_ITEMS', error: `保存失败：第 ${idx + 1} 题尚未判定为答对，无法保存为练习记录` }
      }
    }

    const now = new Date().toISOString()
    const existingById = new Map((get().wrongAnswers || []).map(wa => [wa.id, wa]))

    // ── §4 intent → 记录字段映射 ──
    const records = items.map((item, index) => {
      const previous = existingById.get(ids[index]) || {}
      // isCorrect：draft 原样承接三态（含 null）；wrong_answer 强制 false；practice 强制 true
      const isCorrect = rule.isCorrect === 'must-false' ? false
        : rule.isCorrect === 'must-true' ? true
        : normalizeThreeState(item.isCorrect)
      const correctAnswer = typeof item.correctAnswer === 'string' ? item.correctAnswer : ''
      // status：draft → draft；wrong_answer → 有正确答案为 corrected，否则 confirmed；practice → confirmed
      const status = rule.captureIntent === 'draft'
        ? WRONG_ANSWER_STATUS.DRAFT
        : (rule.captureIntent === 'wrong_answer' && nonEmptyText(correctAnswer)
          ? WRONG_ANSWER_STATUS.CORRECTED
          : WRONG_ANSWER_STATUS.CONFIRMED)
      // confidence 表示「原卷题干置信度」；学生作答置信度与备注为独立字段，缺失即 null，绝不回落到原卷值（SC-06）
      const originConfidence = typeof item.originConfidence === 'number'
        ? item.originConfidence
        : (typeof item.confidence === 'number' ? item.confidence : null)
      // A10：判分已作废的题不许再从旧记录里把作废的分数「捞」回来——
      // 否则「改了作答」→ 重存 → 旧分数复活，等于拿改过的题冒充原来的评分
      const gradingInvalidated = item.gradingStatus === 'invalidated'

      return {
        // 重存同一稳定 ID 时保留既有 FSRS / 掌握状态 / 首次创建时间
        ...previous,
        id: ids[index],
        subject: item.subject || '',
        questionType: item.questionType || 'choice',
        questionText: item.questionText || '',
        // 阅读材料：与题干分开落库；重存同一 ID 时若本次没识别到材料，保留旧材料
        passageText: typeof item.passageText === 'string'
          ? item.passageText.trim()
          : (previous.passageText || ''),
        options: Array.isArray(item.options) ? item.options : [],
        studentAnswer: item.studentAnswer || '',
        correctAnswer,
        isCorrect,
        // 客观评分（解答题）
        score: typeof item.score === 'number' ? item.score : (gradingInvalidated ? null : (previous.score ?? null)),
        maxScore: typeof item.maxScore === 'number' ? item.maxScore : (previous.maxScore ?? null),
        verdict: gradingInvalidated ? null : (item.verdict ?? previous.verdict ?? null),
        scorePoints: Array.isArray(item.scorePoints) ? item.scorePoints : (gradingInvalidated ? [] : (previous.scorePoints || [])),
        referencePoints: Array.isArray(item.referencePoints) ? item.referencePoints : (previous.referencePoints || []),
        explanation: item.explanation || previous.explanation || '',
        status,
        tags: Array.isArray(item.tags) ? item.tags : (previous.tags || []),
        knowledgePointIds: Array.isArray(item.knowledgePointIds) ? item.knowledgePointIds : (previous.knowledgePointIds || []),
        sourceName: item.sourceName || previous.sourceName || '',
        sourceDate: item.sourceDate || previous.sourceDate || null,
        pageNumber: item.pageNumber ?? previous.pageNumber ?? null,
        answerPageNumber: item.answerPageNumber ?? previous.answerPageNumber ?? null,
        questionNumber: item.questionNumber ?? previous.questionNumber ?? null,
        correctionText: item.correctionText || '',
        correctionSteps: Array.isArray(item.correctionSteps) ? item.correctionSteps : [],
        attempts: Array.isArray(item.attempts) ? item.attempts : (previous.attempts || []),
        recurrenceCount: item.recurrenceCount ?? previous.recurrenceCount ?? 0,
        lastAttemptAt: previous.lastAttemptAt ?? null,
        variantPracticeIds: Array.isArray(item.variantPracticeIds) ? item.variantPracticeIds : (previous.variantPracticeIds || []),
        confidence: originConfidence,
        sourceImageId: item.sourceImageId || previous.sourceImageId || null,
        sourceBatchId: item.sourceBatchId || batchId || '',
        sourceType: item.sourceType || previous.sourceType || 'scan',
        sourcePaperId: item.sourcePaperId || previous.sourcePaperId || null,
        flashcardId: previous.flashcardId ?? null,
        captureSessionId: item.captureSessionId || previous.captureSessionId || null,
        errorType: item.errorType || previous.errorType || null,
        reviewed: rule.reviewed,
        createdAt: previous.createdAt || now,
        updatedAt: now,
        // ── CONTRACT-v2 §1 / §2.1 新增字段：原样承接 ──
        recognitionStatus: item.recognitionStatus || 'completed',
        matchStatus: item.matchStatus ?? null,
        matchMethod: item.matchMethod || 'none',
        matchNote: item.matchNote || '',
        matchCandidates: Array.isArray(item.matchCandidates) ? item.matchCandidates : [],
        confirmationStatus: rule.confirmationStatus,
        captureIntent: rule.captureIntent,
        gradingStatus: item.gradingStatus || 'not_requested',
        gradingFailed: item.gradingFailed === true,
        scoreRate: typeof item.scoreRate === 'number' ? item.scoreRate : null,
        answerSource: item.answerSource || 'ai_derived',
        originConfidence,
        studentConfidence: typeof item.studentConfidence === 'number' ? item.studentConfidence : null,
        studentNote: typeof item.studentNote === 'string' ? item.studentNote : '',
        questionId: item.questionId ?? null,
        questionNumberRaw: item.questionNumberRaw ?? null,
        questionNumberNormalized: item.questionNumberNormalized ?? null,
        mainNumber: item.mainNumber ?? null,
        subQuestionPath: item.subQuestionPath ?? null,
      }
    })

    const tagNames = [...new Set(
      records.flatMap(r => (r.tags || []).map(tag => String(tag).trim())).filter(Boolean)
    )]

    // ── 单事务原子写入：记录 + 新增标签 ──
    let insertedTags = []
    try {
      await db.transaction('rw', db.wrongAnswers, db.tags, async () => {
        await db.wrongAnswers.bulkPut(records)
        if (tagNames.length > 0) {
          const knownNames = new Set((await db.tags.toArray()).map(tag => tag.name))
          const missing = tagNames.filter(name => !knownNames.has(name))
          if (missing.length > 0) {
            insertedTags = missing.map((name, i) => ({
              id: generateId(),
              name,
              color: TAG_COLOR_PALETTE[(knownNames.size + i) % TAG_COLOR_PALETTE.length],
              counts: { notes: 0, flashcards: 0, nodes: 0, feynman: 0, reflections: 0 },
              createdAt: now,
            }))
            await db.tags.bulkPut(insertedTags)
          }
        }
      })
    } catch (err) {
      insertedTags = []
      console.error('[DB] saveScanBatch 事务失败，整批不落地:', err)
      return { ok: false, savedIds: [], code: 'DB_WRITE_FAILED', error: '错题保存失败，本次未写入任何数据，请重试' }
    }

    // ── 事务成功后才更新内存 ──
    const savedIds = [...new Set(ids)]
    const recordById = new Map(records.map(record => [record.id, record]))
    const memory = get().wrongAnswers || []
    const memoryIds = new Set(memory.map(wa => wa.id))
    const merged = memory.map(wa => recordById.get(wa.id) || wa)
    for (const record of records) {
      if (!memoryIds.has(record.id)) merged.push(record)
    }
    set({ wrongAnswers: merged })

    if (insertedTags.length > 0) {
      // 事务内新建的标签同步进标签池，避免 ensureTagsExist 再插一条同名标签
      const globalTags = [...(get().globalTags || []), ...insertedTags]
      set({ globalTags })
      if (STORAGE_KEYS.GLOBAL_TAGS) saveDataSync(STORAGE_KEYS.GLOBAL_TAGS, globalTags)
    }
    if (typeof get().ensureTagsExist === 'function' && tagNames.length > 0) {
      get().ensureTagsExist(tagNames)
    }
    get().invalidateDashboardSummary?.()

    return { ok: true, savedIds }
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
  submitWrongAnswerReview: async ({ wrongAnswerId, answerText, rating, reviewedAt, sessionId, isCorrect, selfAssessed }) => {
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

      // ST-P0-04b：把这次已确认的复测结果接进 BKT 主链路。
      // 只有调用方明确给出布尔 isCorrect（客观题系统判定）才算确认结果；
      // 自评（selfAssessed）或 isCorrect 未知时 isCorrect 传 null → planMasteryWrite 判定不写，并记跳过原因。
      // 轮次取 logId（wrongAnswerId + sessionId），同一轮重复提交 eventId 不变。
      let mastery = null
      if (typeof get().recordConfirmedAnswer === 'function') {
        mastery = get().recordConfirmedAnswer([{
          source: 'wrongAnswer',
          itemId: wrongAnswerId,
          round: sessionId,
          isCorrect: selfAssessed === true ? null : (typeof isCorrect === 'boolean' ? isCorrect : null),
          knowledgePointIds: wa.knowledgePointIds || [],
        }])
      }

      return { success: true, item: updatedWA, logEntry, mastery }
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
  ...createWrongAnswerStatsActions(set, get),
  ...createWrongAnswerReviewActions(set, get),
})
