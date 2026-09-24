import { useState, useCallback } from 'react'
import { useStore } from '../../store/useStore.js'
import { useToast } from '../ToastProvider.jsx'
import CuteIcon from '../CuteIcon.jsx'

const TYPE_LABELS = {
  choice: '📝 选择题',
  fill: '✏️ 填空题',
  essay: '📖 解答题',
}

export default function ResultReviewPanel({ scanResult, onSave, onClose, extraFields }) {
  const toast = useToast()
  const addWrongAnswer = useStore(s => s.addWrongAnswer)

  const [questions, setQuestions] = useState(() =>
    (scanResult?.questions || []).map(q => ({
      ...q,
      _selected: !q.isCorrect, // 默认选中错误题目
      _editing: false,
    }))
  )

  const toggleQuestion = useCallback((index) => {
    setQuestions(prev => prev.map((q, i) =>
      i === index ? { ...q, _selected: !q._selected } : q
    ))
  }, [])

  const toggleEdit = useCallback((index) => {
    setQuestions(prev => prev.map((q, i) =>
      i === index ? { ...q, _editing: !q._editing } : q
    ))
  }, [])

  const updateField = useCallback((index, field, value) => {
    setQuestions(prev => prev.map((q, i) =>
      i === index ? { ...q, [field]: value } : q
    ))
  }, [])

  const selectAll = useCallback(() => {
    setQuestions(prev => prev.map(q => ({ ...q, _selected: true })))
  }, [])

  const selectWrongOnly = useCallback(() => {
    setQuestions(prev => prev.map(q => ({ ...q, _selected: !q.isCorrect })))
  }, [])

  const handleSave = useCallback((mode) => {
    const toSave = mode === 'all'
      ? questions
      : questions.filter(q => !q.isCorrect)

    if (toSave.length === 0) {
      toast.info('没有需要保存的题目')
      return
    }

    const savedRecords = []
    toSave.forEach((q) => {
      try {
        const record = addWrongAnswer({
          subject: scanResult.subject || '',
          questionType: q.questionType,
          questionText: q.questionText,
          options: q.options || [],
          studentAnswer: q.studentAnswer,
          correctAnswer: q.correctAnswer,
          isCorrect: q.isCorrect,
          explanation: q.explanation,
          tags: q.tags || [],
          confidence: q.confidence ?? 1.0,
          sourceBatchId: scanResult.batchId || '',
          reviewed: q.reviewed ?? true,
          // 手动录入等来源的特有字段（sourceName / errorType / knowledgePointIds / sourceType）
          ...(extraFields || {}),
        })
        savedRecords.push(record)
      } catch (err) {
        console.error('保存错题失败:', err)
      }
    })

    toast.success(`已保存 ${savedRecords.length} 道错题`)
    if (onSave) onSave(savedRecords)
  }, [questions, scanResult, addWrongAnswer, onSave, toast, extraFields])

  if (!scanResult) return null

  const { totalQuestions, correctCount, wrongCount, questions: rawQuestions } = scanResult
  const selectedCount = questions.filter(q => q._selected).length

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
          <div>
            <h2 className="text-lg font-bold text-gray-800 inline-flex items-center gap-1.5"><CuteIcon name="clipboard" size={19} />识别结果确认</h2>
            <p className="text-sm text-gray-500 mt-0.5">
              共 {totalQuestions} 题，
              <span className="text-green-600 font-medium">正确 {correctCount}</span>，
              <span className="text-red-500 font-medium">错误 {wrongCount}</span>
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none p-1"
          >
            ✕
          </button>
        </div>

        {/* 手写识别偏差提示：实测逐字准确率约 95%，偏差集中在同义替换与漏字 */}
        <div className="px-6 py-2 bg-amber-50 border-b border-amber-100 text-xs text-amber-800 leading-relaxed">
          AI 认手写字时偶尔会认错字（实测约 95% 准确，例如把「救助」认成「帮助」）。
          保存前扫一眼每题的<b>「学生答案」</b>——如果和你纸上写的不一样，点 <b>✎ 编辑</b> 改过来就行
        </div>

        {/* Question list */}
        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {questions.map((q, idx) => (
            <div
              key={idx}
              className={`border rounded-xl p-4 transition-all ${
                q._selected
                  ? q.isCorrect
                    ? 'border-green-300 bg-green-50/30'
                    : 'border-red-300 bg-red-50/30'
                  : 'border-gray-200 bg-white'
              }`}
            >
              {/* Header row */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  {/* Select checkbox */}
                  <label className="flex items-center gap-2 cursor-pointer flex-shrink-0">
                    <input
                      type="checkbox"
                      checked={q._selected}
                      onChange={() => toggleQuestion(idx)}
                      className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
                    />
                  </label>

                  {/* Status badge */}
                  <span className={`text-lg flex-shrink-0 ${q.isCorrect ? '' : ''}`}>
                    {q.isCorrect ? '✅' : '❌'}
                  </span>

                  {/* Type + index */}
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 flex-shrink-0">
                    {TYPE_LABELS[q.questionType] || `第${q.index || idx + 1}题`}
                  </span>

                  {/* Low confidence warning */}
                  {(q.confidence ?? 1) < 0.6 && (
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-orange-100 text-orange-600 flex-shrink-0">
                      ⚠️ AI 判断可能不准
                    </span>
                  )}

                  {/* Essay "pending review" badge */}
                  {q.questionType === 'essay' && (
                    <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-orange-100 text-orange-600 flex-shrink-0">
                      待人工确认
                    </span>
                  )}

                  {/* Edit toggle */}
                  <button
                    onClick={() => toggleEdit(idx)}
                    className={`text-xs px-2 py-1 rounded-lg transition-colors flex-shrink-0 ${
                      q._editing
                        ? 'bg-primary text-white'
                        : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {q._editing ? '完成' : '✎ 编辑'}
                  </button>
                </div>
              </div>

              {/* Question content */}
              <div className="mt-3 ml-10 space-y-2">
                {/* Question text */}
                {q._editing ? (
                  <textarea
                    value={q.questionText}
                    onChange={e => updateField(idx, 'questionText', e.target.value)}
                    rows={2}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2
                      focus:ring-primary/20 focus:border-primary outline-none resize-none"
                    placeholder="题目内容"
                  />
                ) : (
                  <p className="text-sm text-gray-800 font-medium">
                    {q.questionText || '(未识别到题目内容)'}
                  </p>
                )}

                {/* Options (for choice questions) */}
                {q.questionType === 'choice' && q.options && q.options.length > 0 && !q._editing && (
                  <div className="flex flex-wrap gap-2">
                    {q.options.map((opt, oi) => (
                      <span key={oi} className="text-xs px-2 py-1 rounded bg-gray-100 text-gray-600">
                        {opt}
                      </span>
                    ))}
                  </div>
                )}

                {/* Answer comparison */}
                <div className="flex gap-4 text-sm">
                  <div className="flex-1">
                    <span className="text-gray-400 text-xs">学生答案</span>
                    {q._editing ? (
                      <input
                        value={q.studentAnswer}
                        onChange={e => updateField(idx, 'studentAnswer', e.target.value)}
                        className="w-full mt-1 px-3 py-1.5 border border-gray-300 rounded-lg text-sm
                          focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                        placeholder="学生答案"
                      />
                    ) : (
                      <p className={`font-medium ${q.isCorrect ? 'text-green-600' : 'text-red-600'}`}>
                        {q.studentAnswer || '(未识别)'}
                      </p>
                    )}
                  </div>
                  <div className="flex-1">
                    <span className="text-gray-400 text-xs">正确答案</span>
                    {q._editing ? (
                      <input
                        value={q.correctAnswer}
                        onChange={e => updateField(idx, 'correctAnswer', e.target.value)}
                        className="w-full mt-1 px-3 py-1.5 border border-gray-300 rounded-lg text-sm
                          focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                        placeholder="正确答案"
                      />
                    ) : (
                      <p className="font-medium text-green-600">
                        {q.correctAnswer || '(未识别)'}
                      </p>
                    )}
                  </div>
                </div>

                {/* AI 对「正确答案」本身的核验提示（手动录入核验路径） */}
                {q.answerVerified === false && q.answerNote && (
                  <div className="text-xs px-3 py-2 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
                    <span className="font-medium">⚠️ AI 对你填写的正确答案有疑问：</span>
                    <span className="ml-1">{q.answerNote}</span>
                  </div>
                )}

                {/* Explanation */}
                <div>
                  <span className="text-gray-400 text-xs">AI 解析</span>
                  {q._editing ? (
                    <textarea
                      value={q.explanation}
                      onChange={e => updateField(idx, 'explanation', e.target.value)}
                      rows={2}
                      className="w-full mt-1 px-3 py-1.5 border border-gray-300 rounded-lg text-sm
                        focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none resize-none"
                      placeholder="解析内容"
                    />
                  ) : (
                    <p className="text-sm text-gray-600 mt-1">
                      {q.explanation || '暂无解析'}
                    </p>
                  )}
                </div>

                {/* Tags */}
                <div className="flex flex-wrap gap-1">
                  {(q.tags || []).map((tag, ti) => (
                    <span
                      key={ti}
                      className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-600"
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                {/* Confidence */}
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-gray-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        (q.confidence ?? 1) >= 0.8 ? 'bg-green-400' :
                        (q.confidence ?? 1) >= 0.6 ? 'bg-yellow-400' :
                        'bg-orange-400'
                      }`}
                      style={{ width: `${((q.confidence ?? 1) * 100).toFixed(0)}%` }}
                    />
                  </div>
                  <span className="text-xs text-gray-400">
                    置信度 {((q.confidence ?? 1) * 100).toFixed(0)}%
                  </span>
                </div>
              </div>
            </div>
          ))}

          {questions.length === 0 && (
            <div className="text-center py-12 text-gray-400">
              <CuteIcon name="package" size={44} className="mx-auto mb-3 text-gray-300" />
              <p>未识别到任何题目</p>
              <p className="text-sm mt-1">请确保图片清晰，包含完整的题目内容</p>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="px-6 py-4 border-t border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={selectAll}
              className="text-xs text-gray-500 hover:text-gray-700 underline"
            >
              全选 ({questions.length})
            </button>
            <button
              onClick={selectWrongOnly}
              className="text-xs text-gray-500 hover:text-gray-700 underline"
            >
              仅选错误 ({questions.filter(q => !q.isCorrect).length})
            </button>
            <span className="text-sm text-gray-400">
              已选 {selectedCount} 题
            </span>
          </div>
          <div className="flex gap-3">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-xl transition-colors"
            >
              取消
            </button>
            <button
              onClick={() => handleSave('wrong')}
              disabled={questions.filter(q => !q.isCorrect && q._selected).length === 0}
              className="px-5 py-2 text-sm font-medium rounded-xl transition-all
                bg-orange-500 text-white hover:bg-orange-600 shadow-sm
                disabled:opacity-50 disabled:cursor-not-allowed"
            >
              仅加入错误题目
            </button>
            <button
              onClick={() => handleSave('all')}
              disabled={selectedCount === 0}
              className="px-5 py-2 text-sm font-medium rounded-xl transition-all
                bg-primary text-white hover:bg-primary/90 shadow-sm
                disabled:opacity-50 disabled:cursor-not-allowed"
            >
              全部加入错题库
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
