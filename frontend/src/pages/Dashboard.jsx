import { useState, useMemo, memo } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { limitReviewItems } from '../services/reviewSession.js'
import FirstRunGuide from '../components/onboarding/FirstRunGuide.jsx'
import ReviewQueue from '../components/review/ReviewQueue.jsx'
import CuteIcon from '../components/CuteIcon.jsx'
// 按图标子路径导入：桶导入会把 7000+ 图标的编译与求值成本带到这个页面
// （本机实测冷加载 ≈900ms）。不要退回桶导入，守卫测试会红。
import { CaretDown } from '@phosphor-icons/react/dist/icons/CaretDown'
import { parseLocalDate } from '../utils/date.js'

/**
 * 从 dashboardSummary 构建队列项（轻量版，不依赖完整业务数组）
 */
function buildSummaryQueueItems(summary) {
  if (!summary) return []
  const items = []
  const now = new Date()

  for (const fc of summary.dueFlashcards || []) {
    items.push({
      id: `flashcard-${fc.id}`,
      sourceType: 'flashcard',
      sourceId: fc.id,
      title: fc.front || '闪卡复习',
      priority: fc.nextReviewDate && new Date(fc.nextReviewDate) <= now ? 1 : 3,
      reason: '今日到期闪卡',
      estimatedMinutes: 3,
      dueAt: fc.nextReviewDate,
    })
  }

  for (const wa of summary.dueWrongAnswers || []) {
    items.push({
      id: `wrongAnswer-${wa.id}`,
      sourceType: 'wrongAnswer',
      sourceId: wa.id,
      questionText: wa.questionText || '错题复习',
      title: wa.questionText || '错题复习',
      priority: wa.nextReviewDate && new Date(wa.nextReviewDate) <= now ? 1 : 3,
      reason: '待复习错题',
      estimatedMinutes: 5,
      dueAt: wa.nextReviewDate,
    })
  }

  for (const t of summary.todayTasks || []) {
    items.push({
      id: `plannerTask-${t.id}`,
      sourceType: 'plannerTask',
      sourceId: t.id,
      title: t.title || '学习任务',
      priority: t.priority === 'high' ? 2 : t.priority === 'medium' ? 3 : 4,
      reason: '今日计划任务',
      estimatedMinutes: t.estimatedMinutes || 30,
    })
  }

  for (const e of summary.upcomingExams || []) {
    const target = e.examDate ? parseLocalDate(e.examDate) : new Date(now)
    target.setHours(0, 0, 0, 0)
    const today = new Date(now)
    today.setHours(0, 0, 0, 0)
    const daysLeft = e.examDate ? Math.round((target - today) / 86400000) : 0
    items.push({
      id: `exam-${e.id}`,
      sourceType: 'exam',
      sourceId: e.id,
      title: `考试：${e.name || e.subject || '未命名'}`,
      priority: 2,
      reason: daysLeft <= 3 ? '考试临近' : `还有 ${daysLeft} 天`,
      estimatedMinutes: 45,
    })
  }

  for (const w of summary.weakKnowledgeNodes || []) {
    items.push({
      id: `weakKnowledge-${w.nodeId || w.id}`,
      sourceType: 'weakKnowledge',
      sourceId: w.nodeId || w.id,
      title: `薄弱知识点（掌握度 ${Math.round((w.pL ?? 0.5) * 100)}%）`,
      priority: (w.pL ?? 0.5) < 0.3 ? 2 : 3,
      reason: `掌握度 ${Math.round((w.pL ?? 0.5) * 100)}%`,
      estimatedMinutes: 15,
    })
  }

  // 优先级排序
  items.sort((a, b) => a.priority - b.priority)
  return items
}

export default memo(function Dashboard() {
  const navigate = useNavigate()
  const [queueExpanded, setQueueExpanded] = useState(false)
  const loadDashboardSummary = useStore(s => s.loadDashboardSummaryFromDB)

  // 轻量摘要状态（不含完整业务数组）
  const summary = useStore(s => s.dashboardSummary)
  const summaryStatus = useStore(s => s.dashboardLoadStatus)
  const summaryError = useStore(s => s.dashboardLoadError)

  // Completely empty → FirstRunGuide
  const isEmpty = summary && summary.noteCount === 0 && summary.flashcardCount === 0 && summary.wrongAnswerCount === 0 && summary.graphNodeCount === 0

  // 从摘要构建队列
  const queueItems = useMemo(() => buildSummaryQueueItems(summary), [summary])

  // 仅统计正式复习项目（闪卡 + 错题）
  const formalItems = useMemo(() =>
    queueItems.filter(i => i.sourceType === 'flashcard' || i.sourceType === 'wrongAnswer'),
    [queueItems]
  )
  const totalQueue =
    (summary?.dueFlashcardCount ?? summary?.dueFlashcards?.length ?? 0) +
    (summary?.dueWrongAnswerCount ?? summary?.dueWrongAnswers?.length ?? 0)
  const cappedQueue = useMemo(() => limitReviewItems(formalItems), [formalItems])
  const totalMinutes = useMemo(() =>
    cappedQueue.reduce((sum, item) => sum + (item.estimatedMinutes || 0), 0),
    [cappedQueue]
  )
  const roundCount = cappedQueue.length
  const remainingAfterRound = Math.max(0, totalQueue - roundCount)

  // Progress stats
  const progress = useMemo(() => {
    if (!summary) return { weeklyReviews: 0, dueWrongCount: 0, knowledgeCount: 0, totalKnowledge: 0 }
    return {
      weeklyReviews: (summary.weeklyReviews || 0) + (summary.wrongAnswerWeekly || 0),
      dueWrongCount: (summary.dueFlashcardCount ?? summary.dueFlashcards?.length ?? 0) +
        (summary.dueWrongAnswerCount ?? summary.dueWrongAnswers?.length ?? 0),
      knowledgeCount: summary.masteredCount ?? 0,
      totalKnowledge: summary.graphNodeCount ?? 0,
    }
  }, [summary])

  // 下一步行动决策（轻量版，不依赖完整 resolveNextAction）
  const action = useMemo(() => {
    if (isEmpty) return null
    // 优先复习队列
    if (totalQueue > 0) {
      const first = formalItems[0]
      return {
        type: first.sourceType,
        title: totalQueue === 1
          ? first.title
          : `今日有 ${totalQueue} 项待复习`,
        reason: first.reason || '待复习内容',
        buttonLabel: `开始今天的复习（${roundCount} 项）`,
        route: '/review',
        priority: 1,
      }
    }
    // 临近考试
    const exams = summary?.upcomingExams || []
    if (exams.length > 0) {
      return {
        type: 'exam',
        title: `${exams[0].name || exams[0].subject || '考试'}即将到来`,
        reason: '建议开始备考复习',
        buttonLabel: '查看考试',
        route: '/planner?tab=exams',
        priority: 5,
      }
    }
    // 今日任务
    const tasks = summary?.todayTasks || []
    if (tasks.length > 0) {
      return {
        type: 'plannerTask',
        title: tasks[0].title || '有今日计划任务',
        reason: '建议完成今日计划',
        buttonLabel: '查看计划',
        route: '/planner',
        priority: 6,
      }
    }
    // 默认操作
    return {
      type: 'collectKnowledge',
      title: '今天没有到期内容',
      reason: '',
      buttonLabel: '整理一条新知识',
      route: '/notes?action=new',
      priority: 9,
    }
  }, [isEmpty, totalQueue, formalItems, roundCount, summary])

  const actionRoute = action?.route || '/review'

  // ── Loading state ──
  if (summaryStatus === 'idle' || summaryStatus === 'loading') {
    if (!summary) {
      return (
        <div className="p-6 max-w-3xl mx-auto">
          <div className="animate-pulse space-y-4">
            <div className="h-8 bg-gray-200 rounded w-1/3" />
            <div className="h-40 bg-gray-100 rounded-xl" />
            <div className="grid grid-cols-3 gap-3">
              <div className="h-20 bg-gray-100 rounded-xl" />
              <div className="h-20 bg-gray-100 rounded-xl" />
              <div className="h-20 bg-gray-100 rounded-xl" />
            </div>
          </div>
        </div>
      )
    }
  }

  // ── Error state ──
  if (summaryStatus === 'error' && !summary) {
    return (
      <div className="p-6 max-w-3xl mx-auto text-center">
        <p className="text-gray-500 mb-2">数据加载失败</p>
        {summaryError && <p className="text-xs text-red-400 mb-4">{summaryError}</p>}
        <button
          onClick={() => loadDashboardSummary()}
          className="px-5 py-2.5 bg-primary text-white rounded-xl text-sm hover:bg-primary/90 transition-colors"
        >
          重试
        </button>
      </div>
    )
  }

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
                    navigate(`/review?type=wrongAnswer&id=${item.sourceId}`)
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
          className="px-4 py-2 bg-white border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50 transition-colors inline-flex items-center gap-1.5"
        >
          <CuteIcon name="camera" size={16} />
          扫描错题
        </button>
        <button
          onClick={() => navigate('/notes?action=new')}
          className="px-4 py-2 bg-white border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50 transition-colors inline-flex items-center gap-1.5"
        >
          <CuteIcon name="note" size={16} />
          新建笔记
        </button>
      </div>

      {/* 学习闭环入口：费曼 / 反思（移动端底部导航放不下，这里是唯一入口） */}
      <div className="grid grid-cols-2 gap-3 pt-2">
        <button
          onClick={() => navigate('/feynman')}
          className="flex items-center gap-2 px-4 py-3 bg-white border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50 transition-colors text-left"
        >
          <CuteIcon name="insight" size={18} />
          <span>
            <span className="block font-medium">费曼学习</span>
            <span className="block text-xs text-gray-400">讲一遍才算懂</span>
          </span>
        </button>
        <button
          onClick={() => navigate('/reflections')}
          className="flex items-center gap-2 px-4 py-3 bg-white border border-gray-200 rounded-xl text-sm text-gray-700 hover:bg-gray-50 transition-colors text-left"
        >
          <CuteIcon name="clipboard" size={18} />
          <span>
            <span className="block font-medium">学习反思</span>
            <span className="block text-xs text-gray-400">复盘今天学了什么</span>
          </span>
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
