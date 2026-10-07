import { useState, useEffect, useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import { toLocalDateKey } from '../utils/date.js'
import { useNavigate } from 'react-router-dom'
import {
  completionRate,
  weeklyReviewCount,
  weeklyTrend,
  retestPassRate,
  knowledgeMasteryRate,
} from '../services/learningProgress.js'
import { BarChart3, BookOpen, Layers, TrendingUp } from 'lucide-react'
import CuteIcon from '../components/CuteIcon.jsx'

const TABS = [
  { key: 'overview', label: '学习进展', icon: 'analytics' },
  { key: 'weekly', label: '本周总结', icon: 'clipboard' },
]

export default function Analytics() {
  const navigate = useNavigate()
  const notes = useStore((s) => s.notes)
  const flashcards = useStore((s) => s.flashcards)
  const graphNodes = useStore((s) => s.graphNodes)
  const getDueFlashcards = useStore((s) => s.getDueFlashcards)
  const streak = useStore((s) => s.streak)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const wrongAnswerReviewLog = useStore((s) => s.wrongAnswerReviewLog)
  const flashcardReviewLog = useStore((s) => s.flashcardReviewLog)
  const todayGoalProgress = useStore((s) => s.getTodayGoalProgress?.() || { review: { current: 0, target: 0 } })
  const studyTime = useStore((s) => s.studyTime)

  const [activeTab, setActiveTab] = useState('overview')
  const [dueCount, setDueCount] = useState(0)
  const [weeklyInsight, setWeeklyInsight] = useState('')
  const [weeklyInsightLoading, setWeeklyInsightLoading] = useState(false)
  const [weeklyInsightError, setWeeklyInsightError] = useState('')

  useEffect(() => {
    setDueCount(getDueFlashcards().length)
  }, [flashcards, getDueFlashcards])

  // 从 URL 参数读取 tab
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('tab') === 'weekly') {
      setActiveTab('weekly')
    }
  }, [])

  // ---- learningProgress 真实指标 ----
  const completedToday = todayGoalProgress.review?.current || 0
  const dueToday = dueCount
  const todayRate = completionRate(completedToday, dueToday)

  const weeklyReviews = weeklyReviewCount(
    [...(flashcardReviewLog || []), ...(wrongAnswerReviewLog || [])],
  )

  const weeklyTrendData = weeklyTrend(
    [...(flashcardReviewLog || []), ...(wrongAnswerReviewLog || [])],
  )

  const retestRate = retestPassRate(wrongAnswers)

  const masteryRate = knowledgeMasteryRate(graphNodes)

  // ---- 本周总结数据 ----
  const weeklyStudyMinutes = useMemo(() => {
    const days = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      days.push({ date: toLocalDateKey(d), day: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()], minutes: 0 })
    }
    Object.entries(studyTime || {}).forEach(([dateKey, minutes]) => {
      const day = days.find(d => d.date === dateKey)
      if (day) day.minutes += minutes
    })
    return days
  }, [studyTime])

  const weeklyTotalHours = useMemo(() => {
    const totalMinutes = Object.values(studyTime || {}).reduce((sum, m) => sum + (m || 0), 0)
    return (totalMinutes / 60).toFixed(1)
  }, [studyTime])

  const weeklyStats = useMemo(() => {
    const weekAgo = Date.now() - 7 * 86400000
    const newNotes = notes.filter(n => new Date(n.createdAt || n.updatedAt).getTime() > weekAgo).length
    const newFlashcards = flashcards.filter(f => new Date(f.createdAt || f.lastReviewedAt).getTime() > weekAgo).length
    const graduatedThisWeek = (wrongAnswers || []).filter(w => w.masteredAt && new Date(w.masteredAt).getTime() > weekAgo).length
    return { newNotes, newFlashcards, graduatedThisWeek }
  }, [notes, flashcards, wrongAnswers])

  const currentStreak = streak?.current || 0
  const totalNotes = notes.length
  const totalFlashcards = flashcards.length

  const hasStudyData = notes.length > 0 || flashcards.length > 0 || wrongAnswers.length > 0 || graphNodes.length > 0

  const handleGenerateWeeklyInsight = async () => {
    if (weeklyInsightLoading) return
    setWeeklyInsightLoading(true)
    setWeeklyInsightError('')
    try {
      const { default: aiClient } = await import('../services/aiClient.js')
      const weekAgo = Date.now() - 7 * 86400000
      const recentWrongAnswers = (wrongAnswers || []).filter(item =>
        new Date(item.updatedAt || item.createdAt || 0).getTime() >= weekAgo
      )
      const wrongBySubject = recentWrongAnswers.reduce((summary, item) => {
        const subject = item.subject || '未分类'
        summary[subject] = (summary[subject] || 0) + 1
        return summary
      }, {})
      const studyMinutes = weeklyStudyMinutes.reduce((sum, day) => sum + day.minutes, 0)
      const result = await aiClient.weeklyInsight({
        studyData: {
          period: '最近7天',
          studyMinutesByDay: weeklyStudyMinutes.map(({ date, minutes }) => ({ date, minutes })),
          reviewCountByDay: weeklyTrendData.map(({ date, count }) => ({ date, count })),
          totalStudyMinutes: studyMinutes,
          totalReviews: weeklyReviews,
          newNotes: weeklyStats.newNotes,
          newFlashcards: weeklyStats.newFlashcards,
          masteredWrongAnswers: weeklyStats.graduatedThisWeek,
          recentWrongAnswerCount: recentWrongAnswers.length,
          recentWrongAnswersBySubject: wrongBySubject,
          masteryRate,
          currentStreak,
        },
      })
      if (!result?.insight) throw new Error(result?.error || 'AI 没有返回学习洞察')
      setWeeklyInsight(result.insight)
    } catch (error) {
      setWeeklyInsightError(error.message || '生成失败，请稍后重试')
    } finally {
      setWeeklyInsightLoading(false)
    }
  }

  if (!hasStudyData) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 to-purple-50 p-6 flex items-center justify-center">
        <div className="bg-white rounded-2xl shadow-lg p-8 max-w-md w-full text-center">
          <BarChart3 className="w-16 h-16 text-indigo-300 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-gray-800 mb-2">学习分析</h2>
          <p className="text-sm text-gray-400 mb-6">这里展示学习数据、掌握度趋势和复习进度。还没有学习数据，录入内容后自动生成。</p>
          <div className="space-y-3">
            <button onClick={() => navigate('/wrong-answers?capture=scan')}
              className="w-full py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors">
              录入错题
            </button>
            <button onClick={() => navigate('/notes?action=new')}
              className="w-full py-2.5 bg-gray-100 text-gray-700 rounded-xl font-medium hover:bg-gray-200 transition-colors">
              创建笔记
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 to-purple-50 p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* 标题 */}
        <div>
          <h1 className="text-3xl font-bold text-gray-800 flex items-center gap-3">
            <BarChart3 className="w-8 h-8 text-indigo-600" />
            学习分析报告
          </h1>
          <p className="text-gray-700 mt-2">查看学习进展和复习数据</p>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 bg-white/80 backdrop-blur-sm rounded-xl p-1 shadow-sm border border-gray-200">
          {TABS.map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex-1 px-4 py-2.5 text-sm font-medium rounded-lg transition-all ${
                activeTab === tab.key
                  ? 'bg-white text-gray-800 shadow-sm border border-gray-200'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <CuteIcon name={tab.icon} size={16} />
              {tab.label}
            </button>
          ))}
        </div>

        {/* ============ TAB: 学习进展 ============ */}
        {activeTab === 'overview' && (
          <>
            {/* 四格概览 */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
              <div className="bg-white rounded-xl shadow-lg p-6 border-l-4 border-indigo-500">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-700">今日完成率</p>
                    <p className="text-3xl font-bold text-indigo-600">
                      {todayRate != null ? `${todayRate}%` : '暂无数据'}
                    </p>
                    <p className="text-sm text-gray-700">
                      {todayRate != null ? `${completedToday} / ${completedToday + dueToday}` : ''}
                    </p>
                  </div>
                  <BarChart3 className="w-12 h-12 text-indigo-300 opacity-60" />
                </div>
              </div>
              <div className="bg-white rounded-xl shadow-lg p-6 border-l-4 border-amber-500">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-700">当前待复习</p>
                    <p className="text-3xl font-bold text-amber-600">{dueCount}</p>
                    <p className="text-sm text-gray-700">张闪卡待复习</p>
                  </div>
                  <Layers className="w-12 h-12 text-amber-300 opacity-60" />
                </div>
              </div>
              <div className="bg-white rounded-xl shadow-lg p-6 border-l-4 border-green-500">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-700">本周复习次数</p>
                    <p className="text-3xl font-bold text-green-600">{weeklyReviews}</p>
                    <p className="text-sm text-gray-700">次闪卡 + 错题复习</p>
                  </div>
                  <TrendingUp className="w-12 h-12 text-green-300 opacity-60" />
                </div>
              </div>
              <div className="bg-white rounded-xl shadow-lg p-6 border-l-4 border-red-500">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-700">连续学习</p>
                    <p className="text-3xl font-bold text-red-600">{currentStreak}</p>
                    <p className="text-sm text-gray-700">天</p>
                  </div>
                  <BookOpen className="w-12 h-12 text-red-300 opacity-60" />
                </div>
              </div>
            </div>

            {/* 核心指标 */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
              {/* 错题复测通过率 */}
              <div className="bg-white rounded-xl shadow-lg p-6">
                <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-indigo-600" />
                  错题复测通过率
                </h2>
                {retestRate != null ? (
                  <div>
                    <p className="text-4xl font-bold text-indigo-600 mb-2">{retestRate}%</p>
                    <div className="w-full bg-gray-200 rounded-full h-4">
                      <div className="bg-gradient-to-r from-indigo-500 to-purple-500 h-4 rounded-full"
                        style={{ width: `${retestRate}%` }} />
                    </div>
                    <p className="text-xs text-gray-400 mt-2">最近 30 天错题复测正确率</p>
                  </div>
                ) : (
                  <p className="text-sm text-gray-400">暂无数据</p>
                )}
              </div>

              {/* 知识掌握率 */}
              <div className="bg-white rounded-xl shadow-lg p-6">
                <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-indigo-600" />
                  知识掌握率
                </h2>
                {masteryRate != null ? (
                  <div>
                    <p className="text-4xl font-bold text-green-600 mb-2">{masteryRate}%</p>
                    <div className="w-full bg-gray-200 rounded-full h-4">
                      <div className="bg-gradient-to-r from-green-500 to-emerald-500 h-4 rounded-full"
                        style={{ width: `${masteryRate}%` }} />
                    </div>
                    <p className="text-xs text-gray-400 mt-2">掌握度 ≥ 80% 的知识点占比</p>
                  </div>
                ) : (
                  <p className="text-sm text-gray-400">暂无数据</p>
                )}
              </div>
            </div>

            {/* 最近七天复习趋势 */}
            <div className="bg-white rounded-xl shadow-lg p-6 mb-8">
              <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-indigo-600" />
                最近七天复习趋势
              </h2>
              {weeklyTrendData.some(d => d.count > 0) ? (
                <div className="space-y-4">
                  {weeklyTrendData.map((data, i) => (
                    <div key={i} className="flex items-center gap-4">
                      <div className="w-16 text-sm text-gray-700 text-right">{data.date.slice(5)}</div>
                      <div className="flex-1">
                        <div className="w-full bg-gray-200 rounded-full h-5">
                          <div
                            className="bg-gradient-to-r from-indigo-500 to-purple-500 h-5 rounded-full transition-all"
                            style={{ width: `${Math.min(100, (data.count / Math.max(...weeklyTrendData.map(d => d.count), 1)) * 100)}%` }}
                          />
                        </div>
                      </div>
                      <div className="w-10 text-sm text-gray-700 text-right font-medium">{data.count}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-400">暂无数据</p>
              )}
            </div>

            {/* 快捷操作 */}
            <div className="bg-white rounded-xl shadow-lg p-6">
              <h2 className="text-xl font-semibold text-gray-800 mb-4">快捷操作</h2>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <button onClick={() => navigate('/notes')} className="p-4 bg-indigo-50 rounded-lg hover:bg-indigo-100 transition-colors text-left">
                  <BookOpen className="w-6 h-6 text-indigo-600 mb-2" />
                  <p className="font-medium text-gray-800">新建笔记</p>
                </button>
                <button onClick={() => navigate('/flashcards')} className="p-4 bg-purple-50 rounded-lg hover:bg-purple-100 transition-colors text-left">
                  <Layers className="w-6 h-6 text-purple-600 mb-2" />
                  <p className="font-medium text-gray-800">复习闪卡</p>
                </button>
              </div>
            </div>
          </>
        )}

        {/* ============ TAB: 本周总结 ============ */}
        {activeTab === 'weekly' && (
          <div className="space-y-6">
            <section className="bg-gradient-to-br from-violet-50 to-indigo-50 rounded-xl border border-indigo-100 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-gray-800 inline-flex items-center gap-2">
                    <CuteIcon name="sparkle" size={17} className="text-indigo-600" />
                    AI 学习洞察
                  </h2>
                  <p className="text-xs text-gray-500 mt-1">按需分析最近 7 天的汇总数据，不会发送笔记正文或错题原文。</p>
                </div>
                <button
                  onClick={handleGenerateWeeklyInsight}
                  disabled={weeklyInsightLoading}
                  className="px-3 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50"
                >
                  {weeklyInsightLoading ? '正在分析…' : weeklyInsight ? '重新生成' : '生成本周洞察'}
                </button>
              </div>
              {weeklyInsightError && <p role="alert" className="text-sm text-rose-600 mt-3">{weeklyInsightError}</p>}
              {weeklyInsight && <p className="text-sm text-gray-700 leading-6 whitespace-pre-wrap mt-4">{weeklyInsight}</p>}
            </section>

            {/* 本周概览数字 */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1 inline-flex items-center gap-1"><CuteIcon name="calendar" size={13} />学习时长</p>
                <p className="text-2xl font-bold text-indigo-600">{weeklyTotalHours}<span className="text-sm text-gray-400 font-normal"> 小时</span></p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1 inline-flex items-center gap-1"><CuteIcon name="refresh" size={13} />本周复习次数</p>
                <p className="text-2xl font-bold text-green-600">{weeklyReviews}<span className="text-sm text-gray-400 font-normal"> 次</span></p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1 inline-flex items-center gap-1"><CuteIcon name="note" size={13} />新建内容</p>
                <p className="text-2xl font-bold text-blue-600">{weeklyStats.newNotes + weeklyStats.newFlashcards}<span className="text-sm text-gray-400 font-normal"> 项</span></p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1 inline-flex items-center gap-1"><CuteIcon name="trophy" size={13} />错题已掌握</p>
                <p className="text-2xl font-bold text-amber-600">{weeklyStats.graduatedThisWeek}<span className="text-sm text-gray-400 font-normal"> 道</span></p>
              </div>
            </div>

            {/* 每日学习时长 */}
            <div className="bg-white rounded-xl border border-gray-100 p-5">
              <h4 className="text-sm font-semibold text-gray-700 mb-4 inline-flex items-center gap-1.5"><CuteIcon name="analytics" size={16} />每日学习时长</h4>
              {weeklyStudyMinutes.some(d => d.minutes > 0) ? (
                <div className="space-y-2">
                  {weeklyStudyMinutes.map((data, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <span className="w-10 text-xs text-gray-500 text-right">{data.day}</span>
                      <div className="flex-1 bg-gray-100 rounded-full h-5 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-purple-500 transition-all"
                          style={{ width: `${Math.min(100, (data.minutes / 120) * 100)}%` }}
                        />
                      </div>
                      <span className="w-12 text-xs text-gray-500">{(data.minutes / 60).toFixed(1)}h</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-400 text-center py-4">暂无数据</p>
              )}
            </div>

            {/* 本周分类统计 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <h4 className="text-sm font-semibold text-gray-700 mb-3 inline-flex items-center gap-1.5"><CuteIcon name="package" size={16} />本周新增</h4>
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600 inline-flex items-center gap-1"><CuteIcon name="note" size={13} />笔记</span>
                    <span className="font-semibold text-indigo-600">{weeklyStats.newNotes} 篇</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600">🃏 闪卡</span>
                    <span className="font-semibold text-purple-600">{weeklyStats.newFlashcards} 张</span>
                  </div>
                </div>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <h4 className="text-sm font-semibold text-gray-700 mb-3 inline-flex items-center gap-1.5"><CuteIcon name="analytics" size={16} />学习指标</h4>
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600 inline-flex items-center gap-1"><CuteIcon name="zap" size={13} />连续学习</span>
                    <span className="font-semibold text-red-500">{currentStreak} 天</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600 inline-flex items-center gap-1"><CuteIcon name="clipboard" size={13} />待复习闪卡</span>
                    <span className="font-semibold text-amber-600">{dueCount} 张</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600 inline-flex items-center gap-1"><CuteIcon name="clipboard" size={13} />错题复测通过率</span>
                    <span className="font-semibold text-green-600">{retestRate != null ? `${retestRate}%` : '暂无数据'}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* 习惯连锁提醒 */}
            {currentStreak >= 3 && (
              <div className="bg-gradient-to-r from-amber-50 to-orange-50 rounded-xl border border-amber-200 p-4">
                <p className="text-sm font-medium text-amber-700 inline-flex items-center gap-1.5"><CuteIcon name="zap" size={15} />已连续学习 {currentStreak} 天，继续保持！</p>
                <p className="text-xs text-amber-600 mt-1">习惯的力量正在积累，每天坚持一点就会看到改变。</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
