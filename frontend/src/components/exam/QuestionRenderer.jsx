/**
 * QuestionRenderer — 题目渲染组件
 * 支持三种题型：choice（选择题）/ fill（填空题）/ essay（解答题）
 * 支持两种模式：作答模式（默认）和查看模式（readOnly）
 */
import CuteIcon from '../CuteIcon.jsx'

const DIFFICULTY_LABELS = { easy: '简单', medium: '中等', hard: '困难' }
const DIFFICULTY_COLORS = {
  easy: 'text-green-600 bg-green-50',
  medium: 'text-yellow-600 bg-yellow-50',
  hard: 'text-red-600 bg-red-50',
}
const TYPE_LABELS = { choice: '选择题', fill: '填空题', essay: '解答题' }

export default function QuestionRenderer({
  question,
  studentAnswer,
  answer,
  onAnswer,
  readOnly = false,
  gradedResult = null,
}) {
  if (!question) return null

  // 兼容 answer / studentAnswer 两种 prop 名
  const currentAnswer = readOnly ? (answer ?? studentAnswer) : (studentAnswer ?? answer)
  const points = question.points || 10

  const handleSelect = (value) => {
    if (!readOnly && onAnswer) {
      onAnswer(value)
    }
  }

  return (
    <div>
      {/* 题号 + 分值 + 难度 + 标签 */}
      <div className="flex items-center gap-3 mb-4 flex-wrap">
        <span className="text-sm font-medium text-gray-500">第 {question.index} 题</span>
        <span className="text-xs px-2 py-0.5 bg-blue-50 text-blue-600 rounded">{points} 分</span>
        <span className={`text-xs px-2 py-0.5 rounded ${DIFFICULTY_COLORS[question.difficulty] || DIFFICULTY_COLORS.medium}`}>
          {DIFFICULTY_LABELS[question.difficulty] || '中等'}
        </span>
        {gradedResult && (
          <span className={`text-xs px-2 py-0.5 rounded font-medium ${
            gradedResult.isCorrect ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
          }`}>
            {gradedResult.isCorrect ? '✓ 正确' : '✗ 错误'} · {gradedResult.score}/{points}分
          </span>
        )}
        {question.tags?.length > 0 && (
          <div className="flex gap-1">
            {question.tags.slice(0, 3).map((tag, i) => (
              <span key={i} className="text-xs text-gray-400 bg-gray-50 px-1.5 py-0.5 rounded">{tag}</span>
            ))}
          </div>
        )}
      </div>

      {/* 题干 */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 mb-4">
        <p className="text-gray-800 leading-relaxed whitespace-pre-wrap">{question.questionText}</p>
      </div>

      {/* 作答区域 */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        {readOnly ? (
          /* === 查看模式 === */
          <div className="space-y-3">
            <div>
              <label className="block text-sm font-medium text-gray-500 mb-2">你的答案</label>
              <div className={`px-4 py-3 rounded-lg border-2 ${
                gradedResult?.isCorrect ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'
              }`}>
                <p className="text-gray-700 whitespace-pre-wrap">
                  {currentAnswer || '（未作答）'}
                </p>
              </div>
            </div>

            {!gradedResult?.isCorrect && question.correctAnswer && (
              <div>
                <label className="block text-sm font-medium text-gray-500 mb-2">正确答案</label>
                <div className="px-4 py-3 rounded-lg border-2 border-green-200 bg-green-50">
                  <p className="text-green-700 whitespace-pre-wrap">{question.correctAnswer}</p>
                </div>
              </div>
            )}

            {gradedResult?.aiFeedback && (
              <div className="px-4 py-3 bg-purple-50 rounded-lg border border-purple-200">
                <span className="text-sm font-medium text-purple-600 inline-flex items-center gap-1.5"><CuteIcon name="robot" size={15} />AI 评语</span>
                <p className="text-sm text-purple-700 mt-1">{gradedResult.aiFeedback}</p>
              </div>
            )}

            {question.explanation && (
              <div className="px-4 py-3 bg-amber-50 rounded-lg border border-amber-200">
                <span className="text-sm font-medium text-amber-600 inline-flex items-center gap-1.5"><CuteIcon name="book" size={15} />解析</span>
                <p className="text-sm text-gray-600 mt-1 leading-relaxed">{question.explanation}</p>
              </div>
            )}
          </div>
        ) : (
          /* === 作答模式 === */
          <>
            <label className="block text-sm font-medium text-gray-700 mb-3">你的答案</label>

            {question.questionType === 'choice' && question.options?.length > 0 ? (
              <div className="space-y-2">
                {question.options.map((opt, i) => {
                  const optLetter = String.fromCharCode(65 + i)
                  const isSelected = currentAnswer === optLetter
                  return (
                    <button
                      key={i}
                      onClick={() => handleSelect(optLetter)}
                      className={`w-full text-left px-4 py-3 rounded-lg border-2 transition-all ${
                        isSelected
                          ? 'border-primary bg-primary/5 text-primary font-medium'
                          : 'border-gray-200 hover:border-gray-300 text-gray-700'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span className={`w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs ${
                          isSelected ? 'border-primary bg-primary text-white' : 'border-gray-300 text-gray-400'
                        }`}>
                          {optLetter}
                        </span>
                        {opt}
                      </span>
                    </button>
                  )
                })}
              </div>
            ) : question.questionType === 'fill' ? (
              <input
                type="text"
                value={currentAnswer || ''}
                onChange={e => handleSelect(e.target.value)}
                placeholder="请输入答案..."
                className="w-full px-4 py-3 border-2 border-gray-200 rounded-lg outline-none focus:border-primary transition-colors"
              />
            ) : (
              <textarea
                value={currentAnswer || ''}
                onChange={e => handleSelect(e.target.value)}
                placeholder="请输入解答过程..."
                rows={8}
                className="w-full px-4 py-3 border-2 border-gray-200 rounded-lg outline-none focus:border-primary transition-colors resize-none"
              />
            )}
          </>
        )}
      </div>
    </div>
  )
}
