/**
 * NoteCompletionGuide — 笔记创建后的完成指引
 *
 * 明确三态：
 * - hasPersistedCards：Store/DB 中已经保存的卡片
 * - hasDrafts：本次AI生成但尚未确认的草稿
 * - confirmed：确认成功
 */
import { useState, useMemo, useRef, useCallback } from 'react'
import { CheckCircle } from '@phosphor-icons/react/dist/icons/CheckCircle'
import { Plus } from '@phosphor-icons/react/dist/icons/Plus'

export default function NoteCompletionGuide({
  noteKnowledgePointIds = [],
  allKnowledgePoints = [],
  flashcardCount = 0,
  generatedCards = [],
  onLinkKnowledge,
  onGenerateCards,
  onConfirmCards,
  onSkipDraft,
  onNavigateReview,
}) {
  const [generating, setGenerating] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [knowledgeSkipped, setKnowledgeSkipped] = useState(false)
  const confirmingRef = useRef(false)

  const hasKnowledge = noteKnowledgePointIds.length > 0
  const hasDrafts = generatedCards.length > 0 && !confirmed
  const hasPersistedCards = flashcardCount > 0
  // 草稿来源：AI 结果与「AI 失败后本地兜底草稿」必须在界面上可区分
  const isLocalFallback = generatedCards.some(c => c?._source === 'local-fallback')
  const noteTruncated = generatedCards.some(c => c?._noteTruncated === true)

  const recommendations = useMemo(() => {
    if (hasKnowledge) return []
    return allKnowledgePoints.slice(0, 3)
  }, [allKnowledgePoints, hasKnowledge])

  const currentStep = (() => {
    if (!hasKnowledge && !knowledgeSkipped) return 'knowledge'
    if (!hasPersistedCards && hasDrafts) return 'review'
    if (hasPersistedCards || confirmed) return 'done'
    if (!hasDrafts && !hasPersistedCards) return 'review'
    return 'done'
  })()

  const handleGenerate = async () => {
    setGenerating(true)
    try {
      if (onGenerateCards) await onGenerateCards(3)
    } finally {
      setGenerating(false)
    }
  }

  const handleConfirmCards = useCallback(async () => {
    // 同步锁：防止双击
    if (confirmingRef.current) return
    confirmingRef.current = true
    setConfirming(true)
    try {
      const saved = await onConfirmCards()
      if (saved && saved.length > 0) {
        setConfirmed(true)
      }
      // 失败时草稿保留，允许重试
    } finally {
      confirmingRef.current = false
      setConfirming(false)
    }
  }, [onConfirmCards])

  // ── Step 1: 关联知识点 ──
  if (currentStep === 'knowledge') {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        <p className="text-sm font-semibold text-gray-800 mb-1">
          建议关联知识点
        </p>
        <p className="text-xs text-gray-500 mb-4">
          关联后系统能更准确地安排复习。
        </p>

        {recommendations.length > 0 && (
          <div className="space-y-2 mb-4">
            {recommendations.map((kp) => (
              <button
                key={kp.id}
                onClick={() => onLinkKnowledge?.(kp.id)}
                className="w-full flex items-center gap-2 px-3 py-2 bg-indigo-50 rounded-lg border border-indigo-200 text-sm text-indigo-700 hover:bg-indigo-100 transition-colors text-left"
              >
                <Plus size={14} weight="bold" />
                <span className="truncate">{kp.label || kp.name}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-3">
          {recommendations.length > 0 && (
            <button
              onClick={() => onLinkKnowledge?.(recommendations[0].id)}
              className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              确认
            </button>
          )}
          <button
            onClick={() => {
              const el = document.querySelector('[data-knowledge-section]')
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
            }}
            className="text-sm text-gray-500 hover:text-gray-700 hover:underline transition-colors"
          >
            手动选择
          </button>
          <button
            onClick={() => setKnowledgeSkipped(true)}
            className="text-xs text-gray-400 hover:text-gray-600 ml-auto"
          >
            跳过
          </button>
        </div>
      </div>
    )
  }

  // ── Step 2: 加入复习 ──
  if (currentStep === 'review') {
    return (
      <div className="bg-white rounded-xl border border-gray-200 p-5">
        {!hasDrafts && !generating && (
          <>
            <p className="text-sm font-semibold text-gray-800 mb-1">
              加入复习系统
            </p>
            <p className="text-xs text-gray-500 mb-2">
              系统从笔记中提取需要记忆的内容。
            </p>
            <p className="text-xs text-gray-400 mb-4 leading-relaxed">
              笔记正文会经本机后端发送给 DeepSeek 生成复习问题；失败时会改用本地草稿并在结果里标注。
              不想发送可以不点生成，或直接在闪卡页手动添加。
            </p>
            <button
              onClick={handleGenerate}
              className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
            >
              生成本周复习问题
            </button>
            <button
              onClick={onSkipDraft}
              disabled={confirming}
              className={`ml-2 text-xs ${confirming ? 'text-gray-300 cursor-not-allowed' : 'text-gray-400 hover:text-gray-600'}`}
            >
              暂时跳过
            </button>
          </>
        )}

        {generating && (
          <div className="flex items-center gap-2 text-sm text-gray-500">
            <span className="w-4 h-4 border-2 border-gray-300 border-t-primary rounded-full animate-spin" />
            正在生成复习问题...
          </div>
        )}

        {hasDrafts && (
          <div>
            {isLocalFallback && (
              <div className="mb-3 text-xs px-3 py-2 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 leading-relaxed">
                ⚠️ AI 生成失败，下面是按笔记前几行拼出的<b>本地草稿</b>，<b>不是 AI</b> 结果。
                可以稍后重试，或先确认加入、之后再手动修改。
              </div>
            )}
            {noteTruncated && (
              <p className="mb-3 text-xs text-amber-700">
                笔记较长，发送给 AI 的内容<b>已截断</b>（仅前 256KB）。
              </p>
            )}
            <p className="text-sm font-semibold text-gray-800 mb-1">
              已为这条知识生成 {generatedCards.length} 个复习问题
            </p>
            <div className="space-y-2 my-3">
              {generatedCards.map((card, i) => (
                <div key={i} className="p-3 bg-gray-50 rounded-lg">
                  <p className="text-xs text-gray-500 mb-1">问题 {i + 1}</p>
                  <p className="text-sm text-gray-800">{card.front || card.question}</p>
                  <p className="text-xs text-gray-400 mt-1">{card.back || card.answer}</p>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2 mt-4">
              <button
                onClick={handleConfirmCards}
                disabled={confirming}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  confirming
                    ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
                    : 'bg-green-600 text-white hover:bg-green-700'
                }`}
              >
                {confirming ? '正在加入…' : '确认加入复习'}
              </button>
              <button
                onClick={onSkipDraft}
                disabled={confirming}
                className={`text-xs ml-auto ${confirming ? 'text-gray-300 cursor-not-allowed' : 'text-gray-400 hover:text-gray-600'}`}
              >
                暂时跳过
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  // ── Done ──
  return (
    <div className="bg-green-50 rounded-xl border border-green-200 p-5">
      <div className="flex items-center gap-2 mb-2">
        <CheckCircle size={18} weight="fill" className="text-green-600" />
        <p className="text-sm font-semibold text-green-800">
          已加入今日学习系统
        </p>
      </div>
      <p className="text-xs text-green-600 mb-4">
        {hasPersistedCards ? `已有 ${flashcardCount} 张复习卡` : '系统已自动安排复习时间。'}
      </p>
      <button
        onClick={onNavigateReview}
        className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition-colors"
      >
        返回今日
      </button>
    </div>
  )
}
