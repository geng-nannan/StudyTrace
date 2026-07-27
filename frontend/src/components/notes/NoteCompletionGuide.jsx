/**
 * NoteCompletionGuide — 笔记创建后的逐步完成指引
 *
 * 引导用户：关联知识点 → 生成闪卡 → 加入复习
 */

import { useState, useMemo } from 'react'
import { CheckCircle, Spinner, ArrowRight, Check, Plus } from '@phosphor-icons/react'

const STEPS = [
  { key: 'content', label: '写下内容' },
  { key: 'knowledge', label: '关联知识点' },
  { key: 'flashcards', label: '生成复习卡' },
  { key: 'review', label: '加入复习' },
]

/**
 * @param {Object} props
 * @param {string} props.noteId
 * @param {Array}  props.noteKnowledgePointIds
 * @param {Array}  props.allKnowledgePoints  - 所有可用知识点
 * @param {number} props.flashcardCount       - 已生成的闪卡数
 * @param {Function} props.onLinkKnowledge    - 关联知识点回调
 * @param {Function} props.onGenerateCards    - 生成闪卡回调 (count)
 * @param {Function} props.onDeleteCard       - 删除闪卡回调 (index)
 * @param {Function} props.onEditCard         - 编辑闪卡回调 (index, newFront, newBack)
 * @param {Function} props.onConfirmCards     - 确认加入复习回调
 * @param {Function} props.onNavigateReview   - 前往复习页回调
 */
export default function NoteCompletionGuide({
  noteId,
  noteKnowledgePointIds = [],
  allKnowledgePoints = [],
  flashcardCount = 0,
  generatedCards = [],
  onLinkKnowledge,
  onGenerateCards,
  onDeleteCard,
  onEditCard,
  onConfirmCards,
  onNavigateReview,
}) {
  const [generating, setGenerating] = useState(false)
  const [cardCount, setCardCount] = useState(3)
  const [showCardEditor, setShowCardEditor] = useState(false)
  const [editCards, setEditCards] = useState([])
  const [confirmed, setConfirmed] = useState(false)

  const hasKnowledge = noteKnowledgePointIds.length > 0
  const hasCards = flashcardCount > 0 || generatedCards.length > 0

  // Recommend knowledge points (top 3 by match heuristic)
  const recommendations = useMemo(() => {
    if (hasKnowledge) return []
    return allKnowledgePoints.slice(0, 3)
  }, [allKnowledgePoints, hasKnowledge])

  const currentStep = (() => {
    if (!hasKnowledge) return 2
    if (!hasCards) return 3
    return 4
  })()

  const handleGenerate = async () => {
    setGenerating(true)
    try {
      if (onGenerateCards) await onGenerateCards(cardCount)
    } finally {
      setGenerating(false)
    }
  }

  const handleConfirmCards = () => {
    setConfirmed(true)
    if (onConfirmCards) onConfirmCards()
  }

  return (
    <div className="space-y-4">
      {/* Step bar */}
      <div className="flex items-center gap-1">
        {STEPS.map((step, i) => {
          const idx = i + 1
          const done = idx < currentStep
          const active = idx === currentStep
          return (
            <div key={step.key} className="flex-1 flex items-center gap-1">
              <div className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium transition-colors ${
                done ? 'bg-green-100 text-green-700' :
                active ? 'bg-indigo-100 text-indigo-700' :
                'bg-gray-100 text-gray-400'
              }`}>
                {done ? <CheckCircle size={12} weight="fill" /> : <span>{idx}</span>}
                <span className={done || active ? '' : 'hidden sm:inline'}>{step.label}</span>
              </div>
              {i < STEPS.length - 1 && (
                <div className={`flex-1 h-px ${done ? 'bg-green-300' : 'bg-gray-200'}`} />
              )}
            </div>
          )
        })}
      </div>

      {/* Step 2: Link knowledge */}
      {!hasKnowledge && (
        <div className="bg-indigo-50 rounded-xl border border-indigo-200 p-5">
          <p className="text-sm font-semibold text-indigo-800 mb-1">
            把这篇笔记关联到知识点
          </p>
          <p className="text-xs text-indigo-600 mb-4">
            之后才能更准确地安排复习。
          </p>

          {recommendations.length > 0 && (
            <div className="space-y-2 mb-4">
              <p className="text-xs font-medium text-indigo-600">推荐知识点：</p>
              {recommendations.map((kp) => (
                <button
                  key={kp.id}
                  onClick={() => onLinkKnowledge?.(kp.id)}
                  className="w-full flex items-center gap-2 px-3 py-2 bg-white rounded-lg border border-indigo-200 text-sm text-indigo-700 hover:bg-indigo-50 transition-colors text-left"
                >
                  <Plus size={14} weight="bold" />
                  <span className="truncate">{kp.label || kp.name}</span>
                </button>
              ))}
            </div>
          )}

          <button
            onClick={() => {
              const el = document.querySelector('[data-knowledge-section]')
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }}
            className="text-sm text-indigo-700 hover:underline"
          >
            手动选择知识点 →
          </button>
        </div>
      )}

      {/* Step 3: Generate flashcards */}
      {hasKnowledge && !hasCards && !confirmed && (
        <div className="bg-amber-50 rounded-xl border border-amber-200 p-5">
          <p className="text-sm font-semibold text-amber-800 mb-1">
            把最需要记住的内容生成复习卡
          </p>
          <p className="text-xs text-amber-600 mb-4">
            将从这篇笔记中提取最需要记忆的 {cardCount} 个问题。
          </p>

          <div className="flex items-center gap-3 mb-4">
            <label className="text-xs text-gray-600">生成数量：</label>
            <select
              value={cardCount}
              onChange={(e) => setCardCount(Number(e.target.value))}
              className="text-sm border border-gray-200 rounded-lg px-2 py-1 bg-white"
            >
              <option value={3}>3 张（推荐）</option>
              <option value={5}>5 张</option>
              <option value={8}>8 张</option>
            </select>
          </div>

          <button
            onClick={handleGenerate}
            disabled={generating}
            className="px-4 py-2 bg-amber-600 text-white rounded-lg text-sm font-medium hover:bg-amber-700 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {generating ? <Spinner size={16} className="animate-spin" /> : null}
            {generating ? '生成中...' : '生成复习卡'}
          </button>
        </div>
      )}

      {/* Generated cards preview */}
      {generatedCards.length > 0 && !confirmed && (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <p className="text-sm font-semibold text-gray-700 mb-3">
            已生成 {generatedCards.length} 张复习卡
          </p>
          <div className="space-y-2 mb-4">
            {generatedCards.map((card, i) => (
              <div key={i} className="flex items-start gap-2 p-3 bg-gray-50 rounded-lg">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-gray-800 mb-1">问题 {i + 1}</p>
                  <p className="text-sm text-gray-700">{card.front || card.question}</p>
                  <p className="text-xs text-gray-400 mt-1 line-clamp-2">{card.back || card.answer}</p>
                </div>
                <button
                  onClick={() => onDeleteCard?.(i)}
                  className="text-xs text-red-500 hover:text-red-700 shrink-0 mt-1"
                >
                  删除
                </button>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              onClick={handleConfirmCards}
              className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition-colors"
            >
              确认加入复习
            </button>
            <button
              onClick={handleGenerate}
              disabled={generating}
              className="px-4 py-2 bg-white border border-gray-200 text-gray-600 rounded-lg text-sm hover:bg-gray-50 transition-colors"
            >
              重新生成
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Done → review */}
      {hasKnowledge && hasCards && confirmed && (
        <div className="bg-green-50 rounded-xl border border-green-200 p-5">
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle size={18} weight="fill" className="text-green-600" />
            <p className="text-sm font-semibold text-green-800">
              这篇笔记已进入复习流程
            </p>
          </div>
          <p className="text-xs text-green-600 mb-4">
            闪卡已加入今日复习队列，系统会自动安排复习时间。
          </p>
          <button
            onClick={onNavigateReview}
            className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition-colors"
          >
            查看今日复习
          </button>
        </div>
      )}
    </div>
  )
}
