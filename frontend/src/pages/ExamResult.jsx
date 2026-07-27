import { useState, useMemo } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import QuestionRenderer from '../components/exam/QuestionRenderer.jsx'

export default function ExamResult() {
  const { id } = useParams()
  const navigate = useNavigate()

  const getExamPaperById = useStore((s) => s.getExamPaperById)
  const updateExamPaper = useStore((s) => s.updateExamPaper)
  const paper = getExamPaperById(id)

  // 解答题分数调整状态
  const [adjustedScores, setAdjustedScores] = useState({})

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
    if (!paper || !paper.questions) return []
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

  if (!paper) {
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

  if (paper.status !== 'graded') {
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

    // 更新 gradedResults 中的分数
    const updatedResults = paper.gradedResults.map(gr => {
      if (gr.questionIndex === questionIndex) {
        const maxPoints = paper.questions.find(q => q.index === questionIndex)?.points || 10
        const score = Math.min(Math.max(newScore, 0), maxPoints)
        return {
          ...gr,
          score,
          isCorrect: score / maxPoints >= 0.8,
        }
      }
      return gr
    })

    // 重新计算总分
    const newTotal = updatedResults.reduce((sum, gr) => sum + (gr.score || 0), 0)
    updateExamPaper(id, { gradedResults: updatedResults, score: newTotal })
  }

  const formatTime = (seconds) => {
    if (seconds == null) return '—'
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${m}分${s}秒`
  }

  return (
    <div className="p-6 max-w-4xl mx-auto">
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
          <h2 className="text-lg font-semibold text-gray-800 mb-4">📊 知识点掌握分析</h2>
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
                  <span className="text-xs text-red-500 flex-shrink-0">⚠️ 薄弱</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 逐题回顾 */}
      <div className="bg-white rounded-xl p-6 border border-gray-100 mb-6">
        <h2 className="text-lg font-semibold text-gray-800 mb-4">📝 逐题回顾</h2>
        <div className="space-y-4">
          {paper.questions?.map((q, idx) => {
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
                  {isWrong && (
                    <span className="text-xs px-2 py-0.5 bg-red-50 text-red-500 rounded">已自动回写错题</span>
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
                      <p className="text-sm font-medium text-purple-700 mb-2">🤖 AI 评分复核</p>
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
                        <p className="text-sm text-purple-600 mt-2">💬 {gr.aiFeedback}</p>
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
          🕸️ 查看知识图谱
        </button>
        <button
          onClick={() => navigate('/exam-papers')}
          className="px-6 py-2.5 bg-white text-gray-600 rounded-lg border border-gray-200 hover:bg-gray-50 transition-colors"
        >
          📋 返回试卷列表
        </button>
        <button
          onClick={() => navigate('/exam-papers')}
          className="px-6 py-2.5 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
        >
          ➕ 再做一张
        </button>
      </div>
    </div>
  )
}
