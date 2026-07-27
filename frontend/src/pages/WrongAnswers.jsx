import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useToast } from '../components/ToastProvider.jsx'
import { useApplePress } from '../utils/applePress.js'
import WrongAnswerCard from '../components/wronganswer/WrongAnswerCard.jsx'
import ScanModal from '../components/wronganswer/ScanModal.jsx'
import ResultReviewPanel from '../components/wronganswer/ResultReviewPanel.jsx'
import useGuidance from '../hooks/useGuidance.js'
import NextStepBanner from '../components/guidance/NextStepBanner.jsx'
import {
  BookOpen, CheckCircle2, XCircle, BarChart3, RefreshCw, GraduationCap,
  TrendingUp, RotateCcw, Target, Trophy, X
} from 'lucide-react'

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
  { key: 'list', label: '📋 错题列表' },
  { key: 'review', label: '🧠 复习模式' },
  { key: 'trend', label: '📈 趋势统计' },
]

/** FSRS 评分按钮配置 */
const REVIEW_BUTTONS = [
  { rating: 1, label: '再认一次', desc: '完全想不起来', color: 'bg-red-500 hover:bg-red-600', key: 'again' },
  { rating: 2, label: '困难', desc: '有点印象，不太确定', color: 'bg-orange-500 hover:bg-orange-600', key: 'hard' },
  { rating: 3, label: '良好', desc: '想起来了，有迟疑', color: 'bg-green-500 hover:bg-green-600', key: 'good' },
  { rating: 4, label: '简单', desc: '完全掌握，秒答', color: 'bg-blue-500 hover:bg-blue-600', key: 'easy' },
]

export default function WrongAnswers() {
  const toast = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const wrongAnswers = useStore(s => s.wrongAnswers)
  const loadWrongAnswersFromDB = useStore(s => s.loadWrongAnswersFromDB)
  const getDueWrongAnswerReviews = useStore(s => s.getDueWrongAnswerReviews)
  const getWrongAnswerReviewStats = useStore(s => s.getWrongAnswerReviewStats)
  const getWrongAnswerTrend = useStore(s => s.getWrongAnswerTrend)
  const reviewWrongAnswer = useStore(s => s.reviewWrongAnswer)
  const resetWrongAnswerReview = useStore(s => s.resetWrongAnswerReview)
  const graphNodes = useStore(s => s.graphNodes)
  const addManualWrongAnswer = useStore(s => s.addManualWrongAnswer)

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
    options: '',
    studentAnswer: '',
    correctAnswer: '',
    explanation: '',
    sourceName: '',
    errorType: '',
    knowledgePointIds: [],
  })

  // Review mode state
  const [reviewIndex, setReviewIndex] = useState(0)
  const [showAnswer, setShowAnswer] = useState(false)
  const [sessionStats, setSessionStats] = useState({ total: 0, correct: 0, graduated: 0 })
  const [sessionComplete, setSessionComplete] = useState(false)

  // Trend state
  const [trendDays, setTrendDays] = useState(30)

  // Load from DB on mount
  useEffect(() => {
    loadWrongAnswersFromDB()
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

  // ============ Review Tab ============
  const dueReviews = useMemo(() => getDueWrongAnswerReviews(), [wrongAnswers, getDueWrongAnswerReviews])
  const currentReview = dueReviews[reviewIndex]

  // Reset review session when entering tab
  const startReview = useCallback(() => {
    setReviewIndex(0)
    setShowAnswer(false)
    setSessionStats({ total: 0, correct: 0, graduated: 0 })
    setSessionComplete(false)
  }, [])

  const handleSubmitRating = useCallback((rating) => {
    if (!currentReview) return
    const result = reviewWrongAnswer(currentReview.id, rating)
    if (result) {
      setSessionStats(prev => ({
        total: prev.total + 1,
        correct: prev.correct + (result.graduated ? 1 : (result.rating >= 3 ? 1 : 0)),
        graduated: prev.graduated + (result.graduated ? 1 : 0),
      }))
    }
    setShowAnswer(false)
    // Move to next
    if (reviewIndex + 1 < dueReviews.length) {
      setReviewIndex(prev => prev + 1)
    } else {
      setSessionComplete(true)
    }
  }, [currentReview, reviewIndex, dueReviews.length, reviewWrongAnswer])

  // ============ Trend Tab ============
  const trendData = useMemo(() => getWrongAnswerTrend(trendDays), [wrongAnswers, trendDays, getWrongAnswerTrend])

  // ============ List Stats ============
  const stats = useMemo(() => {
    const today = new Date().toISOString().split('T')[0]
    return {
      total: wrongAnswers.length,
      todayNew: wrongAnswers.filter(w => w.createdAt?.startsWith(today)).length,
      unreviewed: wrongAnswers.filter(w => !w.reviewed).length,
    }
  }, [wrongAnswers])

  // ============ Handlers ============
  const handleScanComplete = useCallback((result) => {
    setScanResult(result)
  }, [])

  const handleReviewSave = useCallback(() => {
    setScanResult(null)
    setScanModalOpen(false)
    toast.success('错题已保存！')
  }, [toast])

  const handleReviewClose = useCallback(() => {
    setScanResult(null)
  }, [])

  const resetManualForm = useCallback(() => {
    setManualForm({
      subject: '',
      questionType: 'choice',
      questionText: '',
      options: '',
      studentAnswer: '',
      correctAnswer: '',
      explanation: '',
      sourceName: '',
      errorType: '',
      knowledgePointIds: [],
    })
  }, [])

  const handleManualSubmit = useCallback(() => {
    const { subject, questionText, studentAnswer, correctAnswer, errorType, knowledgePointIds, sourceName } = manualForm
    if (!subject || !questionText.trim() || !correctAnswer.trim()) {
      toast.warning('请填写科目、题目和正确答案')
      return
    }

    const options = manualForm.options
      ? manualForm.options.split('\n').map(s => s.trim()).filter(Boolean)
      : []

    const record = addManualWrongAnswer({
      subject,
      questionType: manualForm.questionType || 'choice',
      questionText: questionText.trim(),
      options,
      studentAnswer: studentAnswer.trim(),
      correctAnswer: correctAnswer.trim(),
      explanation: manualForm.explanation.trim(),
      sourceName: sourceName.trim(),
      errorType: errorType || null,
      knowledgePointIds,
    })

    if (record) {
      toast.success('错题已录入！')
      setManualEntryOpen(false)
      resetManualForm()
    } else {
      toast.error('录入失败，请重试')
    }
  }, [manualForm, addManualWrongAnswer, toast, resetManualForm])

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
              ✏️ 手动录入
            </button>
            <button
              onClick={() => setScanModalOpen(true)}
              {...scanBtn.handlers}
              style={scanBtn.style}
              className="px-5 py-2.5 bg-primary text-white font-medium rounded-xl hover:bg-primary/90
                transition-all shadow-sm flex items-center gap-2"
            >
              📸 扫描试卷
            </button>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 bg-gray-100 rounded-xl p-1">
        {TABS.map(tab => (
          <button
            key={tab.key}
            onClick={() => { setActiveTab(tab.key); if (tab.key === 'review') startReview() }}
            className={`flex-1 px-4 py-2 text-sm font-medium rounded-lg transition-all ${
              activeTab === tab.key
                ? 'bg-white text-gray-800 shadow-sm'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {showFirstCaptureBanner && firstCaptureId && (
        <NextStepBanner
          title="✅ 错题已录入！"
          description="接下来试试完成订正，巩固知识点"
          primaryAction={{ label: '完成订正', onClick: () => navigate(`/wrong-answers/${firstCaptureId}`) }}
          onDismiss={() => setShowFirstCaptureBanner(false)}
        />
      )}

      {/* ============ TAB: List ============ */}
      {activeTab === 'list' && (
        <>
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
              <p className="text-2xl font-bold text-orange-500">{stats.unreviewed}</p>
              <p className="text-sm text-gray-500">待确认</p>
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
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="搜索错题..."
                className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20
                  focus:border-primary outline-none transition-all text-sm"
              />
            </div>
            <select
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
            <div className="text-center py-16">
              <p className="text-6xl mb-4">📭</p>
              {wrongAnswers.length === 0 ? (
                <>
                  <p className="text-lg text-gray-600 font-medium mb-2">还没有错题记录</p>
                  <p className="text-sm text-gray-400 mb-4">
                    点击「扫描试卷」按钮，拍照上传试卷，AI 自动识别错题
                  </p>
                  <button
                    onClick={() => setScanModalOpen(true)}
                    className="px-5 py-2.5 bg-primary text-white font-medium rounded-xl
                      hover:bg-primary/90 transition-all shadow-sm"
                  >
                    📸 开始扫描
                  </button>
                </>
              ) : (
                <>
                  <p className="text-lg text-gray-600 font-medium mb-2">没有匹配的错题</p>
                  <p className="text-sm text-gray-400">试试调整搜索条件或切换科目筛选</p>
                </>
              )}
            </div>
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
        </>
      )}

      {/* ============ TAB: Review ============ */}
      {activeTab === 'review' && (
        <>
          {/* Review stats summary */}
          <div className="grid grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-indigo-600">{reviewStats.due}</p>
              <p className="text-sm text-gray-500">待复习</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-green-600">{reviewStats.graduated}</p>
              <p className="text-sm text-gray-500">已掌握</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-amber-600">{reviewStats.graduationRate}%</p>
              <p className="text-sm text-gray-500">掌握率</p>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 p-4">
              <p className="text-2xl font-bold text-blue-600">{reviewStats.reviewedThisWeek}</p>
              <p className="text-sm text-gray-500">本周复习</p>
            </div>
          </div>

          {sessionComplete ? (
            /* Session Complete */
            <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center">
              <Trophy className="w-16 h-16 text-amber-500 mx-auto mb-4" />
              <h2 className="text-2xl font-bold text-gray-800 mb-2">🎉 本轮复习完成！</h2>
              <p className="text-gray-500 mb-6">
                复习 {sessionStats.total} 题，正确 {sessionStats.correct} 题
                {sessionStats.graduated > 0 && `，${sessionStats.graduated} 题已掌握`}
              </p>
              <div className="flex items-center justify-center gap-3">
                <button
                  onClick={startReview}
                  className="px-6 py-2.5 bg-indigo-600 text-white font-medium rounded-xl
                    hover:bg-indigo-700 transition-all shadow-sm"
                >
                  🔄 再来一轮
                </button>
                <button
                  onClick={() => setActiveTab('list')}
                  className="px-6 py-2.5 bg-white border border-gray-300 text-gray-700 font-medium
                    rounded-xl hover:bg-gray-50 transition-all"
                >
                  返回列表
                </button>
              </div>
            </div>
          ) : dueReviews.length === 0 ? (
            /* No due reviews */
            <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center">
              <CheckCircle2 className="w-16 h-16 text-green-500 mx-auto mb-4" />
              <h2 className="text-2xl font-bold text-gray-800 mb-2">🎉 没有待复习的错题</h2>
              <p className="text-gray-500 mb-4">
                所有错题都已排期复习！继续扫描新试卷收集错题吧。
              </p>
              <button
                onClick={() => setScanModalOpen(true)}
                className="px-6 py-2.5 bg-primary text-white font-medium rounded-xl
                  hover:bg-primary/90 transition-all shadow-sm"
              >
                📸 扫描新试卷
              </button>
            </div>
          ) : currentReview ? (
            /* Review card */
            <div className="space-y-4">
              {/* Progress bar */}
              <div className="flex items-center gap-3 text-sm text-gray-500">
                <span>复习进度</span>
                <div className="flex-1 bg-gray-200 rounded-full h-2">
                  <div className="bg-indigo-500 h-2 rounded-full transition-all"
                    style={{ width: `${((reviewIndex + 1) / dueReviews.length) * 100}%` }}
                  />
                </div>
                <span>{reviewIndex + 1} / {dueReviews.length}</span>
              </div>

              {/* Question card */}
              <div className="bg-white rounded-2xl border border-gray-200 p-6">
                {/* Meta info */}
                <div className="flex items-center gap-2 mb-4 text-sm">
                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-xs">
                    {currentReview.subject || '未分类'}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-xs">
                    {currentReview.questionType === 'choice' ? '选择题'
                      : currentReview.questionType === 'fill' ? '填空题'
                      : currentReview.questionType === 'essay' ? '解答题'
                      : currentReview.questionType || '未知'}
                  </span>
                  {currentReview.consecutiveCorrect > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-green-100 text-green-700 text-xs flex items-center gap-1">
                      <RefreshCw className="w-3 h-3" />
                      连对 {currentReview.consecutiveCorrect}/3
                    </span>
                  )}
                </div>

                {/* Question */}
                <h3 className="text-xl font-semibold text-gray-800 mb-4">
                  {currentReview.questionText || '题目内容'}
                </h3>

                {/* Options for choice questions */}
                {currentReview.options?.length > 0 && (
                  <div className="space-y-2 mb-4">
                    {currentReview.options.map((opt, i) => (
                      <div key={i} className={`px-4 py-2 rounded-lg border text-sm ${
                        showAnswer && opt.startsWith(currentReview.correctAnswer)
                          ? 'border-green-300 bg-green-50'
                          : 'border-gray-200 bg-gray-50'
                      }`}>
                        {opt}
                      </div>
                    ))}
                  </div>
                )}

                {/* Student's answer */}
                <div className="mb-4">
                  <p className="text-sm text-gray-500 mb-1">你的答案：</p>
                  <p className={`text-sm font-medium ${!showAnswer ? 'text-gray-700' : 'text-red-600'}`}>
                    {currentReview.studentAnswer || '未作答'}
                  </p>
                </div>

                {/* Answer reveal */}
                {showAnswer ? (
                  <>
                    <div className="border-t border-gray-100 pt-4 mb-4">
                      <p className="text-sm text-gray-500 mb-1">正确答案：</p>
                      <p className="text-base font-semibold text-green-600">{currentReview.correctAnswer || '无'}</p>
                    </div>
                    {currentReview.explanation && (
                      <div className="bg-blue-50 rounded-xl p-4 mb-6">
                        <p className="text-sm font-medium text-blue-800 mb-1">📖 解析</p>
                        <p className="text-sm text-blue-700">{currentReview.explanation}</p>
                      </div>
                    )}

                    {/* Rating buttons */}
                    <p className="text-sm font-medium text-gray-700 mb-3 text-center">这道题你答得怎么样？</p>
                    <div className="grid grid-cols-4 gap-3">
                      {REVIEW_BUTTONS.map(btn => (
                        <button
                          key={btn.key}
                          onClick={() => handleSubmitRating(btn.rating)}
                          className={`${btn.color} text-white p-3 rounded-xl transition-all shadow-sm hover:shadow-md active:scale-95`}
                        >
                          <p className="font-bold text-sm">{btn.label}</p>
                          <p className="text-xs mt-1 opacity-80">{btn.desc}</p>
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <button
                    onClick={() => setShowAnswer(true)}
                    className="w-full py-3 bg-gradient-to-r from-indigo-500 to-purple-500 text-white
                      font-medium rounded-xl hover:from-indigo-600 hover:to-purple-600 transition-all shadow-sm"
                  >
                    👁️ 查看答案与解析
                  </button>
                )}
              </div>

              {/* Session stats during review */}
              <div className="flex items-center justify-center gap-6 text-sm text-gray-500">
                <span>本轮: {sessionStats.total} 题</span>
                <span className="text-green-600">✓ {sessionStats.correct}</span>
                {sessionStats.graduated > 0 && (
                  <span className="text-amber-600">✓ {sessionStats.graduated} 已掌握</span>
                )}
              </div>
            </div>
          ) : null}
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

      {/* Manual Entry Modal */}
      {manualEntryOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={() => setManualEntryOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
            onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
              <h2 className="text-lg font-bold text-gray-800">✏️ 手动录入错题</h2>
              <button onClick={() => setManualEntryOpen(false)}
                className="text-gray-400 hover:text-gray-600 text-xl leading-none p-1">✕</button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* Subject */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">科目 <span className="text-red-500">*</span></label>
                <select value={manualForm.subject} onChange={e => updateManualField('subject', e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm">
                  <option value="">请选择科目</option>
                  {SUBJECTS.filter(s => s !== '全部').map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>

              {/* Question Type */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">题型</label>
                <select value={manualForm.questionType} onChange={e => updateManualField('questionType', e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm">
                  <option value="choice">选择题</option>
                  <option value="fill">填空题</option>
                  <option value="essay">解答题</option>
                </select>
              </div>

              {/* Question Text */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">题目 <span className="text-red-500">*</span></label>
                <textarea value={manualForm.questionText} onChange={e => updateManualField('questionText', e.target.value)}
                  rows={3} placeholder="输入题目内容"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm resize-none" />
              </div>

              {/* Options */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">选项（选择题，每行一个选项）</label>
                <textarea value={manualForm.options} onChange={e => updateManualField('options', e.target.value)}
                  rows={3} placeholder="A. 选项一&#10;B. 选项二&#10;C. 选项三&#10;D. 选项四"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm resize-none" />
              </div>

              {/* Student Answer + Correct Answer */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">我的答案</label>
                  <input value={manualForm.studentAnswer} onChange={e => updateManualField('studentAnswer', e.target.value)}
                    placeholder="我的作答" className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">正确答案 <span className="text-red-500">*</span></label>
                  <input value={manualForm.correctAnswer} onChange={e => updateManualField('correctAnswer', e.target.value)}
                    placeholder="正确答案" className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm" />
                </div>
              </div>

              {/* Explanation */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">解析</label>
                <textarea value={manualForm.explanation} onChange={e => updateManualField('explanation', e.target.value)}
                  rows={3} placeholder="题目解析（可选）"
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm resize-none" />
              </div>

              {/* Source Name */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">来源 <span className="text-gray-400 text-xs">（可选）</span></label>
                <input value={manualForm.sourceName} onChange={e => updateManualField('sourceName', e.target.value)}
                  placeholder="例如：期中考试、练习册第X页" className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm" />
              </div>

              {/* Error Type */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">错因</label>
                <select value={manualForm.errorType} onChange={e => updateManualField('errorType', e.target.value)}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all text-sm">
                  {ERROR_TYPES.map(et => (
                    <option key={et.value} value={et.value}>{et.label}</option>
                  ))}
                </select>
              </div>

              {/* Knowledge Points */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">知识点绑定</label>
                <div className="border border-gray-300 rounded-xl p-3 max-h-40 overflow-y-auto">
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
            <div className="px-6 py-4 border-t border-gray-100 flex justify-end gap-3">
              <button onClick={() => setManualEntryOpen(false)}
                className="px-5 py-2.5 text-sm text-gray-600 hover:bg-gray-100 rounded-xl transition-colors">取消</button>
              <button onClick={handleManualSubmit}
                className="px-6 py-2.5 text-sm font-medium bg-primary text-white rounded-xl hover:bg-primary/90 shadow-sm transition-all">
                💾 保存错题
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
