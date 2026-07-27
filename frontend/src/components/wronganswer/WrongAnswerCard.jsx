import { useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { useToast } from '../ToastProvider.jsx'
import { useApplePress } from '../../utils/applePress.js'
import ConfirmDialog from '../ConfirmDialog.jsx'
import { useState } from 'react'

const SUBJECT_ICONS = {
  语文: '📚', 数学: '🔢', 英语: '🌍', 物理: '⚡', 化学: '🧪',
  生物: '🧬', 历史: '📜', 地理: '🌏', 道法: '⚖️', 其他: '📌',
}

const TYPE_LABELS = {
  choice: '选择题',
  fill: '填空题',
  essay: '解答题',
}

const TYPE_ICONS = {
  choice: '📝',
  fill: '✏️',
  essay: '📖',
}

function formatDate(isoString) {
  if (!isoString) return ''
  const d = new Date(isoString)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function truncate(text, maxLen = 60) {
  if (!text) return ''
  return text.length > maxLen ? text.slice(0, maxLen) + '...' : text
}

export default function WrongAnswerCard({ data, onDelete }) {
  const navigate = useNavigate()
  const toast = useToast()
  const convertToFlashcard = useStore(s => s.convertToFlashcard)
  const deleteWrongAnswer = useStore(s => s.deleteWrongAnswer)
  const flashcardId = data.flashcardId

  const [confirmOpen, setConfirmOpen] = useState(false)
  const cardPress = useApplePress({ spring: true })
  const flashcardPress = useApplePress()
  const deletePress = useApplePress()

  const handleViewDetail = () => {
    navigate(`/wrong-answers/${data.id}`)
  }

  const handleConvertToFlashcard = (e) => {
    e.stopPropagation()
    if (flashcardId) {
      toast.info('已关联闪卡')
      return
    }
    const result = convertToFlashcard(data.id)
    if (result) {
      toast.success('已转为闪卡 ✅')
    } else {
      toast.error('转换失败')
    }
  }

  const handleDelete = () => {
    setConfirmOpen(true)
  }

  const confirmDelete = () => {
    deleteWrongAnswer(data.id)
    setConfirmOpen(false)
    toast.success('已删除')
    if (onDelete) onDelete(data.id)
  }

  const tags = data.tags || []
  const displayTags = tags.slice(0, 3)
  const extraCount = tags.length - 3

  return (
    <>
      <div
        onClick={handleViewDetail}
        {...cardPress.handlers}
        style={cardPress.style}
        className="bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md hover:border-gray-300
          transition-all cursor-pointer group relative"
      >
        {/* Pending review badge */}
        {!data.reviewed && (
          <div className="absolute -top-2 -right-2 z-10">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium
              bg-orange-100 text-orange-700 rounded-full border border-orange-200 shadow-sm">
              ⚠️ 待确认
            </span>
          </div>
        )}

        {/* Header: subject + type + correctness */}
        <div className="flex items-center gap-2 mb-2">
          <span className="text-lg" title={data.subject}>
            {SUBJECT_ICONS[data.subject] || '📌'}
          </span>
          <span className="text-xs font-medium text-gray-500">
            {data.subject || '未分类'}
          </span>
          <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">
            {TYPE_ICONS[data.questionType] || '📝'} {TYPE_LABELS[data.questionType] || '未知题型'}
          </span>
          <span className={`text-sm ${data.isCorrect ? 'text-green-500' : 'text-red-500'}`}>
            {data.isCorrect ? '✅' : '❌'}
          </span>
          {flashcardId && (
            <span className="text-xs ml-auto" title="已关联闪卡">🃏</span>
          )}
        </div>

        {/* Question text */}
        <p className="text-sm text-gray-800 font-medium mb-2 leading-relaxed">
          {truncate(data.questionText, 60) || '(无题目内容)'}
        </p>

        {/* Tags */}
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2">
            {displayTags.map((tag, i) => (
              <span
                key={i}
                className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-600"
              >
                {tag}
              </span>
            ))}
            {extraCount > 0 && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-400">
                +{extraCount}
              </span>
            )}
          </div>
        )}

        {/* Footer: date + actions */}
        <div className="flex items-center justify-between mt-2">
          <span className="text-xs text-gray-400">
            {formatDate(data.createdAt)}
          </span>

          {/* Hover actions */}
          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              onClick={(e) => { e.stopPropagation(); handleViewDetail() }}
              className="text-xs px-2 py-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100
                rounded-lg transition-colors"
              title="查看详情"
            >
              查看详情
            </button>
            {!flashcardId && (
              <button
                onClick={handleConvertToFlashcard}
                {...flashcardPress.handlers}
                style={flashcardPress.style}
                className="text-xs px-2 py-1 text-primary hover:bg-primary/5 rounded-lg transition-colors"
                title="转为闪卡"
              >
                转闪卡
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); handleDelete() }}
              {...deletePress.handlers}
              style={deletePress.style}
              className="text-xs px-2 py-1 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
              title="删除"
            >
              🗑️
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="删除错题"
        message={`确定要删除这道错题吗？\n\n"${truncate(data.questionText, 50)}"\n\n此操作不可撤销。`}
        danger
        onConfirm={confirmDelete}
        onCancel={() => setConfirmOpen(false)}
      />
    </>
  )
}
