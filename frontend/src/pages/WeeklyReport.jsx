import { useState, useMemo, useEffect } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import CycleProgressBar from '../components/cycle/CycleProgressBar.jsx'
import PageTransition from '../components/PageTransition.jsx'

export default function WeeklyReport() {
  const navigate = useNavigate()
  const pomodoroSessions = useStore(s => s.pomodoroSessions)
  const flashcards = useStore(s => s.flashcards)
  const reviewLog = useStore(s => s.reviewLog)
  const learningCycleLogs = useStore(s => s.learningCycleLogs)
  const globalTags = useStore(s => s.globalTags)
  const feynmanSessions = useStore(s => s.feynmanSessions)
  const reflections = useStore(s => s.reflections)
  const notes = useStore(s => s.notes)
  const getWeeklyStudyMinutes = useStore(s => s.getWeeklyStudyMinutes)
  const studyTime = useStore(s => s.studyTime)
  const aiConfig = useStore(s => s.aiConfig)
  const getDueFlashcards = useStore(s => s.getDueFlashcards)

  // 本周数据
  const weekData = useMemo(() => {
    const now = new Date()
    const weekStart = new Date(now)
    weekStart.setDate(now.getDate() - now.getDay() + 1) // 本周一
    weekStart.setHours(0, 0, 0, 0)
    const weekEnd = new Date(weekStart)
    weekEnd.setDate(weekStart.getDate() + 7)

    const isThisWeek = (date) => {
      const d = new Date(date)
      return d >= weekStart && d < weekEnd
    }

    // 学习时间（番茄钟）
    const weekPomodoros = pomodoroSessions.filter(s => s.completed && isThisWeek(s.endTime || s.startTime))
    const weekMinutes = weekPomodoros.reduce((sum, s) => sum + (s.duration || 25), 0)

    // 复习统计
    const weekReviews = reviewLog.filter(l => isThisWeek(l.timestamp))
    const reviewRate = flashcards.length > 0 ? Math.round((weekReviews.length / flashcards.length) * 100) : 0

    // 闭环统计
    const weekCycles = learningCycleLogs.filter(l => isThisWeek(l.createdAt))
    const completedCycles = weekCycles.filter(l => l.steps?.every(s => s.status === 'completed')).length
    const partialCycles = weekCycles.filter(l => l.steps?.some(s => s.status === 'completed') && !l.steps?.every(s => s.status === 'completed')).length

    // 新增内容
    const weekNotes = notes.filter(n => isThisWeek(n.createdAt))
    const weekCards = flashcards.filter(c => isThisWeek(c.createdAt))
    const weekFeynman = feynmanSessions.filter(s => isThisWeek(s.createdAt || s.startTime))
    const weekReflections = reflections.filter(r => isThisWeek(r.createdAt || r.date))

    return {
      weekStart, weekEnd, weekMinutes, weekPomodoros,
      weekReviews, reviewRate, completedCycles, partialCycles,
      weekNotes, weekCards, weekFeynman, weekReflections,
      totalCycles: weekCycles.length,
    }
  }, [pomodoroSessions, flashcards, reviewLog, learningCycleLogs, notes, feynmanSessions, reflections])

  // 上周数据对比
  const lastWeekData = useMemo(() => {
    const now = new Date()
    const lastWeekStart = new Date(now)
    lastWeekStart.setDate(now.getDate() - now.getDay() + 1 - 7)
    lastWeekStart.setHours(0, 0, 0, 0)
    const lastWeekEnd = new Date(lastWeekStart)
    lastWeekEnd.setDate(lastWeekStart.getDate() + 7)

    const isLastWeek = (date) => {
      const d = new Date(date)
      return d >= lastWeekStart && d < lastWeekEnd
    }

    const lastPomodoros = pomodoroSessions.filter(s => s.completed && isLastWeek(s.endTime || s.startTime))
    const lastMinutes = lastPomodoros.reduce((sum, s) => sum + (s.duration || 25), 0)
    const lastReviews = reviewLog.filter(l => isLastWeek(l.timestamp))

    return { minutes: lastMinutes, reviews: lastReviews.length, pomodoros: lastPomodoros.length }
  }, [pomodoroSessions, reviewLog])

  // 标签掌握度热力图
  const tagMastery = useMemo(() => {
    const tagMap = {}
    globalTags.forEach(tag => {
      const tagCards = flashcards.filter(c => (c.tags || []).includes(tag.name))
      const reviewed = tagCards.filter(c => c.reviewCount > 0).length
      tagMap[tag.name] = {
        total: tagCards.length,
        reviewed,
        rate: tagCards.length > 0 ? Math.round((reviewed / tagCards.length) * 100) : 0,
      }
    })
    return Object.entries(tagMap).sort((a, b) => b[1].rate - a[1].rate)
  }, [globalTags, flashcards])

  // AI 总结
  const [aiSummary, setAiSummary] = useState('')
  const [aiLoading, setAiLoading] = useState(false)

  const generateAiSummary = async () => {
    setAiLoading(true)
    try {
      const summaryData = `本周学习${weekData.weekMinutes}分钟，复习${weekData.weekReviews.length}次，完成${weekData.completedCycles}个闭环，新增${weekData.weekNotes.length}篇笔记和${weekData.weekCards.length}张闪卡。`
      const response = await fetch(`${aiConfig.baseUrl || 'https://api.deepseek.com/v1'}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${aiConfig.apiKey}`,
        },
        body: JSON.stringify({
          model: aiConfig.model || 'deepseek-chat',
          messages: [
            { role: 'system', content: '你是一位学习教练，擅长根据学习数据给出鼓励和建议。用简洁、温暖的语言总结一周学习表现，给出下周建议。不超过200字。' },
            { role: 'user', content: `请帮我总结本周学习情况：${summaryData} 上周数据：学习${lastWeekData.minutes}分钟，复习${lastWeekData.reviews}次。` },
          ],
          max_tokens: 300,
        }),
      })
      const data = await response.json()
      setAiSummary(data.choices?.[0]?.message?.content || '暂无AI总结')
    } catch {
      setAiSummary('💡 AI总结生成失败，请检查API配置')
    } finally {
      setAiLoading(false)
    }
  }

  // 对比指标
  const CompareCell = ({ label, thisWeek, lastWeek, unit = '', icon }) => {
    const diff = thisWeek - lastWeek
    const diffStr = diff > 0 ? `↑${diff}` : diff < 0 ? `↓${Math.abs(diff)}` : '持平'
    const diffColor = diff > 0 ? 'text-green-600' : diff < 0 ? 'text-red-500' : 'text-gray-400'
    return (
      <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 text-center">
        <span className="text-lg">{icon}</span>
        <p className="text-2xl font-bold text-gray-800 mt-1">{thisWeek}{unit}</p>
        <p className="text-xs text-gray-500">{label}</p>
        {lastWeek > 0 && <p className={`text-xs font-medium mt-1 ${diffColor}`}>{diffStr}</p>}
      </div>
    )
  }

  return (
    <PageTransition>
      <div className="p-8 max-w-5xl mx-auto">
        {/* 页面标题 */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-800 flex items-center gap-3">
            <span className="text-4xl">📊</span>
            学习周报
          </h1>
          <p className="text-gray-500 mt-2">
            {weekData.weekStart.toLocaleDateString('zh-CN')} ~ {new Date(weekData.weekEnd.getTime() - 1).toLocaleDateString('zh-CN')} 学习回顾
          </p>
        </div>

        {/* 本周 vs 上周对比 */}
        <div className="bg-gradient-to-br from-indigo-50 to-violet-50 rounded-2xl border border-indigo-100 p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-700 mb-4 flex items-center gap-2">
            <span>📈</span> 本周 vs 上周
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <CompareCell label="学习时间" thisWeek={weekData.weekMinutes} lastWeek={lastWeekData.minutes} unit="分" icon="⏱️" />
            <CompareCell label="复习次数" thisWeek={weekData.weekReviews.length} lastWeek={lastWeekData.reviews} icon="🧠" />
            <CompareCell label="番茄钟数" thisWeek={weekData.weekPomodoros.length} lastWeek={lastWeekData.pomodoros} icon="🍅" />
            <CompareCell label="闭环完成" thisWeek={weekData.completedCycles} lastWeek={0} icon="🔄" />
          </div>
        </div>

        {/* 复习完成率 */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-700 mb-4 flex items-center gap-2">
            <span>🧠</span> 复习完成率
          </h2>
          <div className="flex items-center gap-4">
            <div className="flex-1">
              <div className="flex justify-between text-sm mb-2">
                <span className="text-gray-600">本周复习 {weekData.weekReviews.length} 次</span>
                <span className="font-bold text-primary">{weekData.reviewRate}%</span>
              </div>
              <div className="w-full h-3 bg-gray-100 rounded-full overflow-hidden">
                <div className="h-full bg-gradient-to-r from-primary to-indigo-500 rounded-full transition-all" style={{ width: `${weekData.reviewRate}%` }} />
              </div>
              <p className="text-xs text-gray-400 mt-1">覆盖 {flashcards.length} 张闪卡中的 {weekData.weekReviews.length} 张</p>
            </div>
            <button onClick={() => navigate('/review')} className="px-4 py-2 bg-blue-50 text-blue-600 rounded-lg text-sm hover:bg-blue-100 transition-colors">
              去复习 →
            </button>
          </div>
        </div>

        {/* 闭环统计 */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-700 mb-4 flex items-center gap-2">
            <span>🚀</span> 学习闭环统计
          </h2>
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="bg-green-50 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-green-600">{weekData.completedCycles}</p>
              <p className="text-xs text-green-500">完整闭环</p>
            </div>
            <div className="bg-blue-50 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-blue-600">{weekData.partialCycles}</p>
              <p className="text-xs text-blue-500">部分完成</p>
            </div>
            <div className="bg-violet-50 rounded-xl p-3 text-center">
              <p className="text-2xl font-bold text-violet-600">{weekData.totalCycles}</p>
              <p className="text-xs text-violet-500">总闭环数</p>
            </div>
          </div>
          {weekData.totalCycles > 0 && learningCycleLogs.slice(-3).map(cycle => (
            <div key={cycle.id} className="bg-gray-50 rounded-xl p-3 mb-2">
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-medium text-gray-700">{cycle.concept || '学习闭环'}</p>
                <span className="text-xs text-gray-400">{new Date(cycle.createdAt).toLocaleDateString('zh-CN')}</span>
              </div>
              <CycleProgressBar steps={cycle.steps} size="sm" allowSkip={false} />
            </div>
          ))}
        </div>

        {/* 本周新增内容 */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-700 mb-4 flex items-center gap-2">
            <span>📝</span> 本周新增
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-amber-50 rounded-xl p-3 text-center cursor-pointer hover:bg-amber-100 transition-colors" onClick={() => navigate('/notes')}>
              <p className="text-2xl font-bold text-amber-600">{weekData.weekNotes.length}</p>
              <p className="text-xs text-amber-500">篇笔记</p>
            </div>
            <div className="bg-green-50 rounded-xl p-3 text-center cursor-pointer hover:bg-green-100 transition-colors" onClick={() => navigate('/flashcards')}>
              <p className="text-2xl font-bold text-green-600">{weekData.weekCards.length}</p>
              <p className="text-xs text-green-500">张闪卡</p>
            </div>
            <div className="bg-violet-50 rounded-xl p-3 text-center cursor-pointer hover:bg-violet-100 transition-colors" onClick={() => navigate('/feynman')}>
              <p className="text-2xl font-bold text-violet-600">{weekData.weekFeynman.length}</p>
              <p className="text-xs text-violet-500">次费曼</p>
            </div>
            <div className="bg-purple-50 rounded-xl p-3 text-center cursor-pointer hover:bg-purple-100 transition-colors" onClick={() => navigate('/reflections')}>
              <p className="text-2xl font-bold text-purple-600">{weekData.weekReflections.length}</p>
              <p className="text-xs text-purple-500">篇反思</p>
            </div>
          </div>
        </div>

        {/* 知识点掌握度热力图 */}
        {tagMastery.length > 0 && (
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 mb-6">
            <h2 className="text-lg font-semibold text-gray-700 mb-4 flex items-center gap-2">
              <span>🔥</span> 知识点掌握度
            </h2>
            <div className="space-y-2">
              {tagMastery.map(([name, data]) => {
                const bg = data.rate >= 80 ? 'bg-green-100' : data.rate >= 50 ? 'bg-yellow-100' : data.rate > 0 ? 'bg-orange-100' : 'bg-gray-100'
                const bar = data.rate >= 80 ? 'bg-green-500' : data.rate >= 50 ? 'bg-yellow-500' : data.rate > 0 ? 'bg-orange-500' : 'bg-gray-300'
                return (
                  <div key={name} className={`flex items-center gap-3 p-2 rounded-lg ${bg}`}>
                    <span className="text-sm font-medium text-gray-700 w-20 truncate">{name}</span>
                    <div className="flex-1 h-2 bg-white/60 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${bar}`} style={{ width: `${data.rate}%` }} />
                    </div>
                    <span className="text-xs font-medium text-gray-600 w-8 text-right">{data.rate}%</span>
                    <span className="text-xs text-gray-400">{data.total}卡</span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* AI 学习总结 */}
        <div className="bg-gradient-to-br from-violet-50 to-indigo-50 rounded-2xl border border-violet-100 p-6 mb-6">
          <h2 className="text-lg font-semibold text-gray-700 mb-4 flex items-center gap-2">
            <span>🤖</span> AI 学习总结
          </h2>
          {aiSummary ? (
            <div className="bg-white rounded-xl p-4 text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">
              {aiSummary}
            </div>
          ) : (
            <button
              onClick={generateAiSummary}
              disabled={aiLoading}
              className="px-6 py-3 bg-gradient-to-r from-violet-500 to-indigo-600 text-white rounded-xl text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {aiLoading ? '⏳ AI 正在生成总结...' : '🤖 生成本周学习总结'}
            </button>
          )}
          {aiSummary && (
            <button onClick={generateAiSummary} disabled={aiLoading} className="mt-3 text-xs text-violet-500 hover:text-violet-700 underline">
              {aiLoading ? '重新生成中...' : '重新生成'}
            </button>
          )}
        </div>
      </div>
    </PageTransition>
  )
}
