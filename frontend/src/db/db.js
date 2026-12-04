import Dexie from 'dexie'

// ==================== 表结构快照（按版本增量组合） ====================
//
// Dexie 的每个 version().stores() 需要「该版本的完整表集合」。历史上 12 个版本
// 各自把前 11 版抄了一遍（约 450 行重复），新增一张表要改 12 处、删表还只能新增
// 版本 + 显式 drop。这里改成常量 + 展开：每版只写增量，完整集合由展开得到。
//
// 约束：已发布版本的快照不可再改。要改结构只能新增 SCHEMA_V13 并追加
// this.version(13).stores(SCHEMA_V13)，历史常量保持原样。

const SCHEMA_V1 = {
  notes: 'id, folderId, *tags, createdAt, updatedAt, starred',
  flashcards: 'id, noteId, *tags, state, nextReview, starred',
  folders: 'id, parentId, name',
  graphNodes: 'id, noteId, tabId, label',
  graphLinks: 'id, source, target',
  reviewLogs: 'id, flashcardId, reviewTime',
  feynmanSessions: 'id, noteId, flashcardId, createdAt',
  reflections: 'id, noteId, type, createdAt',
  exams: 'id, noteId, createdAt',
  achievements: 'id, conditionType, unlocked',
  cycleLogs: 'id, noteId, createdAt',
  contentLinks: 'id, sourceType, sourceId, targetType, targetId',
  tags: 'id, name',
  studyDays: 'date',
  goals: 'id, type, period',
  graphSnapshots: 'id, name, createdAt',
  graphTabs: 'id, name',
  nodeComments: 'id, nodeId',
  masteryMilestones: 'id, noteId, milestoneType',
  wrongAnswers: 'id, subject, questionType, createdAt, isCorrect, reviewed',
  pendingImages: 'id, createdAt',
}

// v2：试卷相关表
const SCHEMA_V2 = {
  ...SCHEMA_V1,
  examPapers: 'id, examId, paperType, subject, status, generatedAt, completedAt',
  pendingExamRequests: 'id, createdAt',
}

// v3：PathFlow 双引擎 +10 表
const SCHEMA_V3 = {
  ...SCHEMA_V2,
  flowSessions: 'id, startedAt, endedAt, flowScore',
  flowSnapshots: 'id, sessionId, timestamp',
  energyProfile: 'id, userId, timeSlot, energyLevel',
  habitStrength: 'id, computed, streakDays, breakDays',
  bktParams: 'nodeId, pL0, pT, pG, pS',
  bktHistory: 'id, nodeId, updatedAt, pL, eventType',
  difficultyConfig: 'nodeId, currentLevel, targetBand',
  pathRecommendations: 'id, generatedAt, sessionId',
  masteryGates: 'nodeId, currentGate',
  goalPlans: 'id, examId, targetScore',
}

// v4：周目标 / 仪式 +4 表（仪式两张为空表，见文件头说明）
const SCHEMA_V4 = {
  ...SCHEMA_V3,
  weeklyGoals: 'id, weekStart, completed',
  selectedDailyNode: 'id, date',
  rituals: 'id, active, createdAt',
  ritualCompletions: 'id, ritualId, completedAt',
}

// v5：FSRS 参数
const SCHEMA_V5 = {
  ...SCHEMA_V4,
  fsrsParams: 'cardId',
}

// v6：学习任务
const SCHEMA_V6 = {
  ...SCHEMA_V5,
  studyTasks: 'id, weekStart, date, status, priority',
}

// v7：学科-课程-章节三层 + 6 张表加索引
const SCHEMA_V7 = {
  ...SCHEMA_V6,
  subjects: 'id, name',
  courses: 'id, subjectId, name',
  chapters: 'id, courseId, name',
  notes: 'id, folderId, *tags, createdAt, updatedAt, starred, knowledgePointIds',
  flashcards: 'id, noteId, *tags, state, nextReview, starred, knowledgePointIds',
  graphNodes: 'id, noteId, tabId, label, subjectId, courseId, chapterId, archived',
  contentLinks: 'id, sourceType, sourceId, targetType, targetId, linkType',
  wrongAnswers: 'id, subject, questionType, createdAt, isCorrect, reviewed, knowledgePointIds',
  examPapers: 'id, examId, paperType, subject, status, generatedAt, completedAt, knowledgePointIds',
}

// v8：索引调整（flashcards / exams / wrongAnswers）
const SCHEMA_V8 = {
  ...SCHEMA_V7,
  flashcards: 'id, noteId, *tags, state, nextReviewDate, nextReview, starred, knowledgePointIds',
  exams: 'id, examDate, noteId, createdAt',
  wrongAnswers: 'id, subject, questionType, createdAt, isCorrect, reviewed, knowledgePointIds, nextReviewDate, graduated, mastered',
}

// v9：flashcards 索引调整
const SCHEMA_V9 = {
  ...SCHEMA_V8,
  flashcards: 'id, noteId, *tags, state, nextReviewDate, starred, knowledgePointIds',
}

// v10：reviewLogs 索引扩展 + nextReviewDate 迁移
const SCHEMA_V10 = {
  ...SCHEMA_V9,
  reviewLogs: 'id, flashcardId, reviewTime, source, wrongAnswerId, sessionId, attemptedAt, [wrongAnswerId+sessionId]',
}

// v11：表结构不变，仅修复已跑过 v10 的非法日期
const SCHEMA_V11 = {
  ...SCHEMA_V10,
}

// v12：表结构不变，仅做严格 ISO 日期校验
const SCHEMA_V12 = {
  ...SCHEMA_V11,
}

// v13：表结构不变，为 notes / flashcards 初始化自定义顺序字段 order。
// order 不进索引——排序在内存里做（Notes.jsx / Flashcards.jsx 的 sortMode 分支），
// 加索引只会让写入变慢、库变大。upgrade 只补缺失值，不动已有数据。
const SCHEMA_V13 = {
  ...SCHEMA_V12,
}

/**
 * StudyTrace Dexie 数据库定义
 * IndexedDB 主存储，28 个表覆盖所有业务数据
 *
 * @deprecated 表 rituals / ritualCompletions 自 v4 引入后从未接线：全仓无任何
 * db.rituals / db.ritualCompletions 读写，storage.js 映射表也没有它们。
 * 目前仅作为 9 个历史 version().stores() 声明的一部分保留（从 v4 引入块到最新版本块），
 * 目的是不破坏既有升级链与已建库结构；不要在这两个表上新增读写。
 * 若将来要删除，必须新增一版迁移显式 drop，不能改历史 upgrade 块。
 */
export class StudyTraceDB extends Dexie {
  constructor() {
    super('StudyTraceDB')

    this.version(1).stores(SCHEMA_V1)

    // v2: 新增试卷相关表（考试复习闭环）
    this.version(2).stores(SCHEMA_V2)

    // v3: PathFlow 双引擎 — 新增 10 个表
    this.version(3).stores(SCHEMA_V3)

    // v4: 内在动机引擎 — 周目标 + 仪式
    this.version(4).stores(SCHEMA_V4)

    // v5: FSRS-5 参数持久化
    this.version(5).stores(SCHEMA_V5)

    // v6: 功能1 — 智能学习计划
    this.version(6).stores(SCHEMA_V6)

    // v7: 科目-课程-章节体系 + 知识点关联 + 扩展索引
    this.version(7).stores(SCHEMA_V7)

    // v8: 新增 Dashboard 高效查询索引 + 分页查询支持
    this.version(8).stores(SCHEMA_V8)
    // v9: 统一闪卡字段 nextReview → nextReviewDate
    this.version(9).stores(SCHEMA_V9)

    // v10: 扩展 reviewLogs 索引 + nextReviewDate 迁移
    this.version(10).stores(SCHEMA_V10).upgrade(async (trans) => {
      const count = await trans.table('flashcards').count()
      let migrated = 0
      let skipped = 0
      await trans.table('flashcards').toCollection().modify(card => {
        if (card.nextReviewDate) {
          // 已有 nextReviewDate，跳过
          return
        }
        if (!card.nextReview) {
          // 无 nextReview 旧字段
          skipped++
          return
        }
        // 验证日期合法性
        const dateStr = String(card.nextReview)
        if (isNaN(Date.parse(dateStr)) || dateStr.length < 10) {
          console.warn('[DB v10] 无效 nextReview 日期，跳过:', dateStr)
          skipped++
          return
        }
        card.nextReviewDate = dateStr
        migrated++
      })
      console.log('[DB v10] nextReviewDate 迁移完成。总计 ' + count + ' 条，迁移 ' + migrated + ' 条，跳过 ' + skipped + ' 条')
    })

    // v11: 修复已运行旧 v10 的非法 nextReviewDate
    this.version(11).stores(SCHEMA_V11).upgrade(async (trans) => {
      const count = await trans.table('flashcards').count()
      let fixed = 0
      let unchanged = 0
      await trans.table('flashcards').toCollection().modify(card => {
        const currentDate = card.nextReviewDate
        if (!currentDate) {
          // 尝试从旧字段修复
          if (card.nextReview && isNaN(Date.parse(String(card.nextReview)))) {
            card.nextReviewDate = null
          } else if (card.nextReview) {
            card.nextReviewDate = card.nextReview
            fixed++
          }
          return
        }
        // 已有值，检查合法性
        if (isNaN(Date.parse(String(currentDate))) || String(currentDate).length < 10) {
          // 非法日期：尝试用旧字段修复
          if (card.nextReview && !isNaN(Date.parse(String(card.nextReview)))) {
            card.nextReviewDate = card.nextReview
            fixed++
          } else {
            card.nextReviewDate = null
            fixed++
          }
        } else {
          unchanged++
        }
      })
      console.log('[DB v11] 修复完成。总计 ' + count + ' 条，修复 ' + fixed + ' 条，不变 ' + unchanged + ' 条')
    })

    // v12: 严格 ISO UTC 日期校验
    const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
    function isValidISODate(v) {
      if (v === null || v === undefined) return false
      if (typeof v !== 'string') return false
      if (!ISO_DATE_RE.test(v)) return false
      const d = new Date(v)
      if (isNaN(d.getTime())) return false
      // 检查日历日期合法性（2026-02-30 不合法）
      const parts = v.split('T')[0].split('-')
      const y = parseInt(parts[0], 10)
      const m = parseInt(parts[1], 10)
      const day = parseInt(parts[2], 10)
      const expectedMonthDays = new Date(y, m, 0).getDate()
      return day <= expectedMonthDays
    }

    this.version(12).stores(SCHEMA_V12).upgrade(async (trans) => {
      const count = await trans.table('flashcards').count()
      let ok = 0, fixed = 0, skipped = 0
      await trans.table('flashcards').toCollection().modify(card => {
        const current = card.nextReviewDate
        if (current === null || current === undefined) {
          // 缺失：尝试旧字段
          if (card.nextReview && isValidISODate(String(card.nextReview))) {
            card.nextReviewDate = card.nextReview
            fixed++
          } else {
            card.nextReviewDate = null
            skipped++
          }
          return
        }
        if (isValidISODate(current)) {
          ok++
          return
        }
        // 非法：尝试用旧字段修复
        if (card.nextReview && isValidISODate(String(card.nextReview))) {
          card.nextReviewDate = card.nextReview
          fixed++
        } else {
          console.warn('[DB v12] 非法 nextReviewDate 卡片: ' + (card.id || 'unknown'))
          card.nextReviewDate = null
          fixed++
        }
      })
      const finalCount = await trans.table('flashcards').count()
      if (finalCount !== count) throw new Error('v12 升级后记录数不匹配: ' + count + ' -> ' + finalCount)
      console.log('[DB v12] 严格日期校验完成。总计 ' + count + ' 条，合法 ' + ok + ' 条，修复 ' + fixed + ' 条，跳过 ' + skipped + ' 条')
    })

    // v13：为 notes / flashcards 初始化 order（自定义排序用）。
    // 按 createdAt 升序赋初值：老用户升级后看到的顺序与既有「按创建时间」观感一致，不跳变。
    // 已有 order 的记录一律不动——重跑 upgrade 或重复升级都不会覆盖用户的自定义顺序。
    this.version(13).stores(SCHEMA_V13).upgrade(async (trans) => {
      for (const tableName of ['notes', 'flashcards']) {
        const table = trans.table(tableName)
        const rows = await table.toArray()
        const needsInit = rows
          .filter(r => typeof r.order !== 'number')
          .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))
        let initialized = 0
        for (const row of needsInit) {
          await table.update(row.id, { order: initialized })
          initialized++
        }
        if (initialized > 0) {
          console.log('[DB v13] ' + tableName + ' order 初始化完成：' + initialized + ' 条')
        }
      }
    })
  }
}

/** 全局数据库实例 */
export const db = new StudyTraceDB()
