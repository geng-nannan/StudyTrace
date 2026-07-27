import { useState, useEffect, useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import CycleProgressBar from '../components/cycle/CycleProgressBar.jsx'
import PageTransition from '../components/PageTransition.jsx'

const RARITY_COLORS = {
  common: 'from-gray-400 to-gray-500',
  rare: 'from-blue-400 to-blue-600',
  epic: 'from-purple-400 to-purple-600',
  legendary: 'from-amber-400 to-amber-600',
}

const RARITY_LABELS = {
  common: '普通',
  rare: '稀有',
  epic: '史诗',
  legendary: '传说',
}

/** 根据成就难度计算稀有度 */
function getRarity(id) {
  if (['night_owl', 'early_bird', 'weekend_warrior'].includes(id)) return 'epic'
  if (['streak_100', 'study_time_50h', 'notes_100', 'review_500'].includes(id)) return 'legendary'
  if (['streak_30', 'graph_nodes_50', 'pomodoro_100'].includes(id)) return 'epic'
  if (['streak_7', 'notes_50', 'flashcards_50'].includes(id)) return 'rare'
  return 'common'
}

export default function Achievements() {
  const navigate = useNavigate()
  const getAllAchievements = useStore(s => s.getAllAchievements)
  const getRecentAchievements = useStore(s => s.getRecentAchievements)
  const checkAchievements = useStore(s => s.checkAchievements)
  const learningCycleLogs = useStore(s => s.learningCycleLogs)
  const getActiveCycles = useStore(s => s.getActiveCycles)
  const [filter, setFilter] = useState('all') // 'all' | 'unlocked' | 'locked'
  const [showRecent, setShowRecent] = useState(true)

  // 定期检测成就（每 30 秒）
  useEffect(() => {
    checkAchievements()
    const timer = setInterval(() => checkAchievements(), 30000)
    return () => clearInterval(timer)
  }, [checkAchievements])

  const allAchievements = getAllAchievements()
  const recent = getRecentAchievements()

  const filtered = useMemo(() => {
    if (filter === 'unlocked') return allAchievements.filter(a => a.unlocked)
    if (filter === 'locked') return allAchievements.filter(a => !a.unlocked && !a.hidden)
    return allAchievements.filter(a => a.unlocked || !a.hidden)
  }, [allAchievements, filter])

  const unlockedCount = allAchievements.filter(a => a.unlocked).length
  const totalCount = allAchievements.filter(a => !a.hidden).length
  const progressPercent = Math.round((unlockedCount / Math.max(totalCount, 1)) * 100)

  return (
    <PageTransition>
      <div className="p-8 max-w-6xl mx-auto">
        {/* 页面标题 */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-800 flex items-center gap-3">
            <span className="text-4xl">🏆</span>
            学习成就
          </h1>
          <p className="text-gray-500 mt-2">记录你的学习历程，解锁专属成就徽章！</p>
        </div>

        {/* 成就进度概览 */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 mb-8">
          <div className="flex flex-col md:flex-row md:items-center gap-6">
            <div className="flex-1">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-600">
                  成就进度 {unlockedCount}/{totalCount}
                </span>
                <span className="text-sm font-bold text-primary">{progressPercent}%</span>
              </div>
              <div className="w-full h-3 bg-gray-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-primary to-primary/70 rounded-full transition-all duration-1000 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
            <div className="flex gap-4">
              {['all', 'unlocked', 'locked'].map(f => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                    filter === f
                      ? 'bg-primary text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {f === 'all' ? '全部' : f === 'unlocked' ? '已解锁' : '未解锁'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 最近解锁的成就 */}
        {showRecent && recent.length > 0 && (
          <div className="mb-8">
            <h2 className="text-lg font-semibold text-gray-700 mb-4 flex items-center gap-2">
              <span>🎉</span> 最近解锁
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {recent.map(ach => (
                <div
                  key={ach.id}
                  className="bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-200 rounded-xl p-4 flex items-center gap-4 animate-fade-in"
                >
                  <div className="text-4xl">{ach.icon}</div>
                  <div className="flex-1">
                    <p className="font-bold text-gray-800">{ach.title}</p>
                    <p className="text-xs text-gray-500 mt-1">{ach.description}</p>
                    <p className="text-xs text-amber-600 mt-2">🎁 {ach.reward}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 成就列表 */}
        {/* T23: 闭环行为感知卡片 */}
        {learningCycleLogs.length > 0 && (
          <div className="bg-gradient-to-br from-violet-50 to-indigo-50 rounded-2xl border border-violet-100 p-6 mb-8">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-semibold text-gray-700 flex items-center gap-2">
                <span>🚀</span> 学习闭环进度
              </h2>
              <button onClick={() => navigate('/dashboard')} className="text-xs text-violet-500 hover:text-violet-700 underline">
                查看详情 →
              </button>
            </div>
            {/* 闭环统计 */}
            <div className="grid grid-cols-3 gap-3 mb-4">
              <div className="bg-white rounded-xl p-3 text-center shadow-sm">
                <p className="text-2xl font-bold text-green-600">{learningCycleLogs.filter(l => l.steps?.every(s => s.status === 'completed')).length}</p>
                <p className="text-xs text-green-500">已完成闭环</p>
              </div>
              <div className="bg-white rounded-xl p-3 text-center shadow-sm">
                <p className="text-2xl font-bold text-blue-600">{learningCycleLogs.filter(l => l.steps?.some(s => s.status === 'completed') && !l.steps?.every(s => s.status === 'completed')).length}</p>
                <p className="text-xs text-blue-500">进行中</p>
              </div>
              <div className="bg-white rounded-xl p-3 text-center shadow-sm">
                <p className="text-2xl font-bold text-purple-600">{learningCycleLogs.length}</p>
                <p className="text-xs text-purple-500">总闭环数</p>
              </div>
            </div>
            {/* 最近活跃闭环进度条 */}
            {getActiveCycles().slice(0, 3).map(cycle => (
              <div key={cycle.id} className="bg-white rounded-xl p-4 mb-2 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-sm font-medium text-gray-700">{cycle.concept || '学习闭环'}</p>
                  <span className="text-xs text-gray-400">{new Date(cycle.createdAt).toLocaleDateString('zh-CN')}</span>
                </div>
                <CycleProgressBar steps={cycle.steps} size="sm" />
              </div>
            ))}
            {getActiveCycles().length === 0 && learningCycleLogs.length > 0 && (
              <p className="text-xs text-gray-500 text-center">暂无活跃闭环，所有闭环已完成 🎉</p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map(ach => {
            const rarity = getRarity(ach.id)
            return (
              <div
                key={ach.id}
                className={`relative rounded-xl border p-5 transition-all duration-300 ${
                  ach.unlocked
                    ? 'bg-white border-gray-200 shadow-sm hover:shadow-md'
                    : 'bg-gray-50 border-gray-100 opacity-60'
                }`}
              >
                {/* 稀有度标签 */}
                <div className={`absolute top-3 right-3 px-2 py-0.5 rounded text-xs font-medium text-white bg-gradient-to-r ${RARITY_COLORS[rarity]}`}>
                  {RARITY_LABELS[rarity]}
                </div>

                {/* 成就图标 */}
                <div className={`text-5xl mb-3 ${ach.unlocked ? '' : 'grayscale'}`}>
                  {ach.unlocked ? ach.icon : '🔒'}
                </div>

                {/* 成就信息 */}
                <h3 className={`font-bold text-lg ${ach.unlocked ? 'text-gray-800' : 'text-gray-400'}`}>
                  {ach.unlocked ? ach.title : '????'}
                </h3>
                <p className={`text-sm mt-1 ${ach.unlocked ? 'text-gray-500' : 'text-gray-400'}`}>
                  {ach.unlocked ? ach.description : ach.hidden ? '隐藏成就' : ach.description}
                </p>

                {/* 解锁时间 / 进度提示 */}
                {ach.unlocked ? (
                  <p className="text-xs text-gray-400 mt-3">
                    🎯 解锁于 {new Date(ach.unlockedAt).toLocaleDateString('zh-CN')}
                  </p>
                ) : (
                  <p className="text-xs text-gray-400 mt-3">
                    💪 {ach.reward ? `解锁奖励：${ach.reward}` : ''}
                  </p>
                )}
              </div>
            )
          })}
        </div>

        {/* 空状态 */}
        {filtered.length === 0 && (
          <div className="text-center py-16 text-gray-400">
            <p className="text-6xl mb-4">🎯</p>
            <p>还没有{filter === 'unlocked' ? '解锁任何成就' : '未解锁的成就'}，继续努力吧！</p>
          </div>
        )}
      </div>
    </PageTransition>
  )
}
