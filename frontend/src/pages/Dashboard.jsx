import { useState, useEffect, useMemo, memo, useCallback, useRef } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { useApplePress } from '../utils/applePress.js'
import { buildReviewQueue } from '../services/reviewQueue.js'
import { resolveNextAction } from '../services/nextAction.js'
import FirstRunGuide from '../components/onboarding/FirstRunGuide.jsx'
import useGuidance from '../hooks/useGuidance.js'
import { useToast } from '../components/ToastProvider.jsx'
import { NotePencil, Camera, CaretDown, CheckCircle } from '@phosphor-icons/react'

export default memo(function Dashboard() {
  const navigate = useNavigate()
  const [reshowGuide, setReshowGuide] = useState(false)
  const [showSecondary, setShowSecondary] = useState(false)
  const [justCompleted, setJustCompleted] = useState(false)
  const toast = useToast()

  // Store data
  const notes = useStore((s) => s.notes)
  const flashcards = useStore((s) => s.flashcards)
  const graphNodes = useStore((s) => s.graphNodes)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const exams = useStore((s) => s.exams)
  const studyTasks = useStore((s) => s.studyTasks || [])
  const bktParams = useStore((s) => s.bktParams)
  const streak = useStore((s) => s.streak)
  const getDueFlashcards = useStore((s) => s.getDueFlashcards)
  const getDueWrongAnswers = useStore((s) => s.getDueWrongAnswers)
  const getDisplayStreak = useStore((s) => s.getDisplayStreak)
  const { welcomeDismissed } = useGuidance()

  const isEmpty = notes.length === 0 && flashcards.length === 0 && wrongAnswers.length === 0 && graphNodes.length === 0

  // Build review queue with real studyTasks
  const queueItems = useMemo(() => buildReviewQueue({
    flashcards,
    wrongAnswers,
    bktParams,
    graphNodes,
    plannerTasks: studyTasks,
    exams,
  }), [flashcards, wrongAnswers, bktParams, graphNodes, studyTasks, exams])

  // Resolve next action
  const [action, setAction] = useState(null)
  const prevActionRef = useRef(null)
  useEffect(() => {
    const next = resolveNextAction({
      notes,
      wrongAnswers,
      flashcards,
      graphNodes,
      studyTasks,
      exams,
      reviewQueue: queueItems,
    })
    const prev = prevActionRef.current
    prevActionRef.current = next
    let timer
    // If top action changed, user may have completed something
    if (prev && next && prev.type !== next.type && prev.priority >= 1 && prev.priority <= 7) {
      setJustCompleted(true)
      timer = setTimeout(() => setJustCompleted(false), 3000)
    }
    setAction(next)
    return () => { if (timer) clearTimeout(timer) }
  }, [notes, wrongAnswers, flashcards, graphNodes, studyTasks, exams, queueItems])

  const totalQueue = queueItems.length
  const hasContent = !isEmpty
  const streakDisplay = getDisplayStreak?.() || {}

  // Subtitle
  const subtitle = (() => {
    if (isEmpty) return '从一道错题或一篇笔记开始。'
    if (totalQueue > 0) return `今天有 ${totalQueue} 项需要巩固，先完成最重要的一项。`
    return '今天没有到期内容，可以整理一条新知识。'
  })()

  const handleNavigate = useCallback((route) => {
    if (route) navigate(route)
  }, [navigate])

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* ── Header ── */}
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-800">今日学习</h1>
        <p className="text-sm text-gray-500 mt-1">{subtitle}</p>
        {!isEmpty && streak.current > 0 && (
          <p className="text-xs text-gray-400 mt-1">
            🔥 已连续学习 {streakDisplay.displayCurrent ?? streak.current} 天
          </p>
        )}
      </div>

      {/* ── Completed Toast ── */}
      {justCompleted && (
        <div className="mb-4 flex items-center gap-2 text-sm text-green-700 bg-green-50 border border-green-200 rounded-xl px-4 py-3 animate-pulse">
          <CheckCircle size={18} weight="fill" className="text-green-500" />
          已完成，下一项已经准备好了
        </div>
      )}

      {/* ── First Run Guide ── */}
      {isEmpty && (
        welcomeDismissed && !reshowGuide ? (
          <div className="text-center py-4 mb-6 bg-gray-50 rounded-xl border border-gray-200">
            <p className="text-sm text-gray-500">
              不知道从哪里开始？
              <button onClick={() => setReshowGuide(true)} className="text-primary hover:underline font-medium ml-1">
                查看使用说明
              </button>
            </p>
          </div>
        ) : (
          <FirstRunGuide />
        )
      )}

      {/* ── Main Action Card ── */}
      {!isEmpty && action && (
        <div className="mb-6">
          <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">接下来做这个</p>
          <div className="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-2xl border border-indigo-200 p-6 shadow-sm">
            <h2 className="text-lg font-bold text-gray-800 mb-1">{action.title}</h2>
            <p className="text-sm text-gray-600 mb-2">{action.description}</p>
            <p className="text-xs text-gray-400 mb-4">{action.reason}</p>
            <button
              onClick={() => {
                handleNavigate(action.route)
                setJustCompleted(false)
              }}
              className="w-full sm:w-auto px-6 py-3 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition-colors text-sm shadow-sm"
            >
              {action.buttonLabel || '开始'}
            </button>
          </div>
        </div>
      )}

      {/* ── Secondary Queue ── */}
      {!isEmpty && action && action.remainingCount > 0 && (
        <div className="mb-6">
          <button
            onClick={() => setShowSecondary(!showSecondary)}
            className="flex items-center gap-2 text-sm text-gray-500 hover:text-gray-700 transition-colors"
          >
            <CaretDown size={16} className={`transition-transform ${showSecondary ? '' : '-rotate-90'}`} />
            之后还有 {action.remainingCount} 项
          </button>
          {showSecondary && (
            <div className="mt-3 space-y-2">
              {action.remainingItems.slice(0, 5).map((item, i) => (
                <div
                  key={item.id || i}
                  className="bg-white rounded-xl border border-gray-100 p-4 flex items-center gap-3 hover:shadow-sm transition-shadow cursor-pointer"
                  onClick={() => {
                    if (item.sourceType === 'wrongAnswer' && item.sourceId) {
                      navigate(`/wrong-answers/${item.sourceId}`)
                    } else if (item.sourceType === 'flashcard' && item.sourceId) {
                      navigate(`/review?type=flashcard&id=${item.sourceId}`)
                    } else if (item.sourceType === 'weakKnowledge' || item.sourceType === 'staleKnowledge') {
                      navigate(`/adaptive-path?node=${item.sourceId || ''}`)
                    } else if (item.sourceType === 'exam') {
                      navigate('/planner?tab=exams')
                    } else if (item.sourceType === 'plannerTask') {
                      navigate('/planner')
                    }
                  }}
                >
                  <div className="w-1.5 h-8 rounded-full bg-gray-300 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-800 truncate">{item.title || item.label || item.questionText || '待办项'}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{item.reason || item.description || ''}</p>
                  </div>
                </div>
              ))}
              {action.remainingCount > 5 && (
                <button
                  onClick={() => navigate('/review')}
                  className="w-full py-2 text-sm text-primary hover:underline text-center"
                >
                  查看全部 {action.remainingCount} 项 →
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Bottom Quick Collect ── */}
      {!isEmpty && (
        <div className="flex items-center gap-3 pt-4 border-t border-gray-100">
          <button
            onClick={() => navigate('/wrong-answers?capture=scan')}
            className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <Camera size={18} weight="bold" />
            扫描错题
          </button>
          <button
            onClick={() => navigate('/notes?action=new')}
            className="flex items-center gap-2 px-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <NotePencil size={18} weight="bold" />
            新建笔记
          </button>
        </div>
      )}
    </div>
  )
})
