/**
 * Focus — 心流专注中心 2.0
 * Pre → During → Post flow session with energy assessment, recommendations, and report
 */
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import FlowReport from '../components/flow/FlowReport.jsx'
import EnergyCurve from '../components/flow/EnergyCurve.jsx'
import PageTransition from '../components/PageTransition.jsx'

const FOCUS_MODES = [
  { id: '25min', label: '25分钟', icon: '🍅', duration: 25, desc: '标准专注' },
  { id: '45min', label: '45分钟', icon: '⏰', duration: 45, desc: '深度学习' },
  { id: '90min', label: '90分钟', icon: '🔥', duration: 90, desc: '超深度专注' },
]

export default function Focus() {
  const navigate = useNavigate()

  // Flow store
  const currentFlowSession = useStore(s => s.currentFlowSession)
  const flowViewMode = useStore(s => s.flowViewMode)
  const focusUIVisible = useStore(s => s.focusUIVisible)
  const energyProfile = useStore(s => s.energyProfile)
  const pathRecommendations = useStore(s => s.pathRecommendations)
  const startFlowSession = useStore(s => s.startFlowSession)
  const endFlowSession = useStore(s => s.endFlowSession)
  const updateFlowMetric = useStore(s => s.updateFlowMetric)
  const recordFlowSnapshot = useStore(s => s.recordFlowSnapshot)
  const recordDistraction = useStore(s => s.recordDistraction)
  const setEnergyLevel = useStore(s => s.setEnergyLevel)
  const getCurrentEnergyLevel = useStore(s => s.getCurrentEnergyLevel)

  // Local state
  const [selectedMode, setSelectedMode] = useState('25min')
  const [energySelfRating, setEnergySelfRating] = useState(3)
  const [selectedNodeId, setSelectedNodeId] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const [showReport, setShowReport] = useState(false)
  const [completedSession, setCompletedSession] = useState(null)
  const [showSelfAssessment, setShowSelfAssessment] = useState(false)
  const [selfAssessmentValues, setSelfAssessmentValues] = useState({
    concentration: 7, challengeSkillBalance: 6, absorption: 7,
    clearGoal: 7, intrinsicReward: 6,
  })
  const timerRef = useRef(null)
  const fadeTimerRef = useRef(null)
  const submitFlowSelfAssessment = useStore(s => s.submitFlowSelfAssessment)
  const getFlowChannelAdjustment = useStore(s => s.getFlowChannelAdjustment)

  // Pre-phase: energy assessment
  const handleStartSession = () => {
    setEnergyLevel(energySelfRating)
    startFlowSession(selectedMode, selectedNodeId, energySelfRating)
    setElapsed(0)
  }

  // During: timer
  useEffect(() => {
    if (flowViewMode === 'during' && currentFlowSession) {
      timerRef.current = setInterval(() => {
        setElapsed(prev => prev + 1)
      }, 1000)

      // Phase 3: 每 5 分钟触发自评提醒（不再使用随机模拟数据）
      const snapshotInterval = setInterval(() => {
        setShowSelfAssessment(true)
      }, 300000) // 5min

      // Fade UI after 5s of inactivity
      fadeTimerRef.current = setTimeout(() => {
        const store = useStore.getState()
        if (store.focusUIVisible) {
          useStore.setState({ focusUIVisible: false })
        }
      }, 5000)

      return () => {
        clearInterval(timerRef.current)
        clearInterval(snapshotInterval)
        clearTimeout(fadeTimerRef.current)
      }
    }
  }, [flowViewMode, currentFlowSession])

  // Show UI on mouse move
  const handleMouseMove = useCallback(() => {
    if (flowViewMode === 'during') {
      useStore.setState({ focusUIVisible: true })
      clearTimeout(fadeTimerRef.current)
      fadeTimerRef.current = setTimeout(() => {
        useStore.setState({ focusUIVisible: false })
      }, 5000)
    }
  }, [flowViewMode])

  // End session
  const handleEndSession = () => {
    clearInterval(timerRef.current)
    const session = endFlowSession()
    if (session) {
      setCompletedSession(session)
      setShowReport(true)
    }
  }

  // Continue to next
  const handleContinue = () => {
    setShowReport(false)
    setCompletedSession(null)
    setElapsed(0)
  }

  // Format time
  const formatTime = (secs) => {
    const m = Math.floor(secs / 60)
    const s = secs % 60
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  // Phase 3: 自评提交
  const handleSelfAssessmentSubmit = () => {
    if (submitFlowSelfAssessment) {
      submitFlowSelfAssessment(selfAssessmentValues)
    }
    setShowSelfAssessment(false)
  }

  // Distraction quick record
  const handleQuickDistraction = (type) => {
    recordDistraction(type)
  }

  // ==================== Pre Phase ====================
  if (flowViewMode === 'pre' || !currentFlowSession) {
    return (
      <PageTransition>
        <div className="p-6 max-w-5xl mx-auto">
          <h1 className="text-3xl font-bold text-gray-800 mb-2">🎯 专注中心</h1>
          <p className="text-gray-500 mb-8">基于心流理论，帮助你进入深度专注状态</p>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left: Mode + Energy */}
            <div className="lg:col-span-2 space-y-6">
              {/* Mode selection */}
              <div className="bg-white rounded-2xl border border-gray-200 p-6">
                <h3 className="font-semibold text-gray-800 mb-4">⏱️ 选择专注模式</h3>
                <div className="grid grid-cols-3 gap-3">
                  {FOCUS_MODES.map(mode => (
                    <button
                      key={mode.id}
                      onClick={() => setSelectedMode(mode.id)}
                      className={`p-4 rounded-xl border-2 transition-all text-center ${
                        selectedMode === mode.id
                          ? 'border-primary bg-primary/5'
                          : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <div className="text-3xl mb-2">{mode.icon}</div>
                      <div className="font-semibold text-gray-800">{mode.label}</div>
                      <div className="text-xs text-gray-400 mt-1">{mode.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Energy self-assessment */}
              <div className="bg-white rounded-2xl border border-gray-200 p-6">
                <h3 className="font-semibold text-gray-800 mb-4">⚡ 当前能量自评</h3>
                <div className="flex items-center gap-4">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map(level => (
                      <button
                        key={level}
                        onClick={() => setEnergySelfRating(level)}
                        className={`w-12 h-12 rounded-xl text-2xl transition-all ${
                          energySelfRating >= level
                            ? 'bg-amber-100 text-amber-600 scale-110 shadow-sm'
                            : 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                        }`}
                      >
                        ⚡
                      </button>
                    ))}
                  </div>
                  <span className="text-sm text-gray-500">
                    {energySelfRating <= 2 ? '能量较低，适合基础复习' :
                     energySelfRating === 3 ? '能量适中' :
                     '能量充沛，适合挑战性学习！'}
                  </span>
                </div>
              </div>

              {/* Today's recommendations */}
              {pathRecommendations.length > 0 && (
                <div className="bg-white rounded-2xl border border-gray-200 p-6">
                  <h3 className="font-semibold text-gray-800 mb-4">🎯 今日推荐学习节点</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {pathRecommendations.slice(0, 4).map(rec => (
                      <button
                        key={rec.nodeId}
                        onClick={() => setSelectedNodeId(rec.nodeId === selectedNodeId ? null : rec.nodeId)}
                        className={`p-3 rounded-xl border-2 text-left transition-all ${
                          selectedNodeId === rec.nodeId
                            ? 'border-amber-400 bg-amber-50'
                            : 'border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-sm">📚</span>
                          <span className="font-medium text-gray-800 text-sm">{rec.label}</span>
                        </div>
                        <p className="text-xs text-gray-400">{rec.reason}</p>
                        <div className="mt-2 text-xs text-amber-600 font-medium">ZPD {rec.zpdScore}分 · {rec.estimatedTimeMin}分钟</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Phase 3: 心流通道建议 */}
              {selectedNodeId && getFlowChannelAdjustment && (
                (() => {
                  const channel = getFlowChannelAdjustment(selectedNodeId)
                  if (!channel) return null
                  const colors = {
                    flow: 'border-green-200 bg-green-50 text-green-700',
                    boredom: 'border-amber-200 bg-amber-50 text-amber-700',
                    anxiety: 'border-red-200 bg-red-50 text-red-700',
                    edge: 'border-blue-200 bg-blue-50 text-blue-700',
                  }
                  return (
                    <div className={`p-3 rounded-xl border ${colors[channel.channel] || colors.edge} text-sm`}>
                      <span className="mr-1">{channel.emoji}</span>
                      <span className="font-medium">{channel.label}</span>
                      <p className="text-xs mt-1 opacity-75">{channel.suggestion}</p>
                    </div>
                  )
                })()
              )}

              {/* Start button */}
              <button
                onClick={handleStartSession}
                className="w-full py-4 bg-gradient-to-r from-indigo-500 to-purple-600 text-white rounded-2xl text-lg font-bold hover:from-indigo-600 hover:to-purple-700 transition-all shadow-lg hover:shadow-xl"
              >
                🚀 开始专注
              </button>
            </div>

            {/* Right: Energy Curve */}
            <div className="space-y-6">
              <EnergyCurve energyProfile={energyProfile} />

              {/* Quick tips */}
              <div className="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-2xl p-6">
                <h3 className="font-semibold text-gray-800 mb-3">💡 心流提示</h3>
                <ul className="space-y-2 text-sm text-gray-600">
                  <li>🎯 设定明确目标：一个专注时段 = 一个学习目标</li>
                  <li>⚖️ 难度适中：太简单会无聊，太难会焦虑</li>
                  <li>📵 排除干扰：手机静音，关闭通知</li>
                  <li>⏰ 选择高能量时段进行挑战性学习</li>
                </ul>
              </div>
            </div>
          </div>
        </div>
      </PageTransition>
    )
  }

  // ==================== During Phase ====================
  const modeConfig = FOCUS_MODES.find(m => m.id === currentFlowSession?.mode) || FOCUS_MODES[0]
  const totalSeconds = modeConfig.duration * 60
  const remainingSecs = Math.max(0, totalSeconds - elapsed)
  const progress = totalSeconds > 0 ? elapsed / totalSeconds : 0

  return (
    <PageTransition>
      <div
        className="min-h-[calc(100vh-80px)] flex flex-col items-center justify-center p-6 relative transition-colors duration-1000"
        onMouseMove={handleMouseMove}
        onTouchStart={handleMouseMove}
      >
        {/* Background fade based on focus level */}
        <div
          className={`absolute inset-0 transition-opacity duration-1000 ${
            focusUIVisible ? 'opacity-0' : 'opacity-100'
          }`}
          style={{
            background: 'radial-gradient(ellipse at center, rgba(99,102,241,0.05) 0%, transparent 70%)',
          }}
        />

        {/* Timer display */}
        <div className={`transition-all duration-500 ${focusUIVisible ? 'opacity-100 scale-100' : 'opacity-30 scale-95'}`}>
          {/* SVG progress ring */}
          <div className="relative w-72 h-72 mb-8">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 280 280">
              <circle cx="140" cy="140" r="120" fill="none" stroke="#f3f4f6" strokeWidth="8" />
              <circle
                cx="140" cy="140" r="120"
                fill="none"
                stroke="url(#flowGradient)"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 120}
                strokeDashoffset={2 * Math.PI * 120 * (1 - progress)}
                className="transition-all duration-1000 ease-linear"
              />
              <defs>
                <linearGradient id="flowGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#6366f1" />
                  <stop offset="100%" stopColor="#8b5cf6" />
                </linearGradient>
              </defs>
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-6xl font-bold tabular-nums text-gray-800">
                {formatTime(remainingSecs)}
              </span>
              <span className="text-sm text-gray-400 mt-2">
                {modeConfig.icon} {modeConfig.label} 专注中
              </span>
            </div>
          </div>

          {/* Flow metrics (mini) */}
          <div className="flex items-center justify-center gap-6 mb-8">
            <div className="text-center">
              <p className="text-2xl font-bold text-blue-600">{Math.round(progress * 100)}%</p>
              <p className="text-xs text-gray-400">进度</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-green-600">{currentFlowSession?.learnedNodeIds?.length || 1}</p>
              <p className="text-xs text-gray-400">学习节点</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-bold text-purple-600">{currentFlowSession?.distractions?.reduce((s, d) => s + d.count, 0) || 0}</p>
              <p className="text-xs text-gray-400">干扰次数</p>
            </div>
          </div>
        </div>

        {/* Quick distraction buttons */}
        <div className={`flex flex-wrap justify-center gap-2 transition-all duration-500 ${focusUIVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}>
          {['手机通知', '社交媒体', '走神/发呆', '环境噪音', '他人打扰', '其他'].map(type => (
            <button
              key={type}
              onClick={() => handleQuickDistraction(type)}
              className="px-3 py-1.5 text-xs bg-red-50 text-red-600 rounded-full hover:bg-red-100 transition-colors"
            >
              ⚠️ {type}
            </button>
          ))}
        </div>

        {/* Phase 3: 5分钟自评弹窗 */}
        {showSelfAssessment && focusUIVisible && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowSelfAssessment(false)}>
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
              <h3 className="font-semibold text-gray-800 mb-4">⚡ 快速自评</h3>
              <p className="text-xs text-gray-400 mb-4">每 5 分钟一次微自评，帮助我们校准你的心流状态</p>
              <div className="space-y-3">
                {[
                  { key: 'concentration', label: '🧠 专注集中度' },
                  { key: 'challengeSkillBalance', label: '⚖️ 难度匹配度' },
                  { key: 'absorption', label: '🌊 沉浸感' },
                ].map(metric => (
                  <div key={metric.key} className="flex items-center gap-3">
                    <span className="text-xs text-gray-600 w-24">{metric.label}</span>
                    <input
                      type="range"
                      min={1}
                      max={10}
                      value={selfAssessmentValues[metric.key] || 5}
                      onChange={e => setSelfAssessmentValues(prev => ({ ...prev, [metric.key]: Number(e.target.value) }))}
                      className="flex-1 accent-primary"
                    />
                    <span className="text-xs font-bold text-gray-700 w-6">{selfAssessmentValues[metric.key] || 5}</span>
                  </div>
                ))}
              </div>
              <div className="flex gap-2 mt-5">
                <button
                  onClick={() => setShowSelfAssessment(false)}
                  className="flex-1 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-lg"
                >
                  跳过
                </button>
                <button
                  onClick={handleSelfAssessmentSubmit}
                  className="flex-1 py-2 bg-primary text-white rounded-lg text-sm font-medium"
                >
                  提交自评
                </button>
              </div>
            </div>
          </div>
        )}

        {/* End button */}
        <button
          onClick={handleEndSession}
          className={`mt-8 px-8 py-3 bg-green-500 text-white rounded-xl text-lg font-semibold hover:bg-green-600 transition-all shadow-lg ${
            focusUIVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          ✅ 完成专注
        </button>

        {/* Flow report modal */}
        {showReport && completedSession && (
          <FlowReport
            session={completedSession}
            onContinue={handleContinue}
            onClose={() => setShowReport(false)}
          />
        )}
      </div>
    </PageTransition>
  )
}
