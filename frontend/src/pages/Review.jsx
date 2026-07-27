import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useApplePress } from '../utils/applePress.js'
import PomodoroCyclePrompt from '../components/pomodoro/PomodoroCyclePrompt.jsx'
import { formatTime } from '../utils/format.js'
import { buildReviewQueue } from '../services/reviewQueue.js'

export default function Review() {
  const navigate = useNavigate()
  const flashcards = useStore((s) => s.flashcards)
  const getDueFlashcards = useStore((s) => s.getDueFlashcards)
  const getTodayReviewSelection = useStore((s) => s.getTodayReviewSelection)
  const getReviewSchedule = useStore((s) => s.getReviewSchedule)
  const processReview = useStore((s) => s.processReview)
  const processReviewSM2 = useStore((s) => s.processReviewSM2)
  const processReviewFSRS = useStore((s) => s.processReviewFSRS)
  const fsrsParams = useStore((s) => s.fsrsParams) || {}
  const getInterleavedDueCards = useStore((s) => s.getInterleavedDueCards)
  const detectConfusion = useStore((s) => s.detectConfusion)
  const reviewLog = useStore((s) => s.reviewLog)
  const startPomodoro = useStore((s) => s.startPomodoro)
  const stopPomodoro = useStore((s) => s.stopPomodoro)
  const getTodayPomodoroCount = useStore((s) => s.getTodayPomodoroCount)
  const getTodayFocusMinutes = useStore((s) => s.getTodayFocusMinutes)
  const _recordStudyActivity = useStore((s) => s._recordStudyActivity)
  const wrongAnswers = useStore((s) => s.wrongAnswers)
  const bktParams = useStore((s) => s.bktParams)
  const graphNodes = useStore((s) => s.graphNodes)
  const exams = useStore((s) => s.exams)

  const [dueCards, setDueCards] = useState([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [sessionResults, setSessionResults] = useState([])
  const [sessionComplete, setSessionComplete] = useState(false)
  const [animating, setAnimating] = useState(false)
  const [sessionId, setSessionId] = useState(0)
  const [reviewAlgorithm, setReviewAlgorithm] = useState('fsrs') // 'simple'|'sm2'|'fsrs'
  const [interleaved, setInterleaved] = useState(true)
  const [showCalendar, setShowCalendar] = useState(false)
  const [showPreStudy, setShowPreStudy] = useState(true)
  const [preAssessment, setPreAssessment] = useState(null) // {familiarity, predictedCorrect}
  const [showConfusion, setShowConfusion] = useState(false)
  const [confusionData, setConfusionData] = useState(null)
  const [reviewSelection, setReviewSelection] = useState(null)
  const [scheduleMode, setScheduleMode] = useState(null)
  const [pomodoroTime, setPomodoroTime] = useState(25 * 60)
  const [pomodoroRunning, setPomodoroRunning] = useState(false)
  const [reviewTab, setReviewTab] = useState('全部')
  const pomodoroTimerRef = useRef(null)
  const [reflectionDraft, setReflectionDraft] = useState('')

  const currentCard = dueCards[currentIndex]

  // Apple press hooks — React state 驱动，不会被重渲染抹掉
  const againPress  = useApplePress({ scale: 0.88, spring: true, disabled: !currentCard || !flipped || animating })
  const hardPress   = useApplePress({ scale: 0.88, spring: true, disabled: !currentCard || !flipped || animating })
  const goodPress   = useApplePress({ scale: 0.88, spring: true, disabled: !currentCard || !flipped || animating })
  const easyPress   = useApplePress({ scale: 0.88, spring: true, disabled: !currentCard || !flipped || animating })
  const pomPress    = useApplePress({ scale: 0.93 })
  const sm2Press    = useApplePress({ scale: 0.93 })
  const ebbPress    = useApplePress({ scale: 0.93 })
  const fsrsPress   = useApplePress({ scale: 0.93 })
  const calPress    = useApplePress({ scale: 0.93 })
  const restartPress = useApplePress({ spring: true })
  const calViewPress = useApplePress()

  // 只在 sessionId 变化时重新计算 dueCards
  useEffect(() => {
    // Phase 2: 支持交错复习
    let cards
    if (interleaved && getInterleavedDueCards) {
      cards = getInterleavedDueCards()
    } else {
      const selection = getTodayReviewSelection()
      cards = selection.cards
      setReviewSelection(selection)
    }
    setDueCards(cards)
    setCurrentIndex(0)
    setFlipped(false)
    setSessionResults([])
    setSessionComplete(false)
    // Phase 3: 显示预判弹窗
    setShowPreStudy(true)
    setPreAssessment(null)
    const schedule = getReviewSchedule()
    setScheduleMode(schedule)
  }, [sessionId, getTodayReviewSelection, getReviewSchedule, interleaved, getInterleavedDueCards])

  // Phase 3: 困惑检测监听
  useEffect(() => {
    const handler = (e) => {
      setConfusionData(e.detail)
      setShowConfusion(true)
    }
    window.addEventListener('confusion-detected', handler)
    return () => window.removeEventListener('confusion-detected', handler)
  }, [])

  // 键盘快捷键
  useEffect(() => {
    const handleKey = (e) => {
      // 如果焦点在输入框/文本域/可编辑元素内，不触发快捷键
      const tag = e.target.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target.isContentEditable) return
      if (sessionComplete) {
        if (e.key === 'Enter' || e.key === ' ') restartSession()
        return
      }
      if (!currentCard) return
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        if (!flipped) handleFlip()
      }
      if (flipped && !animating) {
        if (e.key === '1') handleRate('again')
        if (e.key === '2') handleRate('hard')
        if (e.key === '3') handleRate('good')
        if (e.key === '4') handleRate('easy')
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [currentCard, flipped, animating, sessionComplete])

  const handleFlip = () => {
    if (!currentCard || animating) return
    setFlipped(true)
  }

  const handleRate = useCallback((result) => {
    if (!currentCard || animating) return
    setAnimating(true)
    if (reviewAlgorithm === 'fsrs' && processReviewFSRS) {
      processReviewFSRS(currentCard.id, result)
    } else if (reviewAlgorithm === 'sm2') {
      processReviewSM2(currentCard.id, result)
    } else {
      processReview(currentCard.id, result)
    }
    setSessionResults(prev => [...prev, { cardId: currentCard.id, result, front: currentCard.front }])
    _recordStudyActivity()

    // Phase 3: 检测困惑信号
    setTimeout(() => {
      if (detectConfusion) detectConfusion()
    }, 100)

    setTimeout(() => {
      setFlipped(false)
      if (currentIndex + 1 >= dueCards.length) {
        setSessionComplete(true)
      } else {
        setCurrentIndex(prev => prev + 1)
      }
      setAnimating(false)
    }, 300)
  }, [currentCard, currentIndex, dueCards.length, processReview, processReviewSM2, processReviewFSRS, reviewAlgorithm, animating, _recordStudyActivity, detectConfusion])

  const restartSession = () => {
    setSessionId(prev => prev + 1)
  }

  const handleSaveReflection = () => {
    if (!reflectionDraft.trim()) return
    const store = useStore.getState()
    if (store.addReflection) {
      store.addReflection({ title: '复习反思', content: reflectionDraft, type: 'review' })
    }
    setReflectionDraft('')
  }

  // 番茄钟逻辑
  useEffect(() => {
    if (pomodoroRunning) {
      pomodoroTimerRef.current = setInterval(() => {
        setPomodoroTime(prev => {
          if (prev <= 1) {
            // 用 setTimeout 避免在 setState 内部触发副作用
            setTimeout(() => {
              setPomodoroRunning(false)
              stopPomodoro(true)
            }, 0)
            return 25 * 60
          }
          return prev - 1
        })
      }, 1000)
    }
    return () => {
      if (pomodoroTimerRef.current) {
        clearInterval(pomodoroTimerRef.current)
        pomodoroTimerRef.current = null
      }
    }
  }, [pomodoroRunning, stopPomodoro])

  const togglePomodoro = () => {
    if (pomodoroRunning) {
      setPomodoroRunning(false)
      stopPomodoro(false)
      setPomodoroTime(25 * 60)
    } else {
      startPomodoro()
      setPomodoroRunning(true)
    }
  }


  const today = new Date().toDateString()
  const todayReviews = reviewLog.filter(l => new Date(l.timestamp).toDateString() === today)
  const todayStats = {
    again: todayReviews.filter(r => r.result === 'again').length,
    hard: todayReviews.filter(r => r.result === 'hard').length,
    good: todayReviews.filter(r => r.result === 'good').length,
    easy: todayReviews.filter(r => r.result === 'easy').length,
  }

  const resultLabels = { again: '再次', hard: '困难', good: '良好', easy: '简单' }
  const resultColors = { again: 'bg-red-100 text-red-700', hard: 'bg-orange-100 text-orange-700', good: 'bg-sky-100 text-sky-700', easy: 'bg-green-100 text-green-700' }
  const resultBorderColors = { again: 'border-red-300', hard: 'border-orange-300', good: 'border-sky-300', easy: 'border-green-300' }

  // 复习日历（未来7天）
  const reviewCalendar = useMemo(() => {
    const days = []
    const now = new Date()
    for (let i = 0; i < 7; i++) {
      const d = new Date(now); d.setDate(d.getDate() + i)
      const dStr = d.toDateString()
      const count = flashcards.filter(c => {
        const next = new Date(c.nextReviewDate)
        return next.toDateString() === dStr
      }).length
      days.push({
        label: i === 0 ? '今天' : i === 1 ? '明天' : `${d.getMonth() + 1}/${d.getDate()}`,
        count,
        isToday: i === 0,
      })
    }
    return days
  }, [flashcards])

  // Phase 2: 个性化遗忘曲线（基于真实复习数据 + Ebbinghaus 参考）
  const personalForgettingCurve = useMemo(() => {
    // Ebbinghaus 理论参考线
    const theoretical = [
      { time: '10分钟', retention: 100 },
      { time: '1天', retention: 34 },
      { time: '3天', retention: 25 },
      { time: '7天', retention: 21 },
      { time: '14天', retention: 18 },
      { time: '30天', retention: 15 },
    ]
    // 从 reviewLog 计算个人实际保持率
    const now = Date.now()
    const buckets = { 1: [], 3: [], 7: [], 14: [], 30: [] }
    const seen = new Set()
    reviewLog.forEach(l => {
      if (!l.timestamp) return
      const ageDays = (now - new Date(l.timestamp).getTime()) / 86400000
      const cardId = l.cardId
      // 找每个卡片每个间隔段的最后一次复习结果
      Object.keys(buckets).forEach(d => {
        const threshold = Number(d)
        if (ageDays >= threshold - 1 && ageDays <= threshold + 1 && seen.has(cardId + '_' + d)) return
        if (ageDays >= threshold - 1 && ageDays <= threshold + 1) {
          seen.add(cardId + '_' + d)
          buckets[threshold].push(l.result === 'good' || l.result === 'easy' || l.result === 4 || l.result === 5 ? 1 : 0)
        }
      })
    })
    return theoretical.map(t => {
      const key = t.time === '10分钟' ? null : t.time === '1天' ? 1 : t.time === '3天' ? 3 : t.time === '7天' ? 7 : t.time === '14天' ? 14 : 30
      const bucket = key ? buckets[key] : []
      const personal = bucket.length > 0 ? Math.round((bucket.filter(v => v === 1).length / bucket.length) * 100) : null
      return { ...t, personal }
    })
  }, [reviewLog])

  const queueItems = useMemo(() => buildReviewQueue({
    flashcards,
    wrongAnswers,
    bktParams,
    graphNodes,
    plannerTasks: [],
    exams,
  }), [flashcards, wrongAnswers, bktParams, graphNodes, exams])

  const filteredQueueItems = useMemo(() => {
    if (reviewTab === '全部') return queueItems
    if (reviewTab === '知识点') return queueItems.filter(item => item.sourceType === 'weakKnowledge' || item.sourceType === 'staleKnowledge')
    return queueItems.filter(item => item.sourceType === reviewTab)
  }, [queueItems, reviewTab])

  if (sessionComplete) {
    const summary = sessionResults.reduce((acc, r) => {
      acc[r.result] = (acc[r.result] || 0) + 1
      return acc
    }, {})
    const totalReviewed = sessionResults.length
    const goodEasy = (summary.good || 0) + (summary.easy || 0)
    const rate = totalReviewed > 0 ? Math.round((goodEasy / totalReviewed) * 100) : 0
    let encouragement = ''
    let emoji = ''
    if (rate >= 90) { encouragement = '太厉害了！你已经几乎完全掌握了！'; emoji = '🏆' }
    else if (rate >= 70) { encouragement = '做得很好！继续保持，胜利就在眼前！'; emoji = '🌟' }
    else if (rate >= 50) { encouragement = '不错，稳步前进，每一次复习都在进步！'; emoji = '💪' }
    else { encouragement = '没关系，记不住是常态，多复习几次就会了！'; emoji = '🌱' }

    // 庆祝粒子
    const particles = Array.from({ length: 20 }, (_, i) => ({
      id: i,
      left: `${Math.random() * 100}%`,
      delay: `${Math.random() * 1.5}s`,
      size: `${0.5 + Math.random() * 1}rem`,
      color: ['#f472b6', '#60a5fa', '#34d399', '#fbbf24', '#a78bfa'][i % 5],
    }))

    return (
      <div className="p-8 max-w-3xl mx-auto relative overflow-hidden">
        {/* T30: 番茄钟闭环提示 */}
        <PomodoroCyclePrompt />
        {/* 庆祝粒子动画 */}
        {particles.map(p => (
          <div key={p.id} className="pointer-events-none fixed top-0 z-50 animate-confetti"
            style={{ left: p.left, animationDelay: p.delay, width: p.size, height: p.size, backgroundColor: p.color, borderRadius: '50%', animationDuration: '3s' }}
          />
        ))}
        <div className="bg-white p-8 rounded-xl shadow-sm border border-gray-100 text-center relative z-10">
          <p className="text-6xl mb-4 animate-bounce">{emoji}</p>
          <h2 className="text-2xl font-bold text-gray-800 mb-2">本轮复习完成！</h2>
          <p className="text-gray-500 mb-1">你复习了 <strong className="text-primary">{totalReviewed}</strong> 张闪卡</p>
          <p className="text-sm text-gray-400 mb-4">正确率：<strong className={rate >= 70 ? 'text-green-600' : 'text-orange-500'}>{rate}%</strong></p>
          <p className="text-base text-gray-600 mb-6 px-4">{encouragement}</p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8 max-w-md mx-auto">
            {['again', 'hard', 'good', 'easy'].map(key => (
              <div key={key} className={`p-3 rounded-lg ${resultColors[key]}`}>
                <p className="text-xl font-bold">{summary[key] || 0}</p>
                <p className="text-xs">{resultLabels[key]}</p>
              </div>
            ))}
          </div>

          <div className="space-y-2 mb-6 text-left max-w-lg mx-auto">
            <h4 className="text-sm font-medium text-gray-700 mb-2">本次复习记录：</h4>
            {sessionResults.map((r, i) => (
              <div key={i} className="flex items-center justify-between text-sm px-3 py-2 rounded-lg bg-gray-50">
                <span className="text-gray-600 truncate flex-1 mr-2" title={r.front}>{i + 1}. {r.front.slice(0, 30)}{r.front.length > 30 ? '...' : ''}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full ${resultColors[r.result]}`}>{resultLabels[r.result]}</span>
              </div>
            ))}
          </div>

          <div className="mt-4 mb-6 p-4 bg-indigo-50 rounded-xl border border-indigo-200 text-left max-w-lg mx-auto">
            <h4 className="font-semibold text-indigo-800 mb-2">📝 快速反思（可选）</h4>
            <p className="text-sm text-indigo-600 mb-2">今天最容易混淆的点是什么？</p>
            <textarea
              className="w-full px-3 py-2 rounded-lg border border-indigo-200 bg-white text-sm resize-none"
              rows={2}
              placeholder="输入你的反思..."
              value={reflectionDraft}
              onChange={e => setReflectionDraft(e.target.value)}
            />
            <div className="flex gap-2 mt-2">
              <button onClick={handleSaveReflection} className="px-4 py-1.5 bg-indigo-600 text-white rounded-lg text-sm hover:bg-indigo-700">
                保存反思
              </button>
              <button onClick={() => setReflectionDraft('')} className="px-4 py-1.5 text-gray-500 hover:bg-gray-100 rounded-lg text-sm">
                跳过
              </button>
            </div>
          </div>

          <div className="flex gap-3 justify-center">
            <button onClick={restartSession} {...restartPress.handlers} style={restartPress.style}
              className="px-6 py-2.5 bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors font-medium">
              🔄 再来一轮
            </button>
            <button onClick={() => setShowCalendar(true)} {...calViewPress.handlers} style={calViewPress.style}
              className="px-6 py-2.5 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors font-medium">
              📅 复习日历
            </button>
          </div>
          <p className="text-xs text-gray-400 mt-3">按 Enter 或空格键开始新一轮</p>
        </div>
      </div>
    )
  }

  return (
    <div className="p-8 max-w-4xl mx-auto">
      {/* T30: 番茄钟闭环提示 */}
      <PomodoroCyclePrompt />

      {/* Phase 3: 预判弹窗 */}
      {showPreStudy && dueCards.length > 0 && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6">
            <h3 className="font-semibold text-gray-800 mb-1">📋 学习前预判</h3>
            <p className="text-xs text-gray-400 mb-4">研究证明：预判能提升 15-20% 学习效果</p>
            <div className="space-y-4">
              <div>
                <label className="text-sm text-gray-600 mb-2 block">你对这些内容的熟悉程度？</label>
                <div className="flex gap-1">
                  {[1,2,3,4,5].map(level => (
                    <button key={level}
                      onClick={() => setPreAssessment(prev => ({ ...prev, familiarity: level }))}
                      className={`w-10 h-10 rounded-xl text-lg ${(preAssessment?.familiarity || 0) >= level ? 'bg-amber-100 text-amber-600' : 'bg-gray-100 text-gray-400'}`}
                    >⭐</button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-sm text-gray-600 mb-2 block">预计能答对几题？（共 {dueCards.length} 题）</label>
                <input type="range" min={0} max={dueCards.length}
                  value={preAssessment?.predictedCorrect || Math.round(dueCards.length * 0.6)}
                  onChange={e => setPreAssessment(prev => ({ ...prev, predictedCorrect: Number(e.target.value) }))}
                  className="w-full accent-primary"
                />
                <p className="text-xs text-gray-400 text-center mt-1">{preAssessment?.predictedCorrect || Math.round(dueCards.length * 0.6)} / {dueCards.length} 题</p>
              </div>
            </div>
            <button
              onClick={() => setShowPreStudy(false)}
              className="w-full mt-4 py-2.5 bg-primary text-white rounded-xl text-sm font-medium"
            >
              开始复习 🚀
            </button>
          </div>
        </div>
      )}

      {/* Phase 3: 困惑干预弹窗 */}
      {showConfusion && confusionData && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowConfusion(false)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6" onClick={e => e.stopPropagation()}>
            <h3 className="font-semibold text-gray-800 mb-2">🤔 检测到学习困惑</h3>
            <p className="text-xs text-gray-500 mb-4">连续答错 + 长时间停留 + 频繁切换科目，你可能需要：</p>
            <div className="space-y-2">
              <button onClick={() => { navigate('/feynman'); setShowConfusion(false) }}
                className="w-full py-2.5 bg-violet-50 text-violet-700 rounded-xl text-sm hover:bg-violet-100">
                🎓 用费曼法重新解释这个概念
              </button>
              <button onClick={() => { setShowConfusion(false); /* 5分钟休息倒计时在后续迭代中实现 */ }}
                className="w-full py-2.5 bg-green-50 text-green-700 rounded-xl text-sm hover:bg-green-100">
                😌 休息 5 分钟
              </button>
              <button onClick={() => { navigate('/adaptive-path'); setShowConfusion(false) }}
                className="w-full py-2.5 bg-blue-50 text-blue-700 rounded-xl text-sm hover:bg-blue-100">
                🧭 查看前置知识节点
              </button>
            </div>
            <button onClick={() => setShowConfusion(false)}
              className="w-full mt-2 py-2 text-sm text-gray-400 hover:bg-gray-50 rounded-lg">
              继续复习
            </button>
          </div>
        </div>
      )}

      <div className="mb-6">
        <h2 className="text-3xl font-bold text-gray-800 mb-1">🧠 复习</h2>
        <p className="text-gray-500">
          {reviewAlgorithm === 'fsrs' ? 'FSRS-5 智能调度' : reviewAlgorithm === 'sm2' ? 'SM-2 间隔重复' : '固定间隔复习'} · 科学记忆
        </p>
      </div>

      {/* T25: 调度模式提示 */}
      {scheduleMode && scheduleMode.mode !== 'standard' && (
        <div className={`mb-6 p-3 rounded-xl border flex items-center gap-3 ${
          scheduleMode.mode === 'sprint'
            ? 'bg-red-50 border-red-200 text-red-700'
            : 'bg-amber-50 border-amber-200 text-amber-700'
        }`}>
          <span className="text-lg">{scheduleMode.mode === 'sprint' ? '🚨' : '⚡'}</span>
          <div className="flex-1">
            <span className="text-sm font-bold">
              {scheduleMode.mode === 'sprint' ? '冲刺模式' : '加速模式'}
            </span>
            <span className="text-xs ml-2">
              — 考试倒计时 {scheduleMode.daysLeft} 天，复习间隔已压缩
            </span>
          </div>
          <button onClick={() => navigate('/exams')} className="text-xs underline font-medium">查看考试</button>
        </div>
      )}

      {/* 番茄钟 + 算法切换 + 日历按钮 */}
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className={`flex items-center gap-3 px-4 py-2 rounded-xl border transition-colors ${pomodoroRunning ? 'bg-red-50 border-red-200' : 'bg-white border-gray-200'}`}>
          <span className="text-lg">🍅</span>
          <span className={`font-mono text-lg font-bold ${pomodoroRunning ? 'text-red-600' : 'text-gray-700'}`}>{formatTime(pomodoroTime)}</span>
          <button onClick={togglePomodoro}
            {...pomPress.handlers} style={pomPress.style}
            className={`px-3 py-1 rounded-lg text-sm font-medium transition-colors ${pomodoroRunning ? 'bg-red-200 text-red-700 hover:bg-red-300' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}>
            {pomodoroRunning ? '停止' : '开始'}
          </button>
        </div>
        <div className="flex items-center gap-2 px-4 py-2 bg-white rounded-xl border border-gray-200">
          <span className="text-sm text-gray-600">算法:</span>
          {/* Phase 1: 三算法切换 */}
          <button onClick={() => setReviewAlgorithm('fsrs')} {...fsrsPress.handlers} style={fsrsPress.style} className={`text-xs px-2 py-1 rounded transition-colors ${reviewAlgorithm === 'fsrs' ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600'}`}>FSRS-5</button>
          <button onClick={() => setReviewAlgorithm('sm2')} {...sm2Press.handlers} style={sm2Press.style} className={`text-xs px-2 py-1 rounded transition-colors ${reviewAlgorithm === 'sm2' ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600'}`}>SM-2</button>
          <button onClick={() => setReviewAlgorithm('simple')} {...ebbPress.handlers} style={ebbPress.style} className={`text-xs px-2 py-1 rounded transition-colors ${reviewAlgorithm === 'simple' ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600'}`}>固定间隔</button>
          {/* Phase 2: 交错复习开关 */}
          <span className="text-gray-300 mx-1">|</span>
          <button
            onClick={() => setInterleaved(!interleaved)}
            className={`text-xs px-2 py-1 rounded transition-colors ${interleaved ? 'bg-amber-100 text-amber-700' : 'bg-gray-100 text-gray-600'}`}
            title="交错复习：跨科目轮换，防止伪掌握"
          >
            🔀 交错
          </button>
        </div>
        <button onClick={() => setShowCalendar(!showCalendar)}
          {...calPress.handlers} style={calPress.style}
          className={`px-4 py-2 rounded-xl border text-sm font-medium transition-colors ${showCalendar ? 'bg-primary text-white border-primary' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>
          📅 复习日历
        </button>
      </div>

      {/* 复习队列 */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-4">
          {[
            { key: '全部', label: '全部' },
            { key: 'flashcard', label: '闪卡' },
            { key: 'wrongAnswer', label: '错题' },
            { key: '知识点', label: '知识点' },
            { key: 'exam', label: '考试' },
          ].map(tab => (
            <button
              key={tab.key}
              onClick={() => setReviewTab(tab.key)}
              className={`px-4 py-1.5 text-sm font-medium rounded-lg transition-colors ${
                reviewTab === tab.key
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-gray-500 hover:bg-gray-100 border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {filteredQueueItems.length === 0 ? (
          <div className="bg-white p-8 rounded-xl border border-gray-100 text-center">
            <p className="text-3xl mb-2">📭</p>
            <p className="text-sm text-gray-500">该分类下没有待复习项目</p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredQueueItems.map(item => (
              <div key={item.id} className="bg-white p-3 rounded-xl border border-gray-100 flex items-center gap-3 hover:shadow-sm transition-shadow">
                <div className={`w-1.5 h-8 rounded-full flex-shrink-0 ${
                  item.priority === 1 ? 'bg-red-400' :
                  item.priority === 2 ? 'bg-orange-400' :
                  item.priority === 3 ? 'bg-blue-400' : 'bg-gray-300'
                }`} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-800 truncate">{item.title}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{item.reason}</p>
                </div>
                <span className={`text-xs px-2 py-0.5 rounded-full font-medium shrink-0 ${
                  item.priority === 1 ? 'bg-red-50 text-red-600' :
                  item.priority === 2 ? 'bg-orange-50 text-orange-600' :
                  item.priority === 3 ? 'bg-blue-50 text-blue-600' : 'bg-gray-50 text-gray-500'
                }`}>
                  {item.priorityLabel}
                </span>
                <button
                  onClick={() => navigate(item.actionRoute)}
                  className="text-xs px-3 py-1.5 bg-gray-50 text-gray-600 rounded-lg hover:bg-gray-100 transition-colors shrink-0"
                >
                  去复习
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 今日统计 + T25: 精选标识 */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
        <div className="bg-white p-3 rounded-xl shadow-sm border border-gray-100 text-center">
          <p className="text-lg font-bold text-primary">{dueCards.length}</p>
          <p className="text-xs text-gray-500">
            {reviewSelection?.isCapped ? '精选复习' : '待复习'}
          </p>
          {/* T25: 精选标识 */}
          {reviewSelection?.isCapped && (
            <p className="text-[10px] text-violet-500 font-medium mt-0.5">
              🔮 共 {reviewSelection.totalDue} 张，精选 {reviewSelection.selectedCount} 张
            </p>
          )}
        </div>
        <div className="bg-white p-3 rounded-xl shadow-sm border border-gray-100 text-center">
          <p className="text-lg font-bold text-danger">{todayStats.again}</p>
          <p className="text-xs text-gray-500">再次</p>
        </div>
        <div className="bg-white p-3 rounded-xl shadow-sm border border-gray-100 text-center">
          <p className="text-lg font-bold text-orange-500">{todayStats.hard}</p>
          <p className="text-xs text-gray-500">困难</p>
        </div>
        <div className="bg-white p-3 rounded-xl shadow-sm border border-gray-100 text-center">
          <p className="text-lg font-bold text-sky-500">{todayStats.good}</p>
          <p className="text-xs text-gray-500">良好</p>
        </div>
        <div className="bg-white p-3 rounded-xl shadow-sm border border-gray-100 text-center">
          <p className="text-lg font-bold text-green-500">{todayStats.easy}</p>
          <p className="text-xs text-gray-500">简单</p>
        </div>
      </div>

      {/* 复习日历 */}
      {showCalendar && (
        <div className="bg-white p-5 rounded-xl shadow-sm border border-gray-100 mb-6">
          <h4 className="text-sm font-medium text-gray-700 mb-3">📅 未来7天复习计划</h4>
          <div className="flex gap-2">
            {reviewCalendar.map((day, i) => (
              <div key={i} className={`flex-1 p-3 rounded-lg text-center border ${day.isToday ? 'border-primary bg-primary/5' : 'border-gray-100'}`}>
                <p className="text-xs text-gray-500">{day.label}</p>
                <p className="text-xl font-bold text-gray-800 mt-1">{day.count}</p>
                <p className="text-[10px] text-gray-400">张</p>
              </div>
            ))}
          </div>
          {/* Phase 2: 个性化遗忘曲线 */}
          <div className="mt-4 pt-4 border-t border-gray-100">
            <h4 className="text-sm font-medium text-gray-700 mb-2">📉 遗忘曲线（实线=你 · 虚线=理论）</h4>
            <div className="flex items-end gap-1 h-20">
              {personalForgettingCurve.map((pt, i) => (
                <div key={i} className="flex-1 flex flex-col items-center gap-1">
                  <div className="w-full bg-gray-100 rounded-t relative" style={{ height: '60px' }}>
                    {/* 理论值（虚线灰） */}
                    <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-gray-300 to-gray-100 rounded-t transition-all border-t border-dashed border-gray-400"
                      style={{ height: `${pt.retention}%` }} title={`理论: ${pt.time}后保留 ${pt.retention}%`} />
                    {/* 个人值（实线色）— 如果有数据 */}
                    {pt.personal != null && (
                      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-indigo-500 to-indigo-300 rounded-t transition-all"
                        style={{ height: `${pt.personal}%` }} title={`你: ${pt.time}后保持 ${pt.personal}%`} />
                    )}
                  </div>
                  <span className="text-[8px] text-gray-400 text-center leading-tight">{pt.time}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {dueCards.length === 0 ? (
        <div className="bg-white p-16 rounded-xl shadow-sm border border-gray-100 text-center">
          <p className="text-5xl mb-4">✨</p>
          <h3 className="text-xl font-semibold text-gray-800 mb-2">太棒了！</h3>
          <p className="text-gray-500 mb-6">目前没有到期的闪卡需要复习。</p>
          <p className="text-sm text-gray-400">去"闪卡"页面创建一些卡片，或从笔记自动生成吧！</p>
          {getTodayPomodoroCount() > 0 && (
            <p className="text-sm text-gray-500 mt-4">🍅 今日已完成 {getTodayPomodoroCount()} 个番茄钟 · 专注 {getTodayFocusMinutes()} 分钟</p>
          )}
        </div>
      ) : (
        <>
          {/* 进度条 */}
          <div className="mb-4 flex items-center gap-3">
            <div className="flex-1 h-2 bg-gray-100 rounded-full overflow-hidden">
              <div className="h-full bg-primary rounded-full transition-all duration-300" style={{ width: `${((currentIndex) / dueCards.length) * 100}%` }} />
            </div>
            <span className="text-sm text-gray-500 shrink-0">{currentIndex + 1} / {dueCards.length}</span>
          </div>

          {/* 卡片信息 */}
          {currentCard && (
            <div className="flex items-center gap-2 mb-3 text-xs text-gray-400">
              <span>复习次数: {currentCard.repetitions || 0}</span>
              <span>·</span>
              <span>熟练度: {((currentCard.easeFactor || 2.5) * 20).toFixed(0)}%</span>
              {currentCard.interval > 0 && <><span>·</span><span>间隔: {currentCard.interval}天</span></>}
            </div>
          )}

          {/* 闪卡 */}
          <div onClick={handleFlip}
            className={`apple-touch bg-white rounded-xl shadow-sm border-2 transition-all duration-300 min-h-[280px] flex flex-col items-center justify-center p-8 ${flipped ? resultBorderColors.good : 'border-gray-100'}`}>
            {!flipped ? (
              <>
                <p className="text-xs text-gray-400 mb-4 uppercase tracking-wider">正面 · 问题</p>
                <p className="text-xl text-gray-800 text-center whitespace-pre-wrap leading-relaxed">{currentCard.front}</p>
                {/* Phase 2: FSRS 自适应提示 */}
                {reviewAlgorithm === 'fsrs' && (() => {
                  const fp = fsrsParams[currentCard.id]
                  const stability = fp?.fsrsStability || currentCard.fsrsStability || 1.0
                  const lastReview = fp?.lastReviewedAt || currentCard.lastReviewedAt
                  const elapsed = lastReview ? (Date.now() - new Date(lastReview).getTime()) / 86400000 : 1
                  const R = Math.exp(-Math.LN2 * elapsed / Math.max(stability, 0.01))
                  if (R < 0.5) return <p className="text-xs text-gray-300 mt-4">🔒 高遗忘风险 · 无提示（值得的困难）</p>
                  if (R < 0.8) return <p className="text-xs text-gray-400 mt-4">💡 科目：{currentCard.tags?.[0] || '未分类'}</p>
                  return <p className="text-xs text-amber-500 mt-4">💡 提示：关键词 — {currentCard.back?.slice(0, 20)}...</p>
                })()}
                <p className="text-sm text-gray-400 mt-6">👆 点击翻转 或按空格键</p>
              </>
            ) : (
              <>
                <p className="text-xs text-gray-400 mb-4 uppercase tracking-wider">背面 · 答案</p>
                <p className="text-xl text-gray-800 text-center whitespace-pre-wrap leading-relaxed">{currentCard.back}</p>
              </>
            )}
          </div>

          {/* 评分按钮 */}
          <div className="grid grid-cols-4 gap-3 mt-6">
            <button onClick={() => handleRate('again')} disabled={!flipped || animating}
              {...againPress.handlers}
              style={againPress.style}
              className="py-3 rounded-xl bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-medium text-sm">
              <div className="text-lg mb-0.5">😵</div>
              <div>再次</div>
              <div className="text-xs opacity-70 mt-0.5">&lt; 10分</div>
              <div className="text-[10px] opacity-50 mt-0.5">按键 1</div>
            </button>
            <button onClick={() => handleRate('hard')} disabled={!flipped || animating}
              {...hardPress.handlers}
              style={hardPress.style}
              className="py-3 rounded-xl bg-orange-50 text-orange-700 border border-orange-200 hover:bg-orange-100 transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-medium text-sm">
              <div className="text-lg mb-0.5">😰</div>
              <div>困难</div>
              <div className="text-xs opacity-70 mt-0.5">间隔减半</div>
              <div className="text-[10px] opacity-50 mt-0.5">按键 2</div>
            </button>
            <button onClick={() => handleRate('good')} disabled={!flipped || animating}
              {...goodPress.handlers}
              style={goodPress.style}
              className="py-3 rounded-xl bg-sky-50 text-sky-700 border border-sky-200 hover:bg-sky-100 transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-medium text-sm">
              <div className="text-lg mb-0.5">🙂</div>
              <div>良好</div>
              <div className="text-xs opacity-70 mt-0.5">标准间隔</div>
              <div className="text-[10px] opacity-50 mt-0.5">按键 3</div>
            </button>
            <button onClick={() => handleRate('easy')} disabled={!flipped || animating}
              {...easyPress.handlers}
              style={easyPress.style}
              className="py-3 rounded-xl bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 transition-colors disabled:opacity-30 disabled:cursor-not-allowed font-medium text-sm">
              <div className="text-lg mb-0.5">😎</div>
              <div>简单</div>
              <div className="text-xs opacity-70 mt-0.5">间隔+2级</div>
              <div className="text-[10px] opacity-50 mt-0.5">按键 4</div>
            </button>
          </div>

          <p className="text-center text-xs text-gray-400 mt-4">
            提示：空格键翻转，数字键 1-4 评分
          </p>
        </>
      )}
    </div>
  )
}
