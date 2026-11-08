/**
 * 错题查询与统计。
 *
 * 从 wrongAnswerSlice.js 拆出：这一组只读 wrongAnswers / reviewLog 并做聚合，
 * 写操作委托给 get().updateWrongAnswer。统计口径以 domain/wrongAnswerStatus 为准
 * （countsAsError 决定一条记录是否计入错误率）。
 */
import { loadDataSync, STORAGE_KEYS } from '../../../utils/storage.js'
import { db } from '../../../db/db.js'
import { toLocalDateKey } from '../../../utils/date.js'
import { countsAsError, isWrongAnswerDue } from '../../../domain/wrongAnswerStatus.js'
import { loadWrongAnswerReviewLog, loadReviewLogsFromDB } from './shared.js'

export function createWrongAnswerStatsActions(set, get) {
  return {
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

    /** 统计数据（错误统计口径：只统计已确认的错题，未判定/草稿不计入） */
    getWrongAnswerStats: () => {
      const all = get().wrongAnswers
      // CONTRACT-v2 §4 / A02：未确认草稿与待核对题不计入错误统计
      const errors = all.filter(countsAsError)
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

      errors.forEach(item => {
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
      const recentWeek = errors.filter(item => item.createdAt >= oneWeekAgo).length

      return {
        // total 为既有字段名（口径 = 计入错误的错题数）；全部记录数见 allCount
        total: errors.length,
        allCount: all.length,
        /** 参与本次统计的样本量（= 计入错误的错题数）；为 0 时上层不得把比率读成 0 */
        sampleSize: errors.length,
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

    /** 获取归因统计（错误统计口径：只统计已确认的错题） */
    getErrorTypeStats: () => {
      const all = get().wrongAnswers
      const errors = all.filter(countsAsError)
      const stats = { concept: 0, calculation: 0, reading: 0, forgetting: 0, unclassified: 0 }
      errors.forEach(item => {
        if (item.errorType && stats[item.errorType] !== undefined) {
          stats[item.errorType]++
        } else {
          stats.unclassified++
        }
      })
      // 针对性建议
      const suggestions = []
      // total 为真实样本量（不再用 `|| 1` 伪造分母）：样本为 0 时不出任何比例结论
      const total = errors.length
      if (total > 0) {
        if (stats.concept / total > 0.4) suggestions.push('概念误解占比高，建议用费曼学习法深度理解核心概念')
        if (stats.calculation / total > 0.3) suggestions.push('计算失误较多，建议加强练习量和检查习惯')
        if (stats.reading / total > 0.2) suggestions.push('审题不清占一定比例，建议做题前先划关键词')
        if (stats.forgetting / total > 0.3) suggestions.push('遗忘率偏高，建议缩短复习间隔，配合闪卡巩固')
      }
      return { ...stats, total, allCount: all.length, sampleSize: total, suggestions }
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
      const totalCount = await db.wrongAnswers.count()
      const items = await db.wrongAnswers
        .orderBy('createdAt')
        .reverse()
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .toArray()
      return { items, totalCount, hasMore: (page * pageSize) < totalCount }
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
  }
}
