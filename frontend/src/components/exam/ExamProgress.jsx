/**
 * ExamProgress — 作答进度条组件
 * 显示已答/总题数 + 用时 + 题号导航缩略图
 */
export default function ExamProgress({
  currentIndex,
  totalQuestions,
  answeredCount,
  answers,
  questions,
  elapsed,
  onNavigate,
}) {
  const progress = totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0
  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  return (
    <div>
      {/* 进度信息行 */}
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm text-gray-500">答题进度</span>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-500 tabular-nums">⏱ {formatTime(elapsed)}</span>
          <span className="text-sm text-gray-400">{answeredCount}/{totalQuestions}</span>
        </div>
      </div>

      {/* 进度条 */}
      <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden mb-3">
        <div
          className="h-full bg-primary rounded-full transition-all duration-300"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* 题号导航缩略图 */}
      {questions && questions.length > 0 && (
        <div className="flex gap-1 overflow-x-auto py-1">
          {questions.map((q, i) => {
            const isAnswered = answers[String(q.index)]?.trim()
            const isCurrent = i === currentIndex
            return (
              <button
                key={q.index}
                onClick={() => onNavigate(i)}
                className={`w-7 h-7 flex-shrink-0 rounded text-xs font-medium transition-colors ${
                  isCurrent
                    ? 'bg-primary text-white'
                    : isAnswered
                    ? 'bg-green-100 text-green-600'
                    : 'bg-gray-100 text-gray-400'
                }`}
                title={`第 ${i + 1} 题`}
              >
                {i + 1}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
