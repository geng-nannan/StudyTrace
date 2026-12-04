import { useState, useMemo, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import ExamCard from '../components/exam/ExamCard.jsx'
import CuteIcon from '../components/CuteIcon.jsx'
import { useModalA11y } from '../hooks/useModalA11y.js'

const TYPE_OPTIONS = [
  { value: 'basic', label: '基础卷', desc: '原题40% + 变形40% + 新题20%，偏易-中', color: 'bg-blue-500' },
  { value: 'reinforce', label: '强化卷', desc: '变形60% + 新题30% + 综合10%，中等', color: 'bg-orange-500' },
  { value: 'sprint', label: '冲刺卷', desc: '变形30% + 新题40% + 综合30%，中-难', color: 'bg-red-500' },
]

const STATUS_TABS = [
  { value: 'pending', label: '待作答' },
  { value: 'graded', label: '已批改' },
  { value: 'all', label: '全部' },
]

export default function ExamPapers() {
  const navigate = useNavigate()
  const examPapers = useStore((s) => s.examPapers)
  const examPapersPagination = useStore((s) => s.examPapersPagination)
  const loadExamPapersFromDB = useStore((s) => s.loadExamPapersFromDB)
  const loadMoreExamPapers = useStore((s) => s.loadMoreExamPapers)
  const exams = useStore((s) => s.exams)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const generateExamPaper = useStore((s) => s.generateExamPaper)
  const generateExamPlan = useStore((s) => s.generateExamPlan)
  const deleteExamPaper = useStore((s) => s.deleteExamPaper)
  const getExamPaperStats = useStore((s) => s.getExamPaperStats)
  const examPaperGenerating = useStore((s) => s.examPaperGenerating)
  const checkDailyLimit = useStore((s) => s.checkDailyLimit)
  const dailyGenerateCount = useStore((s) => s.dailyGenerateCount)
  const paperTypeLabels = useStore((s) => s._paperTypeLabels)

  // Load from DB on mount
  useEffect(() => {
    if (typeof loadExamPapersFromDB === 'function') {
      loadExamPapersFromDB()
    }
  }, [])

  const [activeTab, setActiveTab] = useState('all')
  const [subjectFilter, setSubjectFilter] = useState('')
  const [showGenerateModal, setShowGenerateModal] = useState(false)
  const [mainTab, setMainTab] = useState('papers')

  // ST-P1-05：生成试卷弹窗的焦点圈定 / Esc / 焦点归还。
  // 必须放在 showGenerateModal 声明之后 —— hook 参数在渲染期求值，
  // 写在前面会直接 TDZ（Cannot access 'showGenerateModal' before initialization）。
  const generateModalA11y = useModalA11y({ open: showGenerateModal, onClose: () => setShowGenerateModal(false) })

  // 生成弹窗状态
  const [genConfig, setGenConfig] = useState({
    examId: '',
    paperType: 'basic',
    subject: '',
    questionCount: 10,
    wrongAnswerIds: [],
  })

  // 获取所有科目
  const subjects = useMemo(() => {
    const set = new Set()
    examPapers.forEach(p => { if (p.subject) set.add(p.subject) })
    wrongAnswers.forEach(w => { if (w.subject) set.add(w.subject) })
    exams.forEach(e => { if (e.subject) set.add(e.subject) })
    return [...set].sort()
  }, [examPapers, wrongAnswers, exams])

  // 筛选试卷
  const filteredPapers = useMemo(() => {
    let result = [...examPapers]
    if (activeTab === 'pending') {
      result = result.filter(p => p.status === 'draft' || p.status === 'in_progress')
    } else if (activeTab === 'graded') {
      result = result.filter(p => p.status === 'graded')
    }
    if (subjectFilter) {
      result = result.filter(p => p.subject === subjectFilter)
    }
    return result.sort((a, b) => new Date(b.generatedAt) - new Date(a.generatedAt))
  }, [examPapers, activeTab, subjectFilter])

  // 统计
  const stats = getExamPaperStats()

  // 考试驱动计划
  const examPlans = useMemo(() => {
    const now = new Date()
    now.setHours(0, 0, 0, 0)
    return exams
      .filter(e => new Date(e.examDate) >= now)
      .sort((a, b) => new Date(a.examDate) - new Date(b.examDate))
      .slice(0, 5)
      .map(exam => ({
        exam,
        plan: generateExamPlan(exam.id),
        daysLeft: Math.round((new Date(exam.examDate) - now) / 86400000),
      }))
  }, [exams, generateExamPlan, examPapers])

  // 错题库预览（按当前选择的科目筛选）
  const previewWrongAnswers = useMemo(() => {
    const subject = genConfig.subject || genConfig.examId
      ? exams.find(e => e.id === genConfig.examId)?.subject
      : ''
    return wrongAnswers
      .filter(w => !subject || w.subject === subject)
      .slice(0, 10)
  }, [wrongAnswers, genConfig.subject, genConfig.examId, exams])

  const handleGenerate = async () => {
    const exam = exams.find(e => e.id === genConfig.examId)
    const subject = genConfig.subject || exam?.subject || ''
    if (!subject) {
      alert('请选择科目或关联考试')
      return
    }

    try {
      const paper = await generateExamPaper({
        examId: genConfig.examId || null,
        paperType: genConfig.paperType,
        subject,
        questionCount: genConfig.questionCount,
        wrongAnswerIds: genConfig.wrongAnswerIds,
      })
      setShowGenerateModal(false)
      if (paper) {
        navigate(`/exam-papers/${paper.id}/take`)
      }
    } catch (err) {
      alert('生成失败：' + err.message)
    }
  }

  const handleQuickGenerate = async (examId, paperType) => {
    const exam = exams.find(e => e.id === examId)
    if (!exam) return
    try {
      const paper = await generateExamPaper({
        examId,
        paperType,
        subject: exam.subject,
        questionCount: 10,
        wrongAnswerIds: [],
      })
      if (paper) {
        navigate(`/exam-papers/${paper.id}/take`)
      }
    } catch (err) {
      alert('生成失败：' + err.message)
    }
  }

  const handleDelete = (id) => {
    if (confirm('确定删除这套试卷吗？')) {
      deleteExamPaper(id)
    }
  }

  const handleTake = (paperId) => {
    navigate(`/exam-papers/${paperId}/take`)
  }

  const handleResult = (paperId) => {
    navigate(`/exam-papers/${paperId}/result`)
  }

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* 页头 */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2"><CuteIcon name="file" size={24} className="text-blue-500" />试卷中心</h1>
          <p className="text-sm text-gray-500 mt-1">基于错题库智能生成试卷，全链路考试复习闭环</p>
        </div>
        <button
          onClick={() => setShowGenerateModal(true)}
          disabled={!checkDailyLimit()}
          className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {checkDailyLimit() ? <><CuteIcon name="sparkle" size={16} />生成试卷</> : `今日已达上限 (${dailyGenerateCount}/5)`}
        </button>
      </div>

      {/* 主标签页 */}
      <div className="flex gap-2 mb-6 border-b border-gray-200">
        <button
          onClick={() => setMainTab('papers')}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            mainTab === 'papers' ? 'border-blue-500 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <CuteIcon name="clipboard" size={16} />全部试卷
        </button>
        <button
          onClick={() => setMainTab('exams')}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            mainTab === 'exams' ? 'border-blue-500 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <CuteIcon name="calendar" size={16} />考试驱动计划
        </button>
      </div>

      {/* === 全部试卷 Tab === */}
      {mainTab === 'papers' && (
        <>
          {/* 统计条 */}
          <div className="grid grid-cols-3 gap-4 mb-6">
            <div className="bg-white rounded-xl p-4 border border-gray-100">
              <p className="text-xs text-gray-400">已生成</p>
              <p className="text-2xl font-bold text-gray-800 mt-1">{stats.total}</p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-gray-100">
              <p className="text-xs text-gray-400">平均得分率</p>
              <p className={`text-2xl font-bold mt-1 ${stats.avgScoreRate >= 80 ? 'text-green-600' : stats.avgScoreRate >= 60 ? 'text-orange-500' : 'text-red-500'}`}>
                {stats.avgScoreRate}%
              </p>
            </div>
            <div className="bg-white rounded-xl p-4 border border-gray-100">
              <p className="text-xs text-gray-400">本周完成</p>
              <p className="text-2xl font-bold text-blue-600 mt-1">{stats.thisWeekCompleted}</p>
            </div>
          </div>

          {/* 筛选器 */}
          <div className="flex items-center gap-4 mb-4">
            <div className="flex gap-2">
              {STATUS_TABS.map(tab => (
                <button
                  key={tab.value}
                  onClick={() => setActiveTab(tab.value)}
                  className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
                    activeTab === tab.value
                      ? 'bg-blue-500 text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              aria-label="按科目筛选试卷"
              className="px-3 py-1.5 text-sm border border-gray-200 rounded-lg bg-white"
            >
              <option value="">全部科目</option>
              {subjects.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          {/* 试卷卡片网格 */}
          {filteredPapers.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredPapers.map(paper => (
                <ExamCard
                  key={paper.id}
                  paper={paper}
                  onTake={() => handleTake(paper.id)}
                  onResult={() => handleResult(paper.id)}
                  onDelete={() => handleDelete(paper.id)}
                />
              ))}
            </div>
          ) : (
            <div className="text-center py-20 text-gray-400">
              <CuteIcon name="file" size={48} className="text-blue-300 mb-4" />
              <p className="text-lg">还没有试卷</p>
              <p className="text-sm mt-2">点击右上角「生成试卷」开始创建</p>
            </div>
          )}

          {/* 加载更多试卷 */}
          {examPapersPagination?.hasMore && (
            <div className="text-center mt-4">
              <button
                onClick={async () => { await loadMoreExamPapers() }}
                className="px-4 py-2 text-sm text-primary border border-primary rounded-lg hover:bg-primary/5 transition-colors"
              >
                加载更多试卷
              </button>
              <p className="text-xs text-gray-400 mt-1">
                已加载 {examPapers.length} / {examPapersPagination.totalCount} 张
              </p>
            </div>
          )}
        </>
      )}

      {/* === 考试驱动计划 Tab === */}
      {mainTab === 'exams' && (
        <div className="space-y-4">
          {examPlans.length > 0 ? (
            examPlans.map(({ exam, plan, daysLeft }) => (
              <div key={exam.id} className="bg-white rounded-xl p-5 border border-gray-100">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-lg font-semibold text-gray-800">{exam.name}</h3>
                    <p className="text-sm text-gray-500">{exam.subject} · 考试日期：{new Date(exam.examDate).toLocaleDateString('zh-CN')}</p>
                  </div>
                  <div className={`text-2xl font-bold ${daysLeft <= 7 ? 'text-red-500' : 'text-blue-600'}`}>
                    {daysLeft > 0 ? `${daysLeft} 天` : '今天'}
                  </div>
                </div>

                {/* 计划项 */}
                {plan.length > 0 ? (
                  <div className="space-y-2">
                    {plan.map((item, i) => (
                      <div
                        key={i}
                        className={`flex items-center justify-between p-3 rounded-lg ${
                          item.hasExistingPaper ? 'bg-green-50 border border-green-200' : 'bg-gray-50 border border-gray-200'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className={`w-3 h-3 rounded-full ${
                            item.paperType === 'basic' ? 'bg-blue-500' :
                            item.paperType === 'reinforce' ? 'bg-orange-500' : 'bg-red-500'
                          }`} />
                          <div>
                            <span className="text-sm font-medium text-gray-700">
                              {paperTypeLabels?.[item.paperType] || item.paperType}
                            </span>
                            {item.suggestedDate && (
                              <span className="text-xs text-gray-400 ml-2">建议日期：{item.suggestedDate}</span>
                            )}
                            {item.message && (
                              <span className="text-xs text-amber-500 ml-2">{item.message}</span>
                            )}
                          </div>
                        </div>
                        {item.hasExistingPaper ? (
                          <span className="text-xs text-green-600">✓ 已生成</span>
                        ) : item.suggestedDate ? (
                          <button
                            onClick={() => handleQuickGenerate(exam.id, item.paperType)}
                            disabled={examPaperGenerating}
                            className="px-3 py-1 text-xs bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors disabled:opacity-50"
                          >
                            生成
                          </button>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-gray-400">暂无计划</p>
                )}
              </div>
            ))
          ) : (
            <div className="text-center py-20 text-gray-400">
              <CuteIcon name="calendar" size={48} className="text-blue-300 mb-4" />
              <p className="text-lg">暂无近期考试</p>
              <p className="text-sm mt-2">请在「考试日程」中添加考试</p>
            </div>
          )}
        </div>
      )}

      {/* === 生成试卷弹窗 === */}
      {showGenerateModal && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowGenerateModal(false)} onKeyDown={generateModalA11y.onOverlayKeyDown}>
          <div ref={generateModalA11y.containerRef} role="dialog" aria-modal="true" aria-labelledby="generate-paper-title" tabIndex={-1}
            className="bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center justify-between mb-6">
                <h2 id="generate-paper-title" className="text-xl font-bold text-gray-800 inline-flex items-center gap-1.5"><CuteIcon name="sparkle" size={20} />生成试卷</h2>
                <button onClick={() => setShowGenerateModal(false)} aria-label="关闭生成试卷" className="text-gray-400 hover:text-gray-600 min-h-[24px] min-w-[24px]">✕</button>
              </div>

              {/* 关联考试 */}
              <div className="mb-4">
                <label className="text-sm font-medium text-gray-600 mb-2 block">关联考试（可选）</label>
                <select
                  value={genConfig.examId}
                  onChange={(e) => {
                    const exam = exams.find(ex => ex.id === e.target.value)
                    setGenConfig({
                      ...genConfig,
                      examId: e.target.value,
                      subject: exam?.subject || genConfig.subject,
                    })
                  }}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg bg-white"
                >
                  <option value="">不关联考试</option>
                  {exams.map(e => (
                    <option key={e.id} value={e.id}>{e.name} ({e.subject})</option>
                  ))}
                </select>
              </div>

              {/* 科目 */}
              <div className="mb-4">
                <label className="text-sm font-medium text-gray-600 mb-2 block">科目 *</label>
                <select
                  value={genConfig.subject}
                  onChange={(e) => setGenConfig({ ...genConfig, subject: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg bg-white"
                >
                  <option value="">请选择科目</option>
                  {subjects.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              {/* 试卷类型 */}
              <div className="mb-4">
                <label className="text-sm font-medium text-gray-600 mb-2 block">试卷类型</label>
                <div className="space-y-2">
                  {TYPE_OPTIONS.map(opt => (
                    <label
                      key={opt.value}
                      className={`flex items-start gap-3 p-3 rounded-lg border-2 cursor-pointer transition-colors ${
                        genConfig.paperType === opt.value ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="paperType"
                        value={opt.value}
                        checked={genConfig.paperType === opt.value}
                        onChange={(e) => setGenConfig({ ...genConfig, paperType: e.target.value })}
                        className="mt-1"
                      />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`w-3 h-3 rounded-full ${opt.color}`} />
                          <span className="text-sm font-medium text-gray-800">{opt.label}</span>
                        </div>
                        <p className="text-xs text-gray-500 mt-1">{opt.desc}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* 题目数量 */}
              <div className="mb-4">
                <label className="text-sm font-medium text-gray-600 mb-2 block">
                  题目数量：<span className="text-blue-600 font-bold">{genConfig.questionCount}</span> 题
                </label>
                <input
                  type="range"
                  min="5"
                  max="30"
                  step="1"
                  value={genConfig.questionCount}
                  onChange={(e) => setGenConfig({ ...genConfig, questionCount: parseInt(e.target.value) })}
                  className="w-full"
                />
                <div className="flex justify-between text-xs text-gray-400 mt-1">
                  <span>5 题</span>
                  <span>30 题</span>
                </div>
              </div>

              {/* 错题库预览 */}
              {previewWrongAnswers.length > 0 && (
                <div className="mb-4">
                  <label className="text-sm font-medium text-gray-600 mb-2 block">
                    错题库预览（{previewWrongAnswers.length} 条可用）
                  </label>
                  <div className="max-h-32 overflow-y-auto border border-gray-200 rounded-lg p-2 space-y-1">
                    {previewWrongAnswers.map(w => (
                      <div key={w.id} className="text-xs text-gray-500 p-1.5 bg-gray-50 rounded">
                        [{w.questionType}] {w.questionText?.slice(0, 60) || '无题目'}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 生成按钮 */}
              <button
                onClick={handleGenerate}
                disabled={examPaperGenerating || !genConfig.subject}
                className="w-full py-3 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium"
              >
                {examPaperGenerating ? <span className="inline-flex items-center gap-1.5"><CuteIcon name="clock" size={15} />正在生成...</span> : <span className="inline-flex items-center gap-1.5"><CuteIcon name="sparkle" size={15} />立即生成</span>}
              </button>
              {!checkDailyLimit() && (
                <p className="text-xs text-red-500 text-center mt-2">今日生成次数已达上限（{dailyGenerateCount}/5）</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
