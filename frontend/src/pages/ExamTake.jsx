import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import QuestionRenderer from '../components/exam/QuestionRenderer.jsx'
import ExamProgress from '../components/exam/ExamProgress.jsx'
import CuteIcon from '../components/CuteIcon.jsx'
import { useModalA11y } from '../hooks/useModalA11y.js'

export default function ExamTake() {
  const { id } = useParams()
  const navigate = useNavigate()

  const getExamPaperById = useStore((s) => s.getExamPaperById)
  const loadExamPaperById = useStore((s) => s.loadExamPaperById)
  const startExamPaper = useStore((s) => s.startExamPaper)
  const submitExamPaper = useStore((s) => s.submitExamPaper)
  const examPaperGrading = useStore((s) => s.examPaperGrading)

  // Async load from DB — supports papers beyond the in-memory pagination window
  const [paper, setPaper] = useState(() => getExamPaperById(id))
  const [loading, setLoading] = useState(!paper)
  const [loadError, setLoadError] = useState(null)
  const [notFound, setNotFound] = useState(false)

  useEffect(() => {
    let cancelled = false
    const memPaper = getExamPaperById(id)
    if (memPaper) {
      setPaper(memPaper)
      setLoading(false)
      return
    }
    if (typeof loadExamPaperById !== 'function') return
    setLoading(true)
    loadExamPaperById(id).then(record => {
      if (cancelled) return
      if (record) {
        setPaper(record)
        setNotFound(false)
      } else {
        setNotFound(true)
      }
      setLoading(false)
    }).catch(err => {
      if (cancelled) return
      setLoadError(err.message || '加载失败')
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [id])

  const [currentIndex, setCurrentIndex] = useState(0)
  const [answers, setAnswers] = useState({})
  const [seconds, setSeconds] = useState(0)
  const [showSubmitConfirm, setShowSubmitConfirm] = useState(false)

  // ST-P1-05：交卷确认弹窗的 a11y 绑定（必须在 showSubmitConfirm 之后）
  const submitModalA11y = useModalA11y({ open: showSubmitConfirm, onClose: () => setShowSubmitConfirm(false) })
  const [started, setStarted] = useState(false)
  const timerRef = useRef(null)

  // 初始化：开始作答
  useEffect(() => {
    if (paper && !started) {
      // 如果已有答案（继续作答），恢复
      if (paper.answers && Object.keys(paper.answers).length > 0) {
        setAnswers(paper.answers)
      }
      // 如果还没开始作答，调用 startExamPaper
      if (paper.status === 'draft') {
        startExamPaper(id)
      }
      // 恢复计时
      if (paper.startedAt) {
        const elapsed = Math.round((new Date() - new Date(paper.startedAt)) / 1000)
        setSeconds(elapsed)
      }
      setStarted(true)
    }
  }, [paper, id, started, startExamPaper])

  // 计时器
  useEffect(() => {
    if (started && paper && paper.status !== 'graded') {
      timerRef.current = setInterval(() => {
        setSeconds(s => s + 1)
      }, 1000)
      return () => clearInterval(timerRef.current)
    }
  }, [started, paper])

  // ── 加载中 ──
  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <p className="text-lg text-gray-500 mb-2 inline-flex items-center gap-2"><CuteIcon name="clock" size={18} />加载中...</p>
        </div>
      </div>
    )
  }

  // ── 加载失败 ──
  if (loadError) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <p className="text-orange-500 text-lg mb-2">加载失败</p>
          <p className="text-sm text-gray-400 mb-4">{loadError}</p>
          <button onClick={() => navigate('/exam-papers')}
            className="px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600">
            返回试卷中心
          </button>
        </div>
      </div>
    )
  }

  // ── 不存在（DB 明确返回 null）──
  if (notFound || !paper) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <p className="text-gray-400 text-lg">试卷不存在</p>
          <button
            onClick={() => navigate('/exam-papers')}
            className="mt-4 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600"
          >
            返回试卷中心
          </button>
        </div>
      </div>
    )
  }

  // 如果已批改，跳转到结果页
  if (paper.status === 'graded') {
    navigate(`/exam-papers/${id}/result`)
    return null
  }

  const questions = paper.questions || []
  const currentQuestion = questions[currentIndex]
  const answeredCount = Object.keys(answers).filter(k => answers[k] != null && answers[k] !== '').length
  const totalCount = questions.length
  const unansweredCount = totalCount - answeredCount

  const handleAnswer = (value) => {
    if (!currentQuestion) return
    setAnswers(prev => ({ ...prev, [currentQuestion.index]: value }))
  }

  const handleNavigate = (idx) => {
    setCurrentIndex(idx)
  }

  const handlePrev = () => {
    if (currentIndex > 0) setCurrentIndex(currentIndex - 1)
  }

  const handleNext = () => {
    if (currentIndex < questions.length - 1) setCurrentIndex(currentIndex + 1)
  }

  const handleSubmit = async () => {
    setShowSubmitConfirm(false)
    if (timerRef.current) clearInterval(timerRef.current)
    await submitExamPaper(id, answers)
    navigate(`/exam-papers/${id}/result`)
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* 顶部栏 */}
      <div className="sticky top-0 z-40 bg-white border-b border-gray-200 px-6 py-3 flex items-center gap-4">
        <button
          onClick={() => navigate('/exam-papers')}
          className="flex items-center gap-1 text-gray-500 hover:text-gray-700 transition-colors"
        >
          ← 返回
        </button>
        <div className="flex-1">
          <h1 className="text-lg font-semibold text-gray-800">{paper.name}</h1>
          <p className="text-xs text-gray-400">{paper.subject} · {totalCount} 题 · {paper.totalScore} 分</p>
        </div>
      </div>

      {/* 进度条 */}
      <ExamProgress
        currentIndex={currentIndex}
        totalQuestions={totalCount}
        answeredCount={answeredCount}
        answers={answers}
        questions={questions}
        elapsed={seconds}
        onNavigate={handleNavigate}
      />

      {/* 题目区域 */}
      <div className="max-w-3xl mx-auto p-6">
        {currentQuestion && (
          <QuestionRenderer
            question={currentQuestion}
            studentAnswer={answers[currentQuestion.index]}
            onAnswer={handleAnswer}
          />
        )}

        {/* 底部导航 */}
        <div className="flex items-center justify-between mt-6 mb-10">
          <button
            onClick={handlePrev}
            disabled={currentIndex === 0}
            className="px-6 py-2.5 bg-white text-gray-600 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            ← 上一题
          </button>

          <span className="text-sm text-gray-400">
            {currentIndex + 1} / {totalCount}
          </span>

          {currentIndex === questions.length - 1 ? (
            <button
              onClick={() => setShowSubmitConfirm(true)}
              className="px-6 py-2.5 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors font-medium"
            >
              <span className="inline-flex items-center gap-1.5"><CuteIcon name="check" size={16} />提交试卷</span>
            </button>
          ) : (
            <button
              onClick={handleNext}
              className="px-6 py-2.5 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
            >
              下一题 →
            </button>
          )}
        </div>
      </div>

      {/* 提交确认弹窗 */}
      {showSubmitConfirm && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowSubmitConfirm(false)} onKeyDown={submitModalA11y.onOverlayKeyDown}>
          <div ref={submitModalA11y.containerRef} role="alertdialog" aria-modal="true" aria-labelledby="submit-confirm-title" tabIndex={-1}
            className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
            <h2 id="submit-confirm-title" className="text-lg font-bold text-gray-800 mb-4">确认提交试卷？</h2>
            <div className="space-y-2 mb-6">
              <div className="flex items-center justify-between p-3 bg-green-50 rounded-lg">
                <span className="text-sm text-gray-600">已答</span>
                <span className="text-lg font-bold text-green-600">{answeredCount} 题</span>
              </div>
              {unansweredCount > 0 && (
                <div className="flex items-center justify-between p-3 bg-red-50 rounded-lg">
                  <span className="text-sm text-gray-600">未答</span>
                  <span className="text-lg font-bold text-red-500">{unansweredCount} 题</span>
                </div>
              )}
              <div className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                <span className="text-sm text-gray-600">用时</span>
                <span className="text-lg font-bold text-gray-700">
                  {Math.floor(seconds / 60)}分{seconds % 60}秒
                </span>
              </div>
            </div>
            {unansweredCount > 0 && (
              <p className="text-xs text-amber-500 mb-4 inline-flex items-center gap-1.5"><CuteIcon name="warning" size={14} />还有 {unansweredCount} 题未作答，提交后无法修改</p>
            )}
            <div className="flex gap-3">
              <button
                onClick={() => setShowSubmitConfirm(false)}
                className="flex-1 py-2.5 bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 transition-colors"
              >
                再检查一下
              </button>
              <button
                onClick={handleSubmit}
                disabled={examPaperGrading}
                className="flex-1 py-2.5 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors font-medium disabled:opacity-50"
              >
                {examPaperGrading ? <span className="inline-flex items-center gap-1.5"><CuteIcon name="clock" size={15} />批改中...</span> : '确认提交'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
