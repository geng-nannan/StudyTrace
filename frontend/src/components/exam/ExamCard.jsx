/**
 * ExamCard — 试卷卡片组件（试卷列表项展示）
 * 支持点击进入作答/查看结果
 */
import { PAPER_TYPE_LABELS, PAPER_TYPE_COLORS, PAPER_STATUS_LABELS } from '../../store/slices/examPaperSlice.js'
import CuteIcon from '../CuteIcon.jsx'
import { SCORE_BANDS } from '../../domain/scoring.js'

export default function ExamCard({ paper, onTake, onResult, onDelete }) {
  const typeColor = PAPER_TYPE_COLORS[paper.paperType] || '#6366f1'
  const typeLabel = PAPER_TYPE_LABELS[paper.paperType] || '试卷'
  const statusLabel = PAPER_STATUS_LABELS[paper.status] || paper.status
  const scoreRatio = paper.score !== null && paper.totalScore > 0 ? (paper.score / paper.totalScore) : null
  const isGraded = paper.status === 'graded'

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium px-2 py-0.5 rounded text-white" style={{ backgroundColor: typeColor }}>
            {typeLabel}
          </span>
          {paper.subject && <span className="text-xs text-gray-400">{paper.subject}</span>}
        </div>
        <span className={`text-xs px-2 py-0.5 rounded ${
          isGraded ? 'bg-green-100 text-green-600' :
          paper.status === 'in_progress' ? 'bg-blue-100 text-blue-600' : 'bg-gray-100 text-gray-500'
        }`}>
          {statusLabel}
        </span>
      </div>

      <h3 className="font-semibold text-gray-800 mb-2 truncate">{paper.name}</h3>

      {isGraded && scoreRatio !== null && (
        <div className="mb-3">
          <div className="flex items-baseline gap-1">
            <span className={`text-2xl font-bold ${scoreRatio >= SCORE_BANDS.EXCELLENT ? 'text-green-600' : scoreRatio >= SCORE_BANDS.PARTIAL ? 'text-yellow-600' : 'text-red-500'}`}>
              {paper.score}
            </span>
            <span className="text-sm text-gray-400">/ {paper.totalScore}</span>
            <span className="text-xs text-gray-400 ml-auto">{Math.round(scoreRatio * 100)}%</span>
          </div>
          <div className="h-1.5 bg-gray-100 rounded-full mt-1 overflow-hidden">
            <div
              className={`h-full rounded-full ${scoreRatio >= SCORE_BANDS.EXCELLENT ? 'bg-green-500' : scoreRatio >= SCORE_BANDS.PARTIAL ? 'bg-yellow-500' : 'bg-red-500'}`}
              style={{ width: `${scoreRatio * 100}%` }}
            />
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 text-xs text-gray-400 mb-3">
        <span>{(paper.questions || []).length} 题</span>
        {paper.timeSpent && <span>用时 {Math.floor(paper.timeSpent / 60)}m{paper.timeSpent % 60}s</span>}
        <span>{new Date(paper.generatedAt).toLocaleDateString('zh-CN')}</span>
      </div>

      <div className="flex gap-2">
        {!isGraded && (
          <button
            onClick={onTake}
            className="flex-1 px-4 py-2 text-sm bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors"
          >
            {paper.status === 'in_progress' ? '继续作答' : '开始作答'}
          </button>
        )}
        {isGraded && (
          <button
            onClick={onResult}
            className="flex-1 text-sm py-1.5 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors"
          >
            查看成绩
          </button>
        )}
        {isGraded && (
          <button
            onClick={onTake}
            className="text-sm py-1.5 px-3 border border-gray-200 text-gray-500 rounded-lg hover:bg-gray-50 transition-colors"
          >
            重做
          </button>
        )}
        {onDelete && (
          <button onClick={onDelete} aria-label="删除试卷"
            className="text-sm py-1.5 px-2 text-gray-300 hover:text-red-500 transition-colors">
            <CuteIcon name="trash" size={16} decorative={false} />
          </button>
        )}
      </div>
    </div>
  )
}
