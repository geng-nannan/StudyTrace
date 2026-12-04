/**
 * Flashcard Slice — 闪卡管理
 * 从原 useStore.js 行 80-250 区域提取
 * 包含：flashcards, starredCardIds, deletedCardIds, reviewMode, reviewSchedule 及所有相关 actions
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { fsrsSchedule } from '../../utils/fsrs.js'
import { generateId } from '../../utils/id.js'
import { parseLocalDate } from '../../utils/date.js'

/** 简单哈希，用于确定性 ID 生成 */
function hashStr(str) {
  let hash = 0
  for (let i = 0; i < (str || '').length; i++) {
    const chr = str.charCodeAt(i)
    hash = ((hash << 5) - hash) + chr
    hash |= 0
  }
  return Math.abs(hash).toString(36) + '-' + (str.length || 0).toString(36)
}

/** 模块级 inflight 防并发确认 */
const inFlightConfirmations = new Map()

/** 笔记正文发送上限，须与后端 aiLimits.flashcardNoteBytes 保持一致（256KB 字节） */
const NOTE_CONTENT_MAX_BYTES = 256 * 1024

/**
 * 按 UTF-8 字节上限截断文本，不切碎多字节字符。
 * 后端按字节（而不是字符）计量，单纯按字符截断会让长中文笔记被 413 拒绝。
 */
function truncateUtf8(text, maxBytes) {
  const encoder = new TextEncoder()
  if (encoder.encode(text).length <= maxBytes) return { text, truncated: false }
  let bytes = 0
  let end = 0
  for (const ch of text) {
    const size = encoder.encode(ch).length
    if (bytes + size > maxBytes) break
    bytes += size
    end += ch.length
  }
  return { text: text.slice(0, end), truncated: true }
}

export const createFlashcardSlice = (set, get) => ({
  // ==================== State ====================
  flashcards: [],
  starredCardIds: [],
  deletedCardIds: [],
  reviewMode: 'standard',
  reviewSchedule: { scheduleMode: 'standard', activeExamId: null, daysLeft: null },
  reviewLog: [],
  starredCards: [],
  cardTags: [],
  recentlyDeleted: null,

  // ==================== Actions ====================
  addFlashcard: (cardData) => {
    const newCard = {
      id: generateId(),
      front: cardData.front,
      back: cardData.back,
      noteId: cardData.noteId || null,
      tags: cardData.tags || [],
      knowledgePointIds: cardData.knowledgePointIds || [],
      nextReviewDate: new Date().toISOString(),
      intervalLevel: 0,
      correctCount: 0,
      repetitions: 0,
      easeFactor: 2.5,
      interval: 0,
      createdAt: new Date().toISOString(),
    }
    const updatedCards = [...get().flashcards, newCard]
    set({ flashcards: updatedCards })
    saveDataSync(STORAGE_KEYS.FLASHCARDS, updatedCards)
    db.flashcards.put(newCard).catch(err => console.warn('[DB] flashcards.put 失败:', err))
    setTimeout(() => get().checkAchievements(), 200)
    // 互联升级钩子：闪卡创建后注册新标签
    if (cardData.tags && cardData.tags.length > 0) {
      get().ensureTagsExist(cardData.tags)
    }
    return newCard
  },

  updateFlashcard: (id, updates) => {
    const updatedCards = get().flashcards.map(c => c.id === id ? { ...c, ...updates } : c)
    set({ flashcards: updatedCards })
    saveDataSync(STORAGE_KEYS.FLASHCARDS, updatedCards)
    db.flashcards.update(id, updates).catch(err => console.warn('[DB] flashcards.update 失败:', err))
  },

  deleteFlashcard: (id) => {
    const updatedCards = get().flashcards.filter(c => c.id !== id)
    set({ flashcards: updatedCards })
    saveDataSync(STORAGE_KEYS.FLASHCARDS, updatedCards)
    db.flashcards.delete(id).catch(err => console.warn('[DB] flashcards.delete 失败:', err))
  },

  /**
   * 自定义排序。返回 Promise<boolean>：true 表示新顺序已真正写入 IndexedDB。
   *
   * 旧实现只 set 内存 + saveDataSync，不落 Dexie——刷新后顺序丢失。
   * 现在把 order 写进 db.flashcards，loadFlashcardsFromDB 按 order 恢复。
   * 永不 reject，忽略返回值的旧调用方不受影响。
   */
  reorderFlashcards: async (fromId, toId) => {
    const cards = [...get().flashcards]
    const fromIdx = cards.findIndex(c => c.id === fromId)
    const toIdx = cards.findIndex(c => c.id === toId)
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return false
    const [moved] = cards.splice(fromIdx, 1)
    cards.splice(toIdx, 0, moved)
    // 整表重排后 order 必须连续重编，否则中间会留下空洞/重复值
    const reordered = cards.map((c, i) => ({ ...c, order: i }))
    set({ flashcards: reordered })
    saveDataSync(STORAGE_KEYS.FLASHCARDS, reordered)
    try {
      await db.transaction('rw', db.flashcards, async () => {
        for (const c of reordered) {
          await db.flashcards.update(c.id, { order: c.order })
        }
      })
      return true
    } catch (err) {
      console.warn('[DB] reorderFlashcards 落库失败:', err)
      return false
    }
  },

  addReviewLog: (entry) => {
    const now = new Date().toISOString()
    const record = { ...entry, id: generateId(), timestamp: now, reviewTime: now }
    const log = [...get().reviewLog, record].slice(-500)
    set({ reviewLog: log })
    saveDataSync(STORAGE_KEYS.REVIEW_LOG, log)
    db.reviewLogs.put(record).catch(err => console.warn('[DB] reviewLogs.put 失败:', err))
  },

  getDueFlashcards: () => {
    const now = new Date()
    const dueCards = get().flashcards.filter(c => {
      const next = new Date(c.nextReviewDate)
      return next <= now
    })
    const schedule = get().getReviewSchedule()
    if (schedule.mode === 'standard') {
      return dueCards.sort((a, b) => new Date(a.nextReviewDate) - new Date(b.nextReviewDate))
    }
    const examCards = schedule.activeExamId
      ? get().getExamRelatedCards(schedule.activeExamId)
      : []
    if (schedule.mode === 'sprint') {
      const allCards = [...dueCards]
      examCards.forEach(c => {
        if (!allCards.find(ac => ac.id === c.id)) allCards.push(c)
      })
      allCards.sort((a, b) => {
        const aExamRelated = examCards.some(ec => ec.id === a.id) ? 0 : 1
        const bExamRelated = examCards.some(ec => ec.id === b.id) ? 0 : 1
        if (aExamRelated !== bExamRelated) return aExamRelated - bExamRelated
        return (a.correctCount || 0) - (b.correctCount || 0)
      })
      return allCards
    }
    dueCards.sort((a, b) => {
      const aExamRelated = examCards.some(ec => ec.id === a.id) ? 0 : 1
      const bExamRelated = examCards.some(ec => ec.id === b.id) ? 0 : 1
      if (aExamRelated !== bExamRelated) return aExamRelated - bExamRelated
      return (a.correctCount || 0) - (b.correctCount || 0)
    })
    return dueCards
  },

  processReview: (cardId, result) => {
    const card = get().flashcards.find(c => c.id === cardId); if (!card) return
    let level = card.intervalLevel || 0; let correct = card.correctCount || 0
    const intervals = [1, 2, 4, 7, 15, 30]
    const now = new Date()
    let nextDate = new Date(now)
    if (result === 'again') {
      level = 0; correct = 0; nextDate.setMinutes(now.getMinutes() + 10)
    } else if (result === 'hard') {
      const days = Math.max(1, Math.floor((intervals[Math.min(level, intervals.length - 1)] || 1) / 2))
      nextDate.setDate(now.getDate() + days)
    } else if (result === 'good') {
      level = Math.min(level + 1, intervals.length - 1); correct += 1
      nextDate.setDate(now.getDate() + intervals[level])
    } else if (result === 'easy') {
      level = Math.min(level + 2, intervals.length - 1); correct += 1
      nextDate.setDate(now.getDate() + (intervals[level] || 30))
    }
    get().updateFlashcard(cardId, { intervalLevel: level, correctCount: correct, nextReviewDate: nextDate.toISOString() })
    get().addReviewLog({ cardId, result, prevLevel: card.intervalLevel || 0, newLevel: level })
    setTimeout(() => get().checkAchievements(), 200)
  },

  /** SM-2 算法处理复习 */
  processReviewSM2: (cardId, quality) => {
    const qMap = { again: 0, hard: 3, good: 4, easy: 5 }
    const q = typeof quality === 'string' ? (qMap[quality] ?? 3) : quality
    const card = get().flashcards.find(c => c.id === cardId); if (!card) return
    let repetitions = card.repetitions || 0
    let easeFactor = card.easeFactor || 2.5
    let interval = card.interval || 0
    if (q < 3) { repetitions = 0; interval = 0 } else {
      if (repetitions === 0) interval = 1
      else if (repetitions === 1) interval = 6
      else interval = Math.round(interval * easeFactor)
      repetitions += 1
    }
    easeFactor = Math.max(1.3, easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)))
    const nextDate = new Date()
    if (q < 3) { nextDate.setMinutes(nextDate.getMinutes() + 10) } else { nextDate.setDate(nextDate.getDate() + interval) }
    get().updateFlashcard(cardId, {
      interval, repetitions, easeFactor,
      nextReviewDate: nextDate.toISOString(),
      correctCount: (card.correctCount || 0) + (q >= 3 ? 1 : 0),
    })
    get().addReviewLog({ cardId, result: quality, sm2: { interval, repetitions, easeFactor } })
    // 互联升级钩子：复习后检测闭环
    setTimeout(() => {
      const currentState = get()
      const reviewCard = currentState.flashcards.find(c => c.id === cardId)
      if (reviewCard && reviewCard.noteId) {
        const activeCycle = currentState.learningCycleLogs.find(c => c.noteId === reviewCard.noteId && c.status === 'in_progress')
        if (activeCycle) {
          const relatedCards = currentState.contentLinks
            .filter(l => l.sourceType === 'note' && l.sourceId === activeCycle.noteId && l.targetType === 'flashcard' && l.linkType === 'derived')
            .map(l => currentState.flashcards.find(c => c.id === l.targetId))
            .filter(Boolean)
          const totalFlashcards = relatedCards.length
          const today = new Date().toDateString()
          const reviewedCount = relatedCards.filter(c =>
            currentState.reviewLog.some(r => r.cardId === c.id && new Date(r.timestamp).toDateString() === today)
          ).length
          if (totalFlashcards > 0 && reviewedCount >= totalFlashcards) {
            currentState.updateCycleStep(activeCycle.id, 'review', { completed: true, reviewedCount, totalCount: totalFlashcards })
          } else {
            currentState.updateCycleStep(activeCycle.id, 'review', { reviewedCount, totalCount: totalFlashcards })
          }
        }
      }
    }, 200)
  },

  // ==================== Phase 1: FSRS-5 ====================

  fsrsParams: {},

  /** FSRS-5 算法处理复习 */
  processReviewFSRS: (cardId, rating) => {
    const card = get().flashcards.find(c => c.id === cardId)
    if (!card) return

    const fsrsData = get().fsrsParams[cardId] || {
      fsrsDifficulty: card.fsrsDifficulty ?? 3.0,
      fsrsStability: card.fsrsStability ?? 1.0,
      lastReviewedAt: card.lastReviewedAt || null,
    }

    const result = fsrsSchedule(fsrsData, rating)

    // 更新卡片
    get().updateFlashcard(cardId, {
      nextReviewDate: result.nextReviewDate,
      lastReviewedAt: new Date().toISOString(),
      fsrsDifficulty: result.difficulty,
      fsrsStability: result.stability,
      correctCount: (card.correctCount || 0) + (result.rating >= 3 ? 1 : 0),
      repetitions: (card.repetitions || 0) + 1,
    })

    // 持久化 FSRS 参数
    const updatedParams = {
      ...get().fsrsParams,
      [cardId]: {
        fsrsDifficulty: result.difficulty,
        fsrsStability: result.stability,
        lastReviewedAt: new Date().toISOString(),
      },
    }
    set({ fsrsParams: updatedParams })
    db.fsrsParams.put({ cardId, ...updatedParams[cardId] }).catch(err =>
      console.warn('[DB] fsrsParams.put 失败:', err)
    )

    // 记录复习日志
    get().addReviewLog({
      cardId,
      result: rating,
      fsrs: {
        difficulty: result.difficulty,
        stability: result.stability,
        retrievability: result.retrievability,
        interval: result.interval,
        rating: result.rating,
      },
    })
    setTimeout(() => get().checkAchievements(), 200)
  },

  // ==================== Phase 2: 交错复习 ====================

  /** 获取交错排序的待复习卡片 */
  getInterleavedDueCards: () => {
    const due = get().getDueFlashcards()
    if (due.length <= 1) return due

    // 按首标签（科目）分组
    const groups = {}
    due.forEach(card => {
      const subject = card.tags?.[0] || 'other'
      if (!groups[subject]) groups[subject] = []
      groups[subject].push(card)
    })

    // 每组内部按 nextReviewDate 排序
    Object.values(groups).forEach(g => {
      g.sort((a, b) => new Date(a.nextReviewDate) - new Date(b.nextReviewDate))
    })

    // 轮询交错：从每组依次取卡
    const result = []
    const keys = Object.keys(groups)
    let idx = 0
    while (result.length < due.length) {
      const key = keys[idx % keys.length]
      const group = groups[key]
      if (group.length > 0) {
        result.push(group.shift())
      }
      idx++
    }
    return result
  },

  // ==================== Phase 3: 困惑检测 ====================

  /** 检测困惑信号 */
  detectConfusion: () => {
    const log = get().reviewLog
    if (log.length < 3) return false

    const recent = log.slice(-10)
    const now = Date.now()

    // 条件1: 最近3次都是 again
    const last3 = recent.slice(-3)
    const allAgain = last3.every(e => e.result === 'again')

    // 条件2: 最近一次操作超过60秒前（卡住了）
    const lastEntry = recent[recent.length - 1]
    const lastTime = lastEntry?.timestamp ? new Date(lastEntry.timestamp).getTime() : 0
    const stuckOver60s = (now - lastTime) > 60000

    // 条件3: 最近3分钟内切换了3个以上不同标签
    const threeMinAgo = now - 180000
    const recentByTime = recent.filter(e =>
      e.timestamp && new Date(e.timestamp).getTime() > threeMinAgo
    )
    const uniqueTags = new Set()
    recentByTime.forEach(e => {
      const card = get().flashcards.find(c => c.id === e.cardId)
      if (card?.tags?.[0]) uniqueTags.add(card.tags[0])
    })

    if (allAgain && stuckOver60s && uniqueTags.size >= 3) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('confusion-detected', {
          detail: { cardId: lastEntry?.cardId, recentTags: [...uniqueTags] }
        }))
      }
      return true
    }
    return false
  },

  /**
   * 按显式标题/正文预生成闪卡草稿（本地 vault 笔记用）
   *
   * vault 笔记不在浏览器 notes 表里，无法靠 noteId 反查内容，必须由调用方传入
   * 当前编辑中的标题与正文。截断、来源标识、失败降级三处行为与浏览器笔记一致。
   */
  previewFlashcardsFromContent: async ({ noteId, title, content }) => {
    if (!content) return []
    const noteTitle = title || '无标题'
    const batchId = 'draft-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
    const { text: noteContent, truncated } = truncateUtf8(content, NOTE_CONTENT_MAX_BYTES)
    try {
      const { default: aiClient } = await import('../../services/aiClient.js')
      const result = await aiClient.flashcards({ noteContent, noteTitle })
      if (result.error) throw new Error(result.error)
      return (result.cards || []).map((fc, idx) => {
        const draftId = batchId + '-' + idx
        return {
          _draftBatchId: batchId,
          _draftId: draftId,
          _persistedCardId: 'pc-' + hashStr(draftId),
          noteId,
          front: fc.front,
          back: fc.back,
          _source: 'ai',
          _noteTruncated: truncated,
        }
      })
    } catch (err) {
      console.error('AI 生成闪卡失败，改用本地简易草稿:', err)
      const lines = content.split('\n').filter(l => l.trim().length > 5)
      return lines.slice(0, 3).map((line, idx) => {
        const draftId = batchId + '-' + idx
        const q = line.length > 30 ? line.slice(0, 30) + '...' : line
        return {
          _draftBatchId: batchId,
          _draftId: draftId,
          _persistedCardId: 'pc-' + hashStr(draftId),
          noteId,
          front: '笔记"' + noteTitle + '"中的内容：' + q + ' 是什么意思？',
          back: line,
          _source: 'local-fallback',
          _noteTruncated: truncated,
        }
      })
    }
  },

  /** 预生成闪卡草稿（浏览器笔记）：按 noteId 取当前内容后委托给按内容的入口 */
  previewFlashcardsFromNote: async (noteId) => {
    const note = get().notes.find(n => n.id === noteId)
    if (!note || !note.content) return []
    return get().previewFlashcardsFromContent({
      noteId,
      title: note.title,
      content: note.content,
    })
  },

  /** 确认保存一批闪卡草稿（异步 + 事务 + 幂等） */
  confirmFlashcardsFromNote: async (noteId, cardDataArray) => {
    if (!Array.isArray(cardDataArray) || cardDataArray.length === 0) return []
    const batchId = cardDataArray[0]?._draftBatchId

    // 模块级 inflight 防并发
    if (batchId && inFlightConfirmations.has(batchId)) {
      return inFlightConfirmations.get(batchId)
    }

    // 检查 Store 中是否已有该批草稿的卡片
    if (batchId) {
      const existing = get().flashcards.filter(c => c._sourceBatchId === batchId)
      if (existing.length > 0) {
        const promise = Promise.resolve(existing)
        inFlightConfirmations.set(batchId, promise)
        return existing
      }
    }

    const now = new Date().toISOString()
    // 使用 _persistedCardId 作为最终闪卡主键
    const cardsToCreate = cardDataArray.map(cardData => ({
      id: cardData._persistedCardId || hashStr(cardData._draftId || cardData.front),
      front: cardData.front || '',
      back: cardData.back || '',
      noteId,
      tags: [],
      knowledgePointIds: [],
      nextReviewDate: now,
      intervalLevel: 0,
      correctCount: 0,
      repetitions: 0,
      easeFactor: 2.5,
      interval: 0,
      createdAt: now,
      _sourceBatchId: batchId || null,
    }))

    // 内容链接用确定性 ID
    const linksToCreate = noteId
      ? cardsToCreate.map(card => ({
          id: 'link-' + hashStr(noteId + '-' + card.id),
          sourceType: 'note',
          sourceId: noteId,
          targetType: 'flashcard',
          targetId: card.id,
          linkType: 'derived',
        }))
      : []

    // 使用文件顶部已有的 db 模块（无动态 import）
    const execConfirm = async () => {
      try {
        if (typeof db.transaction === 'function') {
          await db.transaction('rw', db.flashcards, db.contentLinks, async () => {
            for (const card of cardsToCreate) {
              const exists = await db.flashcards.get(card.id)
              if (!exists) await db.flashcards.add(card)
            }
            for (const link of linksToCreate) {
              const exists = await db.contentLinks.get(link.id)
              if (!exists) await db.contentLinks.add(link)
            }
          })
        } else {
          for (const card of cardsToCreate) {
            const exists = await db.flashcards.get(card.id)
            if (!exists) await db.flashcards.add(card)
          }
        }

        // 事务成功后按 card ID 合并更新 Store
        const existingMap = new Map(get().flashcards.map(c => [c.id, c]))
        for (const card of cardsToCreate) {
          if (!existingMap.has(card.id)) existingMap.set(card.id, card)
        }
        set({ flashcards: [...existingMap.values()] })

        const currentState = get()
        const activeCycle = currentState.learningCycleLogs?.find(
          c => c.noteId === noteId && c.status === 'in_progress'
        )
        if (activeCycle) {
          currentState.updateCycleStep(activeCycle.id, 'flashcard', {
            completed: true,
            generatedCount: cardsToCreate.length,
          })
        }
        return cardsToCreate
      } catch (dbErr) {
        console.error('[DB] confirmFlashcardsFromNote 事务失败:', dbErr)
        throw dbErr
      }
    }

    // 在任何 await 前创建并登记 Promise（同步返回同一 Promise）
    const promise = execConfirm()
    if (batchId) inFlightConfirmations.set(batchId, promise)

    // 使用 then(cleanup, cleanup) 避免 finally 产生 unhandledRejection
    const cleanup = () => {
      if (batchId) inFlightConfirmations.delete(batchId)
    }
    promise.then(cleanup, cleanup)

    return promise
  },

  getReviewSchedule: () => {
    const exams = get().exams || []
    const now = new Date()
    now.setHours(0, 0, 0, 0)
    const urgentExams = exams.filter(e => parseLocalDate(e.examDate) >= now).sort((a, b) => parseLocalDate(a.examDate) - parseLocalDate(b.examDate))
    if (urgentExams.length === 0) {
      set({ reviewSchedule: { scheduleMode: 'standard', activeExamId: null, daysLeft: null } })
      return { mode: 'standard', activeExamId: null, daysLeft: null }
    }
    const nearestExam = urgentExams[0]
    const examDate = parseLocalDate(nearestExam.examDate)
    examDate.setHours(0, 0, 0, 0)
    const daysLeft = Math.round((examDate - now) / 86400000)
    let mode = 'standard'
    if (daysLeft <= 7) mode = 'sprint'
    else if (daysLeft <= 14) mode = 'accelerated'
    const result = { mode, activeExamId: nearestExam.id, daysLeft }
    set({ reviewSchedule: { scheduleMode: mode, activeExamId: nearestExam.id, daysLeft } })
    return result
  },

  getExamRelatedCards: (examId) => {
    const exam = get().exams.find(e => e.id === examId); if (!exam) return []
    return get().flashcards.filter(c => (c.tags || []).some(t => t.toLowerCase().includes(exam.subject.toLowerCase())))
  },

  getTodayReviewSelection: (maxCount = null) => {
    const cap = maxCount || get().dailyGoals.reviewCapTarget || 30
    const schedule = get().getReviewSchedule()
    const allDue = get().getDueFlashcards()
    if (allDue.length <= 50 || allDue.length <= cap) return { cards: allDue, isCapped: false, totalDue: allDue.length }
    const examRelated = schedule.activeExamId ? get().getExamRelatedCards(schedule.activeExamId) : []
    const scored = allDue.map(card => {
      let priority = 0
      if (examRelated.some(ec => ec.id === card.id)) priority += 3
      if ((card.correctCount || 0) < 2) priority += 2
      const daysOverdue = Math.round((new Date() - new Date(card.nextReviewDate)) / 86400000)
      if (daysOverdue > 3) priority += 1
      return { card, priority }
    })
    scored.sort((a, b) => b.priority - a.priority)
    const selected = scored.slice(0, cap).map(s => s.card)
    return { cards: selected, isCapped: true, totalDue: allDue.length, selectedCount: selected.length, label: '今日精选' }
  },

  starCard: (id) => {
    const starred = [...get().starredCards, id]
    set({ starredCards: starred })
    saveDataSync(STORAGE_KEYS.STARRED_CARDS, starred)
  },
  unstarCard: (id) => {
    const starred = get().starredCards.filter(sid => sid !== id)
    set({ starredCards: starred })
    saveDataSync(STORAGE_KEYS.STARRED_CARDS, starred)
  },
  toggleStarCard: (cardId) => {
    const starred = get().starredCards.includes(cardId)
      ? get().starredCards.filter(id => id !== cardId)
      : [...get().starredCards, cardId]
    set({ starredCards: starred })
    saveDataSync(STORAGE_KEYS.STARRED_CARDS, starred)
  },
  isCardStarred: (cardId) => get().starredCards.includes(cardId),

  addCardTag: (tag) => {
    const tags = [...new Set([...get().cardTags, tag.trim()])].sort()
    set({ cardTags: tags })
    saveDataSync(STORAGE_KEYS.CARD_TAGS, tags)
  },
  removeCardTag: (tag) => {
    const tags = get().cardTags.filter(t => t !== tag)
    set({ cardTags: tags })
    saveDataSync(STORAGE_KEYS.CARD_TAGS, tags)
  },

  setReviewMode: (mode) => set({ reviewMode: mode }),
  setReviewSchedule: (schedule) => set({ reviewSchedule: schedule }),

  /**
   * 删除（可撤销）。内存、localStorage 与 IndexedDB 必须同时落地：
   * 只改内存会让记录在刷新后从数据库复活（ST-AUD-018）。
   * 数据库删除失败时恢复内存并返回 { ok: false }，不谎报删除成功。
   */
  deleteWithUndo: async (type, item) => {
    const listKey = type === 'note' ? 'notes' : 'flashcards'
    const storageKey = type === 'note' ? STORAGE_KEYS.NOTES : STORAGE_KEYS.FLASHCARDS
    const table = type === 'note' ? db.notes : db.flashcards
    const snapshot = get()[listKey]
    const updated = snapshot.filter(x => x.id !== item.id)

    set({ [listKey]: updated })
    saveDataSync(storageKey, updated)
    try {
      await table.delete(item.id)
    } catch (err) {
      console.warn('[DB] 删除失败，已恢复记录:', err)
      set({ [listKey]: snapshot })
      saveDataSync(storageKey, snapshot)
      return { ok: false, error: err.message }
    }
    set({ recentlyDeleted: { type, item } })
    return { ok: true }
  },
  /** 撤销删除：内存与 IndexedDB 一起恢复，失败时不改内存并报告 */
  undoDelete: async () => {
    const deleted = get().recentlyDeleted
    if (!deleted) return { ok: true }
    const listKey = deleted.type === 'note' ? 'notes' : 'flashcards'
    const storageKey = deleted.type === 'note' ? STORAGE_KEYS.NOTES : STORAGE_KEYS.FLASHCARDS
    const table = deleted.type === 'note' ? db.notes : db.flashcards
    const restored = [...get()[listKey], deleted.item]

    try {
      await table.put(deleted.item)
    } catch (err) {
      console.warn('[DB] 撤销删除失败:', err)
      return { ok: false, error: err.message }
    }
    set({ [listKey]: restored, recentlyDeleted: null })
    saveDataSync(storageKey, restored)
    return { ok: true }
  },
  dismissUndo: () => set({ recentlyDeleted: null }),

  /** 从 IndexedDB 加载 */
  loadFlashcardsFromDB: async () => {
    try {
      const flashcards = await db.flashcards.toArray()
      const reviewLogs = await db.reviewLogs.toArray()
      // 按自定义顺序恢复；order 缺失的排在后面，彼此按 createdAt 兜底。
      const byOrder = (a, b) => {
        const ao = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER
        const bo = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER
        if (ao !== bo) return ao - bo
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      }
      set({
        flashcards: flashcards.length > 0 ? flashcards.sort(byOrder) : (loadDataSync(STORAGE_KEYS.FLASHCARDS) || []),
        reviewLog: reviewLogs.length > 0 ? reviewLogs : (loadDataSync(STORAGE_KEYS.REVIEW_LOG) || []),
      })
      return { success: true, source: flashcards.length > 0 ? 'indexedDB' : 'fallback' }
    } catch (err) {
      console.warn('[DB] loadFlashcardsFromDB 失败:', err)
      set({
        flashcards: loadDataSync(STORAGE_KEYS.FLASHCARDS) || [],
        reviewLog: loadDataSync(STORAGE_KEYS.REVIEW_LOG) || [],
      })
      return { success: true, source: 'fallback' }
    }
  },

  // ==================== Smart Difficulty (PathFlow) ====================

  /**
   * Get recent accuracy for a flashcard (last N reviews)
   * @param {string} cardId
   * @param {number} [n=5]
   * @returns {number[]}
   */
  getRecentAccuracy: (cardId, n = 5) => {
    const logs = get().reviewLog.filter(l => l.cardId === cardId)
    const sorted = [...logs].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    return sorted.slice(0, n).map(l => {
      if (l.result === 'good' || l.result === 'easy') return 1
      if (l.result === 'hard') return 0.6
      return 0
    })
  },

  /**
   * Adjust smart difficulty level based on recent accuracy
   * Delegates to API if available, falls back to local algorithm
   * @param {string} cardId
   * @param {number} currentDifficulty - 1-5
   * @returns {Promise<number>} adjusted difficulty
   */
  adjustSmartDifficulty: async (cardId, currentDifficulty = 3) => {
    const recentAccuracy = get().getRecentAccuracy(cardId, 5)

    if (recentAccuracy.length === 0) return currentDifficulty

    try {
      // 后端该端点已纳入统一认证，需携带配对令牌 / 云模式 JWT
      const { buildAuthHeaders } = await import('../../services/apiClient.js')
      const response = await fetch('/api/adaptive-difficulty/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await buildAuthHeaders()) },
        body: JSON.stringify({
          nodeId: cardId,
          currentDifficulty,
          recentAccuracy,
          targetBand: [0.70, 0.85],
        }),
      })

      if (response.ok) {
        const result = await response.json()
        if (result.code === 0 && result.data) {
          const adjusted = result.data.adjustedDifficulty
          // Persist to DB
          db.difficultyConfig.put({
            nodeId: cardId,
            currentLevel: adjusted,
            targetBand: '0.70-0.85',
          }).catch(err => console.warn('[DB] difficultyConfig.put 失败:', err))
          return adjusted
        }
      }
    } catch (err) {
      console.warn('[Flashcard] adjustSmartDifficulty API 失败，使用本地算法:', err)
    }

    // Local fallback algorithm
    const avgAccuracy = recentAccuracy.reduce((s, v) => s + v, 0) / recentAccuracy.length
    let adjusted = currentDifficulty

    if (avgAccuracy > 0.85) {
      adjusted = Math.min(5, currentDifficulty + 1)
    } else if (avgAccuracy < 0.70) {
      adjusted = Math.max(1, currentDifficulty - 1)
    }

    // Persist locally
    db.difficultyConfig.put({
      nodeId: cardId,
      currentLevel: adjusted,
      targetBand: '0.70-0.85',
    }).catch(err => console.warn('[DB] difficultyConfig.put 失败:', err))

    return adjusted
  },
})
