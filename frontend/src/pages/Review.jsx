/**
 * Review — 单任务复习页面
 *
 * 一次只显示一个任务，自动进入下一项。
 * 闪卡：自答 → 查看答案 → 评分
 * 错题：跳转错题详情页完成真实重做
 * 知识点：显示原因 + 操作按钮
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { buildReviewQueue } from '../services/reviewQueue.js'
import useGuidance from '../hooks/useGuidance.js'
import PageGuide from '../components/guidance/PageGuide.jsx'
import GuidedEmptyState from '../components/guidance/GuidedEmptyState.jsx'
import WhyRecommended from '../components/guidance/WhyRecommended.jsx'
import ReviewQueue from '../components/review/ReviewQueue.jsx'
import ReviewQueueItem from '../components/review/ReviewQueueItem.jsx'

export default function Review() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { shouldShowPageGuide, dismissPageGuide } = useGuidance()

  // Store data
  const flashcards = useStore((s) => s.flashcards)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const bktParams = useStore((s) => s.bktParams)
  const graphNodes = useStore((s) => s.graphNodes)
  const studyTasks = useStore((s) => s.studyTasks || [])
  const exams = useStore((s) => s.exams)
  const processReview = useStore((s) => s.processReview)
  const getTodayPomodoroCount = useStore((s) => s.getTodayPomodoroCount)
  const getTodayFocusMinutes = useStore((s) => s.getTodayFocusMinutes)

  // Build queue
  const queueItems = useMemo(() => buildReviewQueue({
    flashcards,
    wrongAnswers,
    bktParams,
    graphNodes,
    plannerTasks: studyTasks,
    exams,
  }), [flashcards, wrongAnswers, bktParams, graphNodes, studyTasks, exams])

  // URL-specified item
  const urlType = searchParams.get('type')
  const urlId = searchParams.get('id')

  // Current index in queue
  const [currentIndex, setCurrentIndex] = useState(0)
  const [showAnswer, setShowAnswer] = useState(false)
  const [sessionResults, setSessionResults] = useState([])
  const [sessionComplete, setSessionComplete] = useState(false)
  const [paused, setPaused] = useState(false)
  const [statusMessage, setStatusMessage] = useState(null)

  // Resolve queue respecting URL params
  const resolvedQueue = useMemo(() => {
    if (urlType && urlId) {
      const matched = queueItems.filter(i => i.sourceType === urlType && i.sourceId === urlId)
      if (matched.length > 0) return matched
    }
    return queueItems
  }, [queueItems, urlType, urlId])

  const currentItem = resolvedQueue[currentIndex]
  const totalCount = resolvedQueue.length
  const isComplete = sessionComplete || (totalCount === 0)

  // Auto-complete status timer
  useEffect(() => {
    if (!statusMessage) return
    const timer = setTimeout(() => {
      setStatusMessage(null)
      // Auto-advance
      if (currentIndex < totalCount - 1) {
        setCurrentIndex(i => i + 1)
        setShowAnswer(false)
      } else {
        setSessionComplete(true)
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [statusMessage, currentIndex, totalCount])

  // ── Handlers ──

  const handleRate = useCallback((rating) => {
    if (!currentItem || currentItem.sourceType !== 'flashcard') return
    const card = flashcards.find(c => c.id === currentItem.sourceId)
    if (!card) return

    processReview(card.id, rating)
    setSessionResults(prev => [...prev, { id: card.id, rating, passed: rating >= 3 }])
    setStatusMessage('已记录，下次复习时间已更新。')
    setShowAnswer(false)
  }, [currentItem, flashcards, processReview])

  const handlePause = useCallback(() => {
    setPaused(true)
  }, [])

  const handleResume = useCallback(() => {
    setPaused(false)
  }, [])

  // Stats for completion
  const sessionStats = useMemo(() => {
    const completed = sessionResults.length
    const mastered = sessionResults.filter(r => r.rating >= 3).length
    const needReview = completed - mastered
    return { completed, mastered, needReview }
  }, [sessionResults])

  // ── Render ──

  // Empty state
  if (isComplete && resolvedQueue.length === 0) {
    return (
      <div className="p-8 max-w-xl mx-auto">
        {shouldShowPageGuide('review') && (
          <PageGuide
            title="📖 今日复习页面"
            description="系统自动聚合所有待复习内容，一次只专注一项"
            steps={['专注当前任务', '诚实评分', '自动进入下一项']}
            onDismiss={() => dismissPageGuide('review')}
          />
        )}
        <GuidedEmptyState
          title="今天的复习已经完成"
          description="没有到期内容。可以录入一道新错题，或整理一篇新笔记。"
          primaryAction={{ label: '扫描错题', onClick: () => navigate('/wrong-answers?capture=scan') }}
          secondaryAction={{ label: '新建笔记', onClick: () => navigate('/notes?action=new') }}
        />
      </div>
    )
  }

  // Session complete summary
  if (sessionComplete && resolvedQueue.length > 0) {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-2xl border border-green-200 p-8 text-center">
          <p className="text-4xl mb-3">🎉</p>
          <h2 className="text-xl font-bold text-gray-800 mb-4">本轮复习完成</h2>
          <div className="grid grid-cols-3 gap-4 mb-6">
            <div className="bg-white rounded-xl p-4">
              <p className="text-2xl font-bold text-indigo-600">{sessionStats.completed}</p>
              <p className="text-xs text-gray-500">完成数量</p>
            </div>
            <div className="bg-white rounded-xl p-4">
              <p className="text-2xl font-bold text-amber-600">{sessionStats.needReview}</p>
              <p className="text-xs text-gray-500">需再次复习</p>
            </div>
            <div className="bg-white rounded-xl p-4">
              <p className="text-2xl font-bold text-green-600">{sessionStats.mastered}</p>
              <p className="text-xs text-gray-500">已掌握</p>
            </div>
          </div>
          <p className="text-xs text-gray-500 mb-6">下一项预计出现时间：智能复习安排将自动调整</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => navigate('/dashboard')}
              className="px-5 py-2.5 bg-green-600 text-white rounded-xl font-medium hover:bg-green-700 transition-colors text-sm"
            >
              返回今日学习
            </button>
            <button
              onClick={() => navigate('/notes?action=new')}
              className="px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl font-medium hover:bg-gray-50 transition-colors text-sm"
            >
              继续整理新知识
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Paused state
  if (paused) {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center mb-6">
          <p className="text-4xl mb-3">⏸️</p>
          <h2 className="text-xl font-bold text-gray-800 mb-2">复习已暂停</h2>
          <p className="text-sm text-gray-500 mb-6">
            已完成 {currentIndex} / {totalCount} 项
          </p>
          <button
            onClick={handleResume}
            className="px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors"
          >
            继续复习
          </button>
          <button
            onClick={() => navigate('/dashboard')}
            className="ml-3 px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl font-medium hover:bg-gray-50 transition-colors"
          >
            返回今日学习
          </button>
        </div>
        {/* 显示剩余队列 */}
        {resolvedQueue.length > 0 && (
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">剩余复习项</p>
            <ReviewQueue
              items={resolvedQueue.slice(currentIndex).map((item, i) => ({
                id: item.id || `${item.sourceType}-${item.sourceId}-${i}`,
                type: item.sourceType,
                title: item.title || item.questionText || item.front || '',
                priority: item.priority || 3,
                priorityLabel: item.reason || '',
                estimatedMinutes: item.estimatedMinutes,
              }))}
              onItemAction={(item) => {
                if (item.type === 'wrongAnswer' && item.sourceId) {
                  navigate(`/wrong-answers/${item.sourceId}`)
                } else if ((item.type === 'weakKnowledge' || item.type === 'staleKnowledge') && item.sourceId) {
                  navigate(`/adaptive-path?node=${item.sourceId}`)
                } else if (item.type === 'flashcard') {
                  navigate(`/review?type=flashcard&id=${item.sourceId}`)
                }
              }}
              onItemSkip={() => {}}
            />
          </div>
        )}
      </div>
    )
  }

  // Wrong answer → redirect to detail page
  if (currentItem?.sourceType === 'wrongAnswer') {
    return (
      <div className="p-8 max-w-xl mx-auto text-center">
        <div className="bg-white rounded-2xl border border-gray-200 p-8">
          <p className="text-4xl mb-3">📝</p>
          <h2 className="text-lg font-bold text-gray-800 mb-2">需要完成错题订正</h2>
          <p className="text-sm text-gray-500 mb-6">
            这道错题需要你完成真实的重做和订正流程。
          </p>
          <p className="text-xs text-gray-400 mb-6">{currentItem.title}</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => navigate(`/wrong-answers/${currentItem.sourceId}`)}
              className="px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors"
            >
              开始重做
            </button>
            <button
              onClick={() => {
                if (currentIndex < totalCount - 1) {
                  setCurrentIndex(i => i + 1)
                } else {
                  setSessionComplete(true)
                }
              }}
              className="px-5 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-xl font-medium hover:bg-gray-50 transition-colors"
            >
              跳过，处理下一项
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Knowledge task
  if (currentItem?.sourceType === 'weakKnowledge' || currentItem?.sourceType === 'staleKnowledge') {
    return (
      <div className="p-8 max-w-xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs text-gray-500">第 {currentIndex + 1} / {totalCount} 项</span>
            <button onClick={() => navigate('/dashboard')} className="text-xs text-gray-400 hover:text-gray-600">退出</button>
          </div>
          <h2 className="text-lg font-bold text-gray-800 mb-1">{currentItem.title}</h2>
          <div className="mb-4">
            <WhyRecommended
              reasonKey={currentItem.sourceType === 'staleKnowledge' ? 'staleKnowledge' : 'lowMastery'}
              detail={currentItem.reason || '掌握度偏低或长期未复习'}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => navigate('/notes')}
              className="px-4 py-2 bg-indigo-50 text-indigo-700 rounded-lg text-sm font-medium hover:bg-indigo-100 transition-colors"
            >
              查看相关笔记
            </button>
            <button
              onClick={() => navigate('/wrong-answers')}
              className="px-4 py-2 bg-rose-50 text-rose-700 rounded-lg text-sm font-medium hover:bg-rose-100 transition-colors"
            >
              查看相关错题
            </button>
            <button
              onClick={() => {
                setSessionResults(prev => [...prev, { id: currentItem.sourceId, passed: true }])
                setStatusMessage('已标记')
                setShowAnswer(false)
              }}
              className="px-4 py-2 bg-green-600 text-white rounded-lg text-sm font-medium hover:bg-green-700 transition-colors"
            >
              标记已学习
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Flashcard
  if (currentItem?.sourceType === 'flashcard') {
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
            <span className="text-xs text-gray-500">第 {currentIndex + 1} / {totalCount} 项</span>
            <div className="flex items-center gap-2">
              <WhyRecommended
                reasonKey={currentItem.reason?.includes('逾期') ? 'overdue' : 'dueToday'}
                detail={currentItem.reason}
              />
              <button onClick={() => navigate('/dashboard')} className="text-xs text-gray-400 hover:text-gray-600">退出</button>
            </div>
          </div>

          {/* Status message */}
          {statusMessage && (
            <div className="text-xs text-green-600 bg-green-50 border border-green-200 rounded-lg px-3 py-2 mb-4 text-center">
              {statusMessage}
            </div>
          )}

          {/* Card front */}
          <div className="mb-6">
            <p className="text-xs text-gray-400 font-medium mb-2">题目</p>
            <p className="text-lg text-gray-800 leading-relaxed">{card.front}</p>
          </div>

          {/* Self-answer area */}
          {!showAnswer && (
            <div className="mb-6">
              <p className="text-xs text-gray-400 font-medium mb-2">你的回答</p>
              <textarea
                autoFocus
                placeholder="先自己想想答案..."
                rows={3}
                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    setShowAnswer(true)
                  }
                }}
              />
              <div className="flex justify-end mt-2">
                <button
                  onClick={() => setShowAnswer(true)}
                  className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
                >
                  查看答案
                </button>
              </div>
            </div>
          )}

          {/* Card back & rating */}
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
              <div className="grid grid-cols-2 gap-2">
                {[
                  { rating: 1, label: '没想起来', desc: '完全不记得', color: 'border-red-200 hover:bg-red-50 text-red-700' },
                  { rating: 2, label: '有点困难', desc: '想起来了但不完全', color: 'border-orange-200 hover:bg-orange-50 text-orange-700' },
                  { rating: 3, label: '基本掌握', desc: '答对了有点迟疑', color: 'border-green-200 hover:bg-green-50 text-green-700' },
                  { rating: 4, label: '很熟练', desc: '秒答且正确', color: 'border-blue-200 hover:bg-blue-50 text-blue-700' },
                ].map(btn => (
                  <button
                    key={btn.rating}
                    onClick={() => handleRate(btn.rating)}
                    className={`px-4 py-3 rounded-xl border text-sm font-medium transition-colors ${btn.color} text-left`}
                  >
                    <p className="font-semibold">{btn.label}</p>
                    <p className="text-xs opacity-75">{btn.desc}</p>
                  </button>
                ))}
              </div>
              <div className="mt-4 text-center">
                <button
                  onClick={handlePause}
                  className="text-xs text-gray-400 hover:text-gray-600 transition-colors"
                >
                  暂停本轮
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    )
  }

  // Fallback empty
  return (
    <div className="p-8 max-w-xl mx-auto">
      <GuidedEmptyState
        title="今天的复习已经完成"
        description="没有到期内容。可以录入一道新错题，或整理一篇新笔记。"
        primaryAction={{ label: '扫描错题', onClick: () => navigate('/wrong-answers?capture=scan') }}
        secondaryAction={{ label: '新建笔记', onClick: () => navigate('/notes?action=new') }}
      />
    </div>
  )
}
