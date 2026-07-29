import { useState, useMemo, memo } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { buildReviewQueue } from '../services/reviewQueue.js'
import { limitReviewItems } from '../services/reviewSession.js'
import { resolveNextAction } from '../services/nextAction.js'
import FirstRunGuide from '../components/onboarding/FirstRunGuide.jsx'
import ReviewQueue from '../components/review/ReviewQueue.jsx'
import { CaretDown } from '@phosphor-icons/react'

export default memo(function Dashboard() {
  const navigate = useNavigate()
  const [queueExpanded, setQueueExpanded] = useState(false)

  // Store data
  const notes = useStore((s) => s.notes)
  const flashcards = useStore((s) => s.flashcards)
  const graphNodes = useStore((s) => s.graphNodes)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const exams = useStore((s) => s.exams)
  const studyTasks = useStore((s) => s.studyTasks || [])
  const bktParams = useStore((s) => s.bktParams)
  const getDueWrongAnswerReviews = useStore((s) => s.getDueWrongAnswerReviews)
  const wrongAnswerReviewLog = useStore((s) => s.wrongAnswerReviewLog || [])
  const getDueFlashcards = useStore((s) => s.getDueFlashcards)

  const isEmpty = notes.length === 0 && flashcards.length === 0 && wrongAnswers.length === 0 && graphNodes.length === 0

  // Build review queue
  const queueItems = useMemo(() => buildReviewQueue({
    flashcards,
    wrongAnswers,
    bktParams,
    graphNodes,
    plannerTasks: studyTasks,
    exams,
  }), [flashcards, wrongAnswers, bktParams, graphNodes, studyTasks, exams])

  // 只统计正式复习项目（闪卡 + 错题）
  const formalItems = useMemo(() =>
    queueItems.filter(i => i.sourceType === 'flashcard' || i.sourceType === 'wrongAnswer'),
  [queueItems])
  const totalQueue = formalItems.length
  // 单轮上限与 Review 会话一致：最多 10 项或约 20 分钟
  const cappedQueue = useMemo(() => limitReviewItems(formalItems), [formalItems])
  const totalMinutes = useMemo(() =>
    cappedQueue.reduce((sum, item) => sum + (item.estimatedMinutes || 0), 0),
  [cappedQueue])
  const roundCount = cappedQueue.length
  const remainingAfterRound = Math.max(0, totalQueue - roundCount)

  // Top action from resolver
  const action = useMemo(() => {
    if (isEmpty) return null
    return resolveNextAction({
      notes, wrongAnswers, flashcards, graphNodes, studyTasks, exams,
      reviewQueue: queueItems,
    })
  }, [notes, wrongAnswers, flashcards, graphNodes, studyTasks, exams, queueItems, isEmpty])

  // 闪卡/错题主按钮统一进入 /review；其他类型使用 resolveNextAction 给出的路由
  const actionRoute = useMemo(() => {
    if (!action) return '/review'
    if (action.type === 'flashcard' || action.type === 'wrongAnswer') return '/review'
    return action.route
  }, [action])

  // Simplified progress
  const progress = useMemo(() => {
    const dueWrongAnswers = getDueWrongAnswerReviews?.() || []
    const dueFlashcards = getDueFlashcards?.() || []
    // 本周已完成复习：错题复习日志中的记录数（取最近 7 天）
    const weekAgo = Date.now() - 7 * 86400000
    const weeklyReviews = wrongAnswerReviewLog.filter(r => {
      const t = new Date(r.reviewedAt || 0).getTime()
      return t > weekAgo
    }).length
    return {
      weeklyReviews,
      dueWrongCount: dueWrongAnswers.length + dueFlashcards.filter(c => c.id).length,
      knowledgeCount: graphNodes.filter(n => {
        // 检测是否有掌握度 > 0.7 的节点作为已掌握标志
        return n.mastery && n.mastery > 0.7
      }).length,
      totalKnowledge: graphNodes.length,
    }
  }, [getDueWrongAnswerReviews, getDueFlashcards, wrongAnswerReviewLog, graphNodes])

  // ── Completely empty → FirstRunGuide ──
  if (isEmpty) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <FirstRunGuide />
      </div>
    )
  }

  // ── Has content ──
  const hasQueue = totalQueue > 0

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      {/* ════════ 1. 今日主任务 ════════ */}
      {hasQueue ? (
        <>
          <div>
            <h1 className="text-2xl font-bold text-gray-800">
              本轮复习 {roundCount} 项
            </h1>
          </div>

          {/* 主操作卡：建议先完成 */}
          {action && action.priority >= 1 && action.priority <= 7 && (
            <div className="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-xl border border-indigo-200 p-5">
              <p className="text-xs text-gray-500 font-medium mb-1">建议先完成</p>
              <h2 className="text-base font-semibold text-gray-800 mb-0.5">
                {action.title}
              </h2>
              {action.reason && (
                <p className="text-xs text-gray-500">
                  原因：{action.reason}
                </p>
              )}
            </div>
          )}

          {/* 主操作按钮 — 按 resolveNextAction 给出的路线 */}
          <button
            onClick={() => navigate(actionRoute)}
            className="w-full py-3.5 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition-colors text-base shadow-sm"
          >
            {action?.buttonLabel || '开始今天的复习'}
          </button>
          {totalMinutes > 0 && (
            <p className="text-xs text-gray-400 text-center -mt-3">
              预计约 {totalMinutes} 分钟
            </p>
          )}
          {remainingAfterRound > 0 && (
            <p className="text-xs text-gray-500 text-center -mt-2">
              完成本轮后，还有 {remainingAfterRound} 项待复习
            </p>
          )}
        </>
      ) : action && action.priority <= 7 ? (
        <>
          {/* 无复习队列，但存在考试/计划/薄弱知识点等建议 */}
          <div>
            <h1 className="text-2xl font-bold text-gray-800">
              今天没有到期内容
            </h1>
          </div>

          <div className="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-xl border border-indigo-200 p-5">
            <p className="text-xs text-gray-500 font-medium mb-1">建议接下来</p>
            <h2 className="text-base font-semibold text-gray-800 mb-0.5">
              {action.title}
            </h2>
            {action.reason && (
              <p className="text-xs text-gray-500">
                原因：{action.reason}
              </p>
            )}
          </div>

          <button
            onClick={() => navigate(actionRoute)}
            className="w-full py-3.5 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition-colors text-base shadow-sm"
          >
            {action.buttonLabel}
          </button>
        </>
      ) : (
        <>
          <div>
            <h1 className="text-2xl font-bold text-gray-800">
              今天没有到期内容
            </h1>
          </div>

          {/* 主按钮 */}
          <button
            onClick={() => navigate('/notes?action=new')}
            className="w-full py-3.5 bg-indigo-600 text-white rounded-xl font-semibold hover:bg-indigo-700 transition-colors text-base shadow-sm"
          >
            整理一条新知识
          </button>

          {/* 次文字按钮 */}
          <div className="text-center">
            <button
              onClick={() => navigate('/wrong-answers?capture=scan')}
              className="text-sm text-gray-500 hover:text-gray-700 hover:underline transition-colors"
            >
              录入一道错题
            </button>
          </div>
        </>
      )}

      {/* ════════ 2/3. 完整队列 + 快速录入 ════════ */}

      {/* 完整队列（仅 when hasQueue） */}
      {hasQueue && (
        <div>
          <button
            onClick={() => setQueueExpanded(!queueExpanded)}
            className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700 transition-colors"
          >
            <CaretDown size={15} className={`transition-transform ${queueExpanded ? '' : '-rotate-90'}`} />
            查看今天的全部任务
          </button>
          {queueExpanded && (
            <div className="mt-3">
              <ReviewQueue items={queueItems.slice(0, 5).map((item, i) => ({
                id: item.id || `${item.sourceType}-${item.sourceId || i}`,
                type: item.sourceType,
                title: item.title || item.questionText || item.front || '',
                priority: item.priority || 3,
                priorityLabel: item.reason || '',
                estimatedMinutes: item.estimatedMinutes,
                sourceId: item.sourceId,
              }))}
                onItemAction={(item) => {
                  if (item.type === 'wrongAnswer' && item.sourceId)
                    navigate(`/wrong-answers/${item.sourceId}`)
                  else if (item.type === 'flashcard' && item.sourceId)
                    navigate(`/review?type=flashcard&id=${item.sourceId}`)
                  else if ((item.type === 'weakKnowledge' || item.type === 'staleKnowledge') && item.sourceId)
                    navigate(`/adaptive-path?node=${item.sourceId}`)
                  else if (item.type === 'exam' || item.type === 'plannerTask')
                    navigate('/planner')
                }}
              />
              {totalQueue > 5 && (
                <button
                  onClick={() => navigate('/review')}
                  className="w-full py-2 text-sm text-primary hover:underline text-center mt-2"
                >
                  查看全部 {totalQueue} 项 →
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 快速录入（有内容时才显示） */}
      <div className="flex items-center gap-3 pt-2">
        <button
          onClick={() => navigate('/wrong-answers?capture=scan')}
          className="px-4 py-2 bg-white border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50 transition-colors"
        >
          📸 扫描错题
        </button>
        <button
          onClick={() => navigate('/notes?action=new')}
          className="px-4 py-2 bg-white border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50 transition-colors"
        >
          📝 新建笔记
        </button>
      </div>

      {/* ════════ 4. 简化进度摘要 ════════ */}
      <div className="grid grid-cols-3 gap-3 pt-2 border-t border-gray-100">
        <div className="text-center">
          <p className="text-lg font-bold text-gray-800">{progress.weeklyReviews}</p>
          <p className="text-xs text-gray-500">本周错题复习</p>
        </div>
        <div className="text-center">
          <p className="text-lg font-bold text-gray-800">{progress.knowledgeCount}</p>
          <p className="text-xs text-gray-500">已掌握知识点</p>
        </div>
        <div className="text-center">
          <p className="text-lg font-bold text-amber-600">{progress.dueWrongCount}</p>
          <p className="text-xs text-gray-500">待复习内容</p>
        </div>
      </div>
    </div>
  )
})
