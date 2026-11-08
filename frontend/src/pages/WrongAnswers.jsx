import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useToast } from '../components/ToastProvider.jsx'
import { toLocalDateKey } from '../utils/date.js'
import { useApplePress } from '../utils/applePress.js'
import WrongAnswerCard from '../components/wronganswer/WrongAnswerCard.jsx'
import ScanModal from '../components/wronganswer/ScanModal.jsx'
import ResultReviewPanel from '../components/wronganswer/ResultReviewPanel.jsx'
import useGuidance from '../hooks/useGuidance.js'
import { useModalA11y } from '../hooks/useModalA11y.js'
import NextStepBanner from '../components/guidance/NextStepBanner.jsx'
import GuidedEmptyState from '../components/guidance/GuidedEmptyState.jsx'
import { BookOpen, TrendingUp } from 'lucide-react'
import CuteIcon from '../components/CuteIcon.jsx'

const SUBJECTS = ['全部', '语文', '数学', '英语', '物理', '化学', '生物', '历史', '地理', '道法', '其他']
const SORT_OPTIONS = [
  { value: 'newest', label: '最新' },
  { value: 'oldest', label: '最旧' },
  { value: 'subject', label: '科目' },
]
const PAGE_SIZE = 20

const ERROR_TYPES = [
  { value: '', label: '请选择错因' },
  { value: 'concept', label: '概念不清' },
  { value: 'calculation', label: '计算失误' },
  { value: 'reading', label: '审题错误' },
  { value: 'forgetting', label: '遗忘' },
  { value: 'method', label: '方法选择错误' },
  { value: 'careless', label: '粗心/书写错误' },
]

const TABS = [
  { key: 'list', label: '错题列表', icon: 'clipboard' },
  { key: 'trend', label: '趋势统计', icon: 'analytics' },
]

export default function WrongAnswers() {
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const wrongAnswers = useStore(s => s.wrongAnswers)
  const loadWrongAnswersFromDB = useStore(s => s.loadWrongAnswersFromDB)
  const getWrongAnswerReviewStats = useStore(s => s.getWrongAnswerReviewStats)
  const getWrongAnswerTrend = useStore(s => s.getWrongAnswerTrend)
  const loadMoreWrongAnswers = useStore(s => s.loadMoreWrongAnswers)
  const wrongAnswersPagination = useStore(s => s.wrongAnswersPagination)
  const loadWrongAnswerSummaryFromDB = useStore(s => s.loadWrongAnswerSummaryFromDB)
  const graphNodes = useStore(s => s.graphNodes)
  const addManualWrongAnswer = useStore(s => s.addManualWrongAnswer)

  // DB summary state（total / due / graduated）
  const [dbSummary, setDbSummary] = useState({ totalCount: 0, dueCount: 0, graduatedCount: 0 })

  // Tab
  const [activeTab, setActiveTab] = useState('list')

  // List tab state
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [subjectFilter, setSubjectFilter] = useState('全部')
  const [sortBy, setSortBy] = useState('newest')
  const [currentPage, setCurrentPage] = useState(1)

  // Modal states
  const [scanModalOpen, setScanModalOpen] = useState(false)
  const [scanResult, setScanResult] = useState(null)
  const [manualEntryOpen, setManualEntryOpen] = useState(false)
  const [showFirstCaptureBanner, setShowFirstCaptureBanner] = useState(false)

  // ST-P1-05：手动录入弹窗的焦点圈定 / Esc / 焦点归还
  const manualCloseRef = useRef(null)
  const manualModalA11y = useModalA11y({
    open: manualEntryOpen,
    onClose: () => manualCloseRef.current?.(),
  })
  const handleManualClose = useCallback(() => {
    setManualEntryOpen(false)
  }, [])
  manualCloseRef.current = handleManualClose

  // 首次录入检测
  const { completeMilestone, isMilestoneComplete } = useGuidance()
  const prevCountRef = useRef(wrongAnswers.length)
  const [firstCaptureId, setFirstCaptureId] = useState(null)
  useEffect(() => {
    const len = wrongAnswers.length
    const prev = prevCountRef.current
    prevCountRef.current = len
    if (prev === 0 && len === 1 && !isMilestoneComplete('first_capture')) {
      completeMilestone('first_capture')
      setShowFirstCaptureBanner(true)
      const wa = wrongAnswers[0]
      setFirstCaptureId(wa?.id || wa?._id || null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wrongAnswers.length])

  // Handle URL capture params (from FirstRunGuide)
  useEffect(() => {
    const capture = searchParams.get('capture')
    if (capture === 'scan') {
      setScanModalOpen(true)
      setSearchParams({}, { replace: true })
    } else if (capture === 'manual') {
      setManualEntryOpen(true)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])
  const [manualForm, setManualForm] = useState({
    subject: '',
    questionType: 'choice',
    questionText: '',
    passageText: '',
    options: '',
    studentAnswer: '',
    correctAnswer: '',
    explanation: '',
    sourceName: '',
    errorType: '',
    knowledgePointIds: [],
  })

  // 手动录入：AI 核验状态与复核面板数据（与拍照路径对齐：核验 → 复核 → 入库）
  const [manualVerify, setManualVerify] = useState({ verifying: false, failed: false })
  const [manualReview, setManualReview] = useState(null)

  // Trend state
  const [trendDays, setTrendDays] = useState(30)

  // Load from DB on mount — also load summary for correct counts
  useEffect(() => {
    loadWrongAnswersFromDB()
    if (typeof loadWrongAnswerSummaryFromDB === 'function') {
      loadWrongAnswerSummaryFromDB().then(s => {
        if (s) setDbSummary(s)
      })
    }
  }, [loadWrongAnswersFromDB])

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery)
      setCurrentPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchQuery])

  // ============ List Tab ============
  const filteredList = useMemo(() => {
    let result = [...wrongAnswers]

    if (debouncedSearch.trim()) {
      const keyword = debouncedSearch.trim().toLowerCase()
      result = result.filter(item =>
        item.questionText?.toLowerCase().includes(keyword) ||
        item.studentAnswer?.toLowerCase().includes(keyword) ||
        item.correctAnswer?.toLowerCase().includes(keyword) ||
        item.explanation?.toLowerCase().includes(keyword) ||
        (item.tags || []).some(t => t.toLowerCase().includes(keyword))
      )
    }

    if (subjectFilter !== '全部') {
      result = result.filter(item => item.subject === subjectFilter)
    }

    switch (sortBy) {
      case 'newest':
        result.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); break
      case 'oldest':
        result.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)); break
      case 'subject':
        result.sort((a, b) => (a.subject || '').localeCompare(b.subject || '', 'zh')); break
      default: break
    }

    return result
  }, [wrongAnswers, debouncedSearch, subjectFilter, sortBy])

  const totalPages = Math.max(1, Math.ceil(filteredList.length / PAGE_SIZE))
  const pageItems = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE
    return filteredList.slice(start, start + PAGE_SIZE)
  }, [filteredList, currentPage])

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(1)
  }, [totalPages, currentPage])

  // ============ Trend Tab ============
  const trendData = useMemo(() => getWrongAnswerTrend(trendDays), [wrongAnswers, trendDays, getWrongAnswerTrend])

  // ============ List Stats ============
  const stats = useMemo(() => {
    const total = wrongAnswersPagination?.totalCount ?? wrongAnswers.length
    const today = toLocalDateKey()
    return {
      total,
      todayNew: wrongAnswers.filter(w => w.createdAt && toLocalDateKey(new Date(w.createdAt)) === today).length,
      unreviewed: wrongAnswers.filter(w => !w.reviewed).length,
      dueCount: dbSummary.dueCount ?? 0,
    }
  }, [wrongAnswers, wrongAnswersPagination, dbSummary])

  // ============ Handlers ============
  const handleScanComplete = useCallback((result) => {
    setScanResult(result)
  }, [])

  // 面板只在 saveScanBatch 返回 ok === true 时才回调 onSave，
  // 成功提示由面板自己给出（它知道存了几道、存的是草稿还是错题），这里不再重复 toast
  const handleReviewSave = useCallback(() => {
    setScanResult(null)
    setScanModalOpen(false)
  }, [])

  const handleReviewClose = useCallback(() => {
    setScanResult(null)
  }, [])

  const resetManualForm = useCallback(() => {
    setManualForm({
      subject: '',
      questionType: 'choice',
      questionText: '',
      passageText: '',
      options: '',
      studentAnswer: '',
      correctAnswer: '',
      explanation: '',
      sourceName: '',
      errorType: '',
      knowledgePointIds: [],
    })
  }, [])

  /**
   * 手动录入提交：先走 AI 核验（判对错 + 解析 + 标签 + 核验正确答案本身），
   * 再弹与拍照路径一致的复核面板确认后入库。
   * opts.skipAi = true 时为降级路径（AI 核验失败后用户选择直接录入）。
   */
  const handleManualSubmit = useCallback(async (opts = {}) => {
    const { subject, questionText, studentAnswer, correctAnswer, errorType, knowledgePointIds, sourceName } = manualForm
    if (!subject || !questionText.trim() || !correctAnswer.trim()) {
      toast.warning('请填写科目、题目和正确答案')
      return
    }

    const questionType = manualForm.questionType || 'choice'
    const trimmedQuestion = questionText.trim()
    const trimmedCorrect = correctAnswer.trim()
    const trimmedStudent = studentAnswer.trim()
    const options = manualForm.options
      ? manualForm.options.split('\n').map(s => s.trim()).filter(Boolean)
      : []

    const manualExtra = {
      sourceType: 'manual',
      sourceName: sourceName.trim(),
      errorType: errorType || null,
      knowledgePointIds,
      // 材料原文：语文/英语阅读题的必备信息，缺了复习时做不了
      passageText: (manualForm.passageText || '').trim(),
    }

    // 降级路径：跳过 AI 核验直接录入
    if (opts.skipAi) {
      const record = addManualWrongAnswer({
        ...manualExtra,
        subject,
        questionType,
        questionText: trimmedQuestion,
        options,
        studentAnswer: trimmedStudent,
        correctAnswer: trimmedCorrect,
        explanation: manualForm.explanation.trim(),
      })
      if (record) {
        toast.success('错题已录入（未经 AI 核验）')
        setManualEntryOpen(false)
        setManualVerify({ verifying: false, failed: false })
        resetManualForm()
      } else {
        toast.error('录入失败，请重试')
      }
      return
    }

    setManualVerify({ verifying: true, failed: false })
    try {
      const { default: aiClient } = await import('../services/aiClient.js')
      const data = await aiClient.verifyAnswer({
        subject,
        questionType,
        questionText: trimmedQuestion,
        passageText: (manualForm.passageText || '').trim(),
        options,
        studentAnswer: trimmedStudent,
        correctAnswer: trimmedCorrect,
      })
      const r = data?.result
      if (!r) throw new Error('核验返回为空')

      setManualReview({
        scanResult: {
          subject,
          totalQuestions: 1,
          correctCount: r.isCorrect ? 1 : 0,
          wrongCount: r.isCorrect ? 0 : 1,
          questions: [{
            questionType,
            questionText: trimmedQuestion,
            passageText: (manualForm.passageText || '').trim(),
            options,
            studentAnswer: trimmedStudent,
            correctAnswer: trimmedCorrect,
            isCorrect: r.isCorrect,
            // 用户手填的解析优先，未填则用 AI 生成的
            explanation: manualForm.explanation.trim() || r.explanation,
            tags: r.tags || [],
            confidence: r.confidence,
            answerVerified: r.answerVerified,
            answerNote: r.answerNote,
            reviewed: true,
          }],
        },
        extraFields: { ...manualExtra, errorType: r.errorType || manualExtra.errorType },
      })
      setManualEntryOpen(false)
      setManualVerify({ verifying: false, failed: false })
    } catch (err) {
      setManualVerify({ verifying: false, failed: true })
      toast.error(`AI 核验失败：${err.message}`)
    }
  }, [manualForm, addManualWrongAnswer, toast, resetManualForm])

  /** 手动录入复核面板保存完成 */
  const handleManualReviewSave = useCallback(() => {
    setManualReview(null)
    resetManualForm()
  }, [resetManualForm])

  const updateManualField = useCallback((field, value) => {
    setManualForm(prev => ({ ...prev, [field]: value }))
  }, [])

  const scanBtn = useApplePress()

  const reviewStats = useMemo(() => getWrongAnswerReviewStats(), [wrongAnswers, getWrongAnswerReviewStats])

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      {/* Page title */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
            <BookOpen className="w-7 h-7 text-indigo-600" />
            错题库
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            智能复习安排，连续答对后自动标记已掌握
          </p>
        </div>
        {activeTab === 'list' && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => setManualEntryOpen(true)}
              {...scanBtn.handlers}
              style={scanBtn.style}
              className="px-5 py-2.5 bg-white text-primary border border-primary font-medium rounded-xl
                hover:bg-primary/5 transition-all shadow-sm flex items-center gap-2"
            >
              <CuteIcon name="pen" size={16} />
              手动录入
            </button>
            <button
              onClick={() => setScanModalOpen(true)}
              {...scanBtn.handlers}
              style={scanBtn.style}
              className="px-5 py-2.5 bg-primary text-white font-medium rounded-xl hover:bg-primary/90
                transition-all shadow-sm flex items-center gap-2"
            >
              <CuteIcon name="camera" size={16} />
              扫描试卷
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 bg-gray-100 rounded-xl p-1">
        {TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-all ${
              activeTab === tab.key
                ? 'bg-white text-gray-800 shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            <CuteIcon name={tab.icon} size={16} />
            {tab.label}
          </button>
        ))}
      </div>

      {showFirstCaptureBanner && firstCaptureId && (
        <NextStepBanner
          title="错题已录入！"
          description="接下来试试完成订正，巩固知识点"
          primaryAction={{ label: '完成订正', onClick: () => navigate(`/wrong-answers/${firstCaptureId}`) }}
          onDismiss={() => setShowFirstCaptureBanner(false)}
        />
      )}

      {/* ============ TAB: List ============ */}
      {activeTab === 'list' && (
        <>
          {/* 错题复习入口（始终可见 — 使用 DB summary 到期数） */}
          <button
            onClick={() => navigate('/review?type=wrongAnswer')}
            disabled={stats.dueCount === 0}
            className={`w-full py-3 rounded-xl font-semibold transition-colors text-base shadow-sm ${
              stats.dueCount > 0
                ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                : 'bg-gray-200 text-gray-500 cursor-not-allowed'
            }`}
          >
            {stats.dueCount > 0 ? `开始今日复习（${stats.dueCount} 题待复习）` : '今日无到期错题'}
          </button>
          <p className="text-xs text-gray-400 text-center -mt-1">错题复习统一在 /review 页面作答</p>

          {/* Stats bar */}
          <div className="grid grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-gray-800">{stats.total}</p>
              <p className="text-sm text-gray-500">总错题数</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-primary">{stats.todayNew}</p>
              <p className="text-sm text-gray-500">今日新增</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-orange-500">{stats.dueCount}</p>
              <p className="text-sm text-gray-500">待复习</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-green-600">{reviewStats.graduated}</p>
              <p className="text-sm text-gray-500">已掌握 ({reviewStats.graduationRate}%)</p>
            </div>
          </div>

          {/* Search + filter + sort */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex-1 min-w-[200px]">
              <input
                type="text"
                aria-label="搜索错题"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="搜索错题..."
                className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20
                  focus:border-primary outline-none transition-all text-sm"
              />
            </div>
            <select
              aria-label="按科目筛选"
              value={subjectFilter}
              onChange={e => setSubjectFilter(e.target.value)}
              className="px-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2
                focus:ring-primary/20 focus:border-primary outline-none bg-white"
            >
              {SUBJECTS.map(s => (
                <option key={s} value={s}>{s === '全部' ? '全部科目' : s}</option>
              ))}
            </select>
            <select
              aria-label="错题排序方式"
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
              className="px-4 py-2.5 border border-gray-300 rounded-xl text-sm focus:ring-2
                focus:ring-primary/20 focus:border-primary outline-none bg-white"
            >
              {SORT_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>

          {/* List */}
          {pageItems.length > 0 ? (
            <div className="space-y-3">
              {pageItems.map(item => (
                <WrongAnswerCard key={item.id} data={item} />
              ))}
            </div>
          ) : (
            wrongAnswers.length === 0 ? (
              <GuidedEmptyState
                title="错题库"
                description="在这里管理练习和考试中的错题。还没有记录，扫描试卷开始。"
                primaryAction={{ label: '开始扫描', onClick: () => setScanModalOpen(true) }}
              />
            ) : (
              <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                <p className="text-lg text-gray-600 font-medium mb-2">没有匹配的错题</p>
                <p className="text-sm text-gray-400">试试调整搜索条件或切换科目筛选</p>
              </div>
            )
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <button
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 hover:bg-gray-50
                  disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                ← 上一页
              </button>
              {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
                let pageNum
                if (totalPages <= 7) { pageNum = i + 1
                } else if (currentPage <= 4) { pageNum = i + 1
                } else if (currentPage >= totalPages - 3) { pageNum = totalPages - 6 + i
                } else { pageNum = currentPage - 3 + i }
                return (
                  <button key={pageNum}
                    onClick={() => setCurrentPage(pageNum)}
                    className={`px-3 py-1.5 text-sm rounded-lg transition-colors ${
                      pageNum === currentPage ? 'bg-primary text-white' : 'border border-gray-300 hover:bg-gray-50'
                    }`}
                  >
                    {pageNum}
                  </button>
                )
              })}
              <button
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 hover:bg-gray-50
                  disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                下一页 →
              </button>
              <span className="text-xs text-gray-400 ml-2">共 {filteredList.length} 条</span>
            </div>
          )}
          {wrongAnswersPagination?.hasMore && (
            <div className="text-center mt-2">
              <button
                onClick={async () => { await loadMoreWrongAnswers() }}
                className="px-4 py-2 text-sm text-primary border border-primary rounded-lg hover:bg-primary/5 transition-colors"
              >
                加载更多错题
              </button>
              <p className="text-xs text-gray-400 mt-1">
                已加载 {wrongAnswers.length} / {wrongAnswersPagination.totalCount} 条
              </p>
            </div>
          )}
        </>
      )}

      {/* ============ TAB: Trend ============ */}
      {activeTab === 'trend' && (
        <>
          {/* Trend controls */}
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-gray-800 flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-indigo-600" />
              复习趋势
            </h2>
            <select
              aria-label="趋势统计周期"
              value={trendDays}
              onChange={e => setTrendDays(Number(e.target.value))}
              className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm bg-white"
            >
              <option value={7}>近 7 天</option>
              <option value={14}>近 14 天</option>
              <option value={30}>近 30 天</option>
              <option value={60}>近 60 天</option>
            </select>
          </div>

          {/* Summary */}
          <div className="grid grid-cols-3 gap-4 mb-6">
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-indigo-600">
                {trendData.reduce((s, d) => s + d.total, 0)}
              </p>
              <p className="text-sm text-gray-500">总复习次数</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-green-600">
                {trendData.filter(d => d.total > 0).length}
              </p>
              <p className="text-sm text-gray-500">有复习的天数</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-amber-600">
                {trendData.filter(d => d.total > 0).reduce((s, d) => s + d.accuracy, 0) /
                  Math.max(trendData.filter(d => d.total > 0).length, 1) | 0}%
              </p>
              <p className="text-sm text-gray-500">平均正确率</p>
            </div>
          </div>

          {/* Trend bars */}
          <div className="bg-white rounded-xl border border-gray-200 p-6">
            <h3 className="text-sm font-semibold text-gray-700 mb-4">每日复习情况</h3>
            <div className="space-y-2">
              {trendData.slice().reverse().map(day => (
                <div key={day.date} className="flex items-center gap-3">
                  <span className="w-20 text-xs text-gray-500 text-right flex-shrink-0">
                    {day.date.slice(5)}
                  </span>
                  <div className="flex-1 flex items-center gap-1">
                    {day.total > 0 && (
                      <div className="flex items-center gap-0.5">
                        <div
                          className="bg-green-400 h-5 rounded"
                          style={{ width: `${Math.max(4, day.correct * 8)}px` }}
                          title={`正确 ${day.correct}`}
                        />
                        <div
                          className="bg-red-300 h-5 rounded"
                          style={{ width: `${Math.max(4, (day.total - day.correct) * 8)}px` }}
                          title={`错误 ${day.total - day.correct}`}
                        />
                      </div>
                    )}
                    {day.total === 0 && (
                      <div className="h-5 w-full rounded bg-gray-100" />
                    )}
                  </div>
                  <span className="w-12 text-xs text-gray-400 text-right flex-shrink-0">
                    {day.total > 0 ? `${day.accuracy}%` : ''}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Error type distribution */}
          <div className="bg-white rounded-xl border border-gray-200 p-6">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">错题类型分布</h3>
            <div className="grid grid-cols-5 gap-3">
              {[
                { key: 'concept', label: '概念误解', color: 'bg-red-100 text-red-600', bar: 'bg-red-400' },
                { key: 'calculation', label: '计算失误', color: 'bg-orange-100 text-orange-600', bar: 'bg-orange-400' },
                { key: 'reading', label: '审题不清', color: 'bg-yellow-100 text-yellow-600', bar: 'bg-yellow-400' },
                { key: 'forgetting', label: '记忆遗忘', color: 'bg-blue-100 text-blue-600', bar: 'bg-blue-400' },
                { key: 'unclassified', label: '未分类', color: 'bg-gray-100 text-gray-600', bar: 'bg-gray-400' },
              ].map(type => {
                const count = reviewStats.typeStats[type.key] || 0
                const total = wrongAnswers.length || 1
                const pct = Math.round((count / total) * 100)
                return (
                  <div key={type.key} className="text-center">
                    <div className={`rounded-lg p-3 ${type.color}`}>
                      <p className="text-lg font-bold">{pct}%</p>
                      <p className="text-xs">{type.label}</p>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-1.5 mt-2">
                      <div className={`${type.bar} h-1.5 rounded-full`} style={{ width: `${pct}%` }} />
                    </div>
                    <p className="text-xs text-gray-400 mt-1">{count} 题</p>
                  </div>
                )
              })}
            </div>
          </div>
        </>
      )}

      {/* Scan Modal */}
      <ScanModal
        open={scanModalOpen}
        onClose={() => setScanModalOpen(false)}
        onComplete={handleScanComplete}
      />

      {/* Result Review Panel */}
      {scanResult && (
        <ResultReviewPanel
          scanResult={scanResult}
          onSave={handleReviewSave}
          onClose={handleReviewClose}
        />
      )}

      {/* 手动录入 AI 核验复核面板（与拍照路径一致：核验 → 复核 → 入库） */}
      {manualReview && (
        <ResultReviewPanel
          scanResult={manualReview.scanResult}
          extraFields={manualReview.extraFields}
          onSave={handleManualReviewSave}
          onClose={() => setManualReview(null)}
        />
      )}

      {/* Manual Entry Modal */}
      {manualEntryOpen && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
          onClick={handleManualClose}
          onKeyDown={manualModalA11y.onOverlayKeyDown}
        >
          <div
            ref={manualModalA11y.containerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="manual-entry-title"
            tabIndex={-1}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
            onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <h2 id="manual-entry-title" className="text-lg font-bold text-gray-800 inline-flex items-center gap-1.5"><CuteIcon name="pen" size={18} />手动录入错题</h2>
              <button onClick={handleManualClose} aria-label="关闭手动录入"
                className="text-gray-400 hover:text-gray-600 text-xl leading-none p-1 min-h-[24px] min-w-[24px]">✕</button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* Subject */}
              <div>
                <label htmlFor="manual-subject" className="block text-sm font-medium text-gray-700 mb-1">科目 <span className="text-red-500">*</span></label>
                <select id="manual-subject" value={manualForm.subject} onChange={e => updateManualField('subject', e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm">
                  <option value="">请选择科目</option>
                  {SUBJECTS.filter(s => s !== '全部').map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              {/* Question Type */}
              <div>
                <label htmlFor="manual-question-type" className="block text-sm font-medium text-gray-700 mb-1">题型</label>
                <select id="manual-question-type" value={manualForm.questionType} onChange={e => updateManualField('questionType', e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm">
                  <option value="choice">选择题</option>
                  <option value="fill">填空题</option>
                  <option value="essay">解答题</option>
                </select>
              </div>

              {/* Question Text */}
              <div>
                <label htmlFor="manual-question-text" className="block text-sm font-medium text-gray-700 mb-1">题目 <span className="text-red-500">*</span></label>
                <textarea id="manual-question-text" value={manualForm.questionText} onChange={e => updateManualField('questionText', e.target.value)}
                  rows={3} placeholder="输入题目内容"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm resize-none" />
              </div>

              {/* Passage（阅读材料原文） */}
              <div>
                <label htmlFor="manual-passage-text" className="block text-sm font-medium text-gray-700 mb-1">
                  材料原文（语文/英语阅读题必填）
                </label>
                <textarea id="manual-passage-text" value={manualForm.passageText} onChange={e => updateManualField('passageText', e.target.value)}
                  rows={5} placeholder="阅读题的短文、文言文原文贴这里。没有材料的题留空即可。"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm resize-y" />
                <p className="text-xs text-gray-500 mt-1">只存原文，不要混进题干和选项——复习时会单独展示在题目上方。</p>
              </div>

              {/* Options */}
              <div>
                <label htmlFor="manual-options" className="block text-sm font-medium text-gray-700 mb-1">选项（选择题，每行一个选项）</label>
                <textarea id="manual-options" value={manualForm.options} onChange={e => updateManualField('options', e.target.value)}
                  rows={3} placeholder="A. 选项一&#10;B. 选项二&#10;C. 选项三&#10;D. 选项四"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm resize-none" />
              </div>

              {/* Student Answer + Correct Answer */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="manual-student-answer" className="block text-sm font-medium text-gray-700 mb-1">我的答案</label>
                  <input id="manual-student-answer" value={manualForm.studentAnswer} onChange={e => updateManualField('studentAnswer', e.target.value)}
                    placeholder="我的作答" className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm" />
                </div>
                <div>
                  <label htmlFor="manual-correct-answer" className="block text-sm font-medium text-gray-700 mb-1">正确答案 <span className="text-red-500">*</span></label>
                  <input id="manual-correct-answer" value={manualForm.correctAnswer} onChange={e => updateManualField('correctAnswer', e.target.value)}
                    placeholder="正确答案" className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm" />
                </div>
              </div>

              {/* Explanation */}
              <div>
                <label htmlFor="manual-explanation" className="block text-sm font-medium text-gray-700 mb-1">解析</label>
                <textarea id="manual-explanation" value={manualForm.explanation} onChange={e => updateManualField('explanation', e.target.value)}
                  rows={3} placeholder="题目解析（可选）"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm resize-none" />
              </div>

              {/* Source Name */}
              <div>
                <label htmlFor="manual-source-name" className="block text-sm font-medium text-gray-700 mb-1">来源 <span className="text-gray-400 text-xs">（可选）</span></label>
                <input id="manual-source-name" value={manualForm.sourceName} onChange={e => updateManualField('sourceName', e.target.value)}
                  placeholder="例如：期中考试、练习册第X页" className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm" />
              </div>

              {/* Error Type */}
              <div>
                <label htmlFor="manual-error-type" className="block text-sm font-medium text-gray-700 mb-1">错因</label>
                <select id="manual-error-type" value={manualForm.errorType} onChange={e => updateManualField('errorType', e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm">
                  {ERROR_TYPES.map(et => (
                    <option key={et.value} value={et.value}>{et.label}</option>
                  ))}
                </select>
              </div>

              {/* Knowledge Points */}
              <div>
                <span id="manual-knowledge-points-label" className="block text-sm font-medium text-gray-700 mb-1">知识点绑定</span>
                <div role="group" aria-labelledby="manual-knowledge-points-label" className="border border-gray-300 rounded-xl p-3 max-h-40 overflow-y-auto">
                  {graphNodes && graphNodes.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {graphNodes.map(node => {
                        const selected = manualForm.knowledgePointIds.includes(node.id)
                        return (
                          <button key={node.id} type="button"
                            onClick={() => {
                              const newIds = selected
                                ? manualForm.knowledgePointIds.filter(id => id !== node.id)
                                : [...manualForm.knowledgePointIds, node.id]
                              updateManualField('knowledgePointIds', newIds)
                            }}
                            className={`px-3 py-1.5 text-xs rounded-full border transition-all ${
                              selected
                                ? 'bg-primary text-white border-primary'
                                : 'bg-white text-gray-600 border-gray-300 hover:border-primary hover:text-primary'
                            }`}>
                            {node.label || node.name}
                          </button>
                        )
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400">暂无知识点数据</p>
                  )}
                </div>
                {manualForm.knowledgePointIds.length > 0 && (
                  <p className="text-xs text-gray-500 mt-1">已选 {manualForm.knowledgePointIds.length} 个知识点</p>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-gray-100 flex flex-wrap items-center justify-end gap-3">
              {manualVerify.failed && (
                <span className="text-xs text-red-500 mr-auto">
                  AI 核验未成功，可选择重试或跳过
                </span>
              )}
              <button onClick={() => setManualEntryOpen(false)} disabled={manualVerify.verifying}
                className="px-5 py-2.5 text-sm text-gray-600 hover:bg-gray-100 rounded-xl transition-colors disabled:opacity-50">取消</button>
              {manualVerify.failed && (
                <button onClick={() => handleManualSubmit({ skipAi: true })}
                  className="px-5 py-2.5 text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-xl hover:bg-amber-100 transition-colors">
                  跳过核验直接录入
                </button>
              )}
              <button onClick={() => handleManualSubmit()} disabled={manualVerify.verifying}
                className="px-6 py-2.5 text-sm font-medium bg-primary text-white rounded-xl hover:bg-primary/90 shadow-sm transition-all disabled:opacity-60">
                {manualVerify.verifying ? (
                  <span className="inline-flex items-center gap-1.5">
                    <CuteIcon name="refresh" size={16} />AI 核验中...
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <CuteIcon name="check" size={16} />{manualVerify.failed ? '重试 AI 核验' : '保存错题'}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
