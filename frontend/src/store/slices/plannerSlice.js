/**
 * Planner Slice — 智能学习计划生成器
 * 包含：studyTasks[], isGenerating, weekView
 * 基于 BKT 掌握概率 + 考试 + 错题 → AI 生成每日任务
 * 双重写入：Zustand state + Dexie IndexedDB
 */
import { saveDataSync, loadDataSync } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { env } from '../../config/env.js'
import { generateId } from '../../utils/id.js'
import { getMonday, getWeekDateList } from '../../utils/date.js'

const STORAGE_KEY = 'studytrace_study_tasks'

const DEFAULT_PRIORITIES = { high: '高', medium: '中', low: '低' }
const DEFAULT_STATUSES = { pending: '待开始', 'in-progress': '进行中', completed: '已完成', skipped: '已跳过' }

export const createPlannerSlice = (set, get) => ({
  // ==================== State ====================
  studyTasks: [],
  plannerGenerating: false,
  plannerError: null,
  plannerWeekStart: getMonday(),

  // ==================== Actions ====================

  /** 设置周视图起始日期 */
  setPlannerWeekStart: (weekStart) => {
    set({ plannerWeekStart: weekStart })
  },

  /** 手动添加任务 */
  addStudyTask: (task) => {
    const now = new Date().toISOString()
    const newTask = {
      id: generateId(),
      title: task.title || '',
      description: task.description || '',
      date: task.date || now.split('T')[0],
      priority: task.priority || 'medium',  // high | medium | low
      status: task.status || 'pending',
      tags: task.tags || [],
      sourceType: task.sourceType || 'manual', // manual | ai-generated | exam | wrong-answer
      sourceId: task.sourceId || null,
      estimatedMinutes: task.estimatedMinutes || 30,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    }
    const updatedList = [...get().studyTasks, newTask]
    set({ studyTasks: updatedList })
    saveDataSync(STORAGE_KEY, updatedList)
    db.studyTasks.put(newTask).catch(err => console.warn('[DB] studyTasks.put 失败:', err))
    return newTask
  },

  /** 更新任务 */
  updateStudyTask: (id, updates) => {
    const updatedList = get().studyTasks.map(task =>
      task.id === id
        ? { ...task, ...updates, updatedAt: new Date().toISOString() }
        : task
    )
    set({ studyTasks: updatedList })
    saveDataSync(STORAGE_KEY, updatedList)
    db.studyTasks.update(id, { ...updates, updatedAt: new Date().toISOString() })
      .catch(err => console.warn('[DB] studyTasks.update 失败:', err))
  },

  /** 删除任务 */
  deleteStudyTask: (id) => {
    const updatedList = get().studyTasks.filter(task => task.id !== id)
    set({ studyTasks: updatedList })
    saveDataSync(STORAGE_KEY, updatedList)
    db.studyTasks.delete(id).catch(err => console.warn('[DB] studyTasks.delete 失败:', err))
  },

  /** 标记任务完成 */
  completeStudyTask: (id) => {
    get().updateStudyTask(id, { status: 'completed', completedAt: new Date().toISOString() })
  },

  /** 切换任务状态：pending ↔ in-progress ↔ completed */
  toggleStudyTaskStatus: (id) => {
    const task = get().studyTasks.find(t => t.id === id)
    if (!task) return
    const nextStatus = task.status === 'pending' ? 'in-progress'
      : task.status === 'in-progress' ? 'completed'
      : 'pending'
    const updates = { status: nextStatus }
    if (nextStatus === 'completed') updates.completedAt = new Date().toISOString()
    get().updateStudyTask(id, updates)
  },

  /** 批量标记任务完成 */
  batchCompleteTasks: (ids) => {
    ids.forEach(id => get().completeStudyTask(id))
  },

  /** 获取指定日期的任务 */
  getTasksByDate: (dateStr) => {
    return get().studyTasks
      .filter(task => task.date === dateStr)
      .sort((a, b) => {
        const priorityOrder = { high: 0, medium: 1, low: 2 }
        return (priorityOrder[a.priority] ?? 1) - (priorityOrder[b.priority] ?? 1)
      })
  },

  /** 获取当前周的任务（按周分组） */
  getWeekTasks: (weekStart) => {
    const dates = getWeekDateList(weekStart || get().plannerWeekStart)
    const dateSet = new Set(dates)
    return get().studyTasks
      .filter(task => dateSet.has(task.date))
      .sort((a, b) => a.date.localeCompare(b.date) || a.priority.localeCompare(b.priority))
  },

  /** 获取周统计 */
  getWeekStats: (weekStart) => {
    const tasks = get().getWeekTasks(weekStart)
    return {
      total: tasks.length,
      completed: tasks.filter(t => t.status === 'completed').length,
      inProgress: tasks.filter(t => t.status === 'in-progress').length,
      pending: tasks.filter(t => t.status === 'pending').length,
      skipped: tasks.filter(t => t.status === 'skipped').length,
      completionRate: tasks.length > 0
        ? Math.round((tasks.filter(t => t.status === 'completed').length / tasks.length) * 100)
        : 0,
    }
  },

  /**
   * AI 生成学习计划
   * 收集 BKT 掌握数据 + 错题 + 考试 + 笔记，生成一周每日任务
   */
  generateStudyPlan: async (weekStart) => {
    const ws = weekStart || get().plannerWeekStart
    set({ plannerGenerating: true, plannerError: null })

    try {
      // 收集学习数据
      const store = get()
      const wrongAnswers = store.wrongAnswers || []
      const exams = store.exams || []
      const notes = store.notes || []
      const bktParams = store.bktParams || {}
      const graphNodes = store.graphNodes || []
      const flashcards = store.flashcards || []
      const graphNodeById = new Map(graphNodes.map(node => [String(node.id), node]))
      const getKnowledgeLabels = (ids = []) => [...new Set(ids
        .map(id => graphNodeById.get(String(id))?.label)
        .filter(Boolean))].slice(0, 8)

      // 按科目统计薄弱知识点
      const wrongBySubject = {}
      wrongAnswers.forEach(w => {
        const subj = w.subject || '未分类'
        if (!wrongBySubject[subj]) wrongBySubject[subj] = []
        wrongBySubject[subj].push({ topics: getKnowledgeLabels(w.knowledgePointIds || []) })
      })

      // 找出 BKT 掌握度低的知识点 (pL < 0.5)
      const weakNodes = Object.entries(bktParams)
        .filter(([, params]) => (params.pL ?? 0.5) < 0.5)
        .map(([nodeId, params]) => ({
          label: graphNodeById.get(String(nodeId))?.label || `知识点 ${nodeId}`,
          masteryPercent: Math.round((params.pL ?? 0.5) * 100),
        }))

      // 待复习闪卡
      const dueCards = store.getDueFlashcards?.() || []
      const weekDates = getWeekDateList(ws)
      const weekDateSet = new Set(weekDates)
      const upcomingExams = exams.flatMap(exam => {
        const date = exam.date || exam.examDate || exam.scheduledDate
        if (!date || !weekDateSet.has(String(date).slice(0, 10))) return []
        return [{
          date: String(date).slice(0, 10),
          subject: exam.subject || '',
        }]
      }).slice(0, 10)
      const dueTopics = [...new Set(dueCards.flatMap(card => getKnowledgeLabels(card.knowledgePointIds || [])))].slice(0, 12)

      // 构建 AI 提示
      const studyContext = {
        totalNotes: notes.length,
        totalFlashcards: flashcards.length,
        dueFlashcards: dueCards.length,
        dueTopics,
        totalWrongAnswers: wrongAnswers.length,
        weakSubjects: Object.entries(wrongBySubject).map(([subject, items]) => ({
          subject,
          count: items.length,
          topics: [...new Set(items.flatMap(item => item.topics))].slice(0, 8),
        })).slice(0, 10),
        weakNodes: weakNodes.slice(0, 15),
        examCount: exams.length,
        upcomingExams,
        weekDates,
        weekStart: ws,
      }

      // 调用后端 AI 生成计划
      let planTasks = []
      try {
        const { default: aiClient } = await import('../../services/aiClient.js')
        const result = await aiClient.quiz({
          context: JSON.stringify(studyContext),
          question: `根据相关学习数据，为 ${ws} 开始的一周安排学习计划。严格使用这些日期：${weekDates.join('、')}。每天安排 1-2 项，优先覆盖已列出的薄弱知识点、对应错题科目、待复习闪卡主题和本周考试；可安排新知识学习或笔记整理，但不要编造未提供的知识点、科目和考试。

只返回 JSON 数组，不要代码围栏或其他文字。每项必须包含：date（只能是上面给出的日期）、title（简短任务名）、description（具体且基于上下文）、priority（high/medium/low）、tags（字符串数组）、estimatedMinutes（5 到 180 的整数）。`,
        })
        if (result.answer) {
          // 尝试解析 JSON
          const jsonMatch = result.answer.match(/\[[\s\S]*\]/)
          if (jsonMatch) {
            const aiTasks = JSON.parse(jsonMatch[0])
            if (Array.isArray(aiTasks)) {
              const tasksByDate = new Map(weekDates.map(date => [date, []]))
              aiTasks.forEach(task => {
                const date = typeof task?.date === 'string' ? task.date.slice(0, 10) : ''
                const title = typeof task?.title === 'string' ? task.title.trim().slice(0, 120) : ''
                const dayTasks = tasksByDate.get(date)
                if (!dayTasks || !title || dayTasks.length >= 2) return
                const priority = ['high', 'medium', 'low'].includes(task.priority) ? task.priority : 'medium'
                const minutes = Number(task.estimatedMinutes)
                dayTasks.push({
                  date,
                  title,
                  description: typeof task.description === 'string' ? task.description.slice(0, 1000) : '',
                  priority,
                  tags: Array.isArray(task.tags) ? task.tags.filter(tag => typeof tag === 'string').slice(0, 8) : [],
                  estimatedMinutes: Number.isFinite(minutes) ? Math.min(180, Math.max(5, Math.round(minutes))) : 30,
                })
              })
              if (weekDates.every(date => tasksByDate.get(date).length > 0)) {
                planTasks = weekDates.flatMap(date => tasksByDate.get(date))
              }
            }
          }
        }
      } catch (fetchErr) {
        console.warn('[Planner] AI 生成失败，使用模板计划:', fetchErr.message)
      }

      // 如果 AI 生成成功，保存到 DB
      if (planTasks.length > 0) {
        const now = new Date().toISOString()
        const newTasks = planTasks.map(t => ({
          id: generateId(),
          title: t.title || '学习任务',
          description: t.description || '',
          date: t.date || ws,
          priority: t.priority || 'medium',
          status: 'pending',
          tags: Array.isArray(t.tags) ? t.tags : [],
          sourceType: 'ai-generated',
          sourceId: null,
          estimatedMinutes: t.estimatedMinutes || 30,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        }))

        // 合并到已有任务（不删除手动添加的任务）
        const existingIds = new Set(get().studyTasks.map(t => t.id))
        const merged = [
          ...get().studyTasks,
          ...newTasks.filter(t => !existingIds.has(t.id)),
        ]
        set({ studyTasks: merged })
        saveDataSync(STORAGE_KEY, merged)

        // 批量写入 Dexie
        await db.studyTasks.bulkPut(newTasks)
          .catch(err => console.warn('[DB] studyTasks.bulkPut 失败:', err))

        set({ plannerGenerating: false })
        return { success: true, count: newTasks.length }
      }

      // AI 生成失败时回退到模板计划
      const fallbackTasks = get()._generateFallbackPlan(ws, wrongBySubject, dueCards.length)
      set({ studyTasks: [...get().studyTasks, ...fallbackTasks] })
      saveDataSync(STORAGE_KEY, get().studyTasks)
      db.studyTasks.bulkPut(fallbackTasks)
        .catch(err => console.warn('[DB] studyTasks.bulkPut fallback 失败:', err))

      set({ plannerGenerating: false })
      return { success: true, count: fallbackTasks.length, fallback: true }
    } catch (err) {
      console.error('[Planner] generateStudyPlan 失败:', err)
      set({ plannerGenerating: false, plannerError: err.message })
      return { success: false, error: err.message }
    }
  },

  /**
   * 回退方案：基于现有数据生成模板计划
   */
  _generateFallbackPlan: (weekStart, wrongBySubject, dueCount) => {
    const dates = getWeekDateList(weekStart)
    const now = new Date().toISOString()
    const tasks = []

    const subjects = Object.keys(wrongBySubject)
    const allTags = subjects.length > 0 ? subjects.slice(0, 3).map(s => s) : ['学习']

    // 每天固定模板任务
    const dayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
    const templates = [
      { title: '闪卡复习', desc: '复习待复习的闪卡，巩固记忆', minutes: 20, tag: '闪卡' },
      { title: '错题回顾', desc: '回顾本周错题，重做 3-5 道', minutes: 25, tag: '错题' },
    ]

    dates.forEach((date, i) => {
      tasks.push({
        id: generateId(),
        title: `${dayNames[i]}·${templates[0].title}`,
        description: templates[0].desc + (dueCount > 0 ? `（待复习 ${dueCount} 张）` : ''),
        date,
        priority: 'high',
        status: 'pending',
        tags: [...allTags, templates[0].tag],
        sourceType: 'ai-generated',
        sourceId: null,
        estimatedMinutes: templates[0].minutes,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
      })

      if (subjects.length > 0) {
        const subj = subjects[i % subjects.length]
        tasks.push({
          id: generateId(),
          title: `${subj}·${templates[1].title}`,
          description: `复习 ${subj} 的 ${wrongBySubject[subj]?.length || 0} 道错题`,
          date,
          priority: 'medium',
          status: 'pending',
          tags: [subj, templates[1].tag],
          sourceType: 'ai-generated',
          sourceId: null,
          estimatedMinutes: templates[1].minutes,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        })
      } else {
        tasks.push({
          id: generateId(),
          title: `${dayNames[i]}·笔记整理`,
          description: '整理当天学习笔记，标注重点和疑问',
          date,
          priority: 'medium',
          status: 'pending',
          tags: ['笔记'],
          sourceType: 'ai-generated',
          sourceId: null,
          estimatedMinutes: 20,
          completedAt: null,
          createdAt: now,
          updatedAt: now,
        })
      }
    })

    return tasks
  },

  /** 清除所有计划任务 */
  clearStudyTasks: (weekStart) => {
    if (weekStart) {
      const dates = getWeekDateList(weekStart)
      const dateSet = new Set(dates)
      const keep = get().studyTasks.filter(t => !dateSet.has(t.date))
      const removed = get().studyTasks.filter(t => dateSet.has(t.date))
      set({ studyTasks: keep })
      saveDataSync(STORAGE_KEY, keep)
      // 从 DB 删除
      removed.forEach(t => {
        db.studyTasks.delete(t.id).catch(err => console.warn('[DB] studyTasks.delete 失败:', err))
      })
    } else {
      set({ studyTasks: [] })
      saveDataSync(STORAGE_KEY, [])
      db.studyTasks.clear().catch(err => console.warn('[DB] studyTasks.clear 失败:', err))
    }
  },

  /** 从 IndexedDB 加载 */
  loadPlannerFromDB: async () => {
    try {
      const tasks = await db.studyTasks.toArray()
      if (tasks.length > 0) {
        set({ studyTasks: tasks })
        saveDataSync(STORAGE_KEY, tasks)
      }
      return { success: true, source: 'indexedDB' }
    } catch (err) {
      console.warn('[DB] loadPlannerFromDB 失败:', err)
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },
})
