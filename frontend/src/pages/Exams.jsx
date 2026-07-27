import { useState, useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { useApplePress } from '../utils/applePress.js'

// 预设科目颜色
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

const PRIORITY_CONFIG = {
  high:   { label: '高优先级', icon: '🔴', cls: 'bg-red-100 text-red-700 border-red-200' },
  medium: { label: '中优先级', icon: '🟡', cls: 'bg-yellow-100 text-yellow-700 border-yellow-200' },
  low:    { label: '低优先级', icon: '🟢', cls: 'bg-green-100 text-green-700 border-green-200' },
}

/** 计算距今天数（整数，负=已过，0=今天，正=未来） */
function daysLeft(examDate) {
  const now = new Date(); now.setHours(0, 0, 0, 0)
  const target = new Date(examDate); target.setHours(0, 0, 0, 0)
  return Math.round((target - now) / 86400000)
}

/** 倒计时文字 */
function countdownText(days) {
  if (days < 0)  return { text: `已过去 ${Math.abs(days)} 天`, cls: 'text-gray-400' }
  if (days === 0) return { text: '就是今天！',                   cls: 'text-red-600 font-bold animate-pulse' }
  if (days <= 3)  return { text: `还剩 ${days} 天`,              cls: 'text-red-600 font-bold' }
  if (days <= 7)  return { text: `还剩 ${days} 天`,              cls: 'text-orange-500 font-semibold' }
  if (days <= 14) return { text: `还剩 ${days} 天`,              cls: 'text-yellow-600' }
  return { text: `还剩 ${days} 天`, cls: 'text-gray-600' }
}

/** 空白表单 */
const emptyForm = () => ({
  name: '',
  subject: '',
  examDate: new Date().toISOString().split('T')[0],
  location: '',
  totalScore: '',
  notes: '',
  color: '#6366f1',
  priority: 'medium',
})

export default function Exams() {
  const exams        = useStore((s) => s.exams)
  const addExam      = useStore((s) => s.addExam)
  const updateExam   = useStore((s) => s.updateExam)
  const deleteExam   = useStore((s) => s.deleteExam)

  const [showForm, setShowForm]   = useState(false)
  const [editId, setEditId]       = useState(null)   // null = 新增
  const [form, setForm]           = useState(emptyForm)
  const [filter, setFilter]       = useState('upcoming') // 'upcoming' | 'past' | 'all'
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [formError, setFormError] = useState('')

  const addBtn    = useApplePress()
  const saveBtn   = useApplePress()
  const cancelBtn = useApplePress()

  // 分组：即将 / 已过
  const { upcoming, past } = useMemo(() => {
    const now = new Date(); now.setHours(0, 0, 0, 0)
    const sorted = [...exams].sort((a, b) => new Date(a.examDate) - new Date(b.examDate))
    return {
      upcoming: sorted.filter(e => new Date(e.examDate) >= now),
      past:     sorted.filter(e => new Date(e.examDate) < now).reverse(),
    }
  }, [exams])

  const displayList = filter === 'upcoming' ? upcoming
                    : filter === 'past'     ? past
                    : [...upcoming, ...past]

  // 打开新增表单
  const handleAdd = () => {
    setEditId(null)
    setForm(emptyForm())
    setFormError('')
    setShowForm(true)
  }

  // 打开编辑表单
  const handleEdit = (exam) => {
    setEditId(exam.id)
    setForm({
      name:       exam.name,
      subject:    exam.subject,
      examDate:   exam.examDate.split('T')[0],
      location:   exam.location || '',
      totalScore: exam.totalScore != null ? String(exam.totalScore) : '',
      notes:      exam.notes || '',
      color:      exam.color || '#6366f1',
      priority:   exam.priority || 'medium',
    })
    setFormError('')
    setShowForm(true)
  }

  // 提交
  const handleSubmit = (e) => {
    e.preventDefault()
    if (!form.name.trim()) { setFormError('考试名称不能为空'); return }
    if (!form.examDate)    { setFormError('请选择考试日期');   return }
    const payload = {
      name:       form.name.trim(),
      subject:    form.subject.trim(),
      examDate:   new Date(form.examDate).toISOString(),
      location:   form.location.trim(),
      totalScore: form.totalScore ? Number(form.totalScore) : null,
      notes:      form.notes.trim(),
      color:      form.color,
      priority:   form.priority,
    }
    if (editId) {
      updateExam(editId, payload)
    } else {
      addExam(payload)
    }
    setShowForm(false)
    setEditId(null)
  }

  const handleDelete = (id) => {
    deleteExam(id)
    setConfirmDeleteId(null)
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* 页头 */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">📅 考试日程</h1>
          <p className="text-sm text-gray-500 mt-0.5">管理你的考试计划，随时掌握倒计时</p>
        </div>
        <button
          onClick={handleAdd}
          {...addBtn.handlers} style={addBtn.style}
          className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:opacity-90 transition-opacity flex items-center gap-2"
        >
          <span>＋</span>
          <span>添加考试</span>
        </button>
      </div>

      {/* 统计条 */}
      <div className="grid grid-cols-3 gap-4 mb-6">
        <StatCard icon="📌" label="即将到来" value={upcoming.length} color="text-primary" />
        <StatCard
          icon="🔴"
          label="7天内紧急"
          value={upcoming.filter(e => daysLeft(e.examDate) <= 7).length}
          color="text-red-500"
        />
        <StatCard icon="✅" label="已完成" value={past.length} color="text-gray-400" />
      </div>

      {/* 筛选 Tab */}
      <div className="flex gap-2 mb-4 border-b border-gray-100 pb-2">
        {[
          { key: 'upcoming', label: `即将到来 (${upcoming.length})` },
          { key: 'past',     label: `已过去 (${past.length})` },
          { key: 'all',      label: '全部' },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setFilter(tab.key)}
            className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
              filter === tab.key
                ? 'bg-primary text-white'
                : 'text-gray-500 hover:bg-gray-100'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 考试卡片列表 */}
      {displayList.length === 0 ? (
        <div className="text-center py-16 text-gray-400">
          <p className="text-5xl mb-4">📅</p>
          <p className="text-base">
            {filter === 'upcoming' ? '还没有即将到来的考试，快去添加吧！' : '暂无记录'}
          </p>
          {filter === 'upcoming' && (
            <button
              onClick={handleAdd}
              className="mt-4 px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:opacity-90"
            >
              添加第一场考试
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {displayList.map(exam => (
            <ExamCard
              key={exam.id}
              exam={exam}
              onEdit={() => handleEdit(exam)}
              onDelete={() => setConfirmDeleteId(exam.id)}
            />
          ))}
        </div>
      )}

      {/* 新增 / 编辑 弹窗 */}
      {showForm && (
        <div
          className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
          onClick={() => setShowForm(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-5">
                {editId ? '✏️ 编辑考试' : '＋ 添加考试'}
              </h2>
              <form onSubmit={handleSubmit} className="space-y-4">
                {/* 考试名称 */}
                <FormField label="考试名称 *">
                  <input
                    type="text"
                    value={form.name}
                    onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="例：期末考试 / 英语四级"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </FormField>

                {/* 科目 */}
                <FormField label="科目">
                  <input
                    type="text"
                    value={form.subject}
                    onChange={e => setForm(f => ({ ...f, subject: e.target.value }))}
                    placeholder="例：高等数学 / 英语"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </FormField>

                {/* 考试日期 */}
                <FormField label="考试日期 *">
                  <input
                    type="date"
                    value={form.examDate}
                    onChange={e => setForm(f => ({ ...f, examDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </FormField>

                {/* 地点 */}
                <FormField label="考试地点">
                  <input
                    type="text"
                    value={form.location}
                    onChange={e => setForm(f => ({ ...f, location: e.target.value }))}
                    placeholder="例：教学楼 302"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </FormField>

                {/* 满分 */}
                <FormField label="满分">
                  <input
                    type="number"
                    min="0"
                    value={form.totalScore}
                    onChange={e => setForm(f => ({ ...f, totalScore: e.target.value }))}
                    placeholder="例：150"
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                  />
                </FormField>

                {/* 优先级 */}
                <FormField label="优先级">
                  <div className="flex gap-2">
                    {(['high', 'medium', 'low']).map(p => (
                      <button
                        key={p} type="button"
                        onClick={() => setForm(f => ({ ...f, priority: p }))}
                        className={`flex-1 py-1.5 rounded-lg text-sm border transition-colors ${
                          form.priority === p
                            ? PRIORITY_CONFIG[p].cls + ' border-current'
                            : 'border-gray-200 text-gray-500 hover:bg-gray-50'
                        }`}
                      >
                        {PRIORITY_CONFIG[p].icon} {PRIORITY_CONFIG[p].label}
                      </button>
                    ))}
                  </div>
                </FormField>

                {/* 颜色 */}
                <FormField label="标签颜色">
                  <div className="flex gap-2 flex-wrap">
                    {SUBJECT_COLORS.map(c => (
                      <button
                        key={c.value} type="button"
                        onClick={() => setForm(f => ({ ...f, color: c.value }))}
                        title={c.label}
                        className={`w-7 h-7 rounded-full border-2 transition-transform hover:scale-110 ${
                          form.color === c.value ? 'border-gray-700 scale-110' : 'border-transparent'
                        }`}
                        style={{ backgroundColor: c.value }}
                      />
                    ))}
                  </div>
                </FormField>

                {/* 备注 */}
                <FormField label="备注">
                  <textarea
                    value={form.notes}
                    onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                    placeholder="考试范围、注意事项..."
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
                  />
                </FormField>

                {/* 错误提示 */}
                {formError && (
                  <p className="text-sm text-red-500">{formError}</p>
                )}

                {/* 按钮区 */}
                <div className="flex gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowForm(false)}
                    {...cancelBtn.handlers} style={cancelBtn.style}
                    className="flex-1 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 transition-colors"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    {...saveBtn.handlers} style={saveBtn.style}
                    className="flex-1 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
                  >
                    {editId ? '保存修改' : '添加考试'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* 删除确认弹窗 */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
          onClick={() => setConfirmDeleteId(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6"
            onClick={e => e.stopPropagation()}
          >
            <p className="text-lg font-bold text-gray-800 mb-2">确认删除</p>
            <p className="text-sm text-gray-500 mb-6">删除后无法恢复，确定要删除这场考试吗？</p>
            <div className="flex gap-3">
              <button
                onClick={() => setConfirmDeleteId(null)}
                className="flex-1 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50"
              >
                取消
              </button>
              <button
                onClick={() => handleDelete(confirmDeleteId)}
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

// ==================== 子组件 ====================

/** 统计卡片 */
function StatCard({ icon, label, value, color }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 p-4 flex items-center gap-3 shadow-sm">
      <span className="text-2xl">{icon}</span>
      <div>
        <p className={`text-2xl font-bold leading-none ${color}`}>{value}</p>
        <p className="text-xs text-gray-400 mt-0.5">{label}</p>
      </div>
    </div>
  )
}

/** 考试卡片 */
function ExamCard({ exam, onEdit, onDelete }) {
  const navigate = useNavigate()
  const days = daysLeft(exam.examDate)
  const { text: cdText, cls: cdCls } = countdownText(days)
  const priority = PRIORITY_CONFIG[exam.priority] || PRIORITY_CONFIG.medium
  const isPast = days < 0
  const isUrgent = days >= 0 && days <= 7

  // T18: 冲刺清单 — 根据考试天数动态生成冲刺建议
  const sprintChecklist = useMemo(() => {
    if (isPast) return []
    const items = []
    if (days <= 1) {
      items.push({ label: '最后回顾笔记重点', icon: '📝', link: '/notes' })
      items.push({ label: '快速浏览闪卡', icon: '🃏', link: '/flashcards' })
      items.push({ label: '放松心态、保证睡眠', icon: '😴', link: null })
    } else if (days <= 3) {
      items.push({ label: '整理错题和薄弱知识点', icon: '📝', link: '/notes' })
      items.push({ label: '刷闪卡强化记忆', icon: '🃏', link: '/flashcards' })
      items.push({ label: '做模拟题/真题', icon: '📋', link: null })
    } else if (days <= 7) {
      items.push({ label: '整理知识框架到图谱', icon: '🕸️', link: '/adaptive-path' })
      items.push({ label: '用费曼学习法攻克难点', icon: '🎓', link: '/feynman' })
      items.push({ label: '开始复习闪卡', icon: '🃏', link: '/flashcards' })
      items.push({ label: '记录学习反思', icon: '💭', link: '/reflections' })
    } else if (days <= 14) {
      items.push({ label: '制定复习计划', icon: '📋', link: null })
      items.push({ label: '开始整理笔记', icon: '📝', link: '/notes' })
      items.push({ label: '构建知识图谱', icon: '🕸️', link: '/adaptive-path' })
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
              days <= 7  ? 'text-orange-500' : 'text-primary'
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
              {priority.icon}
            </span>
          </div>

          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
            <span>📆 {new Date(exam.examDate).toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })}</span>
            {exam.location && <span>📍 {exam.location}</span>}
            {exam.totalScore != null && <span>📊 满分 {exam.totalScore} 分</span>}
          </div>

          {exam.notes && (
            <p className="mt-1.5 text-xs text-gray-400 truncate">{exam.notes}</p>
          )}

          <p className={`mt-1.5 text-xs font-medium ${cdCls}`}>{cdText}</p>

          {/* T18: 冲刺清单 */}
          {isUrgent && sprintChecklist.length > 0 && (
            <div className="mt-3 p-3 bg-gradient-to-r from-red-50 to-orange-50 rounded-lg border border-orange-100">
              <p className="text-xs font-bold text-orange-600 mb-2">🚀 冲刺清单</p>
              <div className="space-y-1.5">
                {sprintChecklist.map((item, i) => (
                  <div key={i} className="flex items-center gap-2 text-xs">
                    <span>{item.icon}</span>
                    {item.link ? (
                      <button onClick={() => navigate(item.link)} className="text-gray-700 hover:text-primary underline decoration-primary/30 transition-colors">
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

          {/* T27: 快捷跳转按钮 */}
          {!isPast && (
            <div className="mt-3 flex gap-2">
              <button onClick={() => navigate('/notes')} className="px-2.5 py-1 rounded text-xs bg-amber-50 text-amber-600 hover:bg-amber-100 transition-colors">📝 笔记</button>
              <button onClick={() => navigate('/flashcards')} className="px-2.5 py-1 rounded text-xs bg-green-50 text-green-600 hover:bg-green-100 transition-colors">🃏 闪卡</button>
              <button onClick={() => navigate('/review')} className="px-2.5 py-1 rounded text-xs bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors">📖 复习</button>
              <button onClick={() => navigate('/adaptive-path')} className="px-2.5 py-1 rounded text-xs bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition-colors">🕸️ 图谱</button>
            </div>
          )}
        </div>

        {/* 操作按钮 */}
        <div className="flex-shrink-0 flex gap-1">
          <button
            onClick={onEdit}
            {...editBtn.handlers} style={editBtn.style}
            className="p-1.5 text-gray-400 hover:text-primary hover:bg-primary/10 rounded-lg transition-colors"
            title="编辑"
          >
            ✏️
          </button>
          <button
            onClick={onDelete}
            {...deleteBtn.handlers} style={deleteBtn.style}
            className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
            title="删除"
          >
            🗑️
          </button>
        </div>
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
