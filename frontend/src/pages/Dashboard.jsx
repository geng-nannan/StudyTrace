import { useState, useEffect, useMemo, memo } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { useApplePress } from '../utils/applePress.js'
import CycleProgressBar from '../components/cycle/CycleProgressBar.jsx'
import CycleProgressRing from '../components/cycle/CycleProgressRing.jsx'
import MasteryMilestoneAnimation from '../components/mastery/MasteryMilestoneAnimation.jsx'
import { getHabitLevel, getFlowLevelLabel } from '../utils/flowScorer.js'
import EnergyCurve from '../components/flow/EnergyCurve.jsx'
import SkillTree from '../components/mastery/SkillTree.jsx'
import GoalCommander from '../components/mastery/GoalCommander.jsx'
import RitualReminder from '../components/mastery/RitualReminder.jsx'
import FlowChannelIndicator from '../components/flow/FlowChannelIndicator.jsx'

// 费曼评级颜色（与 Feynman.jsx 同步）
const RATING_COLORS = {
  '优秀': 'text-green-600 bg-green-100',
  '良好': 'text-blue-600 bg-blue-100',
  '一般': 'text-yellow-600 bg-yellow-100',
  '还需努力': 'text-orange-600 bg-orange-100',
}

export default memo(function Dashboard() {
  const navigate = useNavigate()
  const notes = useStore((s) => s.notes)
  const flashcards = useStore((s) => s.flashcards)
  const graphNodes = useStore((s) => s.graphNodes)
  const reviewLog = useStore((s) => s.reviewLog)
  const feynmanSessions = useStore((s) => s.feynmanSessions) // 新增：费曼学习数据
  const reflections = useStore((s) => s.reflections) // 新增：反思日记
  const userProfile = useStore((s) => s.userProfile) // 新增：用户个人资料
  const getDueFlashcards = useStore((s) => s.getDueFlashcards)
  const pomodoroSessions = useStore((s) => s.pomodoroSessions)
  const streak = useStore((s) => s.streak)
  const getDisplayStreak = useStore((s) => s.getDisplayStreak)
  const getTodayGoalProgress = useStore((s) => s.getTodayGoalProgress)
  const getTodayFocusMinutes = useStore((s) => s.getTodayFocusMinutes)
  const getTodayPomodoroCount = useStore((s) => s.getTodayPomodoroCount)
  const studyHeatmap = useStore((s) => s.studyHeatmap)
  const dailyGoals = useStore((s) => s.dailyGoals)
  const setDailyGoals = useStore((s) => s.setDailyGoals)
  const getWeeklyStudyMinutes = useStore((s) => s.getWeeklyStudyMinutes)
  const studyTime = useStore((s) => s.studyTime)
  const weeklyStudyMinutes = useMemo(() => getWeeklyStudyMinutes(), [getWeeklyStudyMinutes, studyTime])
  // ==================== 互联升级新增 ====================
  const getDailyCycleStats = useStore((s) => s.getDailyCycleStats)
  const getActiveCycles = useStore((s) => s.getActiveCycles)
  const learningCycleLogs = useStore((s) => s.learningCycleLogs)
  const generateZpdPath = useStore((s) => s.generateZpdPath)

  // ===== PathFlow 双引擎 =====
  const pathRecommendations = useStore((s) => s.pathRecommendations)
  const pathRecommendationsLoading = useStore((s) => s.pathRecommendationsLoading)
  const bktParams = useStore((s) => s.bktParams)
  const energyProfile = useStore((s) => s.energyProfile)
  const habitStrength = useStore((s) => s.habitStrength)
  const flowSessions = useStore((s) => s.flowSessions)
  const getCurrentEnergyLevel = useStore((s) => s.getCurrentEnergyLevel)
  const getFlowChannelAdjustment = useStore((s) => s.getFlowChannelAdjustment)
  const refreshPathRecommendations = useStore((s) => s.refreshPathRecommendations)

  // 初始化 ZPD 路径推荐
  useEffect(() => {
    if (graphNodes.length > 0) {
      const masteredIds = []
      const masteryMap = {}
      graphNodes.forEach(n => {
        const params = bktParams[String(n.id)]
        const pL = params ? (params.pL ?? params.pL0 ?? 0.5) : 0.5
        masteryMap[String(n.id)] = pL
        if (pL >= 0.85) masteredIds.push(String(n.id))
      })

      const energyLevel = getCurrentEnergyLevel ? getCurrentEnergyLevel() : 3
      const habitScore = habitStrength?.habitScore || 0.5

      generateZpdPath(masteredIds, masteryMap, {
        energyLevel,
        habitStrength: habitScore,
        limit: 3,
      })
    }
  }, [graphNodes, bktParams])

  // 心流状态摘要
  const flowSummary = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0]
    const todaySessions = flowSessions.filter(s =>
      s.completed && s.startedAt && s.startedAt.startsWith(todayStr)
    )
    const avgScore = todaySessions.length > 0
      ? Math.round(todaySessions.reduce((s, sess) => s + (sess.flowScore || 0), 0) / todaySessions.length)
      : 0

    const habitLevel = habitStrength
      ? getHabitLevel(habitStrength.habitScore || 0)
      : 'new'

    return {
      sessionsToday: todaySessions.length,
      avgFlowScore: avgScore,
      habitLevel,
      habitLabel: habitLevel === 'stable' ? '稳定习惯' : habitLevel === 'building' ? '习惯养成中' : habitLevel === 'recovering' ? '恢复中' : '新开始',
      habitScore: habitStrength?.habitScore || 0,
      streakDays: habitStrength?.streakDays || 0,
    }
  }, [flowSessions, habitStrength])

  // Phase 3: 心流通道状态
  const flowChannel = useMemo(() => {
    if (!getFlowChannelAdjustment) return null
    // 用最近活跃的知识节点
    const lastSession = flowSessions.filter(s => s.completed).slice(-1)[0]
    const nodeId = lastSession?.learnedNodeIds?.[0]
    if (nodeId) return getFlowChannelAdjustment(nodeId)
    return getFlowChannelAdjustment(null) || { channel: 'edge', label: '能力边缘', suggestion: '开始学习后会自动分析你的心流状态' }
  }, [flowSessions, getFlowChannelAdjustment])

  // ===== 考试倒计时 =====
  const exams           = useStore((s) => s.exams)
  const getUpcomingExams = useStore((s) => s.getUpcomingExams)
  const getUrgentExams   = useStore((s) => s.getUrgentExams)
  const upcomingExams   = useMemo(() => getUpcomingExams(3), [exams, getUpcomingExams])

  // T32: 今日复习建议各项数据
  const dailySuggestions = useMemo(() => {
    const dueCards = getDueFlashcards().length
    const activeCyclesCount = getActiveCycles().length
    const urgentExamsCount = getUrgentExams(7).length
    // 计算未掌握知识节点数
    let unmasteredNodes = 0
    graphNodes.forEach(node => {
      const label = node.label.toLowerCase()
      const relatedCards = flashcards.filter(c =>
        (c.tags || []).some(t => t.toLowerCase().includes(label)) ||
        c.front.toLowerCase().includes(label)
      )
      const hasFeynman = feynmanSessions.some(s =>
        s.concept.toLowerCase().includes(label)
      )
      const hasCycle = learningCycleLogs.some(log =>
        log.concept?.toLowerCase().includes(label)
      )
      if (!(relatedCards.length > 0 || hasFeynman || hasCycle)) {
        unmasteredNodes++
      }
    })
    return { dueCards, activeCyclesCount, urgentExamsCount, unmasteredNodes }
  }, [flashcards, getDueFlashcards, getActiveCycles, getUrgentExams, graphNodes, feynmanSessions, learningCycleLogs])

  const hasAnySuggestion = dailySuggestions.dueCards > 0 || dailySuggestions.activeCyclesCount > 0 || dailySuggestions.urgentExamsCount > 0 || dailySuggestions.unmasteredNodes > 0

  const [dueCount, setDueCount] = useState(0)
  const [todayReviewed, setTodayReviewed] = useState(0)
  const [showGoalEditor, setShowGoalEditor] = useState(false)
  const [goalDraft, setGoalDraft] = useState({ ...dailyGoals })

  useEffect(() => {
    setDueCount(getDueFlashcards().length)
    const today = new Date().toDateString()
    setTodayReviewed(reviewLog.filter(l => new Date(l.timestamp).toDateString() === today).length)
  }, [flashcards, reviewLog, getDueFlashcards])

  const goalProgress = useMemo(() => getTodayGoalProgress(), [flashcards, reviewLog, notes, getTodayGoalProgress])

  // 本周学习活动（基于 reviewLog + studyTime）
  const weekData = useMemo(() => {
    const data = Array(7).fill(0)
    const now = new Date()
    // reviewLog 计数
    reviewLog.forEach(l => {
      const d = new Date(l.timestamp)
      const diff = Math.floor((now - d) / (1000 * 60 * 60 * 24))
      if (diff >= 0 && diff < 7) data[6 - diff] += 1
    })
    const max = Math.max(...data, 1)
    return data.map(v => ({ value: v, height: Math.round((v / max) * 100) }))
  }, [reviewLog])

  const weekLabels = ['一', '二', '三', '四', '五', '六', '日'].map((d, i) => {
    const date = new Date(); date.setDate(date.getDate() - (6 - i))
    return { day: d, date: `${date.getMonth() + 1}/${date.getDate()}` }
  })

  const recentNotes = useMemo(() => [...notes].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0, 5), [notes])

  // 学习热力图数据（最近 28 周 = 196 天）
  const heatmapCells = useMemo(() => {
    const cells = []
    const today = new Date()
    for (let i = 195; i >= 0; i--) {
      const d = new Date(today); d.setDate(d.getDate() - i)
      const key = d.toISOString().split('T')[0]
      const count = studyHeatmap[key] || 0
      cells.push({ date: key, count, dayOfWeek: d.getDay() })
    }
    return cells
  }, [studyHeatmap])

  const heatmapLevel = (count) => {
    if (count === 0) return 'bg-gray-100'
    if (count === 1) return 'bg-green-200'
    if (count === 2) return 'bg-green-300'
    if (count <= 4) return 'bg-green-400'
    return 'bg-green-500'
  }

  // ==================== 新增：专注时段分析 ====================
  const focusHourAnalysis = useMemo(() => {
    const hourCounts = Array(24).fill(0)
    const hourMinutes = Array(24).fill(0)
    ;(pomodoroSessions || []).forEach(s => {
      if (!s.completed) return
      const hour = new Date(s.startTime).getHours()
      hourCounts[hour] += 1
      hourMinutes[hour] += (s.durationMinutes || 25)
    })
    return hourCounts.map((count, hour) => ({
      hour: `${hour}:00`,
      shortHour: `${hour}`,
      count,
      minutes: hourMinutes[hour],
      efficiency: count > 0 ? Math.round(hourMinutes[hour] / count) : 0,
    }))
  }, [pomodoroSessions])

  // 找出最高效的时段（前 3 名）
  const bestFocusHours = useMemo(() => {
    return [...focusHourAnalysis]
      .map((h, i) => ({ ...h, index: i }))
      .filter(h => h.count >= 2)
      .sort((a, b) => b.efficiency - a.efficiency)
      .slice(0, 3)
  }, [focusHourAnalysis])

  // ==================== 互联升级新增：闭环统计 ====================
  const cycleStats = useMemo(() => getDailyCycleStats(), [learningCycleLogs, getDailyCycleStats])
  const activeCycles = useMemo(() => getActiveCycles(), [learningCycleLogs, getActiveCycles])

  // ==================== 知识掌握度分析 ====================
  const masteryAnalysis = useMemo(() => {
    const cards = flashcards
    if (cards.length === 0) return { mastered: 0, learning: 0, new: 0, total: 0 }
    const mastered = cards.filter(c => (c.correctCount || 0) >= 5 && (c.intervalLevel || 0) >= 3).length
    const learning = cards.filter(c => (c.correctCount || 0) >= 1 && (c.correctCount || 0) < 5).length
    const newCards = cards.filter(c => (c.correctCount || 0) === 0).length
    return {
      mastered,
      learning,
      new: newCards,
      total: cards.length,
      masteredPercent: Math.round((mastered / Math.max(cards.length, 1)) * 100),
      learningPercent: Math.round((learning / Math.max(cards.length, 1)) * 100),
      newPercent: Math.round((newCards / Math.max(cards.length, 1)) * 100),
    }
  }, [flashcards])

  // 掌握度趋势（最近 14 天）
  const masteryTrend = useMemo(() => {
    const days = 14
    const result = []
    const now = new Date()
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now); d.setDate(d.getDate() - i)
      const dayStr = d.toDateString()
      const dayReviews = reviewLog.filter(l => new Date(l.timestamp).toDateString() === dayStr)
      const goodEasy = dayReviews.filter(l => l.result === 'good' || l.result === 'easy').length
      const total = dayReviews.length
      result.push({
        label: `${d.getMonth() + 1}/${d.getDate()}`,
        rate: total > 0 ? Math.round((goodEasy / total) * 100) : 0,
        total,
      })
    }
    return result
  }, [reviewLog])

  const handleSaveGoals = () => {
    setDailyGoals({
      reviewTarget: Math.max(1, parseInt(goalDraft.reviewTarget) || 20),
      pomodoroTarget: Math.max(1, parseInt(goalDraft.pomodoroTarget) || 4),
      noteTarget: Math.max(0, parseInt(goalDraft.noteTarget) || 1),
      newCardsTarget: Math.max(0, parseInt(goalDraft.newCardsTarget) || 5),
    })
    setShowGoalEditor(false)
  }

  const editGoalBtn   = useApplePress()
  const cancelGoalBtn = useApplePress()
  const saveGoalBtn   = useApplePress({ spring: true })

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="mb-8">
        <h2 className="text-3xl font-bold text-gray-800 mb-1">
          📊 {userProfile?.name ? `${userProfile.name} 的仪表盘` : '仪表盘'}
        </h2>
        {/* 格言 */}
        {userProfile?.motto && (
          <p className="text-sm text-primary/70 italic mb-2">"{userProfile.motto}"</p>
        )}
        {/* 情感化鼓励文案 */}
        {streak.current === 0 && <p className="text-gray-500">今天是新的一天，开始学习吧！第一步总是最重要的 💪</p>}
        {streak.current === 1 && <p className="text-gray-500">今天已经开始了！坚持就是胜利 ✨</p>}
        {streak.current >= 2 && streak.current < 7 && <p className="text-gray-500">你已经连续学习 <strong className="text-primary">{streak.current}</strong> 天了，势头很好！🔥</p>}
        {streak.current >= 7 && streak.current < 30 && <p className="text-gray-500">🎉 连续 <strong className="text-amber-500">{streak.current}</strong> 天！你已经养成了学习习惯，太厉害了！</p>}
        {streak.current >= 30 && <p className="text-gray-500">🏆 <strong className="text-amber-500">连续 {streak.current} 天</strong>的学习记录！你已经是学习大师了，请接受我的膝盖 🙇</p>}
        {streak.current >= 100 && <p className="text-gray-500">👑 <strong className="text-rose-500">100天以上</strong>的连续学习！你不是在学习，你就是学习本身。膜拜！🐉</p>}
      </div>

      {/* 里程碑动画 */}
      <MasteryMilestoneAnimation />

      {/* Phase 4: 仪式提醒 */}
      <RitualReminder />

      {/* 统计卡片 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-5 mb-8">
        <div className="apple-touch bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow">
          <div className="flex items-center gap-3 mb-3">
            <span className="text-2xl">🔥</span>
            <span className="text-sm text-gray-500">连续学习</span>
          </div>
          <p className="text-2xl font-bold text-orange-700">
            {(() => {
              const display = getDisplayStreak()
              return display.displayCurrent ?? streak.current
            })()} 天
          </p>
          <p className="text-xs text-gray-400 mt-1">最长 {streak.longest} 天</p>
          {/* T20: 恢复提示 */}
          {(() => {
            const display = getDisplayStreak()
            if (display.recoveryDaysLeft > 0) {
              return <p className="text-xs text-amber-600 mt-1 font-medium">🔄 恢复中，再坚持 {display.recoveryDaysLeft} 天回到完整 streak！</p>
            }
            return null
          })()}
          {/* T20: 里程碑徽章行 */}
          {streak.milestones && streak.milestones.length > 0 && (
            <div className="flex gap-1 mt-2">
              {streak.milestones.map((ms, i) => {
                const milestoneEmojis = { 3: '🌱', 7: '🌿', 14: '🌳', 30: '🔥', 60: '💎', 100: '🏆', recovered: '🔄' }
                return (
                  <span key={i} className="text-xs px-1.5 py-0.5 bg-orange-50 text-orange-600 rounded-lg font-medium" title={`${ms.level === 'recovered' ? '恢复' : ms.level + '天'} streak 里程碑`}>
                    {milestoneEmojis[ms.level] || '🏅'}{ms.level === 'recovered' ? '' : ms.level}
                  </span>
                )
              })}
            </div>
          )}
        </div>
        <StatCard icon="🧠" label="今日待复习" value={`${dueCount} 张`} color="bg-indigo-50 text-indigo-700" />
        <StatCard icon="📝" label="笔记总数" value={`${notes.length} 篇`} color="bg-sky-50 text-sky-700" />
        <StatCard icon="🃏" label="闪卡总数" value={`${flashcards.length} 张`} color="bg-amber-50 text-amber-700" />
        <StatCard icon="🎓" label="费曼学习" value={`${feynmanSessions.length} 次`} color="bg-violet-50 text-violet-700" />
      </div>

      {/* 快捷操作 */}
      <div className="mb-8">
        <h3 className="text-lg font-semibold text-gray-800 mb-3">⚡ 快捷操作</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            onClick={() => navigate('/review')}
            className="p-5 bg-gradient-to-br from-indigo-50 to-indigo-100 rounded-xl border border-indigo-200 hover:shadow-md transition-all flex flex-col items-center gap-2 group"
          >
            <span className="text-3xl group-hover:scale-110 transition-transform">🧠</span>
            <span className="font-semibold text-indigo-700">开始复习</span>
            <span className="text-xs text-indigo-500">待复习 {dueCount} 张</span>
          </button>
          <button
            onClick={() => navigate('/notes')}
            className="p-5 bg-gradient-to-br from-sky-50 to-sky-100 rounded-xl border border-sky-200 hover:shadow-md transition-all flex flex-col items-center gap-2 group"
          >
            <span className="text-3xl group-hover:scale-110 transition-transform">📝</span>
            <span className="font-semibold text-sky-700">记笔记</span>
            <span className="text-xs text-sky-500">记录学习心得</span>
          </button>
          <button
            onClick={() => navigate('/adaptive-path')}
            className="p-5 bg-gradient-to-br from-amber-50 to-amber-100 rounded-xl border border-amber-200 hover:shadow-md transition-all flex flex-col items-center gap-2 group"
          >
            <span className="text-3xl group-hover:scale-110 transition-transform">🕸️</span>
            <span className="font-semibold text-amber-700">自适应路径</span>
            <span className="text-xs text-amber-500">智能学习导航</span>
          </button>
        </div>
      </div>

      {/* ==================== 互联升级新增：学习闭环进度卡片 ==================== */}
      {(cycleStats.total > 0 || activeCycles.length > 0) && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-gray-800">🚀 今日学习闭环</h3>
            <button
              onClick={() => navigate('/notes')}
              className="text-sm text-primary hover:underline font-medium"
            >
              开始新闭环 →
            </button>
          </div>
          {/* 今日闭环统计 */}
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="bg-green-50 rounded-xl p-3 text-center">
              <p className="text-xl font-bold text-green-600">{cycleStats.completed}</p>
              <p className="text-xs text-green-500">已完成</p>
            </div>
            <div className="bg-gray-50 rounded-xl p-3 text-center">
              <p className="text-xl font-bold text-gray-500">{cycleStats.partial}</p>
              <p className="text-xs text-gray-400">部分完成</p>
            </div>
            <div className="bg-indigo-50 rounded-xl p-3 text-center">
              <p className="text-xl font-bold text-indigo-600">{cycleStats.inProgress}</p>
              <p className="text-xs text-indigo-500">进行中</p>
            </div>
          </div>
          {/* 进行中的闭环进度 — T19: 用 CycleProgressRing 替代线性 CycleProgressBar */}
          {activeCycles.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs font-medium text-gray-500">进行中的闭环：</p>
              {activeCycles.slice(0, 3).map(cycle => {
                const note = notes.find(n => n.id === cycle.noteId)
                return (
                  <div key={cycle.id} className="p-3 bg-gray-50 rounded-lg">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium text-gray-700 truncate">
                        📝 {note?.title || '未知笔记'}
                      </span>
                      <span className="text-[10px] text-gray-400">
                        {cycle.completedSteps}/5 步
                      </span>
                    </div>
                    <CycleProgressRing
                      steps={cycle.steps}
                      cycleId={cycle.id}
                      size="sm"
                      onStepClick={(stepName) => {
                        const navMap = { flashcard: '/flashcards', review: '/review', feynman: '/feynman', reflection: '/reflections' }
                        if (navMap[stepName]) navigate(navMap[stepName])
                      }}
                    />
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* PathFlow 双引擎面板：今日推荐路径 + 心流状态 */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 mb-8">
        {/* 左 60%: 今日推荐路径 */}
        <div className="lg:col-span-3 bg-white rounded-xl shadow-sm border border-gray-100 p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-gray-800 flex items-center gap-2">
              🧭 今日推荐路径
            </h3>
            <button
              onClick={() => { refreshPathRecommendations(); }}
              className="text-sm text-primary hover:underline"
            >
              🔄 刷新
            </button>
          </div>
          {pathRecommendationsLoading ? (
            <div className="text-center py-8 text-gray-400">加载推荐中...</div>
          ) : pathRecommendations.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-gray-400 text-sm mb-3">掌握更多知识节点后自动生成推荐</p>
              <button
                onClick={() => navigate('/adaptive-path')}
                className="px-4 py-2 bg-primary/10 text-primary rounded-lg text-sm font-medium hover:bg-primary/20 transition-colors"
              >
                前往自适应路径 →
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {pathRecommendations.map((rec, idx) => (
                <div key={rec.nodeId} className="path-card flex items-center gap-4 p-4 rounded-xl border border-gray-200 hover:border-amber-300 hover:bg-amber-50/50 cursor-pointer transition-all" onClick={() => navigate('/adaptive-path')}>
                  <div className="flex-shrink-0 w-10 h-10 rounded-full bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-white font-bold text-sm shadow-sm">
                    {idx + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="font-semibold text-gray-800">{rec.label}</span>
                      <span className="px-2 py-0.5 text-xs rounded-full bg-amber-100 text-amber-700 font-medium">
                        ZPD {rec.zpdScore}分
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 truncate">{rec.reason}</p>
                  </div>
                  <div className="flex-shrink-0 text-right">
                    <p className="text-sm font-bold text-gray-700">{rec.estimatedTimeMin}m</p>
                    <p className="text-[10px] text-gray-400">预计时间</p>
                  </div>
                </div>
              ))}
              <button
                onClick={() => navigate('/adaptive-path')}
                className="w-full py-2 text-sm text-primary hover:bg-primary/5 rounded-lg transition-colors font-medium"
              >
                查看完整路径 →
              </button>
            </div>
          )}
        </div>

        {/* 右 40%: 心流状态 */}
        <div className="lg:col-span-2 bg-white rounded-xl shadow-sm border border-gray-100 p-6">
          <h3 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
            🎯 心流状态
          </h3>

          <EnergyCurve energyProfile={energyProfile} />

          {/* Habit strength */}
          <div className="mt-4 bg-gradient-to-r from-indigo-50 to-blue-50 rounded-xl p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-gray-600">🔥 习惯强度</span>
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                flowSummary.habitLevel === 'stable' ? 'bg-green-100 text-green-700' :
                flowSummary.habitLevel === 'building' ? 'bg-blue-100 text-blue-700' :
                flowSummary.habitLevel === 'recovering' ? 'bg-amber-100 text-amber-700' :
                'bg-gray-100 text-gray-600'
              }`}>
                {flowSummary.habitLabel}
              </span>
            </div>
            <div className="h-2 bg-white/50 rounded-full overflow-hidden mb-2">
              <div
                className="h-full bg-gradient-to-r from-indigo-400 to-blue-500 rounded-full transition-all duration-700"
                style={{ width: `${Math.round(flowSummary.habitScore * 100)}%` }}
              />
            </div>
            <div className="flex justify-between text-xs text-gray-500">
              <span>连续 {flowSummary.streakDays} 天</span>
              <span>{Math.round(flowSummary.habitScore * 100)}%</span>
            </div>
          </div>

          {/* Today's flow */}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-indigo-600">
                {flowSummary.avgFlowScore || '—'}
              </p>
              <p className="text-xs text-indigo-500">今日心流均分</p>
            </div>
            <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-green-600">
                {flowSummary.sessionsToday}
              </p>
              <p className="text-xs text-green-500">今日专注次数</p>
            </div>
          </div>

          {/* Phase 3: 心流通道指示器 */}
          {flowChannel && (
            <div className="mt-4">
              <FlowChannelIndicator
                channel={flowChannel.channel}
                suggestion={flowChannel.suggestion}
              />
            </div>
          )}

          <button
            onClick={() => navigate('/focus-center')}
            className="w-full mt-4 py-2.5 bg-gradient-to-r from-indigo-500 to-purple-600 text-white rounded-xl text-sm font-semibold hover:from-indigo-600 hover:to-purple-700 transition-all shadow-sm"
          >
            🚀 开始专注
          </button>
        </div>
      </div>

      {/* 考试倒计时横幅 */}
      {upcomingExams.length > 0 && (
        <div className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-lg font-semibold text-gray-800">📅 即将到来的考试</h3>
            <button
              onClick={() => navigate('/exams')}
              className="text-sm text-primary hover:underline"
            >
              查看全部
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {upcomingExams.map(exam => {
              const now = new Date(); now.setHours(0, 0, 0, 0)
              const target = new Date(exam.examDate); target.setHours(0, 0, 0, 0)
              const days = Math.round((target - now) / 86400000)
              const isUrgent = days <= 7
              const isToday  = days === 0
              return (
                <div
                  key={exam.id}
                  onClick={() => navigate('/exams')}
                  className={`cursor-pointer bg-white rounded-xl border shadow-sm p-4 flex items-center gap-4 hover:shadow-md transition-all ${
                    isUrgent ? 'border-orange-300 ring-1 ring-orange-200' : 'border-gray-100'
                  }`}
                >
                  {/* 色条 */}
                  <div
                    className="w-1 self-stretch rounded-full flex-shrink-0"
                    style={{ backgroundColor: exam.color || '#6366f1' }}
                  />
                  {/* 大数字 */}
                  <div className="flex-shrink-0 text-center w-14">
                    <div className={`text-3xl font-black leading-none ${
                      isToday  ? 'text-red-600' :
                      days <= 3 ? 'text-red-500' :
                      days <= 7 ? 'text-orange-500' : 'text-primary'
                    }`}>
                      {days}
                    </div>
                    <div className="text-xs text-gray-400">天后</div>
                  </div>
                  {/* 信息 */}
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-gray-800 truncate text-sm">{exam.name}</p>
                    {exam.subject && (
                      <span
                        className="inline-block text-xs px-1.5 py-0.5 rounded-full text-white mt-0.5"
                        style={{ backgroundColor: exam.color || '#6366f1' }}
                      >
                        {exam.subject}
                      </span>
                    )}
                    <p className="text-xs text-gray-400 mt-1">
                      {new Date(exam.examDate).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'short' })}
                      {exam.location ? ` · ${exam.location}` : ''}
                    </p>
                    {isToday && (
                      <p className="text-xs text-red-600 font-bold animate-pulse mt-0.5">🔔 就是今天！</p>
                    )}
                    {!isToday && isUrgent && (
                      <p className="text-xs text-orange-500 font-semibold mt-0.5">⚡ 即将到来</p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* T32: 今日复习建议卡片 */}
      <div className="bg-gradient-to-br from-blue-50 to-indigo-50 p-6 rounded-xl border border-blue-200 mb-8">
        <h3 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
          📋 今日复习建议
        </h3>
        {hasAnySuggestion ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {dailySuggestions.dueCards > 0 && (
              <button
                onClick={() => navigate('/review')}
                className="bg-white rounded-xl p-4 text-center hover:shadow-md transition-all border border-blue-100 cursor-pointer group"
              >
                <span className="text-2xl group-hover:scale-110 transition-transform">⏰</span>
                <p className="text-2xl font-bold text-blue-600 mt-1">{dailySuggestions.dueCards}</p>
                <p className="text-xs text-gray-500">今日待复习闪卡</p>
                <p className="text-[10px] text-blue-400 mt-1 group-hover:text-blue-600">去复习 →</p>
              </button>
            )}
            {dailySuggestions.activeCyclesCount > 0 && (
              <button
                onClick={() => navigate('/notes')}
                className="bg-white rounded-xl p-4 text-center hover:shadow-md transition-all border border-green-100 cursor-pointer group"
              >
                <span className="text-2xl group-hover:scale-110 transition-transform">🔄</span>
                <p className="text-2xl font-bold text-green-600 mt-1">{dailySuggestions.activeCyclesCount}</p>
                <p className="text-xs text-gray-500">未完成闭环</p>
                <p className="text-[10px] text-green-400 mt-1 group-hover:text-green-600">继续闭环 →</p>
              </button>
            )}
            {dailySuggestions.urgentExamsCount > 0 && (
              <button
                onClick={() => navigate('/exams')}
                className="bg-white rounded-xl p-4 text-center hover:shadow-md transition-all border border-orange-100 cursor-pointer group"
              >
                <span className="text-2xl group-hover:scale-110 transition-transform">🎯</span>
                <p className="text-2xl font-bold text-orange-600 mt-1">{dailySuggestions.urgentExamsCount}</p>
                <p className="text-xs text-gray-500">考试冲刺（≤7天）</p>
                <p className="text-[10px] text-orange-400 mt-1 group-hover:text-orange-600">查看考试 →</p>
              </button>
            )}
            {dailySuggestions.unmasteredNodes > 0 && (
              <button
                onClick={() => navigate('/adaptive-path')}
                className="bg-white rounded-xl p-4 text-center hover:shadow-md transition-all border border-violet-100 cursor-pointer group"
              >
                <span className="text-2xl group-hover:scale-110 transition-transform">🧠</span>
                <p className="text-2xl font-bold text-violet-600 mt-1">{dailySuggestions.unmasteredNodes}</p>
                <p className="text-xs text-gray-500">未掌握知识点</p>
                <p className="text-[10px] text-violet-400 mt-1 group-hover:text-violet-600">查看路径 →</p>
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-xl p-6 text-center border border-blue-100">
            <p className="text-2xl mb-2">✨</p>
            <p className="text-sm text-gray-500">今天暂时没有待办，继续加油！😊</p>
          </div>
        )}
      </div>

      {/* Phase 2: 学习指挥中心 */}
      <div className="mb-8">
        <GoalCommander />
      </div>

      {/* 今日目标进度 */}
      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-8">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-gray-800">📊 每日子目标</h3>
          <button onClick={() => { setGoalDraft({ ...dailyGoals }); setShowGoalEditor(true) }}
            {...editGoalBtn.handlers} style={editGoalBtn.style}
            className="text-sm text-primary hover:underline">编辑目标</button>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <GoalBar label="复习闪卡" {...goalProgress.review} />
          <GoalBar label="番茄钟" {...goalProgress.pomodoro} />
          <GoalBar label="新建笔记" {...goalProgress.note} />
          <GoalBar label="新增闪卡" {...goalProgress.newCards} />
        </div>
        {getTodayFocusMinutes() > 0 && (
          <p className="text-sm text-gray-500 mt-3">🍅 今日专注 {getTodayFocusMinutes()} 分钟 · {getTodayPomodoroCount()} 个番茄钟</p>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8">
        {/* 本周活动 */}
        <div className="lg:col-span-2 bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">📈 本周学习活动</h3>
          <div className="flex items-end justify-between h-40 gap-2">
            {weekData.map((d, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-2">
                <div className="w-full bg-gray-100 rounded-t-lg relative" style={{ height: '120px' }}>
                  <div
                    className="absolute bottom-0 left-0 right-0 bg-primary rounded-t-lg transition-all duration-500"
                    style={{ height: `${d.height}%` }}
                    title={`${d.value} 次复习`}
                  />
                </div>
                <div className="text-center">
                  <p className="text-xs text-gray-500">{weekLabels[i].day}</p>
                  <p className="text-[10px] text-gray-400">{weekLabels[i].date}</p>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-gray-500">
            <span>今日已复习：<strong className="text-primary">{todayReviewed}</strong> 次</span>
            <span>本周累计：<strong className="text-primary">{weekData.reduce((s, d) => s + d.value, 0)}</strong> 次</span>
          </div>
        </div>

        {/* 最近笔记 */}
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">📝 最近笔记</h3>
          {recentNotes.length === 0 ? (
            <p className="text-gray-400 text-sm text-center py-8">还没有笔记，去创建第一篇吧！</p>
          ) : (
            <div className="space-y-3">
              {recentNotes.map(note => (
                <div key={note.id} className="apple-touch p-3 rounded-lg bg-gray-50 hover:bg-gray-100 transition-colors" onClick={() => navigate(`/notes/${note.id}`)}>
                  <p className="font-medium text-gray-800 text-sm truncate">{note.title}</p>
                  <p className="text-xs text-gray-400 mt-1">
                    {note.tags?.length > 0 && <span className="mr-2">🏷️ {note.tags.slice(0, 3).join(', ')}</span>}
                    {new Date(note.updatedAt).toLocaleDateString('zh-CN')}
                  </p>
                </div>
              ))}
            </div>
          )}
          <div className="mt-4 pt-4 border-t border-gray-100">
            <div className="flex justify-between text-sm">
              <span className="text-gray-500">复习完成率</span>
              <span className="font-semibold text-primary">{flashcards.length > 0 ? Math.round(((flashcards.filter(c => (c.correctCount || 0) > 0).length / flashcards.length) * 100)) : 0}%</span>
            </div>
            <div className="mt-2 h-2 bg-gray-100 rounded-full overflow-hidden">
              <div className="h-full bg-primary rounded-full transition-all duration-500"
                style={{ width: `${flashcards.length > 0 ? Math.round(((flashcards.filter(c => (c.correctCount || 0) > 0).length / flashcards.length) * 100)) : 0}%` }} />
            </div>
          </div>
        </div>
      </div>

      {/* 学习热力图 */}
      <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-8">
        <h3 className="text-lg font-semibold text-gray-800 mb-4">🔥 学习热力图</h3>
        <div className="flex gap-1 overflow-x-auto pb-2">
          {Array.from({ length: 28 }).map((_, weekIdx) => (
            <div key={weekIdx} className="flex flex-col gap-1">
              {Array.from({ length: 7 }).map((__, dayIdx) => {
                const cell = heatmapCells[weekIdx * 7 + dayIdx]
                if (!cell) return <div key={dayIdx} className="w-3 h-3 rounded-sm" />
                return (
                  <div
                    key={dayIdx}
                    className={`w-3 h-3 rounded-sm ${heatmapLevel(cell.count)} transition-colors`}
                    title={`${cell.date}: ${cell.count > 0 ? cell.count + ' 次学习活动' : '无活动'}`}
                  />
                )
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 mt-3 text-xs text-gray-400">
          <span>少</span>
          <div className="w-3 h-3 rounded-sm bg-gray-100" />
          <div className="w-3 h-3 rounded-sm bg-green-200" />
          <div className="w-3 h-3 rounded-sm bg-green-300" />
          <div className="w-3 h-3 rounded-sm bg-green-400" />
          <div className="w-3 h-3 rounded-sm bg-green-500" />
          <span>多</span>
        </div>
      </div>

      {/* 掌握度趋势 + 专注时长 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">📊 复习准确率趋势（14天）</h3>
          <div className="flex items-end gap-1 h-32">
            {masteryTrend.map((d, i) => (
              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                <div className="w-full bg-gray-100 rounded-t relative" style={{ height: '80px' }}>
                  <div className="absolute bottom-0 left-0 right-0 bg-emerald-400 rounded-t transition-all"
                    style={{ height: `${d.rate}%` }} title={`${d.label}: ${d.rate}% (${d.total}次)`} />
                </div>
                <span className="text-[9px] text-gray-400">{d.label}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">⏱️ 本周专注时长（分钟）</h3>
          <div className="flex items-end gap-2 h-32">
            {weeklyStudyMinutes.map((mins, i) => {
              const max = Math.max(...weeklyStudyMinutes, 1)
              const height = Math.round((mins / max) * 100)
              return (
                <div key={i} className="flex-1 flex flex-col items-center gap-1">
                  <div className="w-full bg-gray-100 rounded-t relative" style={{ height: '100px' }}>
                    <div className="absolute bottom-0 left-0 right-0 bg-sky-400 rounded-t transition-all" style={{ height: `${height}%` }} />
                  </div>
                  <span className="text-[10px] text-gray-400">{weekLabels[i].day}</span>
                  <span className="text-[9px] text-gray-500">{mins}m</span>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* 知识掌握度分析 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">📊 知识掌握度分析</h3>
          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-600">🎯 已掌握</span>
                <span className="font-medium text-emerald-600">{masteryAnalysis.mastered} 张 ({masteryAnalysis.masteredPercent}%)</span>
              </div>
              <div className="h-3 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-400 rounded-full transition-all duration-700" style={{ width: `${masteryAnalysis.masteredPercent}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-600">📚 学习中</span>
                <span className="font-medium text-amber-600">{masteryAnalysis.learning} 张 ({masteryAnalysis.learningPercent}%)</span>
              </div>
              <div className="h-3 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full bg-amber-400 rounded-full transition-all duration-700" style={{ width: `${masteryAnalysis.learningPercent}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-gray-600">🃏 未学习</span>
                <span className="font-medium text-gray-400">{masteryAnalysis.new} 张 ({masteryAnalysis.newPercent}%)</span>
              </div>
              <div className="h-3 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full bg-gray-300 rounded-full transition-all duration-700" style={{ width: `${masteryAnalysis.newPercent}%` }} />
              </div>
            </div>
          </div>
          <p className="text-xs text-gray-400 mt-4">💡 掌握标准：正确回答 ≥5 次且间隔等级 ≥3</p>
        </div>

        {/* 专注时段分析 */}
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100">
          <h3 className="text-lg font-semibold text-gray-800 mb-4">⏱️ 专注时段分析</h3>
          <div className="space-y-3">
            <p className="text-sm text-gray-500">基于你的番茄钟记录，分析出的最高效率时段：</p>
            {bestFocusHours.length > 0 ? (
              <div className="space-y-2">
                {bestFocusHours.map((h, i) => (
                  <div key={h.index} className="flex items-center gap-3 p-3 bg-gradient-to-r from-sky-50 to-blue-50 rounded-lg">
                    <span className="text-2xl">{i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'}</span>
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{h.shortHour}:00 - {parseInt(h.shortHour) + 1}:00</p>
                      <p className="text-xs text-gray-500">平均效率 {h.efficiency} 分钟/次 · 完成 {h.count} 次</p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-bold text-sky-600">{h.minutes}</p>
                      <p className="text-xs text-gray-400">总分钟</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-gray-400 text-center py-4">暂无数据，快去完成几个番茄钟吧！🍅</p>
            )}
          </div>
          <div className="mt-4 pt-4 border-t border-gray-100">
            <p className="text-xs text-gray-400">💡 建议在最高效时段安排最重要的学习任务</p>
          </div>
        </div>
      </div>

      {/* Phase 1: 技能树 — 能力感可视化 */}
      <div className="mb-8">
        <SkillTree compact />
      </div>

      {/* 费曼学习法洞察 */}
      {feynmanSessions.length > 0 && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-gray-800">🎓 费曼学习洞察</h3>
            <button onClick={() => navigate('/feynman')} className="text-sm text-violet-500 hover:text-violet-700 hover:underline font-medium">
              开始新学习 →
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
            {(() => {
              const stats = { total: feynmanSessions.length, avgLevel: Math.round(feynmanSessions.reduce((s, x) => s + (x.finalLevel || 0), 0) / Math.max(feynmanSessions.length, 1)), best: Math.max(...feynmanSessions.map(x => x.finalLevel || 0)), totalConcepts: new Set(feynmanSessions.map(x => x.concept).filter(Boolean)).size }
              return (
                <>
                  <div className="bg-violet-50 rounded-xl p-4 text-center">
                    <p className="text-2xl font-bold text-violet-600">{stats.avgLevel}%</p>
                    <p className="text-xs text-violet-500">平均理解度</p>
                  </div>
                  <div className="bg-green-50 rounded-xl p-4 text-center">
                    <p className="text-2xl font-bold text-green-600">{stats.best}%</p>
                    <p className="text-xs text-green-500">最高理解度</p>
                  </div>
                  <div className="bg-amber-50 rounded-xl p-4 text-center">
                    <p className="text-2xl font-bold text-amber-600">{stats.totalConcepts}</p>
                    <p className="text-xs text-amber-500">掌握概念数</p>
                  </div>
                </>
              )
            })()}
          </div>
          <div>
            <p className="text-xs font-medium text-gray-500 mb-2">📋 最近费曼学习</p>
            <div className="space-y-2">
              {[...feynmanSessions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 3).map(session => (
                <div key={session.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-lg hover:bg-violet-50 transition-colors cursor-pointer" onClick={() => navigate('/feynman')}>
                  <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${RATING_COLORS[session.finalRating] || 'text-gray-600 bg-gray-100'}`}>{session.finalRating || '—'}</span>
                  <span className="flex-1 text-sm text-gray-700 font-medium truncate">{session.concept || '未命名'}</span>
                  <span className="text-xs text-gray-400">{session.finalLevel || 0}%</span>
                  <span className="text-[10px] text-gray-400">{new Date(session.createdAt).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 反思日记摘要 */}
      {reflections.length > 0 && (
        <div className="bg-white p-6 rounded-xl shadow-sm border border-gray-100 mb-8">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-gray-800">📝 最近反思</h3>
            <button onClick={() => navigate('/reflections')} className="text-sm text-indigo-500 hover:text-indigo-700 hover:underline font-medium">
              查看全部 →
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[...reflections].sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt)).slice(0, 3).map(ref => (
              <div key={ref.id}
                className="p-4 bg-indigo-50/60 rounded-xl border border-indigo-100 cursor-pointer hover:bg-indigo-50 transition-colors"
                onClick={() => navigate('/reflections')}
              >
                <p className="font-semibold text-gray-800 text-sm truncate mb-1">{ref.title || '无标题'}</p>
                <p className="text-xs text-gray-500 line-clamp-2 mb-2">{ref.content || '无内容'}</p>
                <p className="text-[10px] text-gray-400">{new Date(ref.updatedAt || ref.createdAt).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 目标编辑弹窗 */}      {showGoalEditor && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowGoalEditor(false)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="p-6 border-b border-gray-100">
              <h3 className="text-lg font-semibold text-gray-800">🎯 设置每日目标</h3>
            </div>
            <div className="p-6 space-y-4">
              <GoalInput label="每日复习闪卡数" value={goalDraft.reviewTarget} onChange={v => setGoalDraft({ ...goalDraft, reviewTarget: v })} />
              <GoalInput label="每日番茄钟数" value={goalDraft.pomodoroTarget} onChange={v => setGoalDraft({ ...goalDraft, pomodoroTarget: v })} />
              <GoalInput label="每日新建笔记数" value={goalDraft.noteTarget} onChange={v => setGoalDraft({ ...goalDraft, noteTarget: v })} />
              <GoalInput label="每日新增闪卡数" value={goalDraft.newCardsTarget} onChange={v => setGoalDraft({ ...goalDraft, newCardsTarget: v })} />
            </div>
            <div className="p-6 border-t border-gray-100 flex justify-end gap-3">
              <button onClick={() => setShowGoalEditor(false)} {...cancelGoalBtn.handlers} style={cancelGoalBtn.style} className="px-5 py-2 text-gray-600 hover:bg-gray-100 rounded-lg">取消</button>
              <button onClick={handleSaveGoals} {...saveGoalBtn.handlers} style={saveGoalBtn.style} className="px-5 py-2 bg-primary text-white rounded-lg hover:bg-primary/90">保存</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
})

function StatCard({ icon, label, value, sub, color }) {
  return (
    <div className="apple-touch bg-white p-5 rounded-xl shadow-sm border border-gray-100 hover:shadow-md transition-shadow">
      <div className="flex items-center gap-3 mb-3">
        <span className="text-2xl">{icon}</span>
        <span className="text-sm text-gray-500">{label}</span>
      </div>
      <p className={`text-2xl font-bold ${color.split(' ')[1]}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400 mt-1">{sub}</p>}
    </div>
  )
}

function GoalBar({ label, current, target, percent }) {
  return (
    <div>
      <div className="flex justify-between text-sm mb-1">
        <span className="text-gray-600">{label}</span>
        <span className="text-gray-800 font-medium">{current} / {target}</span>
      </div>
      <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
        <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${percent}%` }} />
      </div>
    </div>
  )
}

function GoalInput({ label, value, onChange }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input
        type="number"
        min={0}
        value={value}
        onChange={e => onChange(parseInt(e.target.value) || 0)}
        className="w-full px-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50"
      />
    </div>
  )
}
