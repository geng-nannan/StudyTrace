import { useState, useEffect, useMemo, useCallback } from 'react'
import { useStore } from '../store/useStore.js'
import { useToast } from '../components/ToastProvider.jsx'
import { useApplePress } from '../utils/applePress.js'
import { CalendarDays, Sparkles, CheckCircle2, Circle, Clock, AlertTriangle, ChevronLeft, ChevronRight, Trash2, Plus, Loader2 } from 'lucide-react'

const DAY_LABELS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const PRIORITY_CONFIG = {
  high: { label: '高', color: 'bg-red-100 text-red-700 border-red-200' },
  medium: { label: '中', color: 'bg-amber-100 text-amber-700 border-amber-200' },
  low: { label: '低', color: 'bg-green-100 text-green-700 border-green-200' },
}

function getMonday(date) {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  d.setHours(0, 0, 0, 0)
  return d
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00')
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function isToday(dateStr) {
  return dateStr === new Date().toISOString().split('T')[0]
}

export default function Planner() {
  const toast = useToast()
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

  // Load from DB on mount
  useEffect(() => {
    loadPlannerFromDB()
  }, [loadPlannerFromDB])

  // Week navigation
  const currentMonday = useMemo(() => getMonday(new Date(plannerWeekStart + 'T00:00:00')), [plannerWeekStart])
  const weekDates = useMemo(() => {
    const dates = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(currentMonday)
      d.setDate(d.getDate() + i)
      dates.push(d.toISOString().split('T')[0])
    }
    return dates
  }, [currentMonday])

  const weekStats = useMemo(() => getWeekStats(plannerWeekStart), [studyTasks, plannerWeekStart, getWeekStats])

  const goPrevWeek = useCallback(() => {
    const d = new Date(currentMonday)
    d.setDate(d.getDate() - 7)
    setPlannerWeekStart(d.toISOString().split('T')[0])
  }, [currentMonday, setPlannerWeekStart])

  const goNextWeek = useCallback(() => {
    const d = new Date(currentMonday)
    d.setDate(d.getDate() + 7)
    setPlannerWeekStart(d.toISOString().split('T')[0])
  }, [currentMonday, setPlannerWeekStart])

  const goCurrentWeek = useCallback(() => {
    setPlannerWeekStart(getMonday(new Date()).toISOString().split('T')[0])
  }, [setPlannerWeekStart])

  // Generate plan
  const handleGeneratePlan = useCallback(async () => {
    toast.info('正在生成学习计划...')
    const result = await generateStudyPlan(plannerWeekStart)
    if (result?.success) {
      toast.success(`计划生成完成！共 ${result.count} 个任务${result.fallback ? '（基于模板）' : ''}`)
    } else {
      toast.error('计划生成失败：' + (result?.error || '未知错误'))
    }
  }, [plannerWeekStart, generateStudyPlan, toast])

  // Add custom task modal
  const [showAddModal, setShowAddModal] = useState(false)
  const [newTask, setNewTask] = useState({
    title: '',
    description: '',
    date: new Date().toISOString().split('T')[0],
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
      date: new Date().toISOString().split('T')[0],
      priority: 'medium',
      estimatedMinutes: 30,
      tags: '',
    })
  }, [newTask, addStudyTask, toast])

  // Today's focus section
  const today = new Date().toISOString().split('T')[0]
  const todayTasks = useMemo(() => getTasksByDate(today), [studyTasks, today, getTasksByDate])
  const todayPending = todayTasks.filter(t => t.status === 'pending' || t.status === 'in-progress')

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
              智能学习计划
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              AI 基于 BKT 掌握度 + 错题 + 考试数据生成每日学习计划
            </p>
          </div>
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
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              {plannerGenerating ? '生成中...' : 'AI 生成计划'}
            </button>
          </div>
        </div>

        {/* Week navigation + stats */}
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <button
                onClick={goPrevWeek}
                className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <ChevronLeft className="w-5 h-5 text-gray-600" />
              </button>
              <span className="text-lg font-semibold text-gray-800 min-w-[160px] text-center">
                {formatDate(weekDates[0])} - {formatDate(weekDates[6])}
              </span>
              <button
                onClick={goNextWeek}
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
                      <Loader2 className="w-5 h-5 text-amber-500 animate-spin" />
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
          {weekDates.map((date, i) => (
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
          <div className="text-center py-16 bg-white rounded-xl border border-gray-200">
            <CalendarDays className="w-16 h-16 text-gray-300 mx-auto mb-4" />
            <p className="text-lg text-gray-600 font-medium mb-2">还没有学习计划</p>
            <p className="text-sm text-gray-400 mb-6">
              点击「AI 生成计划」自动生成一周任务，或手动添加
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={handleGeneratePlan}
                disabled={plannerGenerating}
                className="px-5 py-2.5 bg-gradient-to-r from-indigo-600 to-purple-600 text-white
                  font-medium rounded-xl hover:from-indigo-700 hover:to-purple-700 transition-all shadow-sm"
              >
                {plannerGenerating ? '生成中...' : '🚀 AI 生成计划'}
              </button>
              <button
                onClick={() => setShowAddModal(true)}
                className="px-5 py-2.5 bg-white border border-gray-300 rounded-xl
                  font-medium text-gray-700 hover:bg-gray-50 transition-all"
              >
                📝 手动添加
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Add task modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 px-4" onClick={() => setShowAddModal(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6" onClick={e => e.stopPropagation()}>
            <h2 className="text-lg font-bold text-gray-800 mb-4">📝 添加学习任务</h2>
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
                <Loader2 className="w-3.5 h-3.5 text-amber-500 mt-0.5 flex-shrink-0 animate-spin" />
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
