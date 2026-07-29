/**
 * Review — 单任务复习页面
 *
 * 使用 sessionStorage 保存在整个复习过程中的固定队列快照，
 * 不受 store 实时变化影响，完成后或过期自动清除。
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { buildReviewQueue } from '../services/reviewQueue.js'
import { createSession, completeItem, getCurrentItem, restoreSession, saveSession, clearSession, isSessionComplete } from '../services/reviewSession.js'
import useGuidance from '../hooks/useGuidance.js'
import WhyRecommended from '../components/guidance/WhyRecommended.jsx'
import PageGuide from '../components/guidance/PageGuide.jsx'
import GuidedEmptyState from '../components/guidance/GuidedEmptyState.jsx'

// ─── Component ─────────────────────────────────────────────────

export default function Review() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const { shouldShowPageGuide, dismissPageGuide } = useGuidance()

  // Store data
  const flashcards = useStore((s) => s.flashcards)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const bktParams = useStore((s) => s.bktParams)
  const graphNodes = useStore((s) => s.graphNodes)
  const studyTasks = useStore((s) => s.studyTasks || [])
  const exams = useStore((s) => s.exams)
  const processReview = useStore((s) => s.processReview)
  const submitWrongAnswerReview = useStore((s) => s.submitWrongAnswerReview)

  // URL params
  const urlType = searchParams.get('type')
  const urlId = searchParams.get('id')
  const urlSessionId = searchParams.get('sessionId')
  const urlReturnFrom = searchParams.get('returnFrom')
  const urlItemId = searchParams.get('itemId')

  // Build live queue (for initial snapshot only)
  const queueItems = useMemo(() => buildReviewQueue({
    flashcards, wrongAnswers, bktParams, graphNodes,
    plannerTasks: studyTasks, exams,
  }), [flashcards, wrongAnswers, bktParams, graphNodes, studyTasks, exams])

  // Resolve queue respecting URL params
  const resolvedQueue = useMemo(() => {
    if (urlType && urlId) {
      const matched = queueItems.filter(i => i.sourceType === urlType && i.sourceId === urlId)
      if (matched.length > 0) return matched
    }
    return queueItems
  }, [queueItems, urlType, urlId])

  // ── Session state ──
  const [session, setSession] = useState(() => {
    // 构造有效 source 集合：排除已删除/已掌握的错题
    const state = useStore.getState()
    const validSourceIds = new Set()
    // 所有闪卡都是有效 source
    const allFcs = state.flashcards || []
    allFcs.forEach(c => validSourceIds.add(`flashcard:${c.id}`))
    // 有效错题（非 mastered/archived）
    const allWAs = state.wrongAnswers || []
    allWAs.forEach(w => {
      if (w.mastered || w.graduated || w.archived) return
      validSourceIds.add(`wrongAnswer:${w.id}`)
    })
    const existing = restoreSession(validSourceIds)
    // If returning from wrong-answer with matching sessionId, restore
    if (existing && urlSessionId && existing.sessionId === urlSessionId) {
      return existing
    }
    return null
  })

  const [showAnswer, setShowAnswer] = useState(false)
  const initializedRef = useRef(false)
  useEffect(() => {
    if (initializedRef.current) return
    if (resolvedQueue.length === 0) return
    // If we already have a session from URL restore, skip init
    if (session && urlSessionId && session.sessionId === urlSessionId) {
      initializedRef.current = true
      return
    }
    // Create new session
    const newSession = createSession(resolvedQueue)
    saveSession(newSession)
    setSession(newSession)
    initializedRef.current = true
  }, [resolvedQueue, session, urlSessionId])

  // Persist session on changes
  useEffect(() => {
    if (session) saveSession(session)
  }, [session])

  // ── Derived state ──
  const currentItem = useMemo(() => {
    if (!session) return null
    return session.items.find(i => i.id === session.currentItemId) || null
  }, [session])

  const completedCount = session?.completedIds?.length || 0
  const totalCount = session?.items?.length || 0
  const remainingCount = totalCount - completedCount
  const sessionComplete = isSessionComplete(session)

  // After returning from wrong-answer retest, advance to next item
  useEffect(() => {
    if (!urlReturnFrom || !session || !urlSessionId) return
    if (urlReturnFrom === 'wrong-answer' && urlSessionId === session.sessionId) {
      // Complete the item specified by urlItemId (must belong to this session)
      if (urlItemId) {
        setSession(prev => completeItem(prev, urlItemId))
      }
      // Clean URL params
      setSearchParams({}, { replace: true })
    }
  }, [urlReturnFrom, urlSessionId, urlItemId, session, setSearchParams])

  // ── Handlers ──

  // ── Wrong answer review state ──
  const [waAnswer, setWaAnswer] = useState('')
  const [waSubmitting, setWaSubmitting] = useState(false)
  const [waError, setWaError] = useState(null)

  const handleRate = useCallback((rating) => {
    if (!currentItem || currentItem.sourceType !== 'flashcard') return
    const card = flashcards.find(c => c.id === currentItem.sourceId)
    if (!card) return
    processReview(card.id, rating)
    setSession(prev => completeItem(prev, currentItem.id))
    setShowAnswer(false)
  }, [currentItem, flashcards, processReview])

  const handleWAReview = useCallback(async (rating) => {
    if (!currentItem || currentItem.sourceType !== 'wrongAnswer') return
    if (!waAnswer.trim()) { setWaError('请先输入你的答案'); return }
    setWaSubmitting(true)
    setWaError(null)
    const result = submitWrongAnswerReview({
      wrongAnswerId: currentItem.sourceId,
      answerText: waAnswer,
      rating,
      reviewedAt: new Date().toISOString(),
      sessionId: session?.sessionId,
      itemId: currentItem.id,
    })
    if (result.success) {
      setWaAnswer('')
      setSession(prev => completeItem(prev, currentItem.id))
    } else {
      setWaError(result.error || '提交失败，请重试')
    }
    setWaSubmitting(false)
  }, [currentItem, waAnswer, session, submitWrongAnswerReview])

  const handlePause = useCallback(() => {
    navigate('/dashboard')
  }, [navigate])

  // ── Stats for completion ──
  const sessionStats = useMemo(() => {
    return { completed: completedCount, remaining: remainingCount, total: totalCount }
  }, [completedCount, remainingCount, totalCount])

  // ── Render ──

  // No queue at all
  if (totalCount === 0 && !sessionComplete) {
    return (
      <div className="p-8 max-w-xl mx-auto">
        {shouldShowPageGuide('review') && (
          <PageGuide title="📖 今日复习页面" description="系统自动聚合所有待复习内容，一次只专注一项"
            steps={['专注当前任务', '诚实评分', '自动进入下一项']}
            onDismiss={() => dismissPageGuide('review')} />
        )}
        <GuidedEmptyState title="今天的复习已经完成"
          description="没有到期内容。可以录入一道新错题，或整理一篇新笔记。"
          primaryAction={{ label: '扫描错题', onClick: () => navigate('/wrong-answers?capture=scan') }}
          secondaryAction={{ label: '新建笔记', onClick: () => navigate('/notes?action=new') }} />
      </div>
    )
  }

  // Session complete summary
  if (sessionComplete) {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-2xl border border-green-200 p-8 text-center">
          <p className="text-4xl mb-3">🎉</p>
          <h2 className="text-xl font-bold text-gray-800 mb-4">本轮复习完成</h2>
          <div className="mb-6">
            <p className="text-2xl font-bold text-green-600">{sessionStats.completed}</p>
            <p className="text-xs text-gray-500">已完成 / 共 {sessionStats.total} 项</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button onClick={() => { clearSession(); navigate('/dashboard') }}
              className="px-5 py-2.5 bg-green-600 text-white rounded-xl font-medium hover:bg-green-700 transition-colors text-sm">
              返回今日学习
            </button>
            <button onClick={() => { clearSession(); navigate('/notes?action=new') }}
              className="px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl font-medium hover:bg-gray-50 transition-colors text-sm">
              继续整理新知识
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Session not yet initialized
  if (!session || !currentItem) {
    return (
      <div className="p-8 max-w-xl mx-auto text-center">
        <p className="text-gray-500 text-sm">正在准备复习...</p>
      </div>
    )
  }

  // Wrong answer → inline review form with answer + rating
  if (currentItem.sourceType === 'wrongAnswer') {
    const wa = wrongAnswers.find(w => w.id === currentItem.sourceId)
    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-6">
          <p className="text-sm text-gray-400 mb-1">错题订正</p>
          <p className="text-base font-semibold text-gray-800 mb-4">{wa?.questionText || currentItem.title}</p>
          {wa?.correctAnswer && (
            <div className="mb-4 p-3 bg-green-50 rounded-lg border border-green-200">
              <p className="text-xs text-gray-500 mb-1">正确答案</p>
              <p className="text-sm text-green-800">{wa.correctAnswer}</p>
            </div>
          )}
          <textarea value={waAnswer} onChange={e => setWaAnswer(e.target.value)}
            placeholder="写下你的答案..."
            rows={3}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none mb-4"
          />
          {waError && <p className="text-xs text-red-500 mb-3">{waError}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={() => handleWAReview('again')} disabled={waSubmitting}
              className="flex-1 px-4 py-2.5 bg-red-500 text-white rounded-lg text-sm font-medium hover:bg-red-600 transition-colors disabled:opacity-50">
              再来一次
            </button>
            <button onClick={() => handleWAReview('hard')} disabled={waSubmitting}
              className="flex-1 px-4 py-2.5 bg-amber-500 text-white rounded-lg text-sm font-medium hover:bg-amber-600 transition-colors disabled:opacity-50">
              有点难
            </button>
            <button onClick={() => handleWAReview('good')} disabled={waSubmitting}
              className="flex-1 px-4 py-2.5 bg-green-500 text-white rounded-lg text-sm font-medium hover:bg-green-600 transition-colors disabled:opacity-50">
              掌握了
            </button>
          </div>
          <div className="mt-3 text-center">
            <button onClick={handlePause} className="text-xs text-gray-400 hover:text-gray-600">暂停</button>
          </div>
        </div>
      </div>
    )
  }

  // Knowledge task
  if (currentItem.sourceType === 'weakKnowledge' || currentItem.sourceType === 'staleKnowledge') {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-gray-500">第 {completedCount + 1} / {totalCount} 项</span>
            <button onClick={handlePause} className="text-xs text-gray-400 hover:text-gray-600">退出</button>
          </div>
          <h2 className="text-lg font-bold text-gray-800 mb-1">{currentItem.title}</h2>
          <div className="mb-4">
            <WhyRecommended
              reasonKey={currentItem.sourceType === 'staleKnowledge' ? 'staleKnowledge' : 'lowMastery'}
              detail={currentItem.reason || '掌握度偏低或长期未复习'} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => navigate('/notes')}
              className="px-4 py-2 bg-indigo-50 text-indigo-700 rounded-lg text-sm font-medium hover:bg-indigo-100 transition-colors">
              查看相关笔记
            </button>
            <button onClick={() => navigate('/wrong-answers')}
              className="px-4 py-2 bg-rose-50 text-rose-700 rounded-lg text-sm font-medium hover:bg-rose-100 transition-colors">
              查看相关错题
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Flashcard
  if (currentItem.sourceType === 'flashcard') {
    const card = flashcards.find(c => c.id === currentItem.sourceId)
    if (!card) {
      return (
        <div className="p-8 max-w-xl mx-auto text-center">
          <p className="text-gray-500">闪卡数据未找到</p>
          <button onClick={() => navigate('/dashboard')} className="mt-4 text-primary hover:underline">返回今日学习</button>
        </div>
      )
    }

    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-6 shadow-sm">
          {/* Progress header */}
          <div className="flex items-center justify-between mb-6">
            <span className="text-xs text-gray-500">第 {completedCount + 1} / {totalCount} 项</span>
            <div className="flex items-center gap-2">
              <WhyRecommended reasonKey={currentItem.reason?.includes('逾期') ? 'overdue' : 'dueToday'} detail={currentItem.reason} />
              <button onClick={handlePause} className="text-xs text-gray-400 hover:text-gray-600">退出</button>
            </div>
          </div>

          {/* Card front */}
          <div className="mb-6">
            <p className="text-xs text-gray-400 font-medium mb-2">题目</p>
            <p className="text-lg text-gray-800 leading-relaxed">{card.front}</p>
          </div>

          {/* Self-answer area */}
          {!showAnswer && (
            <div className="mb-6">
              <p className="text-xs text-gray-400 font-medium mb-2">你的回答</p>
              <textarea autoFocus placeholder="先自己想想答案..." rows={3}
                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); setShowAnswer(true) } }} />
              <div className="flex justify-end mt-2">
                <button onClick={() => setShowAnswer(true)}
                  className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors">
                  查看答案
                </button>
              </div>
            </div>
          )}

          {/* Card back & 3-tier rating */}
          {showAnswer && (
            <>
              <div className="mb-6 p-4 bg-gray-50 rounded-xl border border-gray-100">
                <p className="text-xs text-gray-400 font-medium mb-2">答案</p>
                <p className="text-base text-gray-800 leading-relaxed">{card.back}</p>
              </div>
              {card.explanation && (
                <div className="mb-4 p-3 bg-blue-50 rounded-lg border border-blue-100">
                  <p className="text-xs text-blue-500 font-medium mb-1">解析</p>
                  <p className="text-sm text-gray-600">{card.explanation}</p>
                </div>
              )}
              <p className="text-xs text-gray-500 mb-3">这次答得怎么样？</p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { rating: 1, label: '没记住', color: 'border-red-200 hover:bg-red-50 text-red-700', kbd: '1' },
                  { rating: 2, label: '有点模糊', color: 'border-orange-200 hover:bg-orange-50 text-orange-700', kbd: '2' },
                  { rating: 3, label: '记住了', color: 'border-green-200 hover:bg-green-50 text-green-700', kbd: '3' },
                ].map(btn => (
                  <button key={btn.rating} onClick={() => handleRate(btn.rating)}
                    className={`px-4 py-3 rounded-xl border text-sm font-medium transition-colors ${btn.color} text-center`}>
                    <p className="font-semibold">{btn.label}</p>
                    <p className="text-xs text-gray-400 mt-1 opacity-60">快捷键 {btn.kbd}</p>
                  </button>
                ))}
              </div>
              <div className="mt-4 text-center">
                <button onClick={handlePause}
                  className="text-xs text-gray-400 hover:text-gray-600 transition-colors">
                  暂停本轮
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  // Fallback
  return (
    <div className="p-8 max-w-xl mx-auto">
      <GuidedEmptyState title="今天的复习已经完成"
        description="没有到期内容。可以录入一道新错题，或整理一篇新笔记。"
        primaryAction={{ label: '扫描错题', onClick: () => navigate('/wrong-answers?capture=scan') }}
        secondaryAction={{ label: '新建笔记', onClick: () => navigate('/notes?action=new') }} />
    </div>
  )
}
