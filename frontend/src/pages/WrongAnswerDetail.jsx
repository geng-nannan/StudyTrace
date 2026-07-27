import { useState, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useToast } from '../components/ToastProvider.jsx'
import { useApplePress } from '../utils/applePress.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'

const SUBJECT_ICONS = {
  语文: '📚', 数学: '🔢', 英语: '🌍', 物理: '⚡', 化学: '🧪',
  生物: '🧬', 历史: '📜', 地理: '🌏', 道法: '⚖️', 其他: '📌',
}

const TYPE_LABELS = {
  choice: '选择题',
  fill: '填空题',
  essay: '解答题',
}

function formatDate(isoString) {
  if (!isoString) return ''
  const d = new Date(isoString)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export default function WrongAnswerDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const toast = useToast()

  const wrongAnswer = useStore(s => s.wrongAnswers.find(w => w.id === id))
  const updateWrongAnswer = useStore(s => s.updateWrongAnswer)
  const deleteWrongAnswer = useStore(s => s.deleteWrongAnswer)
  const convertToFlashcard = useStore(s => s.convertToFlashcard)

  const [isEditing, setIsEditing] = useState(false)
  const [editData, setEditData] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [tagInput, setTagInput] = useState('')
  const [lightboxOpen, setLightboxOpen] = useState(false)

  const backBtn = useApplePress()

  // Not found
  if (!wrongAnswer) {
    return (
      <div className="p-6 max-w-2xl mx-auto text-center py-20">
        <p className="text-5xl mb-4">🔍</p>
        <p className="text-lg text-gray-600 font-medium mb-2">错题未找到</p>
        <p className="text-sm text-gray-400 mb-6">该错题可能已被删除</p>
        <button
          onClick={() => navigate('/wrong-answers')}
          className="px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90"
        >
          返回错题库
        </button>
      </div>
    )
  }

  const data = isEditing && editData ? editData : wrongAnswer
  const hasFlashcard = !!wrongAnswer.flashcardId

  const startEdit = () => {
    setEditData({ ...wrongAnswer })
    setIsEditing(true)
  }

  const cancelEdit = () => {
    setEditData(null)
    setIsEditing(false)
  }

  const saveEdit = () => {
    if (!editData) return
    updateWrongAnswer(wrongAnswer.id, editData)
    setIsEditing(false)
    setEditData(null)
    toast.success('修改已保存')
  }

  const handleDelete = () => {
    deleteWrongAnswer(wrongAnswer.id)
    toast.success('错题已删除')
    navigate('/wrong-answers')
  }

  const handleConvert = () => {
    if (hasFlashcard) {
      toast.info('已关联闪卡')
      return
    }
    const result = convertToFlashcard(wrongAnswer.id)
    if (result) {
      toast.success('已转为闪卡 ✅')
    } else {
      toast.error('转换失败')
    }
  }

  const addTag = useCallback(() => {
    const tag = tagInput.trim()
    if (!tag) return
    const currentTags = isEditing ? (editData?.tags || []) : wrongAnswer.tags
    if (currentTags.includes(tag)) {
      toast.info('标签已存在')
      return
    }
    const newTags = [...currentTags, tag]
    if (isEditing && editData) {
      setEditData({ ...editData, tags: newTags })
    } else {
      updateWrongAnswer(wrongAnswer.id, { tags: newTags })
    }
    setTagInput('')
  }, [tagInput, isEditing, editData, wrongAnswer, updateWrongAnswer, toast])

  const removeTag = useCallback((tag) => {
    if (isEditing && editData) {
      setEditData({ ...editData, tags: (editData.tags || []).filter(t => t !== tag) })
    } else {
      const newTags = wrongAnswer.tags.filter(t => t !== tag)
      updateWrongAnswer(wrongAnswer.id, { tags: newTags })
    }
  }, [isEditing, editData, wrongAnswer, updateWrongAnswer])

  const updateField = (field, value) => {
    if (isEditing && editData) {
      setEditData({ ...editData, [field]: value })
    }
  }

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      {/* Back button */}
      <button
        onClick={() => navigate(-1)}
        {...backBtn.handlers}
        style={backBtn.style}
        className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 transition-colors"
      >
        ← 返回错题库
      </button>

      {/* Meta info bar */}
      <div className="flex items-center flex-wrap gap-3">
        <span className="text-2xl">{SUBJECT_ICONS[data.subject] || '📌'}</span>
        <h1 className="text-xl font-bold text-gray-800">
          {data.subject || '未分类'}
        </h1>
        <span className="text-sm px-3 py-1 rounded-full bg-gray-100 text-gray-600">
          {TYPE_LABELS[data.questionType] || '未知题型'}
        </span>
        <span className={`text-sm font-medium ${data.isCorrect ? 'text-green-600' : 'text-red-500'}`}>
          {data.isCorrect ? '✅ 回答正确' : '❌ 回答错误'}
        </span>
        {!data.reviewed && (
          <span className="text-sm px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 font-medium">
            ⚠️ 待确认
          </span>
        )}
        <span className="text-sm text-gray-400 ml-auto">
          {formatDate(data.createdAt)}
        </span>
      </div>

      {/* Question section */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-gray-400 uppercase mb-2">题目</h3>
          {isEditing ? (
            <textarea
              value={editData?.questionText || ''}
              onChange={e => updateField('questionText', e.target.value)}
              rows={3}
              className="w-full px-4 py-3 border border-gray-300 rounded-xl text-sm focus:ring-2
                focus:ring-primary/20 focus:border-primary outline-none resize-none"
            />
          ) : (
            <p className="text-gray-800 leading-relaxed">
              {data.questionText || '(无题目内容)'}
            </p>
          )}
        </div>

        {/* Options */}
        {data.questionType === 'choice' && data.options && data.options.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {data.options.map((opt, i) => (
              <span
                key={i}
                className={`text-sm px-3 py-1.5 rounded-lg border ${
                  opt.includes(data.correctAnswer)
                    ? 'border-green-300 bg-green-50 text-green-700'
                    : opt.includes(data.studentAnswer) && !data.isCorrect
                    ? 'border-red-300 bg-red-50 text-red-700'
                    : 'border-gray-200 bg-gray-50 text-gray-600'
                }`}
              >
                {opt}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Answer comparison */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h3 className="text-sm font-semibold text-gray-400 uppercase mb-3">答案对比</h3>
        <div className="grid grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-red-50 border border-red-200">
            <p className="text-xs text-red-400 font-medium mb-1">❌ 学生答案</p>
            {isEditing ? (
              <input
                value={editData?.studentAnswer || ''}
                onChange={e => updateField('studentAnswer', e.target.value)}
                className="w-full px-3 py-2 border border-red-200 rounded-lg text-sm bg-white
                  focus:ring-2 focus:ring-red-200 focus:border-red-300 outline-none"
              />
            ) : (
              <p className="text-red-700 font-medium">{data.studentAnswer || '(未填写)'}</p>
            )}
          </div>
          <div className="p-4 rounded-xl bg-green-50 border border-green-200">
            <p className="text-xs text-green-400 font-medium mb-1">✅ 正确答案</p>
            {isEditing ? (
              <input
                value={editData?.correctAnswer || ''}
                onChange={e => updateField('correctAnswer', e.target.value)}
                className="w-full px-3 py-2 border border-green-200 rounded-lg text-sm bg-white
                  focus:ring-2 focus:ring-green-200 focus:border-green-300 outline-none"
              />
            ) : (
              <p className="text-green-700 font-medium">{data.correctAnswer || '(未填写)'}</p>
            )}
          </div>
        </div>
      </div>

      {/* Explanation */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h3 className="text-sm font-semibold text-gray-400 uppercase mb-2">AI 解析</h3>
        {isEditing ? (
          <textarea
            value={editData?.explanation || ''}
            onChange={e => updateField('explanation', e.target.value)}
            rows={4}
            className="w-full px-4 py-3 border border-gray-300 rounded-xl text-sm focus:ring-2
              focus:ring-primary/20 focus:border-primary outline-none resize-none"
          />
        ) : (
          <p className="text-gray-700 leading-relaxed">
            {data.explanation || '暂无解析'}
          </p>
        )}
      </div>

      {/* Phase 4: 错题归因分析 */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h3 className="text-sm font-semibold text-gray-400 uppercase mb-3">🔍 错题归因</h3>
        <p className="text-xs text-gray-400 mb-3">标注错误类型，获取针对性改进建议</p>
        <div className="flex flex-wrap gap-2">
          {[
            { key: 'concept', label: '🧠 概念误解', desc: '没有理解核心概念' },
            { key: 'calculation', label: '🔢 计算失误', desc: '计算过程出错' },
            { key: 'reading', label: '👀 审题不清', desc: '没看清题目要求' },
            { key: 'forgetting', label: '💭 遗忘', desc: '学过但忘记了' },
          ].map(t => (
            <button
              key={t.key}
              onClick={() => {
                if (!isEditing) return
                const store = useStore.getState()
                if (store.classifyError) store.classifyError(data.id, t.key)
              }}
              disabled={!isEditing}
              className={`px-3 py-2 rounded-xl text-xs transition-all ${
                data.errorType === t.key
                  ? 'bg-primary/10 text-primary border-2 border-primary'
                  : 'bg-gray-50 text-gray-600 border-2 border-transparent hover:bg-gray-100'
              } ${!isEditing ? 'opacity-70 cursor-default' : 'cursor-pointer'}`}
              title={t.desc}
            >
              {t.label}
            </button>
          ))}
        </div>
        {/* 归因建议 */}
        {data.errorType && (
          <div className="mt-3 p-3 bg-amber-50 rounded-lg border border-amber-100 text-xs text-amber-700">
            {data.errorType === 'concept' && '💡 建议：用费曼学习法向自己解释这个概念，直到能用简单的话说清楚。'}
            {data.errorType === 'calculation' && '💡 建议：多做同类计算练习，建立检查习惯。每做完一题快速验算。'}
            {data.errorType === 'reading' && '💡 建议：做题前先用笔划出题目中的关键词和条件。'}
            {data.errorType === 'forgetting' && '💡 建议：将这道题转为闪卡，缩短复习间隔。睡前快速回顾一次。'}
          </div>
        )}
      </div>

      {/* Tags */}
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <h3 className="text-sm font-semibold text-gray-400 uppercase mb-3">标签</h3>
        <div className="flex flex-wrap gap-2 mb-3">
          {(isEditing ? (editData?.tags || []) : data.tags).map((tag, i) => (
            <span
              key={i}
              className="inline-flex items-center gap-1 text-sm px-3 py-1 rounded-full
                bg-blue-50 text-blue-700 border border-blue-200"
            >
              {tag}
              <button
                onClick={() => removeTag(tag)}
                className="text-blue-400 hover:text-blue-600 ml-0.5"
              >
                ✕
              </button>
            </span>
          ))}
          {(isEditing ? (editData?.tags || []) : data.tags).length === 0 && (
            <span className="text-sm text-gray-400">暂无标签</span>
          )}
        </div>
        <div className="flex gap-2">
          <input
            value={tagInput}
            onChange={e => setTagInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && addTag()}
            placeholder="输入标签名，回车添加"
            className="flex-1 px-4 py-2 border border-gray-300 rounded-xl text-sm focus:ring-2
              focus:ring-primary/20 focus:border-primary outline-none"
          />
          <button
            onClick={addTag}
            className="px-4 py-2 text-sm bg-gray-100 text-gray-600 rounded-xl hover:bg-gray-200
              transition-colors"
          >
            添加
          </button>
        </div>
      </div>

      {/* Flashcard association */}
      {hasFlashcard && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-xl">🃏</span>
            <div>
              <p className="text-sm font-medium text-blue-700">已关联闪卡</p>
              <p className="text-xs text-blue-500">可在闪卡页面查看和复习</p>
            </div>
          </div>
          <button
            onClick={() => navigate(`/flashcards`)}
            className="px-4 py-2 text-sm bg-blue-500 text-white rounded-xl hover:bg-blue-600
              transition-colors"
          >
            查看闪卡
          </button>
        </div>
      )}

      {/* Confidence bar */}
      <div className="flex items-center gap-3 text-sm text-gray-500">
        <span>AI 置信度</span>
        <div className="flex-1 h-2 bg-gray-200 rounded-full overflow-hidden max-w-[200px]">
          <div
            className={`h-full rounded-full ${
              (data.confidence ?? 1) >= 0.8 ? 'bg-green-400' :
              (data.confidence ?? 1) >= 0.6 ? 'bg-yellow-400' : 'bg-orange-400'
            }`}
            style={{ width: `${((data.confidence ?? 1) * 100).toFixed(0)}%` }}
          />
        </div>
        <span>{((data.confidence ?? 1) * 100).toFixed(0)}%</span>
      </div>

      {/* Bottom action bar */}
      <div className="flex items-center justify-between pt-4 border-t border-gray-200">
        <button
          onClick={() => setConfirmDelete(true)}
          className="px-4 py-2 text-sm text-red-500 hover:bg-red-50 rounded-xl transition-colors"
        >
          🗑️ 删除
        </button>
        <div className="flex gap-3">
          {isEditing ? (
            <>
              <button
                onClick={cancelEdit}
                className="px-5 py-2.5 text-sm text-gray-600 hover:bg-gray-100 rounded-xl
                  transition-colors"
              >
                取消
              </button>
              <button
                onClick={saveEdit}
                className="px-5 py-2.5 text-sm font-medium bg-primary text-white rounded-xl
                  hover:bg-primary/90 transition-all shadow-sm"
              >
                💾 保存修改
              </button>
            </>
          ) : (
            <>
              <button
                onClick={startEdit}
                className="px-5 py-2.5 text-sm text-gray-600 hover:bg-gray-100 rounded-xl
                  transition-colors"
              >
                ✎ 编辑
              </button>
              {!hasFlashcard && (
                <button
                  onClick={handleConvert}
                  className="px-5 py-2.5 text-sm font-medium bg-primary text-white rounded-xl
                    hover:bg-primary/90 transition-all shadow-sm"
                >
                  🃏 转为闪卡
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Delete confirmation */}
      <ConfirmDialog
        open={confirmDelete}
        title="删除错题"
        message={`确定要删除这道错题吗？\n\n"${(data.questionText || '').slice(0, 50)}"\n\n此操作不可撤销。`}
        danger
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  )
}
