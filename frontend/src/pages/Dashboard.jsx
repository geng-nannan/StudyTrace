import { useState, useEffect, useMemo, memo } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { useApplePress } from '../utils/applePress.js'
import { buildReviewQueue } from '../services/reviewQueue.js'
import FirstRunGuide from '../components/onboarding/FirstRunGuide.jsx'

export default memo(function Dashboard() {
  const navigate = useNavigate()
  const notes = useStore((s) => s.notes)
  const flashcards = useStore((s) => s.flashcards)
  const graphNodes = useStore((s) => s.graphNodes)
  const reviewLog = useStore((s) => s.reviewLog)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const getDueWrongAnswers = useStore((s) => s.getDueWrongAnswers)
  const getDueFlashcards = useStore((s) => s.getDueFlashcards)
  const streak = useStore((s) => s.streak)
  const getDisplayStreak = useStore((s) => s.getDisplayStreak)
  const getTodayGoalProgress = useStore((s) => s.getTodayGoalProgress)
  const dailyGoals = useStore((s) => s.dailyGoals)
  const setDailyGoals = useStore((s) => s.setDailyGoals)
  const getWeeklyStudyMinutes = useStore((s) => s.getWeeklyStudyMinutes)
  const studyTime = useStore((s) => s.studyTime)
  const weeklyStudyMinutes = useMemo(() => getWeeklyStudyMinutes(), [getWeeklyStudyMinutes, studyTime])

  // ===== 考试倒计时 =====
  const exams           = useStore((s) => s.exams)
  const getUpcomingExams = useStore((s) => s.getUpcomingExams)
  const getUrgentExams   = useStore((s) => s.getUrgentExams)
  const bktParams = useStore((s) => s.bktParams)
  const upcomingExams   = useMemo(() => getUpcomingExams(3), [exams, getUpcomingExams])

  // 今日复习建议各项数据
  const dailySuggestions = useMemo(() => {
    const dueCards = getDueFlashcards().length
    const dueWrongs = getDueWrongAnswers ? getDueWrongAnswers().length : 0
    const urgentExamsCount = getUrgentExams(7).length
    let unmasteredNodes = 0
    graphNodes.forEach(node => {
      const label = node.label.toLowerCase()
      const relatedCards = flashcards.filter(c =>
        (c.tags || []).some(t => t.toLowerCase().includes(label)) ||
        c.front.toLowerCase().includes(label)
      )
      if (!(relatedCards.length > 0)) {
        unmasteredNodes++
      }
    })
    return { dueCards, dueWrongs, urgentExamsCount, unmasteredNodes }
  }, [flashcards, getDueFlashcards, getUrgentExams, graphNodes, getDueWrongAnswers])

  const hasAnySuggestion = dailySuggestions.dueCards > 0 || dailySuggestions.dueWrongs > 0 || dailySuggestions.urgentExamsCount > 0 || dailySuggestions.unmasteredNodes > 0

  const [dueCount, setDueCount] = useState(0)
  const [dueWrongCount, setDueWrongCount] = useState(0)
  const [todayReviewed, setTodayReviewed] = useState(0)
  const [showGoalEditor, setShowGoalEditor] = useState(false)
  const [goalDraft, setGoalDraft] = useState({ ...dailyGoals })

  useEffect(() => {
    setDueCount(getDueFlashcards().length)
    if (getDueWrongAnswers) setDueWrongCount(getDueWrongAnswers().length)
    const today = new Date().toDateString()
    setTodayReviewed(reviewLog.filter(l => new Date(l.timestamp).toDateString() === today).length)
  }, [flashcards, reviewLog, getDueFlashcards, getDueWrongAnswers, wrongAnswers])

  const goalProgress = useMemo(() => getTodayGoalProgress(), [flashcards, reviewLog, notes, getTodayGoalProgress])

  const queueItems = useMemo(() => buildReviewQueue({
    flashcards,
    wrongAnswers,
    bktParams,
    graphNodes,
    plannerTasks: [],
    exams,
  }), [flashcards, wrongAnswers, bktParams, graphNodes, exams])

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
          📊 今日
        </h2>
        {/* 情感化鼓励文案 */}
        {streak.current === 0 && <p className="text-gray-500">今天是新的一天，开始学习吧！第一步总是最重要的 💪</p>}
        {streak.current === 1 && <p className="text-gray-500">今天已经开始了！坚持就是胜利 ✨</p>}
        {streak.current >= 2 && streak.current < 7 && <p className="text-gray-500">你已经连续学习 <strong className="text-primary">{streak.current}</strong> 天了，势头很好！🔥</p>}
        {streak.current >= 7 && streak.current < 30 && <p className="text-gray-500">🎉 连续 <strong className="text-amber-500">{streak.current}</strong> 天！你已经养成了学习习惯，太厉害了！</p>}
        {streak.current >= 30 && <p className="text-gray-500">🏆 <strong className="text-amber-500">连续 {streak.current} 天</strong>的学习记录！你已经是学习大师了，请接受我的膝盖 🙇</p>}
        {streak.current >= 100 && <p className="text-gray-500">👑 <strong className="text-rose-500">100天以上</strong>的连续学习！你不是在学习，你就是学习本身。膜拜！🐉</p>}
      </div>

      {notes.length === 0 && flashcards.length === 0 && wrongAnswers.length === 0 && graphNodes.length === 0 && (
        <FirstRunGuide />
      )}

      {/* 统计卡片 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 mb-8">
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
        <StatCard icon="📝" label="待复习错题" value={`${dueWrongCount} 题`} color="bg-rose-50 text-rose-700" />
        <StatCard icon="📝" label="笔记总数" value={`${notes.length} 篇`} color="bg-sky-50 text-sky-700" />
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
            {dailySuggestions.dueWrongs > 0 && (
              <button
                onClick={() => navigate('/wrong-answers')}
                className="bg-white rounded-xl p-4 text-center hover:shadow-md transition-all border border-rose-100 cursor-pointer group"
              >
                <span className="text-2xl group-hover:scale-110 transition-transform">❌</span>
                <p className="text-2xl font-bold text-rose-600 mt-1">{dailySuggestions.dueWrongs}</p>
                <p className="text-xs text-gray-500">今日待复习错题</p>
                <p className="text-[10px] text-rose-400 mt-1 group-hover:text-rose-600">去复习 →</p>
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

      {/* 今日复习队列 */}
      <div className="bg-gradient-to-br from-emerald-50 to-teal-50 p-6 rounded-xl border border-emerald-200 mb-8">
        <h3 className="text-lg font-semibold text-gray-800 mb-4 flex items-center gap-2">
          📋 今日复习队列
        </h3>
        {queueItems.length > 0 ? (
          <div className="space-y-3">
            {queueItems.slice(0, 3).map(item => (
              <div key={item.id} className="bg-white rounded-xl p-4 border border-emerald-100 flex items-center gap-3 hover:shadow-md transition-shadow">
                <div className={`w-2 h-10 rounded-full flex-shrink-0 ${
                  item.priority === 1 ? 'bg-red-400' :
                  item.priority === 2 ? 'bg-orange-400' :
                  item.priority === 3 ? 'bg-emerald-400' :
                  item.priority === 4 ? 'bg-blue-400' : 'bg-gray-300'
                }`} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-800 truncate">{item.title}</p>
                  <p className="text-xs text-gray-500 mt-0.5">{item.reason}</p>
                </div>
                <span className={`text-xs px-2 py-1 rounded-full font-medium shrink-0 ${
                  item.priority === 1 ? 'bg-red-50 text-red-600' :
                  item.priority === 2 ? 'bg-orange-50 text-orange-600' :
                  item.priority === 3 ? 'bg-emerald-50 text-emerald-600' :
                  item.priority === 4 ? 'bg-blue-50 text-blue-600' : 'bg-gray-50 text-gray-500'
                }`}>
                  {item.priorityLabel}
                </span>
              </div>
            ))}
            {queueItems.length > 3 && (
              <button
                onClick={() => navigate('/review')}
                className="w-full py-2 text-sm text-emerald-600 hover:text-emerald-700 font-medium text-center"
              >
                查看全部 {queueItems.length} 项 →
              </button>
            )}
          </div>
        ) : (
          <div className="bg-white rounded-xl p-6 text-center border border-emerald-100">
            <p className="text-2xl mb-2">✅</p>
            <p className="text-sm text-gray-500">队列已清空，没有待复习项目！</p>
          </div>
        )}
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
        </div>
      </div>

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
