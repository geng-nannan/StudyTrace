/**
 * Planner Slice — 智能学习计划生成器
 * 包含：studyTasks[], isGenerating, weekView
 * 基于 BKT 掌握概率 + 考试 + 错题 → AI 生成每日任务
 * 双重写入：Zustand state + Dexie IndexedDB
 */
import { saveDataSync, loadDataSync } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { env } from '../../config/env.js'

const STORAGE_KEY = 'studytrace_study_tasks'

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
}

function getMonday(date = new Date()) {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  return d.toISOString().split('T')[0]
}

function getWeekDates(weekStart) {
  const dates = []
  const start = new Date(weekStart + 'T00:00:00')
  for (let i = 0; i < 7; i++) {
    const d = new Date(start)
    d.setDate(d.getDate() + i)
    dates.push(d.toISOString().split('T')[0])
  }
  return dates
}

const DEFAULT_PRIORITIES = { high: '高', medium: '中', low: '低' }
const DEFAULT_STATUSES = { pending: '待开始', 'in-progress': '进行中', completed: '已完成', skipped: '已跳过' }

export const createPlannerSlice = (set, get) => ({
  // ==================== State ====================
  studyTasks: loadDataSync(STORAGE_KEY) || [],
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
    const dates = getWeekDates(weekStart || get().plannerWeekStart)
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
      const flashcards = store.flashcards || []

      // 按科目统计薄弱知识点
      const wrongBySubject = {}
      wrongAnswers.forEach(w => {
        const subj = w.subject || '未分类'
        if (!wrongBySubject[subj]) wrongBySubject[subj] = []
        wrongBySubject[subj].push(w)
      })

      // 找出 BKT 掌握度低的知识点 (pL < 0.5)
      const weakNodes = Object.entries(bktParams)
        .filter(([, params]) => (params.pL ?? 0.5) < 0.5)
        .map(([nodeId, params]) => ({ nodeId, pL: params.pL }))

      // 待复习闪卡
      const dueCards = store.getDueFlashcards?.() || []

      // 构建 AI 提示
      const studyContext = {
        totalNotes: notes.length,
        totalFlashcards: flashcards.length,
        dueFlashcards: dueCards.length,
        totalWrongAnswers: wrongAnswers.length,
        weakSubjects: Object.entries(wrongBySubject)
          .map(([s, list]) => `${s}: ${list.length}题`)
          .join('、'),
        weakNodes: weakNodes.length > 0
          ? `BKT 低掌握度知识点(${weakNodes.length}个)`
          : '暂无 BKT 薄弱节点',
        examCount: exams.length,
        weekStart: ws,
      }

      // 调用后端 AI 生成计划
      let planTasks = []
      try {
        const response = await fetch(`${env.apiBase}/ai/quiz`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question: `请为一周学习计划生成每日任务。当前学习情况：总笔记${studyContext.totalNotes}篇，闪卡${studyContext.totalFlashcards}张（待复习${studyContext.dueCards}张），错题${studyContext.totalWrongAnswers}道（薄弱科目：${studyContext.weakSubjects || '无'}），${studyContext.weakNodes}。考试${studyContext.examCount}场。

输出格式为严格 JSON 数组，每条任务包含：date(日期如${ws})，title(任务标题), description(详细说明，含具体学习内容建议), priority(high/medium/low), tags(字符串数组，如["数学","复习"]), estimatedMinutes(预估分钟数), sourceType("ai-generated")。

请生成周一到周日每天2-4个任务，覆盖：薄弱科目错题复习、闪卡复习、新知识点学习、笔记整理。不要输出任何额外文字。`,
            mode: 'creative',
          }),
        })
        const result = await response.json()
        if (result.answer) {
          // 尝试解析 JSON
          const jsonMatch = result.answer.match(/\[[\s\S]*\]/)
          if (jsonMatch) {
            const aiTasks = JSON.parse(jsonMatch[0])
            if (Array.isArray(aiTasks)) {
              planTasks = aiTasks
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
    const dates = getWeekDates(weekStart)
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
      const dates = getWeekDates(weekStart)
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
    } catch (err) {
      console.warn('[DB] loadPlannerFromDB 失败:', err)
    }
  },
})
