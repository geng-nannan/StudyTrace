import { useState, useEffect, useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import GuidedEmptyState from '../components/guidance/GuidedEmptyState.jsx'
import { Radar } from 'react-chartjs-2'
import {
  Chart as ChartJS,
  RadialLinearScale,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  BarElement,
} from 'chart.js'
import { Bar } from 'react-chartjs-2'
import { BarChart3, BookOpen, Layers, Flame, Clock, TrendingUp, RadarIcon, AlertTriangle, GraduationCap } from 'lucide-react'

ChartJS.register(RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend, CategoryScale, LinearScale, BarElement)

const TABS = [
  { key: 'overview', label: '📊 总览' },
  { key: 'radar', label: '🎯 知识掌握' },
  { key: 'decay', label: '📉 错题趋势' },
  { key: 'weekly', label: '📋 本周总结' },
]

/** 掌握度维度标签 */
const MASTERY_DIMENSIONS = [
  { key: 'memoryRetention', label: '记忆保持', description: '基于智能复习可提取概率' },
  { key: 'understandingDepth', label: '理解深度', description: '费曼学习评级 + 反思频率' },
  { key: 'applicationAbility', label: '应用能力', description: '错题转化闪卡率' },
  { key: 'reviewFrequency', label: '复习频率', description: '闪卡复习 + 错题复习频率' },
  { key: 'errorRecovery', label: '错题恢复', description: '错题掌握率 + 连续答对' },
  { key: 'learningConsistency', label: '学习持续', description: '连续学习天数 + 专注时间' },
]

export default function Analytics() {
  const navigate = useNavigate()
  const notes = useStore((s) => s.notes)
  const flashcards = useStore((s) => s.flashcards)
  const getDueFlashcards = useStore((s) => s.getDueFlashcards)
  const streak = useStore((s) => s.streak)
  const getTodayGoalProgress = useStore((s) => s.getTodayGoalProgress)
  const getWeeklyStudyMinutes = useStore((s) => s.getWeeklyStudyMinutes)
  const studyTime = useStore((s) => s.studyTime)
  const getTodayPomodoroCount = useStore((s) => s.getTodayPomodoroCount)
  const getTodayFocusMinutes = useStore((s) => s.getTodayFocusMinutes)
  const reflections = useStore((s) => s.reflections)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const getWrongAnswerReviewStats = useStore((s) => s.getWrongAnswerReviewStats)
  const wrongAnswerReviewLog = useStore((s) => s.wrongAnswerReviewLog)
  const bktParams = useStore((s) => s.bktParams)

  const [activeTab, setActiveTab] = useState('overview')
  const [dueCount, setDueCount] = useState(0)
  const [weeklyMinutes, setWeeklyMinutes] = useState([])

  useEffect(() => {
    setDueCount(getDueFlashcards().length)
    setWeeklyMinutes(getWeeklyStudyMinutes())
  }, [flashcards, getDueFlashcards, getWeeklyStudyMinutes])

  // 从 URL 参数读取 tab
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.get('tab') === 'weekly') {
      setActiveTab('weekly')
    }
  }, [])

  // 基础统计
  const weeklyData = useMemo(() => {
    const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
    return weeklyMinutes.map((minutes, i) => ({
      day: days[i],
      minutes,
      hours: (minutes / 60).toFixed(1),
    }))
  }, [weeklyMinutes])

  const totalStudyHours = useMemo(() => {
    const totalMinutes = Object.values(studyTime).reduce((sum, m) => sum + m, 0)
    return (totalMinutes / 60).toFixed(1)
  }, [studyTime])

  const weeklyTotalHours = useMemo(() => {
    const totalMinutes = weeklyMinutes.reduce((sum, m) => sum + m, 0)
    return (totalMinutes / 60).toFixed(1)
  }, [weeklyMinutes])

  // 本周各类数据统计
  const weeklyStats = useMemo(() => {
    const weekAgo = Date.now() - 7 * 86400000
    const newNotes = notes.filter(n => new Date(n.createdAt || n.updatedAt).getTime() > weekAgo).length
    const newFlashcards = flashcards.filter(f => new Date(f.createdAt || f.lastReviewedAt).getTime() > weekAgo).length
    const weeklyReviews = (wrongAnswerReviewLog || []).filter(r => new Date(r.reviewedAt).getTime() > weekAgo).length
    const weeklyReflections = reflections.filter(r => new Date(r.createdAt).getTime() > weekAgo).length
    const graduatedThisWeek = wrongAnswers.filter(w => w.masteredAt && new Date(w.masteredAt).getTime() > weekAgo).length
    return { newNotes, newFlashcards, weeklyReviews, weeklyReflections, graduatedThisWeek }
  }, [notes, flashcards, wrongAnswerReviewLog, reflections, wrongAnswers])

  const currentStreak = streak?.current || 0
  const longestStreak = streak?.longest || 0
  const totalNotes = notes.length
  const totalFlashcards = flashcards.length
  const todayPomodoro = getTodayPomodoroCount()
  const todayFocusMinutes = getTodayFocusMinutes()
  const totalReflections = reflections.length

  // ============ 掌握度雷达 ============
  const masteryRadar = useMemo(() => {
    const wrongStats = getWrongAnswerReviewStats()
    const wrongReviewLog = wrongAnswerReviewLog || []
    const totalWrong = wrongAnswers.length || 1

    // 1. 记忆保持 (Memory retention) — 智能复习闪卡平均可提取概率
    const memoryScores = flashcards
      .filter(c => c.fsrsStability)
      .map(c => {
        const elapsed = c.lastReviewedAt
          ? (Date.now() - new Date(c.lastReviewedAt).getTime()) / 86400000
          : 0
        const r = Math.exp(-Math.LN2 * Math.max(0, elapsed) / Math.max(c.fsrsStability, 0.01))
        return r
      })
    const avgRetention = memoryScores.length > 0
      ? memoryScores.reduce((s, r) => s + r, 0) / memoryScores.length
      : 0.3
    const memoryRetention = Math.round(avgRetention * 100)

    // 2. 理解深度 (Understanding depth) — 费曼学习 + 反思频率
    const feynmanCount = reflections.filter(r => r.type === 'feynman' || r.feynman).length || 0
    const reflectionCount = reflections.length
    const depthRaw = Math.min(100, (feynmanCount * 15 + reflectionCount * 5) + 10)
    const understandingDepth = Math.round(depthRaw)

    // 3. 应用能力 (Application ability) — 错题→闪卡转化率
    const converted = wrongAnswers.filter(w => w.flashcardId).length
    const applicationAbility = Math.round((converted / totalWrong) * 100)

    // 4. 复习频率 (Review frequency)
    const reviewLog7d = wrongReviewLog.filter(r => {
      const d = new Date(r.reviewedAt)
      return Date.now() - d.getTime() < 7 * 86400000
    }).length
    const due = wrongStats?.due || 0
    const reviewFreq = Math.min(100, Math.round((reviewLog7d * 10 + Math.max(0, 7 - due) * 5) + 10))
    const reviewFrequency = Math.round(reviewFreq)

    // 5. 错题恢复 (Error recovery)
    const graduated = wrongStats?.graduated || 0
    const gradRate = wrongStats?.graduationRate || 0
    const avgConsecutive = wrongAnswers
      .filter(w => w.consecutiveCorrect)
      .reduce((s, w) => s + (w.consecutiveCorrect || 0), 0) / Math.max(wrongAnswers.filter(w => w.consecutiveCorrect).length, 1)
    const errorRecovery = Math.round((gradRate * 0.7 + Math.min(100, avgConsecutive * 25) * 0.3))

    // 6. 学习持续 (Learning consistency)
    const pomodoroDays = Object.keys(studyTime).length || 1
    const consistency = Math.min(100, Math.round(
      currentStreak * 3 + longestStreak * 1.5 + todayPomodoro * 5 + pomodoroDays * 0.5
    ))
    const learningConsistency = Math.round(consistency)

    return { memoryRetention, understandingDepth, applicationAbility, reviewFrequency, errorRecovery, learningConsistency }
  }, [flashcards, wrongAnswers, wrongAnswerReviewLog, getWrongAnswerReviewStats, reflections, studyTime, currentStreak, longestStreak, todayPomodoro])

  // 雷达图配置
  const radarData = useMemo(() => ({
    labels: MASTERY_DIMENSIONS.map(d => d.label),
    datasets: [
      {
        label: '当前掌握度',
        data: MASTERY_DIMENSIONS.map(d => masteryRadar[d.key]),
        backgroundColor: 'rgba(99, 102, 241, 0.2)',
        borderColor: 'rgba(99, 102, 241, 0.8)',
        borderWidth: 2,
        pointBackgroundColor: 'rgba(99, 102, 241, 1)',
        pointBorderColor: '#fff',
        pointHoverBackgroundColor: '#fff',
        pointHoverBorderColor: 'rgba(99, 102, 241, 1)',
      },
    ],
  }), [masteryRadar])

  const radarOptions = useMemo(() => ({
    scales: {
      r: {
        beginAtZero: true,
        max: 100,
        min: 0,
        ticks: { stepSize: 20, display: true, font: { size: 10 } },
        pointLabels: { font: { size: 12 } },
        grid: { color: 'rgba(0,0,0,0.08)' },
        angleLines: { color: 'rgba(0,0,0,0.08)' },
      },
    },
    plugins: {
      legend: { display: true, position: 'bottom' },
      tooltip: {
        callbacks: {
          label: (ctx) => `${ctx.parsed.r} / 100`,
        },
      },
    },
    maintainAspectRatio: false,
  }), [])

  // ============ 衰退预测 ============
  const decayPrediction = useMemo(() => {
    // 基于智能复习安排向前预测 7/14/30 天
    const result = { d7: 0, d14: 0, d30: 0, current: 0, totalCards: 0 }
    const cardsWithStability = flashcards.filter(c => c.fsrsStability)
    result.totalCards = cardsWithStability.length

    if (cardsWithStability.length === 0) return result

    const now = Date.now()
    const predictRetention = (daysFromNow) => {
      let totalR = 0
      cardsWithStability.forEach(c => {
        const stability = c.fsrsStability || 1
        const elapsed = Math.max(0, (now - new Date(c.lastReviewedAt || c.createdAt).getTime()) / 86400000 + daysFromNow)
        totalR += Math.exp(-Math.LN2 * elapsed / Math.max(stability, 0.01))
      })
      return Math.round((totalR / cardsWithStability.length) * 100)
    }

    result.current = predictRetention(0)
    result.d7 = predictRetention(7)
    result.d14 = predictRetention(14)
    result.d30 = predictRetention(30)

    return result
  }, [flashcards])

  const decayChartData = useMemo(() => ({
    labels: ['当前', '7天后', '14天后', '30天后'],
    datasets: [
      {
        label: '预测记忆保持率 (%)',
        data: [decayPrediction.current, decayPrediction.d7, decayPrediction.d14, decayPrediction.d30],
        backgroundColor: [
          'rgba(99, 102, 241, 0.7)',
          'rgba(245, 158, 11, 0.7)',
          'rgba(239, 68, 68, 0.7)',
          'rgba(185, 28, 28, 0.7)',
        ],
        borderColor: [
          'rgba(99, 102, 241, 1)',
          'rgba(245, 158, 11, 1)',
          'rgba(239, 68, 68, 1)',
          'rgba(185, 28, 28, 1)',
        ],
        borderWidth: 1,
        borderRadius: 6,
      },
    ],
  }), [decayPrediction])

  const decayChartOptions = useMemo(() => ({
    scales: {
      y: {
        beginAtZero: true,
        max: 100,
        ticks: { callback: (v) => `${v}%` },
      },
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (ctx) => `${ctx.parsed.y}%`,
        },
      },
    },
    maintainAspectRatio: false,
  }), [])

  const hasStudyData = notes.length > 0 || flashcards.length > 0 || wrongAnswers.length > 0 || reflections.length > 0

  if (!hasStudyData) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-indigo-50 to-purple-50 p-6 flex items-center justify-center">
        <GuidedEmptyState
          title="学习分析"
          description="这里展示学习数据、掌握度趋势和复习进度。还没有学习数据，录入内容后自动生成。"
          primaryAction={{ label: '录入错题', onClick: () => navigate('/wrong-answers?capture=scan') }}
          secondaryAction={{ label: '创建笔记', onClick: () => navigate('/notes?action=new') }}
        />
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
          <p className="text-gray-700 mt-2">查看学习数据、掌握度趋势和复习进度</p>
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
              {tab.label}
            </button>
          ))}
        </div>

        {/* ============ TAB: 学习概览 ============ */}
        {activeTab === 'overview' && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
              <div className="bg-white rounded-xl shadow-lg p-6 border-l-4 border-indigo-500">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-700">连续学习</p>
                    <p className="text-3xl font-bold text-indigo-600">{currentStreak}</p>
                    <p className="text-sm text-gray-700">天 (最长: {longestStreak})</p>
                  </div>
                  <Flame className="w-12 h-12 text-orange-500 opacity-80" />
                </div>
              </div>
              <div className="bg-white rounded-xl shadow-lg p-6 border-l-4 border-green-500">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-700">总学习时长</p>
                    <p className="text-3xl font-bold text-green-600">{totalStudyHours}</p>
                    <p className="text-sm text-gray-700">小时</p>
                  </div>
                  <Clock className="w-12 h-12 text-green-500 opacity-80" />
                </div>
              </div>
              <div className="bg-white rounded-xl shadow-lg p-6 border-l-4 border-blue-500">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-700">本周学习</p>
                    <p className="text-3xl font-bold text-blue-600">{weeklyTotalHours}</p>
                    <p className="text-sm text-gray-700">小时</p>
                  </div>
                  <TrendingUp className="w-12 h-12 text-blue-500 opacity-80" />
                </div>
              </div>
              <div className="bg-white rounded-xl shadow-lg p-6 border-l-4 border-red-500">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm text-gray-700">待复习闪卡</p>
                    <p className="text-3xl font-bold text-red-600">{dueCount}</p>
                    <p className="text-sm text-gray-700">张</p>
                  </div>
                  <Layers className="w-12 h-12 text-red-500 opacity-80" />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
              <div className="bg-white rounded-xl shadow-lg p-6">
                <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center gap-2">
                  <BarChart3 className="w-5 h-5 text-indigo-600" />
                  本周学习分布
                </h2>
                <div className="space-y-4">
                  {weeklyData.map((data, i) => (
                    <div key={i} className="flex items-center gap-4">
                      <div className="w-12 text-sm text-gray-700 text-right">{data.day}</div>
                      <div className="flex-1">
                        <div className="w-full bg-gray-200 rounded-full h-4">
                          <div
                            className="bg-gradient-to-r from-indigo-500 to-purple-500 h-4 rounded-full"
                            style={{ width: `${Math.min(100, (data.minutes / 120) * 100)}%` }}
                          ></div>
                        </div>
                      </div>
                      <div className="w-16 text-sm text-gray-700 text-right">{data.hours}h</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white rounded-xl shadow-lg p-6">
                <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center gap-2">
                  <BookOpen className="w-5 h-5 text-indigo-600" />
                  学习资源统计
                </h2>
                <div className="space-y-6">
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-gray-700">笔记</span>
                      <span className="text-indigo-600 font-semibold">{totalNotes} 篇</span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-3">
                      <div className="bg-indigo-500 h-3 rounded-full" style={{ width: `${Math.min(100, (totalNotes / 50) * 100)}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-gray-700">闪卡</span>
                      <span className="text-purple-600 font-semibold">{totalFlashcards} 张</span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-3">
                      <div className="bg-purple-500 h-3 rounded-full" style={{ width: `${Math.min(100, (totalFlashcards / 200) * 100)}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-gray-700">今日专注</span>
                      <span className="text-green-600 font-semibold">{todayPomodoro} 个</span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-3">
                      <div className="bg-green-500 h-3 rounded-full" style={{ width: `${Math.min(100, (todayPomodoro / 8) * 100)}%` }} />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-gray-700">反思日记</span>
                      <span className="text-orange-600 font-semibold">{totalReflections} 篇</span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-3">
                      <div className="bg-orange-500 h-3 rounded-full" style={{ width: `${Math.min(100, (totalReflections / 30) * 100)}%` }} />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl shadow-lg p-6 mb-8">
              <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center gap-2">
                <Clock className="w-5 h-5 text-indigo-600" />
                今日专注时间
              </h2>
              <div className="flex items-center gap-8">
                <div className="text-center">
                  <p className="text-4xl font-bold text-indigo-600">{todayFocusMinutes}</p>
                  <p className="text-sm text-gray-700">分钟</p>
                </div>
                <div className="flex-1">
                  <div className="w-full bg-gray-200 rounded-full h-6">
                    <div
                      className="bg-gradient-to-r from-indigo-500 to-purple-500 h-6 rounded-full"
                      style={{ width: `${Math.min(100, (todayFocusMinutes / 240) * 100)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-sm text-gray-700 mt-1">
                    <span>0</span>
                    <span>目标: 240分钟</span>
                  </div>
                </div>
              </div>
            </div>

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
                <button onClick={() => navigate('/focus')} className="p-4 bg-green-50 rounded-lg hover:bg-green-100 transition-colors text-left">
                  <Clock className="w-6 h-6 text-green-600 mb-2" />
                  <p className="font-medium text-gray-800">专注模式</p>
                </button>
                <button onClick={() => navigate('/reflections')} className="p-4 bg-orange-50 rounded-lg hover:bg-orange-100 transition-colors text-left">
                  <BarChart3 className="w-6 h-6 text-orange-600 mb-2" />
                  <p className="font-medium text-gray-800">写反思日记</p>
                </button>
              </div>
            </div>
          </>
        )}

        {/* ============ TAB: 掌握度雷达 ============ */}
        {activeTab === 'radar' && (
          <div className="space-y-6">
            {/* Radar chart */}
            <div className="bg-white rounded-xl shadow-lg p-6">
              <h2 className="text-xl font-semibold text-gray-800 mb-4 flex items-center gap-2">
                <RadarIcon className="w-6 h-6 text-indigo-600" />
                六维掌握度雷达
              </h2>
              <div className="h-[400px]">
                <Radar data={radarData} options={radarOptions} />
              </div>
            </div>

            {/* Dimension details */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {MASTERY_DIMENSIONS.map(dim => {
                const value = masteryRadar[dim.key]
                const color = value >= 70 ? 'text-green-600' : value >= 40 ? 'text-amber-600' : 'text-red-600'
                const barColor = value >= 70 ? 'bg-green-500' : value >= 40 ? 'bg-amber-500' : 'bg-red-500'
                return (
                  <div key={dim.key} className="bg-white rounded-xl border border-gray-200 p-4">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <p className="font-medium text-gray-800">{dim.label}</p>
                        <p className="text-xs text-gray-400">{dim.description}</p>
                      </div>
                      <span className={`text-2xl font-bold ${color}`}>{value}</span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-2">
                      <div className={`${barColor} h-2 rounded-full transition-all`} style={{ width: `${value}%` }} />
                    </div>
                    <div className="flex justify-between text-xs text-gray-400 mt-1">
                      <span>弱</span>
                      <span>强</span>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Suggestion card */}
            <div className="bg-gradient-to-r from-indigo-50 to-purple-50 rounded-xl border border-indigo-200 p-6">
              <h3 className="text-sm font-semibold text-indigo-700 mb-3 flex items-center gap-2">
                <GraduationCap className="w-4 h-4" />
                提升建议
              </h3>
              <ul className="space-y-2 text-sm text-indigo-800">
                {masteryRadar.memoryRetention < 50 && (
                  <li>• 🔄 记忆保持偏低：建议增加闪卡复习频率，缩短复习间隔</li>
                )}
                {masteryRadar.understandingDepth < 40 && (
                  <li>• 📝 理解深度不足：尝试费曼学习法，用自己的话解释概念</li>
                )}
                {masteryRadar.applicationAbility < 40 && (
                  <li>• 🃏 应用能力待提升：将错题转为闪卡，增加练习量</li>
                )}
                {masteryRadar.reviewFrequency < 50 && (
                  <li>• ⏰ 复习频率较低：设置每日定时复习，培养学习习惯</li>
                )}
                {masteryRadar.errorRecovery < 50 && (
                  <li>• 🎯 错题恢复有空间：在错题复习中再认一次，争取连对 3 次掌握</li>
                )}
                {masteryRadar.learningConsistency < 50 && (
                  <li>• 📅 学习持续性待加强：保持每日学习，专注节奏很重要</li>
                )}
                {Object.values(masteryRadar).every(v => v >= 70) && (
                  <li>• 🏆 各项指标优秀！继续保持学习节奏，挑战更高难度</li>
                )}
              </ul>
            </div>
          </div>
        )}

        {/* ============ TAB: 衰退预测（暂隐藏） ============ */}
        {false && activeTab === 'decay' && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl shadow-lg p-6">
              <h2 className="text-xl font-semibold text-gray-800 mb-2 flex items-center gap-2">
                <AlertTriangle className="w-6 h-6 text-amber-600" />
                记忆衰退预测
              </h2>
              <p className="text-sm text-gray-500 mb-6">
                基于 {decayPrediction.totalCards} 张闪卡的智能复习稳定度参数，预测不复习情况下的记忆保持率变化
              </p>
              <div className="h-[300px]">
                <Bar data={decayChartData} options={decayChartOptions} />
              </div>
            </div>

            {/* Status cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <DecayCard
                label="7 天后预测"
                value={decayPrediction.d7}
                baseline={decayPrediction.current}
                desc="短期间隔"
                severity={decayPrediction.current - decayPrediction.d7 > 20 ? 'high' : decayPrediction.current - decayPrediction.d7 > 10 ? 'medium' : 'low'}
              />
              <DecayCard
                label="14 天后预测"
                value={decayPrediction.d14}
                baseline={decayPrediction.current}
                desc="中期间隔"
                severity={decayPrediction.current - decayPrediction.d14 > 30 ? 'high' : decayPrediction.current - decayPrediction.d14 > 15 ? 'medium' : 'low'}
              />
              <DecayCard
                label="30 天后预测"
                value={decayPrediction.d30}
                baseline={decayPrediction.current}
                desc="长期间隔"
                severity={decayPrediction.current - decayPrediction.d30 > 40 ? 'high' : decayPrediction.current - decayPrediction.d30 > 20 ? 'medium' : 'low'}
              />
            </div>

            {/* Warning */}
            {decayPrediction.d30 < 30 && (
              <div className="bg-red-50 rounded-xl border border-red-200 p-4">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="w-5 h-5 text-red-600 mt-0.5 flex-shrink-0" />
                  <div>
                    <p className="font-semibold text-red-800">⚠️ 30 天后记忆保持率低于 30%</p>
                    <p className="text-sm text-red-700 mt-1">
                      大量知识点面临遗忘风险。建议：增加每日复习量，使用错题复习闭环巩固薄弱环节。
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============ TAB: 本周总结 ============ */}
        {activeTab === 'weekly' && (
          <div className="space-y-6">
            {/* 本周概览数字 */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1">📅 学习时长</p>
                <p className="text-2xl font-bold text-indigo-600">{weeklyTotalHours}<span className="text-sm text-gray-400 font-normal"> 小时</span></p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1">🔄 错题复习</p>
                <p className="text-2xl font-bold text-green-600">{weeklyStats.weeklyReviews}<span className="text-sm text-gray-400 font-normal"> 次</span></p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1">📝 新建内容</p>
                <p className="text-2xl font-bold text-blue-600">{weeklyStats.newNotes + weeklyStats.newFlashcards}<span className="text-sm text-gray-400 font-normal"> 项</span></p>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <p className="text-xs text-gray-500 mb-1">🏆 错题已掌握</p>
                <p className="text-2xl font-bold text-amber-600">{weeklyStats.graduatedThisWeek}<span className="text-sm text-gray-400 font-normal"> 道</span></p>
              </div>
            </div>

            {/* 每日学习分布 */}
            <div className="bg-white rounded-xl border border-gray-100 p-5">
              <h4 className="text-sm font-semibold text-gray-700 mb-4">📊 每日学习时长</h4>
              <div className="space-y-2">
                {weeklyData.map((data, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <span className="w-10 text-xs text-gray-500 text-right">{data.day}</span>
                    <div className="flex-1 bg-gray-100 rounded-full h-5 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-purple-500 transition-all"
                        style={{ width: `${Math.min(100, (data.minutes / 120) * 100)}%` }}
                      />
                    </div>
                    <span className="w-12 text-xs text-gray-500">{data.hours}h</span>
                  </div>
                ))}
              </div>
            </div>

            {/* 本周分类统计 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <h4 className="text-sm font-semibold text-gray-700 mb-3">📦 本周新增</h4>
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600">📝 笔记</span>
                    <span className="font-semibold text-indigo-600">{weeklyStats.newNotes} 篇</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600">🃏 闪卡</span>
                    <span className="font-semibold text-purple-600">{weeklyStats.newFlashcards} 张</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600">📝 反思日记</span>
                    <span className="font-semibold text-orange-600">{weeklyStats.weeklyReflections} 篇</span>
                  </div>
                </div>
              </div>
              <div className="bg-white rounded-xl border border-gray-100 p-5">
                <h4 className="text-sm font-semibold text-gray-700 mb-3">📈 学习指标</h4>
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600">🔥 连续学习</span>
                    <span className="font-semibold text-red-500">{currentStreak} 天</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600">📋 待复习闪卡</span>
                    <span className="font-semibold text-amber-600">{dueCount} 张</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-gray-600">⏱️ 今日专注</span>
                    <span className="font-semibold text-green-600">{getTodayFocusMinutes()} 分钟</span>
                  </div>
                </div>
              </div>
            </div>

            {/* 习惯连锁提醒 */}
            {currentStreak >= 3 && (
              <div className="bg-gradient-to-r from-amber-50 to-orange-50 rounded-xl border border-amber-200 p-4">
                <p className="text-sm font-medium text-amber-700">🔥 已连续学习 {currentStreak} 天，继续保持！</p>
                <p className="text-xs text-amber-600 mt-1">习惯的力量正在积累，每天坚持一点就会看到改变。</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** 衰退预测卡片组件 */
function DecayCard({ label, value, baseline, desc, severity }) {
  const drop = baseline - value
  const colorMap = {
    high: { border: 'border-red-400', text: 'text-red-600', bg: 'bg-red-50' },
    medium: { border: 'border-amber-400', text: 'text-amber-600', bg: 'bg-amber-50' },
    low: { border: 'border-green-400', text: 'text-green-600', bg: 'bg-green-50' },
  }
  const colors = colorMap[severity] || colorMap.low

  return (
    <div className={`bg-white rounded-xl border-l-4 ${colors.border} shadow-sm p-5`}>
      <p className="text-sm text-gray-500 mb-1">{label}</p>
      <div className="flex items-baseline gap-2">
        <span className={`text-3xl font-bold ${colors.text}`}>{value}%</span>
        <span className={`text-sm ${drop > 0 ? 'text-red-500' : 'text-green-500'}`}>
          {drop > 0 ? `↓${drop}%` : `↑${Math.abs(drop)}%`}
        </span>
      </div>
      <p className="text-xs text-gray-400 mt-1">{desc}</p>
      <div className="w-full bg-gray-200 rounded-full h-1.5 mt-3">
        <div className={`${severity === 'high' ? 'bg-red-400' : severity === 'medium' ? 'bg-amber-400' : 'bg-green-400'} h-1.5 rounded-full`}
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  )
}
