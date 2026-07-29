/**
 * WrongAnswerConfirmForm — 统一确认界面
 *
 * 手动录入和 OCR 扫描结果都通过此组件确认后才写入正式错题。
 * 暂存为 draft，确认时转换为 confirmed（无 correctAnswer）或 corrected（有 correctAnswer）。
 *
 * Props:
 *   draft         - { id, questionText, correctAnswer, subject, ... }
 *   onConfirm     - (updates: Object) => void
 *   onCancel      - () => void
 *   loading       - boolean
 *   error         - string|null
 */
import { useState, useCallback } from 'react'

export default function WrongAnswerConfirmForm({ draft, onConfirm, onCancel, loading, error }) {
  const [form, setForm] = useState({
    questionText: draft?.questionText || '',
    subject: draft?.subject || '',
    correctAnswer: draft?.correctAnswer || '',
    userAnswer: draft?.userAnswer || '',
    explanation: draft?.explanation || '',
    knowledgePointIds: draft?.knowledgePointIds || [],
  })
  const [subjectError, setSubjectError] = useState(false)
  const [qtError, setQtError] = useState(false)

  const update = useCallback((field, value) => {
    setForm(prev => ({ ...prev, [field]: value }))
    if (field === 'subject') setSubjectError(false)
    if (field === 'questionText') setQtError(false)
  }, [])

  const handleSubmit = useCallback(() => {
    let valid = true
    if (!form.subject.trim()) { setSubjectError(true); valid = false }
    if (!form.questionText.trim()) { setQtError(true); valid = false }
    if (!valid) return
    onConfirm({
      ...form,
      questionText: form.questionText.trim(),
      subject: form.subject.trim(),
      correctAnswer: form.correctAnswer.trim(),
      userAnswer: form.userAnswer.trim(),
      explanation: form.explanation.trim(),
    })
  }, [form, onConfirm])

  return (
    <div className="fixed inset-0 bg-black/40 flex items-start justify-center z-50 pt-10 pb-10 px-4 overflow-y-auto"
      onClick={onCancel}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg overflow-hidden"
        onClick={e => e.stopPropagation()}>
        <div className="p-5 border-b border-gray-100">
          <h2 className="text-lg font-bold text-gray-800">确认错题信息</h2>
          <p className="text-xs text-gray-400 mt-1">请确认题目信息，确认后进入复习安排</p>
        </div>

        <div className="p-5 space-y-4">
          {draft?.sourceImage && (
            <div className="rounded-lg overflow-hidden border border-gray-200 bg-gray-50">
              <img src={draft.sourceImage} alt="题目图片" className="max-h-48 mx-auto object-contain" />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              科目 <span className="text-red-400">*</span>
            </label>
            <input type="text" value={form.subject}
              onChange={e => update('subject', e.target.value)}
              placeholder="如：数学、英语、物理"
              className={`w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 ${
                subjectError ? 'border-red-300 bg-red-50' : 'border-gray-200'
              }`} />
            {subjectError && <p className="text-xs text-red-500 mt-0.5">请填写科目</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">
              题目 <span className="text-red-400">*</span>
            </label>
            <textarea value={form.questionText}
              onChange={e => update('questionText', e.target.value)}
              rows={3}
              placeholder="输入题目内容..."
              className={`w-full px-3 py-2 border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none ${
                qtError ? 'border-red-300 bg-red-50' : 'border-gray-200'
              }`} />
            {qtError && <p className="text-xs text-red-500 mt-0.5">请填写题目</p>}
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">我的答案</label>
            <textarea value={form.userAnswer}
              onChange={e => update('userAnswer', e.target.value)}
              rows={2}
              placeholder="当时写的答案（选填）"
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none" />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">正确答案</label>
            <textarea value={form.correctAnswer}
              onChange={e => update('correctAnswer', e.target.value)}
              rows={2}
              placeholder="正确答案（选填，填写后可进入复习）"
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none" />
            <p className="text-xs text-gray-400 mt-0.5">有正确答案的错题才能进入复习队列</p>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">解析</label>
            <textarea value={form.explanation}
              onChange={e => update('explanation', e.target.value)}
              rows={2}
              placeholder="解析（选填）"
              className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none" />
          </div>
        </div>

        {error && (
          <div className="px-5 pb-2">
            <p className="text-xs text-red-500 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>
          </div>
        )}

        <div className="p-5 border-t border-gray-100 flex gap-3">
          <button onClick={onCancel}
            className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors">
            取消
          </button>
          <button onClick={handleSubmit} disabled={loading}
            className="flex-1 px-4 py-2.5 bg-primary text-white rounded-xl text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50">
            {loading ? '确认中...' : '确认保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
