import { useState, useEffect, useMemo, useCallback } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useToast } from '../components/ToastProvider.jsx'
import { useApplePress } from '../utils/applePress.js'
import { CalendarDays, Sparkles, CheckCircle2, Circle, Clock, ChevronLeft, ChevronRight, Trash2, Plus, Loader2 } from 'lucide-react'
import CuteIcon from '../components/CuteIcon.jsx'
import GuidedEmptyState from '../components/guidance/GuidedEmptyState.jsx'
import { getMonday, toLocalDateKey, parseLocalDate } from '../utils/date.js'
import { formatDateShort } from '../utils/format.js'
import InlineSpinner from '../components/shared/InlineSpinner.jsx'
import { useModalA11y } from '../hooks/useModalA11y.js'

const DAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const PRIORITY_CONFIG = {
  high: { label: '高', color: 'bg-red-100 text-red-700 border-red-200' },
  medium: { label: '中', color: 'bg-amber-100 text-amber-700 border-amber-200' },
  low: { label: '低', color: 'bg-green-100 text-green-700 border-green-200' },
}

function isToday(dateStr) {
  return dateStr === toLocalDateKey()
}

// Exam constants
const SUBJECT_COLORS = [
  { label: '靛蓝', value: '#6366f1' },
  { label: '玫红', value: '#ec4899' },
  { label: '橙色', value: '#f97316' },
  { label: '翠绿', value: '#10b981' },
  { label: '天蓝', value: '#0ea5e9' },
  { label: '紫色', value: '#8b5cf6' },
  { label: '红色', value: '#ef4444' },
  { label: '黄色', value: '#f59e0b' },
]

const EXAM_PRIORITY_CONFIG = {
  high:   { label: '高优先级', icon: 'warning', cls: 'bg-red-100 text-red-700 border-red-200' },
  medium: { label: '中优先级', icon: 'circle', cls: 'bg-yellow-100 text-yellow-700 border-yellow-200' },
  low:    { label: '低优先级', icon: 'checkCircle', cls: 'bg-green-100 text-green-700 border-green-200' },
}

function daysLeft(examDate) {
  const now = new Date(); now.setHours(0, 0, 0, 0)
  const target = parseLocalDate(examDate); target.setHours(0, 0, 0, 0)
  return Math.round((target - now) / 86400000)
}

function countdownText(days) {
  if (days < 0)  return { text: `已过去 ${Math.abs(days)} 天`, cls: 'text-gray-400' }
  if (days === 0) return { text: '就是今天！',                   cls: 'text-red-600 font-bold animate-pulse' }
  if (days <= 3)  return { text: `还剩 ${days} 天`,              cls: 'text-red-600 font-bold' }
  if (days <= 7)  return { text: `还剩 ${days} 天`,              cls: 'text-orange-500 font-semibold' }
  if (days <= 14) return { text: `还剩 ${days} 天`,              cls: 'text-yellow-600' }
  return { text: `还剩 ${days} 天`, cls: 'text-gray-600' }
}

const emptyExamForm = () => ({
  name: '',
  subject: '',
  examDate: toLocalDateKey(),
  location: '',
  totalScore: '',
  notes: '',
  color: '#6366f1',
  priority: 'medium',
})

export default function Planner() {
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const studyTasks = useStore(s => s.studyTasks)
  const plannerGenerating = useStore(s => s.plannerGenerating)
  const plannerWeekStart = useStore(s => s.plannerWeekStart)
  const setPlannerWeekStart = useStore(s => s.setPlannerWeekStart)
  const generateStudyPlan = useStore(s => s.generateStudyPlan)
  const toggleStudyTaskStatus = useStore(s => s.toggleStudyTaskStatus)
  const deleteStudyTask = useStore(s => s.deleteStudyTask)
  const addStudyTask = useStore(s => s.addStudyTask)
  const getTasksByDate = useStore(s => s.getTasksByDate)
  const getWeekStats = useStore(s => s.getWeekStats)
  const loadPlannerFromDB = useStore(s => s.loadPlannerFromDB)
  // Exam store
  const exams = useStore(s => s.exams)
  const addExam = useStore(s => s.addExam)
  const updateExam = useStore(s => s.updateExam)
  const deleteExam = useStore(s => s.deleteExam)

  // Load from DB on mount
  useEffect(() => {
    loadPlannerFromDB()
  }, [loadPlannerFromDB])

  // Tab navigation
  const [activeTab, setActiveTab] = useState(() => {
    const tab = searchParams.get('tab')
    return tab === 'exams' ? 'exams' : 'planner'
  })

  const handleTabChange = useCallback((tab) => {
    setActiveTab(tab)
    if (tab === 'exams') {
      setSearchParams({ tab: 'exams' }, { replace: true })
    } else {
      setSearchParams({}, { replace: true })
    }
  }, [setSearchParams])

  // Week navigation
  const currentMonday = useMemo(() => getMonday(new Date(plannerWeekStart + 'T00:00:00')), [plannerWeekStart])
  const weekDates = useMemo(() => {
    const dates = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(currentMonday)
      d.setDate(d.getDate() + i)
      dates.push(toLocalDateKey(d))
    }
    return dates
  }, [currentMonday])

  const weekStats = useMemo(() => getWeekStats(plannerWeekStart), [studyTasks, plannerWeekStart, getWeekStats])

  const goPrevWeek = useCallback(() => {
    const d = new Date(currentMonday)
    d.setDate(d.getDate() - 7)
    setPlannerWeekStart(toLocalDateKey(d))
  }, [currentMonday, setPlannerWeekStart])

  const goNextWeek = useCallback(() => {
    const d = new Date(currentMonday)
    d.setDate(d.getDate() + 7)
    setPlannerWeekStart(toLocalDateKey(d))
  }, [currentMonday, setPlannerWeekStart])

  const goCurrentWeek = useCallback(() => {
    setPlannerWeekStart(getMonday())
  }, [setPlannerWeekStart])

  // Generate plan
  const handleGeneratePlan = useCallback(async () => {
    toast.info('正在生成学习计划...')
    const result = await generateStudyPlan(plannerWeekStart)
    if (result?.success) {
      toast.success(`计划生成完成！共 ${result.count} 个任务${result.fallback ? '（基于模板）' : ''}`)
    } else {
      toast.error('计划生成失败：' + (result?.error || '请检查数据后重试'))
    }
  }, [plannerWeekStart, generateStudyPlan, toast])

  // Add custom task modal
  const [showAddModal, setShowAddModal] = useState(false)

  // ST-P1-05：新增任务弹窗的 a11y 绑定（必须在 showAddModal 之后）
  const addTaskModalA11y = useModalA11y({ open: showAddModal, onClose: () => setShowAddModal(false) })

  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    date: toLocalDateKey(),
    priority: 'medium',
    estimatedMinutes: 30,
    tags: '',
  })

  const handleAddTask = useCallback(() => {
    if (!newTask.title.trim()) {
      toast.error('请输入任务标题')
      return
    }
    addStudyTask({
      title: newTask.title.trim(),
      description: newTask.description.trim(),
      date: newTask.date,
      priority: newTask.priority,
      estimatedMinutes: parseInt(newTask.estimatedMinutes) || 30,
      tags: newTask.tags ? newTask.tags.split(/[,，、]/).map(t => t.trim()).filter(Boolean) : [],
      sourceType: 'manual',
    })
    toast.success('任务已添加')
    setShowAddModal(false)
    setNewTask({
      title: '',
      description: '',
      date: toLocalDateKey(),
      priority: 'medium',
      estimatedMinutes: 30,
      tags: '',
    })
  }, [newTask, addStudyTask, toast])

  // Today's focus section
  const today = toLocalDateKey()
  const todayTasks = useMemo(() => getTasksByDate(today), [studyTasks, today, getTasksByDate])
  const todayPending = todayTasks.filter(t => t.status === 'pending' || t.status === 'in-progress')

  // Exam state
  const [examFilter, setExamFilter] = useState('upcoming')
  const [showExamForm, setShowExamForm] = useState(false)
  const [examEditId, setExamEditId] = useState(null)
  const [examForm, setExamForm] = useState(emptyExamForm())
  const [examFormError, setExamFormError] = useState('')
  const [examConfirmDeleteId, setExamConfirmDeleteId] = useState(null)

  // ST-P1-05：考试表单与删除确认弹窗的 a11y 绑定（必须在对应 state 之后）
  const examFormModalA11y = useModalA11y({
    open: showExamForm,
    onClose: () => { setShowExamForm(false); setExamEditId(null) },
  })
  const examDeleteModalA11y = useModalA11y({ open: Boolean(examConfirmDeleteId), onClose: () => setExamConfirmDeleteId(null) })

  const { upcoming, past } = useMemo(() => {
    const sorted = [...exams].sort((a, b) => parseLocalDate(a.examDate) - parseLocalDate(b.examDate))
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    return {
      upcoming: sorted.filter(e => parseLocalDate(e.examDate) >= todayStart),
      past: sorted.filter(e => parseLocalDate(e.examDate) < todayStart).reverse(),
    }
  }, [exams])

  const examDisplayList = examFilter === 'upcoming' ? upcoming
    : examFilter === 'past' ? past
    : [...upcoming, ...past]

  const handleExamSubmit = useCallback(async (e) => {
    e.preventDefault()
    if (!examForm.name.trim()) { setExamFormError('考试名称不能为空'); return }
    if (!examForm.examDate) { setExamFormError('请选择考试日期'); return }
    const payload = {
      name: examForm.name.trim(),
      subject: examForm.subject.trim(),
      examDate: parseLocalDate(examForm.examDate).toISOString(),
      location: examForm.location.trim(),
      totalScore: examForm.totalScore ? Number(examForm.totalScore) : null,
      notes: examForm.notes.trim(),
      color: examForm.color,
      priority: examForm.priority,
    }
    if (examEditId) {
      const saved = await updateExam(examEditId, payload)
      if (!saved) { toast.error('考试保存失败，原记录已保留'); return }
    } else {
      addExam(payload)
    }
    setShowExamForm(false)
    setExamEditId(null)
  }, [examForm, examEditId, addExam, updateExam, toast])

  const handleExamDelete = useCallback(async () => {
    const deleted = await deleteExam(examConfirmDeleteId)
    if (!deleted) { toast.error('考试删除失败，原记录已保留'); return }
    setExamConfirmDeleteId(null)
  }, [examConfirmDeleteId, deleteExam, toast])

  const openExamAdd = useCallback(() => {
    setExamEditId(null)
    setExamForm(emptyExamForm())
    setExamFormError('')
    setShowExamForm(true)
  }, [])

  const openExamEdit = useCallback((exam) => {
    setExamEditId(exam.id)
    setExamForm({
      name: exam.name,
      subject: exam.subject,
      examDate: exam.examDate.split('T')[0],
      location: exam.location || '',
      totalScore: exam.totalScore != null ? String(exam.totalScore) : '',
      notes: exam.notes || '',
      color: exam.color || '#6366f1',
      priority: exam.priority || 'medium',
    })
    setExamFormError('')
    setShowExamForm(true)
  }, [])

  const genBtn = useApplePress()
  const addBtn = useApplePress()

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-50 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
              <CalendarDays className="w-7 h-7 text-indigo-600" />
              {activeTab === 'exams' ? '考试日程' : '智能学习计划'}
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              {activeTab === 'exams'
                ? '管理你的考试计划，随时掌握倒计时'
                : 'AI 基于知识点掌握度 + 错题 + 考试数据生成每日学习计划'}
            </p>
            {activeTab === 'planner' && (
              <p className="text-xs text-gray-400 mt-1">生成时会发送知识点名称、科目、考试日期等汇总信息给 AI；不会发送笔记正文或错题原文。</p>
            )}
          </div>
          {activeTab === 'planner' && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowAddModal(true)}
                {...addBtn.handlers}
                style={addBtn.style}
                className="px-4 py-2 bg-white border border-gray-300 rounded-xl text-sm font-medium
                  text-gray-700 hover:bg-gray-50 transition-all flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                添加任务
              </button>
              <button
                onClick={handleGeneratePlan}
                disabled={plannerGenerating}
                {...genBtn.handlers}
                style={genBtn.style}
                className="px-5 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white
                  font-medium rounded-xl hover:from-indigo-700 hover:to-purple-700 transition-all
                  shadow-sm flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {plannerGenerating ? (
                  <InlineSpinner size="sm" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                {plannerGenerating ? '生成中...' : 'AI 生成计划'}
              </button>
            </div>
          )}
        </div>

        {/* Tab navigation */}
        <div className="flex gap-1 bg-white rounded-xl border border-gray-200 p-1">
          <button
            onClick={() => handleTabChange('planner')}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === 'planner'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
            }`}
          >
            <CuteIcon name="clipboard" size={16} />计划
          </button>
          <button
            onClick={() => handleTabChange('exams')}
            className={`flex-1 py-2 rounded-lg text-sm font-medium transition-all ${
              activeTab === 'exams'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
            }`}
          >
            <CuteIcon name="calendar" size={16} />考试日程
          </button>
        </div>

        {/* ===== Planner Tab ===== */}
        {activeTab === 'planner' && <>
        {/* Week navigation + stats */}
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <button
                onClick={goPrevWeek}
                aria-label="上一周"
                className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <ChevronLeft className="w-5 h-5 text-gray-600" />
              </button>
              <span className="text-lg font-semibold text-gray-800 min-w-[160px] text-center">
                {formatDateShort(weekDates[0])} - {formatDateShort(weekDates[6])}
              </span>
              <button
                onClick={goNextWeek}
                aria-label="下一周"
                className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <ChevronRight className="w-5 h-5 text-gray-600" />
              </button>
              <button
                onClick={goCurrentWeek}
                className="px-3 py-1 text-xs bg-indigo-50 text-indigo-600 rounded-lg hover:bg-indigo-100 transition-colors"
              >
                本周
              </button>
            </div>
            <div className="flex items-center gap-6 text-sm">
              <span className="text-gray-500">
                完成率 <strong className="text-green-600">{weekStats.completionRate}%</strong>
              </span>
              <span className="text-gray-500">
                <CheckCircle2 className="w-4 h-4 inline text-green-500 mr-0.5" />
                {weekStats.completed}/{weekStats.total}
              </span>
            </div>
          </div>

          {/* Progress bar */}
          <div className="w-full bg-gray-200 rounded-full h-2">
            <div
              className="bg-gradient-to-r from-indigo-500 to-purple-500 h-2 rounded-full transition-all duration-500"
              style={{ width: `${weekStats.completionRate}%` }}
            />
          </div>
        </div>

        {/* Today's focus */}
        {todayPending.length > 0 && (
          <div className="bg-gradient-to-r from-indigo-50 to-purple-50 rounded-xl border border-indigo-200 p-4">
            <h2 className="text-sm font-semibold text-indigo-700 mb-3 flex items-center gap-2">
              <Clock className="w-4 h-4" />
              今日待完成 ({todayPending.length})
            </h2>
            <div className="space-y-2">
              {todayPending.slice(0, 5).map(task => (
                <div key={task.id} className="flex items-center gap-3 bg-white rounded-lg px-3 py-2">
                  <button onClick={() => toggleStudyTaskStatus(task.id)} className="flex-shrink-0">
                    {task.status === 'in-progress' ? (
                      <InlineSpinner size="md" className="text-amber-500" />
                    ) : (
                      <Circle className="w-5 h-5 text-gray-400 hover:text-green-500 transition-colors" />
                    )}
                  </button>
                  <span className={`flex-1 text-sm ${task.status === 'in-progress' ? 'text-amber-700 font-medium' : 'text-gray-700'}`}>
                    {task.title}
                  </span>
                  <span className={`text-xs px-2 py-0.5 rounded-full border ${PRIORITY_CONFIG[task.priority]?.color || PRIORITY_CONFIG.medium.color}`}>
                    {PRIORITY_CONFIG[task.priority]?.label || '中'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Week calendar grid */}
        <div className="grid grid-cols-7 gap-3">
          {weekDates.map((date) => (
            <DayColumn
              key={date}
              date={date}
              label={DAY_LABELS[new Date(currentMonday).getDay() === 0 ? 0 : (new Date(date + 'T00:00:00').getDay())]}
              tasks={getTasksByDate(date)}
              isToday={isToday(date)}
              onToggle={toggleStudyTaskStatus}
              onDelete={deleteStudyTask}
            />
          ))}
        </div>

        {/* Empty state */}
        {studyTasks.length === 0 && (
          <GuidedEmptyState
            title="学习计划"
            description="在这里管理每日学习任务和考试安排。还没有计划，AI 生成或手动创建一个。"
            primaryAction={{
              label: plannerGenerating ? '生成中...' : 'AI 生成计划',
              onClick: handleGeneratePlan,
            }}
            secondaryAction={{
              label: '手动添加',
              onClick: () => setShowAddModal(true),
            }}
          />
        )}
        </>}

        {/* ===== Exams Tab ===== */}
        {activeTab === 'exams' && <>
        {/* Stats */}
        <div className="grid grid-cols-3 gap-4">
          <StatCard icon="calendar" label="即将到来" value={upcoming.length} color="text-indigo-600" />
          <StatCard icon="warning" label="7天内紧急" value={upcoming.filter(e => daysLeft(e.examDate) <= 7).length} color="text-red-500" />
          <StatCard icon="checkCircle" label="已完成" value={past.length} color="text-gray-400" />
        </div>

        {/* Add exam button */}
        <div className="flex justify-end">
          <button
            onClick={openExamAdd}
            className="px-4 py-2 bg-indigo-600 text-white rounded-xl text-sm font-medium hover:bg-indigo-700 transition-all flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            添加考试
          </button>
        </div>

        {/* Filter tabs */}
        <div className="flex gap-2 border-b border-gray-100 pb-2">
          {[
            { key: 'upcoming', label: `即将到来 (${upcoming.length})` },
            { key: 'past',     label: `已过去 (${past.length})` },
            { key: 'all',      label: '全部' },
          ].map(tab => (
            <button
              key={tab.key}
              onClick={() => setExamFilter(tab.key)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                examFilter === tab.key
                  ? 'bg-indigo-600 text-white'
                  : 'text-gray-500 hover:bg-gray-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Exam list */}
        {examDisplayList.length === 0 ? (
          <div className="text-center py-16 text-gray-400">
            <CuteIcon name="calendar" size={48} className="text-indigo-300 mb-4" />
            <p className="text-base">
              {examFilter === 'upcoming' ? '还没有即将到来的考试，快去添加吧！' : '暂无记录'}
            </p>
            {examFilter === 'upcoming' && (
              <button
                onClick={openExamAdd}
                className="mt-4 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:opacity-90"
              >
                添加第一场考试
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {examDisplayList.map(exam => (
              <ExamCard
                key={exam.id}
                exam={exam}
                onEdit={() => openExamEdit(exam)}
                onDelete={() => setExamConfirmDeleteId(exam.id)}
              />
            ))}
          </div>
        )}
        </>}
      </div>

      {/* Planner: Add task modal */}
      {activeTab === 'planner' && showAddModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4" onClick={() => setShowAddModal(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2"><CuteIcon name="note" size={19} className="text-primary" />添加学习任务</h2>
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">任务标题 *</label>
                <input
                  type="text"
                  value={newTask.title}
                  onChange={e => setNewTask(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="如：复习二次函数错题"
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2
                    focus:ring-primary/20 focus:border-primary outline-none text-sm"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">描述</label>
                <textarea
                  value={newTask.description}
                  onChange={e => setNewTask(prev => ({ ...prev, description: e.target.value }))}
                  placeholder="任务详细说明"
                  rows={2}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2
                    focus:ring-primary/20 focus:border-primary outline-none text-sm resize-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">日期</label>
                  <input
                    type="date"
                    value={newTask.date}
                    onChange={e => setNewTask(prev => ({ ...prev, date: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2
                      focus:ring-primary/20 focus:border-primary outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">优先级</label>
                  <select
                    value={newTask.priority}
                    onChange={e => setNewTask(prev => ({ ...prev, priority: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2
                      focus:ring-primary/20 focus:border-primary outline-none text-sm bg-white"
                  >
                    <option value="high">高</option>
                    <option value="medium">中</option>
                    <option value="low">低</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">预计耗时（分钟）</label>
                  <input
                    type="number"
                    value={newTask.estimatedMinutes}
                    onChange={e => setNewTask(prev => ({ ...prev, estimatedMinutes: e.target.value }))}
                    min={5}
                    max={480}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2
                      focus:ring-primary/20 focus:border-primary outline-none text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">标签（逗号分隔）</label>
                  <input
                    type="text"
                    value={newTask.tags}
                    onChange={e => setNewTask(prev => ({ ...prev, tags: e.target.value }))}
                    placeholder="数学,复习"
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2
                      focus:ring-primary/20 focus:border-primary outline-none text-sm"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-xl transition-colors"
              >
                取消
              </button>
              <button
                onClick={handleAddTask}
                className="px-5 py-2 bg-indigo-600 text-white text-sm font-medium rounded-xl
                  hover:bg-indigo-700 transition-all shadow-sm"
              >
                添加
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Exams: Add/Edit form modal */}
      {activeTab === 'exams' && showExamForm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => { setShowExamForm(false); setExamEditId(null); }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-5 inline-flex items-center gap-1.5">
                {examEditId ? <><CuteIcon name="pen" size={17} />编辑考试</> : <><CuteIcon name="plus" size={17} />添加考试</>}
              </h2>
              <form onSubmit={handleExamSubmit} className="space-y-4">
                <FormField label="考试名称 *">
                  <input
                    type="text"
                    value={examForm.name}
                    onChange={e => setExamForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="例：期末考试 / 英语四级"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </FormField>
                <FormField label="科目">
                  <input
                    type="text"
                    value={examForm.subject}
                    onChange={e => setExamForm(f => ({ ...f, subject: e.target.value }))}
                    placeholder="例：高等数学 / 英语"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </FormField>
                <FormField label="考试日期 *">
                  <input
                    type="date"
                    value={examForm.examDate}
                    onChange={e => setExamForm(f => ({ ...f, examDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </FormField>
                <FormField label="考试地点">
                  <input
                    type="text"
                    value={examForm.location}
                    onChange={e => setExamForm(f => ({ ...f, location: e.target.value }))}
                    placeholder="例：教学楼 302"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </FormField>
                <FormField label="满分">
                  <input
                    type="number"
                    min="0"
                    value={examForm.totalScore}
                    onChange={e => setExamForm(f => ({ ...f, totalScore: e.target.value }))}
                    placeholder="例：150"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                  />
                </FormField>
                <FormField label="优先级">
                  <div className="flex gap-2">
                    {(['high', 'medium', 'low']).map(p => (
                      <button
                        key={p} type="button"
                        onClick={() => setExamForm(f => ({ ...f, priority: p }))}
                        className={`flex-1 py-1.5 rounded-lg text-sm border transition-colors ${
                          examForm.priority === p
                            ? EXAM_PRIORITY_CONFIG[p].cls + ' border-current'
                            : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                        }`}
                      >
                        <CuteIcon name={EXAM_PRIORITY_CONFIG[p].icon} size={14} className="inline mr-1" />
                        {EXAM_PRIORITY_CONFIG[p].label}
                      </button>
                    ))}
                  </div>
                </FormField>
                <FormField label="标签颜色">
                  <div className="flex gap-2 flex-wrap">
                    {SUBJECT_COLORS.map(c => (
                      <button
                        key={c.value} type="button"
                        onClick={() => setExamForm(f => ({ ...f, color: c.value }))}
                        title={c.label}
                        className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 ${
                          examForm.color === c.value ? 'border-gray-700 scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c.value }}
                      />
                    ))}
                  </div>
                </FormField>
                <FormField label="备注">
                  <textarea
                    value={examForm.notes}
                    onChange={e => setExamForm(f => ({ ...f, notes: e.target.value }))}
                    placeholder="考试范围、注意事项..."
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 resize-none"
                  />
                </FormField>
                {examFormError && (
                  <p className="text-sm text-red-500">{examFormError}</p>
                )}
                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => { setShowExamForm(false); setExamEditId(null); }}
                    className="flex-1 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 transition-colors"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 transition-opacity"
                  >
                    {examEditId ? '保存修改' : '添加考试'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Exams: Delete confirmation */}
      {activeTab === 'exams' && examConfirmDeleteId && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setExamConfirmDeleteId(null)} onKeyDown={examDeleteModalA11y.onOverlayKeyDown}>
          <div ref={examDeleteModalA11y.containerRef} role="alertdialog" aria-modal="true" aria-labelledby="exam-delete-title" tabIndex={-1}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
            <p id="exam-delete-title" className="text-lg font-bold text-gray-800 mb-2">确认删除</p>
            <p className="text-sm text-gray-500 mb-6">删除后无法恢复，确定要删除这场考试吗？</p>
            <div className="flex gap-3">
              <button
                onClick={() => setExamConfirmDeleteId(null)}
                className="flex-1 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={handleExamDelete}
                className="flex-1 py-2 bg-red-500 text-white rounded-lg text-sm font-medium hover:bg-red-600"
              >
                删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/** 每日列组件 */
function DayColumn({ date, label, tasks, isToday, onToggle, onDelete }) {
  // 是否在周视图范围内（过滤掉不属于本周的任务）
  const filteredTasks = tasks.filter(t => t.date === date)

  return (
    <div
      className={`bg-white rounded-xl border min-h-[180px] flex flex-col transition-all ${
        isToday ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-gray-200'
      }`}
    >
      {/* Date header */}
      <div className={`px-3 py-2 border-b text-center ${isToday ? 'bg-indigo-50 border-indigo-200' : 'border-gray-100'}`}>
        <p className={`text-xs font-medium ${isToday ? 'text-indigo-600' : 'text-gray-500'}`}>
          {label}
        </p>
        <p className={`text-lg font-bold ${isToday ? 'text-indigo-700' : 'text-gray-800'}`}>
          {date.split('-')[2]}
        </p>
      </div>

      {/* Tasks */}
      <div className="flex-1 p-2 space-y-1.5 overflow-y-auto max-h-[280px]">
        {filteredTasks.length === 0 && (
          <p className="text-xs text-gray-400 text-center pt-4">暂无任务</p>
        )}
        {filteredTasks.map(task => (
          <div
            key={task.id}
            className={`group relative rounded-lg px-2 py-1.5 text-xs transition-all cursor-pointer
              hover:bg-gray-50 ${task.status === 'completed' ? 'opacity-60' : ''}`}
            onClick={() => onToggle(task.id)}
          >
            <div className="flex items-start gap-1.5">
              {task.status === 'completed' ? (
                <CheckCircle2 className="w-3.5 h-3.5 text-green-500 mt-0.5 flex-shrink-0" />
              ) : task.status === 'in-progress' ? (
                <InlineSpinner size="sm" className="text-amber-500 mt-0.5 flex-shrink-0" />
              ) : (
                <Circle className="w-3.5 h-3.5 text-gray-300 mt-0.5 flex-shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <p className={`font-medium truncate ${task.status === 'completed' ? 'line-through text-gray-400' : 'text-gray-700'}`}>
                  {task.title}
                </p>
                {task.estimatedMinutes && (
                  <p className="text-gray-400 mt-0.5">
                    {task.estimatedMinutes}分钟
                  </p>
                )}
              </div>
            </div>
            {/* Priority dot */}
            <span
              className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
                task.priority === 'high' ? 'bg-red-400'
                : task.priority === 'medium' ? 'bg-amber-400'
                : 'bg-green-400'
              }`}
            />
            {/* Delete button on hover */}
            <button
              onClick={e => { e.stopPropagation(); onDelete(task.id) }}
              className="absolute top-1 -right-0.5 p-1 bg-white rounded-full opacity-0 group-hover:opacity-100
                hover:bg-red-50 transition-all shadow-sm border border-gray-200"
              title="删除"
            >
              <Trash2 className="w-3 h-3 text-red-400" />
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Exam card component */
function ExamCard({ exam, onEdit, onDelete }) {
  const navigate = useNavigate()
  const days = daysLeft(exam.examDate)
  const { text: cdText, cls: cdCls } = countdownText(days)
  const priority = EXAM_PRIORITY_CONFIG[exam.priority] || EXAM_PRIORITY_CONFIG.medium
  const isPast = days < 0
  const isUrgent = days >= 0 && days <= 7

  const sprintChecklist = useMemo(() => {
    if (isPast) return []
    const items = []
    if (days <= 1) {
      items.push({ label: '最后回顾笔记重点', icon: 'note', link: '/notes' })
      items.push({ label: '快速浏览闪卡', icon: 'layers', link: '/flashcards' })
      items.push({ label: '放松心态、保证睡眠', icon: 'moon', link: null })
    } else if (days <= 3) {
      items.push({ label: '整理错题和薄弱知识点', icon: 'note', link: '/notes' })
      items.push({ label: '刷闪卡强化记忆', icon: 'layers', link: '/flashcards' })
      items.push({ label: '做模拟题/真题', icon: 'clipboard', link: null })
    } else if (days <= 7) {
      items.push({ label: '整理知识框架到图谱', icon: 'network', link: '/adaptive-path' })
      items.push({ label: '开始复习闪卡', icon: 'layers', link: '/flashcards' })
      items.push({ label: '加强错题练习', icon: 'note', link: '/wrong-answers' })
    } else if (days <= 14) {
      items.push({ label: '制定复习计划', icon: 'clipboard', link: null })
      items.push({ label: '开始整理笔记', icon: 'note', link: '/notes' })
      items.push({ label: '构建知识图谱', icon: 'network', link: '/adaptive-path' })
    }
    return items
  }, [days, isPast])

  const editBtn   = useApplePress()
  const deleteBtn = useApplePress()

  return (
    <div
      className={`bg-white rounded-xl border shadow-sm overflow-hidden transition-all hover:shadow-md ${
        isPast ? 'opacity-60' : ''
      } ${days >= 0 && days <= 3 ? 'border-red-300 ring-1 ring-red-200' : 'border-gray-100'}`}
    >
      {/* 顶部色条 */}
      <div className="h-1.5 w-full" style={{ backgroundColor: exam.color }} />

      <div className="p-4 flex items-start gap-4">
        {/* 倒计时大数字 */}
        <div className="flex-shrink-0 w-20 text-center">
          <div
            className={`text-4xl font-black leading-none ${
              days < 0   ? 'text-gray-300' :
              days === 0 ? 'text-red-600'  :
              days <= 7  ? 'text-orange-500' : 'text-indigo-600'
            }`}
          >
            {days < 0 ? '—' : days}
          </div>
          <div className="text-xs text-gray-400 mt-1">{days >= 0 ? '天后' : '已过'}</div>
        </div>

        {/* 主信息 */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="font-semibold text-gray-800 truncate">{exam.name}</h3>
              {exam.subject && (
                <span
                  className="inline-block text-xs px-2 py-0.5 rounded-full text-white mt-1"
                  style={{ backgroundColor: exam.color }}
                >
                  {exam.subject}
                </span>
              )}
            </div>
            <span className={`flex-shrink-0 text-xs px-2 py-0.5 rounded-full border ${priority.cls}`}>
              <CuteIcon name={priority.icon} size={13} />
            </span>
          </div>

          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
            <span className="inline-flex items-center gap-1"><CuteIcon name="calendar" size={13} />{parseLocalDate(exam.examDate).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })}</span>
            {exam.location && <span className="inline-flex items-center gap-1"><CuteIcon name="map" size={13} />{exam.location}</span>}
            {exam.totalScore != null && <span className="inline-flex items-center gap-1"><CuteIcon name="analytics" size={13} />满分 {exam.totalScore} 分</span>}
          </div>

          {exam.notes && (
            <p className="mt-1.5 text-xs text-gray-400 truncate">{exam.notes}</p>
          )}

          <p className={`mt-1.5 text-xs font-medium ${cdCls}`}>{cdText}</p>

          {/* 冲刺清单 */}
          {isUrgent && sprintChecklist.length > 0 && (
            <div className="mt-3 p-3 bg-gradient-to-r from-red-50 to-orange-50 rounded-lg border border-orange-100">
              <p className="text-xs font-bold text-orange-600 mb-2 inline-flex items-center gap-1.5"><CuteIcon name="wand" size={14} />冲刺清单</p>
              <div className="space-y-1.5">
                {sprintChecklist.map((item, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs">
                    <CuteIcon name={item.icon} size={14} />
                    {item.link ? (
                      <button onClick={() => navigate(item.link)} className="text-gray-700 hover:text-indigo-600 underline decoration-indigo-500/30 transition-colors">
                        {item.label} →
                      </button>
                    ) : (
                      <span className="text-gray-600">{item.label}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 快捷跳转按钮 */}
          {!isPast && (
            <div className="mt-3 flex gap-2">
              <button onClick={() => navigate('/notes')} className="px-2.5 py-1 rounded text-xs bg-amber-50 text-amber-600 hover:bg-amber-100 transition-colors inline-flex items-center gap-1"><CuteIcon name="note" size={13} />笔记</button>
              <button onClick={() => navigate('/flashcards')} className="px-2.5 py-1 rounded text-xs bg-green-50 text-green-600 hover:bg-green-100 transition-colors inline-flex items-center gap-1"><CuteIcon name="layers" size={13} />闪卡</button>
              <button onClick={() => navigate('/review')} className="px-2.5 py-1 rounded text-xs bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors inline-flex items-center gap-1"><CuteIcon name="book" size={13} />复习</button>
              <button onClick={() => navigate('/adaptive-path')} className="px-2.5 py-1 rounded text-xs bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition-colors inline-flex items-center gap-1"><CuteIcon name="network" size={13} />图谱</button>
            </div>
          )}
        </div>

        {/* 操作按钮 */}
        <div className="flex-shrink-0 flex gap-1">
          <button
            onClick={onEdit}
            {...editBtn.handlers} style={editBtn.style}
            aria-label="编辑任务"
            className="p-1.5 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
            title="编辑"
          >
            <CuteIcon name="pen" size={15} decorative={false} />
          </button>
          <button
            onClick={onDelete}
            {...deleteBtn.handlers} style={deleteBtn.style}
            aria-label="删除任务"
            className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
            title="删除"
          >
            <CuteIcon name="trash" size={15} decorative={false} />
          </button>
        </div>
      </div>
    </div>
  )
}

/** 统计卡片 */
function StatCard({ icon, label, value, color }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4 flex items-center gap-3 shadow-sm">
      <CuteIcon name={icon} size={25} className={color} />
      <div>
        <p className={`text-2xl font-bold leading-none ${color}`}>{value}</p>
        <p className="text-xs text-gray-400 mt-0.5">{label}</p>
      </div>
    </div>
  )
}

/** 表单字段包裹 */
function FormField({ label, children }) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">{label}</label>
      {children}
    </div>
  )
}
