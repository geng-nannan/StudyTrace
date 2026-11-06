import { useState, useMemo, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import QuestionRenderer from '../components/exam/QuestionRenderer.jsx'
import { formatTime } from '../utils/format.js'
import CuteIcon from '../components/CuteIcon.jsx'
import { DEFAULT_QUESTION_POINTS, SCORE_BANDS } from '../domain/scoring.js'

export default function ExamResult() {
  const { id } = useParams()
  const navigate = useNavigate()

  const getExamPaperById = useStore((s) => s.getExamPaperById)
  const loadExamPaperById = useStore((s) => s.loadExamPaperById)
  const updateExamPaper = useStore((s) => s.updateExamPaper)
  const gradeExamPaper = useStore((s) => s.gradeExamPaper)

  // Async load from DB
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

  // 解答题分数调整状态
  const [adjustedScores, setAdjustedScores] = useState({})

  // 批改未完成（AI 评分不可用/结果不可信）时的重试状态（ST-AUD-020）
  const [regrading, setRegrading] = useState(false)
  const isGradingError = paper?.status === 'grading_error'
  const gradingError = paper?.gradingError || null

  const handleRetryGrade = async () => {
    if (typeof gradeExamPaper !== 'function') return
    setRegrading(true)
    try {
      await gradeExamPaper(id)
      const next = getExamPaperById(id)
      if (next) setPaper(next)
    } finally {
      setRegrading(false)
    }
  }

  const gradedResults = useMemo(() => {
    if (!paper || !paper.gradedResults) return []
    return paper.gradedResults
  }, [paper])

  const stats = useMemo(() => {
    if (!paper) return null
    const correct = gradedResults.filter(r => r.isCorrect).length
    const wrong = gradedResults.length - correct
    const scoreRate = paper.totalScore > 0 ? Math.round((paper.score / paper.totalScore) * 100) : 0
    return { correct, wrong, scoreRate, total: gradedResults.length }
  }, [paper, gradedResults])

  // 知识点掌握分析
  const tagAnalysis = useMemo(() => {
    if (!paper || !Array.isArray(paper.questions)) return []
    const tagMap = {}
    paper.questions.forEach(q => {
      (q.tags || []).forEach(tag => {
        if (!tagMap[tag]) tagMap[tag] = { correct: 0, total: 0 }
        tagMap[tag].total++
        const gr = gradedResults.find(r => r.questionIndex === q.index)
        if (gr?.isCorrect) tagMap[tag].correct++
      })
    })
    return Object.entries(tagMap)
      .map(([tag, data]) => ({
        tag,
        correct: data.correct,
        total: data.total,
        rate: data.total > 0 ? Math.round((data.correct / data.total) * 100) : 0,
      }))
      .sort((a, b) => a.rate - b.rate) // 薄弱项排前面
  }, [paper, gradedResults])

  // ── 加载中 ──
  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <p className="text-lg text-gray-500 inline-flex items-center gap-2"><CuteIcon name="clock" size={18} />加载中...</p>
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
            className="mt-4 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600">
            返回试卷中心
          </button>
        </div>
      </div>
    )
  }

  // ── 不存在 ──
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

  if (paper.status !== 'graded' && paper.status !== 'grading_error') {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <p className="text-gray-400 text-lg">试卷尚未批改</p>
          <button
            onClick={() => navigate(`/exam-papers/${id}/take`)}
            className="mt-4 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600"
          >
            去作答
          </button>
        </div>
      </div>
    )
  }

  const handleAdjustScore = (questionIndex, newScore) => {
    setAdjustedScores(prev => ({ ...prev, [questionIndex]: newScore }))
    if (!paper) return

    // 更新 gradedResults 中的分数（缺失字段安全兜底）
    const results = Array.isArray(paper.gradedResults) ? paper.gradedResults : []
    const questions = Array.isArray(paper.questions) ? paper.questions : []
    const updatedResults = results.map(gr => {
      if (gr.questionIndex === questionIndex) {
        const maxPoints = questions.find(q => q.index === questionIndex)?.points || DEFAULT_QUESTION_POINTS
        const score = Math.min(Math.max(newScore, 0), maxPoints)
        return {
          ...gr,
          score,
          isCorrect: score / maxPoints >= SCORE_BANDS.EXCELLENT,
        }
      }
      return gr
    })

    // 重新计算总分
    const newTotal = updatedResults.reduce((sum, gr) => sum + (gr.score || 0), 0)
    if (isGradingError) {
      // ST-AUD-020：批改未完成时，手动调分只更新参考分，
      // 不能把未确认的估分算进已确认成绩（paper.score）
      const confirmedTotal = updatedResults
        .filter(gr => gr.confirmed !== false)
        .reduce((sum, gr) => sum + (gr.score || 0), 0)
      updateExamPaper(id, { gradedResults: updatedResults, score: confirmedTotal, referenceScore: newTotal })
      return
    }
    updateExamPaper(id, { gradedResults: updatedResults, score: newTotal })
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* 批改未完成 — 待人工复核（ST-AUD-020） */}
      {isGradingError && (
        <div className="mb-6 p-4 rounded-xl border border-amber-200 bg-amber-50">
          <p className="text-sm font-medium text-amber-700 flex items-center gap-1.5">
            <CuteIcon name="warning" size={16} />批改未完成，待人工复核
          </p>
          <p className="text-xs text-amber-600 mt-1">
            {gradingError?.message || 'AI 评分暂时不可用'}
          </p>
          <p className="text-xs text-amber-600 mt-1">
            客观题成绩已确认（{paper.score} 分）。解答题显示的是<b>未确认参考分</b>
            {typeof paper.referenceScore === 'number' && paper.referenceScore !== paper.score
              ? `（含参考分合计 ${paper.referenceScore} 分）`
              : ''}
            ，未计入错题本与掌握度；重试批改成功后才会计入。
          </p>
          <button
            onClick={handleRetryGrade}
            disabled={regrading}
            className="mt-3 px-4 py-1.5 text-sm bg-amber-500 text-white rounded-lg hover:bg-amber-600 disabled:opacity-50"
          >
            {regrading ? '批改中...' : '重试批改'}
          </button>
        </div>
      )}

      {/* 顶部大数字 */}
      <div className="bg-white rounded-xl p-6 border border-gray-100 mb-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">{paper.name}</h1>
            <p className="text-sm text-gray-500 mt-1">{paper.subject} · {stats.total} 题</p>
          </div>
          <button
            onClick={() => navigate('/exam-papers')}
            className="px-3 py-1.5 text-sm text-gray-500 hover:text-gray-700 border border-gray-200 rounded-lg"
          >
            ← 返回列表
          </button>
        </div>

        {/* 得分大数字 */}
        <div className="flex items-center gap-8">
          <div className="text-center">
            <p className="text-xs text-gray-400 mb-1">得分</p>
            <div className="flex items-baseline gap-1">
              <span className={`text-4xl font-bold ${stats.scoreRate >= 80 ? 'text-green-600' : stats.scoreRate >= 60 ? 'text-orange-500' : 'text-red-500'}`}>
                {paper.score}
              </span>
              <span className="text-lg text-gray-400">/ {paper.totalScore}</span>
            </div>
          </div>
          <div className="text-center">
            <p className="text-xs text-gray-400 mb-1">得分率</p>
            <span className={`text-4xl font-bold ${stats.scoreRate >= 80 ? 'text-green-600' : stats.scoreRate >= 60 ? 'text-orange-500' : 'text-red-500'}`}>
              {stats.scoreRate}%
            </span>
          </div>
          <div className="text-center">
            <p className="text-xs text-gray-400 mb-1">用时</p>
            <span className="text-2xl font-bold text-gray-700">{formatTime(paper.timeSpent)}</span>
          </div>
          <div className="text-center">
            <p className="text-xs text-gray-400 mb-1">正确</p>
            <span className="text-2xl font-bold text-green-600">{stats.correct}</span>
            <span className="text-sm text-gray-400"> / {stats.total}</span>
          </div>
          <div className="text-center">
            <p className="text-xs text-gray-400 mb-1">错误</p>
            <span className="text-2xl font-bold text-red-500">{stats.wrong}</span>
          </div>
        </div>
      </div>

      {/* 知识点掌握分析 */}
      {tagAnalysis.length > 0 && (
        <div className="bg-white rounded-xl p-6 border border-gray-100 mb-6">
          <h2 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2"><CuteIcon name="analytics" size={19} className="text-primary" />知识点掌握分析</h2>
          <div className="space-y-3">
            {tagAnalysis.map(item => (
              <div key={item.tag} className="flex items-center gap-4">
                <span className="text-sm text-gray-600 w-32 flex-shrink-0 truncate">{item.tag}</span>
                <div className="flex-1 h-6 bg-gray-100 rounded-full overflow-hidden relative">
                  <div
                    className={`h-full transition-all duration-500 ${
                      item.rate >= 80 ? 'bg-green-500' :
                      item.rate >= 60 ? 'bg-yellow-500' :
                      item.rate >= 40 ? 'bg-orange-500' : 'bg-red-500'
                    }`}
                    style={{ width: `${item.rate}%` }}
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-gray-600">
                    {item.correct}/{item.total} · {item.rate}%
                  </span>
                </div>
                {item.rate < 60 && (
                  <span className="text-xs text-red-500 flex-shrink-0 inline-flex items-center gap-1"><CuteIcon name="warning" size={13} />薄弱</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 逐题回顾 */}
      <div className="bg-white rounded-xl p-6 border border-gray-100 mb-6">
        <h2 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2"><CuteIcon name="note" size={19} className="text-primary" />逐题回顾</h2>
        <div className="space-y-4">
          {paper.questions?.map((q) => {
            const gr = gradedResults.find(r => r.questionIndex === q.index)
            const isWrong = gr && !gr.isCorrect
            return (
              <details key={q.index} className={`rounded-lg border-2 ${isWrong ? 'border-red-200' : 'border-gray-100'} overflow-hidden`}>
                <summary className="flex items-center gap-3 p-4 cursor-pointer hover:bg-gray-50 transition-colors">
                  <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                    gr?.isCorrect ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-500'
                  }`}>
                    {gr?.isCorrect ? '✓' : '✗'}
                  </span>
                  <span className="text-sm text-gray-700 flex-1">
                    第 {q.index} 题 · {q.questionType === 'choice' ? '选择题' : q.questionType === 'fill' ? '填空题' : '解答题'} · {q.points}分
                  </span>
                  <span className={`text-sm font-medium ${gr?.isCorrect ? 'text-green-600' : 'text-red-500'}`}>
                    {gr?.score || 0}/{q.points}分
                  </span>
                  {isWrong && gr?.confirmed !== false && (
                    <span className="text-xs px-2 py-0.5 bg-red-50 text-red-500 rounded">已自动回写错题</span>
                  )}
                  {gr?.confirmed === false && (
                    <span className="text-xs px-2 py-0.5 bg-amber-50 text-amber-600 rounded">未确认参考分</span>
                  )}
                </summary>
                <div className="p-4 pt-0">
                  <QuestionRenderer
                    question={q}
                    answer={paper.answers?.[q.index]}
                    readOnly={true}
                    gradedResult={gr}
                  />
                  {/* 解答题 AI 评分复核 */}
                  {q.questionType === 'essay' && gr?.isReferenceScore && (
                    <div className="mt-3 p-4 bg-purple-50 rounded-lg border border-purple-200">
                      <p className="text-sm font-medium text-purple-700 mb-2 inline-flex items-center gap-1.5"><CuteIcon name="robot" size={16} />AI 评分复核</p>
                      <div className="flex items-center gap-3">
                        <label className="text-sm text-gray-600">调整分数：</label>
                        <input
                          type="number"
                          min="0"
                          max={q.points}
                          defaultValue={adjustedScores[q.index] ?? gr.score}
                          onBlur={(e) => {
                            const newScore = parseInt(e.target.value)
                            if (!isNaN(newScore) && newScore !== gr.score) {
                              handleAdjustScore(q.index, newScore)
                            }
                          }}
                          className="w-20 px-2 py-1 border border-gray-200 rounded text-sm"
                        />
                        <span className="text-xs text-gray-400">/ {q.points} 分（参考分，可调整）</span>
                      </div>
                      {gr.aiFeedback && (
                        <p className="text-sm text-purple-600 mt-2">{gr.aiFeedback}</p>
                      )}
                    </div>
                  )}
                </div>
              </details>
            )
          })}
        </div>
      </div>

      {/* 底部操作 */}
      <div className="flex items-center justify-center gap-4 mb-10">
        <button
          onClick={() => navigate('/adaptive-path')}
          className="px-6 py-2.5 bg-white text-gray-600 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors"
        >
          <CuteIcon name="network" size={17} />查看知识图谱
        </button>
        <button
          onClick={() => navigate('/exam-papers')}
          className="px-6 py-2.5 bg-white text-gray-600 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors"
        >
          <CuteIcon name="clipboard" size={17} />返回试卷列表
        </button>
        <button
          onClick={() => navigate('/exam-papers')}
          className="px-6 py-2.5 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
        >
          <span className="inline-flex items-center gap-1.5"><CuteIcon name="wand" size={16} />再做一张</span>
        </button>
      </div>
    </div>
  )
}
