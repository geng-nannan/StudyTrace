import { useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { useToast } from '../ToastProvider.jsx'
import { useApplePress } from '../../utils/applePress.js'
import ConfirmDialog from '../ConfirmDialog.jsx'
import CuteIcon from '../CuteIcon.jsx'
import { useState } from 'react'
import { formatDate } from '../../utils/format.js'

// 存 CuteIcon 名而非 emoji——与 components/review/ReviewQueueItem.jsx 的既有惯例一致。
const SUBJECT_ICONS = {
  语文: 'subjectChinese', 数学: 'subjectMath', 英语: 'subjectEnglish', 物理: 'subjectPhysics',
  化学: 'subjectChemistry', 生物: 'subjectBiology', 历史: 'subjectHistory', 地理: 'subjectGeography',
  道法: 'subjectPolitics', 其他: 'subjectOther',
}

const TYPE_LABELS = {
  choice: '选择题',
  fill: '填空题',
  essay: '解答题',
}

const TYPE_ICONS = {
  choice: 'typeChoice',
  fill: 'typeFill',
  essay: 'typeEssay',
}

function truncate(text, maxLen = 60) {
  if (!text) return ''
  return text.length > maxLen ? text.slice(0, maxLen) + '...' : text
}

export default function WrongAnswerCard({ data, onDelete }) {
  const navigate = useNavigate()
  const toast = useToast()
  const deleteWrongAnswer = useStore(s => s.deleteWrongAnswer)

  const [confirmOpen, setConfirmOpen] = useState(false)
  const cardPress = useApplePress({ spring: true })
  const deletePress = useApplePress()

  const handleViewDetail = () => {
    navigate(`/wrong-answers/${data.id}`)
  }

  const handleDelete = () => {
    setConfirmOpen(true)
  }

  const confirmDelete = async () => {
    const result = await deleteWrongAnswer(data.id)
    if (!result?.ok) {
      toast.error(result?.error || '删除失败，记录已保留')
      return
    }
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
        {/* 待复习 / 已掌握 标记 */}
        {!data.reviewed ? (
          <div className="absolute -top-2 -right-2 z-10">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium
              bg-orange-100 text-orange-700 rounded-full border border-orange-200 shadow-sm">
              ⚠️ 待复习
            </span>
          </div>
        ) : data.graduated ? (
          <div className="absolute -top-2 -right-2 z-10">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium
              bg-green-100 text-green-700 rounded-full border border-green-200 shadow-sm">
              ✅ 已掌握
            </span>
          </div>
        ) : null}

        {/* Header: subject + type + correctness */}
        <div className="flex items-center gap-2 mb-2">
          <span className="text-lg" title={data.subject}>
            <CuteIcon name={SUBJECT_ICONS[data.subject] || 'subjectOther'} size={18} />
          </span>
          <span className="text-xs font-medium text-gray-500">
            {data.subject || '未分类'}
          </span>
          <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 inline-flex items-center gap-1">
            <CuteIcon name={TYPE_ICONS[data.questionType] || 'typeChoice'} size={12} />
            {TYPE_LABELS[data.questionType] || '未知题型'}
          </span>
          {data.questionType === 'essay' && data.maxScore ? (
            (data.gradingFailed || data.score == null) ? (
              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200"
                title="AI 本次未给出评分，可进入详情页手动判定">
                ⏳ 评分未完成
              </span>
            ) : (
              <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                data.verdict === 'full'
                  ? 'bg-green-100 text-green-700'
                  : data.verdict === 'partial'
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-red-100 text-red-600'
              }`}>
                {data.score}/{data.maxScore} 分
              </span>
            )
          ) : (
            <span className={`text-sm ${data.isCorrect ? 'text-green-500' : 'text-red-500'}`}>
              {data.isCorrect ? '✅' : '❌'}
            </span>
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
              <span key={i} className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-600">{tag}</span>
            ))}
            {extraCount > 0 && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-400">+{extraCount}</span>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between mt-2">
          <span className="text-xs text-gray-400">{formatDate(data.createdAt)}</span>

          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button onClick={(e) => { e.stopPropagation(); handleViewDetail() }}
              className="text-xs px-2 py-1 text-gray-500 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors">
              查看详情
            </button>
            <button onClick={(e) => { e.stopPropagation(); handleDelete() }}
              {...deletePress.handlers}
              style={deletePress.style}
              aria-label="删除错题"
              className="text-xs px-2 py-1 text-red-500 hover:bg-red-50 rounded-lg transition-colors">
              <CuteIcon name="trash" size={15} decorative={false} />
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
