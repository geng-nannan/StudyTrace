import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import PageTransition from '../components/PageTransition.jsx'
import CycleProgressBar from '../components/cycle/CycleProgressBar.jsx'

const SOUND_PRESETS = [
  { id: 'rain', name: '雨声', icon: '🌧️', description: '轻柔的雨声，帮助深度专注', activeClass: 'bg-blue-100 text-blue-700 border border-blue-200' },
  { id: 'cafe', name: '咖啡馆', icon: '☕', description: '咖啡馆背景音，适合长时间工作', activeClass: 'bg-amber-100 text-amber-700 border border-amber-200' },
  { id: 'forest', name: '森林', icon: '🌲', description: '鸟鸣虫语，自然之声', activeClass: 'bg-green-100 text-green-700 border border-green-200' },
  { id: 'waves', name: '海浪', icon: '🌊', description: '海浪拍岸，心绪宁静', activeClass: 'bg-cyan-100 text-cyan-700 border border-cyan-200' },
  { id: 'whitenoise', name: '白噪音', icon: '📡', description: '中性的白噪音，屏蔽干扰', activeClass: 'bg-gray-100 text-gray-700 border border-gray-200' },
  { id: 'lofi', name: 'Lo-Fi', icon: '🎵', description: '柔和节拍，保持节奏', activeClass: 'bg-purple-100 text-purple-700 border border-purple-200' },
  { id: 'none', name: '无声音', icon: '🔇', description: '安静模式', activeClass: 'bg-slate-100 text-slate-700 border border-slate-200' },
]

const DISTRACTION_TYPES = [
  '手机通知', '社交媒体', '网页浏览', '走神/发呆', '环境噪音', '身体不适', '他人打扰', '其他'
]

/** 使用 Web Audio API 生成自然声音 */
function useSoundGenerator() {
  const audioCtxRef = useRef(null)
  const nodesRef = useRef([])
  const isPlayingRef = useRef(false)
  const volumeRef = useRef(0.5) // 默认音量 50%
  const currentSoundRef = useRef(null)
  const playbackStartedRef = useRef(false)

  const stopAll = useCallback(() => {
    nodesRef.current.forEach(node => {
      try { node.stop() } catch (e) { /* ignore */ }
    })
    nodesRef.current = []
    isPlayingRef.current = false
    playbackStartedRef.current = false
  }, [])

  const setVolume = useCallback((v) => {
    volumeRef.current = v / 100
  }, [])

  const getOrCreateCtx = useCallback(() => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new (window.AudioContext || window.webkitAudioContext)()
    }
    return audioCtxRef.current
  }, [])

  const playRain = useCallback((ctx) => {
    const bufferSize = 4096
    const node = ctx.createScriptProcessor(bufferSize, 1, 1)
    let lastOut = 0
    node.onaudioprocess = (e) => {
      const out = e.outputBuffer.getChannelData(0)
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1
        lastOut = lastOut + 0.015 * (white - lastOut)
        out[i] = lastOut * 0.3
      }
    }
    node.connect(ctx.destination)
    nodesRef.current.push(node)
  }, [])

  const playCafe = useCallback((ctx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.value = 80
    gain.gain.value = 0.02
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    nodesRef.current.push(osc)

    const bufferSize = 2048
    const node = ctx.createScriptProcessor(bufferSize, 1, 1)
    let lastOut = 0
    node.onaudioprocess = (e) => {
      const out = e.outputBuffer.getChannelData(0)
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1
        lastOut = white * 0.08
        out[i] = lastOut
      }
    }
    node.connect(ctx.destination)
    nodesRef.current.push(node)
  }, [])

  const playForest = useCallback((ctx) => {
    const bufferSize = 4096
    const node = ctx.createScriptProcessor(bufferSize, 1, 1)
    let lastOut = 0
    let chirpCounter = 0
    let chirpActive = false
    let chirpFreq = 3000

    node.onaudioprocess = (e) => {
      const out = e.outputBuffer.getChannelData(0)
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1
        lastOut = 0.98 * lastOut + 0.02 * white * 0.1

        if (Math.random() < 0.0008 && !chirpActive) {
          chirpActive = true
          chirpCounter = 0
          chirpFreq = 2500 + Math.random() * 2000
        }
        if (chirpActive) {
          chirpCounter += 2 * Math.PI * chirpFreq / ctx.sampleRate
          out[i] = lastOut + Math.sin(chirpCounter) * 0.04 * Math.exp(-chirpCounter * 0.0001)
          if (chirpCounter > 300 || Math.random() < 0.001) chirpActive = false
        } else {
          out[i] = lastOut
        }
      }
    }
    node.connect(ctx.destination)
    nodesRef.current.push(node)
  }, [])

  const playWaves = useCallback((ctx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const lfo = ctx.createOscillator()

    osc.type = 'sine'
    osc.frequency.value = 0.15
    lfo.type = 'sine'
    lfo.frequency.value = 0.08

    const lfoGain = ctx.createGain()
    lfoGain.gain.value = 0.15

    lfo.connect(lfoGain)
    lfoGain.connect(gain.gain)
    osc.connect(gain)
    gain.connect(ctx.destination)

    gain.gain.value = 0.08
    osc.start()
    lfo.start()
    nodesRef.current.push(osc, lfo)
  }, [])

  const playWhiteNoise = useCallback((ctx) => {
    const bufferSize = 4096
    const node = ctx.createScriptProcessor(bufferSize, 1, 1)
    node.onaudioprocess = (e) => {
      const out = e.outputBuffer.getChannelData(0)
      for (let i = 0; i < bufferSize; i++) {
        out[i] = (Math.random() * 2 - 1) * 0.1
      }
    }
    node.connect(ctx.destination)
    nodesRef.current.push(node)
  }, [])

  const playLofi = useCallback((ctx) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.value = 60
    gain.gain.value = 0.03
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    nodesRef.current.push(osc)
  }, [])

  const play = useCallback((soundId, vol = 50) => {
    stopAll()
    if (soundId === 'none') return

    const ctx = getOrCreateCtx()
    isPlayingRef.current = true
    currentSoundRef.current = soundId
    volumeRef.current = vol / 100

    switch (soundId) {
      case 'rain': playRain(ctx); break
      case 'cafe': playCafe(ctx); break
      case 'forest': playForest(ctx); break
      case 'waves': playWaves(ctx); break
      case 'whitenoise': playWhiteNoise(ctx); break
      case 'lofi': playLofi(ctx); break
    }
  }, [getOrCreateCtx, stopAll, playRain, playCafe, playForest, playWaves, playWhiteNoise, playLofi])

  useEffect(() => {
    return () => {
      stopAll()
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {})
        audioCtxRef.current = null
      }
    }
  }, [stopAll])

  return { play, stop: stopAll, isPlaying: isPlayingRef.current, setVolume, currentSound: () => currentSoundRef.current }
}

/** 闪卡翻转组件（用于内容学习模式） */
function FlipCard({ card }) {
  const [flipped, setFlipped] = useState(false)
  return (
    <div
      onClick={() => setFlipped(!flipped)}
      className="cursor-pointer perspective-1000"
    >
      <div className={`relative w-full min-h-[120px] transition-transform duration-500 ${flipped ? '[transform:rotateY(180deg)]' : ''}`}
        style={{ transformStyle: 'preserve-3d' }}
      >
        {/* 正面 */}
        <div className="bg-gradient-to-br from-blue-50 to-indigo-50 border border-blue-200 rounded-xl p-4 text-center"
          style={{ backfaceVisibility: 'hidden' }}
        >
          <p className="text-xs text-blue-400 mb-1">🃏 正面（点击翻转）</p>
          <p className="text-sm font-medium text-gray-800">{card.front}</p>
        </div>
        {/* 背面 */}
        <div className="absolute inset-0 bg-gradient-to-br from-green-50 to-emerald-50 border border-green-200 rounded-xl p-4 text-center [transform:rotateY(180deg)]"
          style={{ backfaceVisibility: 'hidden' }}
        >
          <p className="text-xs text-green-400 mb-1">✅ 背面（点击翻转）</p>
          <p className="text-sm font-medium text-gray-800">{card.back}</p>
        </div>
      </div>
    </div>
  )
}

export default function FocusMode() {
  const navigate = useNavigate()
  const activePomodoro = useStore(s => s.activePomodoro)
  const startPomodoro = useStore(s => s.startPomodoro)
  const stopPomodoro = useStore(s => s.stopPomodoro)
  const pomodoroSessions = useStore(s => s.pomodoroSessions)
  const getTodayPomodoroCount = useStore(s => s.getTodayPomodoroCount)
  const getTodayFocusMinutes = useStore(s => s.getTodayFocusMinutes)

  // T31: 专注模式双模式切换
  const [focusMode, setFocusMode] = useState('classic') // 'classic' | 'content'

  // T31: 内容学习模式所需数据
  const notes = useStore(s => s.notes)
  const flashcards = useStore(s => s.flashcards)
  const learningCycleLogs = useStore(s => s.learningCycleLogs)
  const getActiveCycles = useStore(s => s.getActiveCycles)
  const getDueFlashcards = useStore(s => s.getDueFlashcards)

  // 关联笔记（通过 activePomodoro.noteId）
  const linkedNote = useMemo(() => {
    if (activePomodoro?.noteId) {
      return notes.find(n => n.id === activePomodoro.noteId)
    }
    return null
  }, [activePomodoro, notes])

  // 进行中闭环
  const activeCycles = useMemo(() => getActiveCycles(), [learningCycleLogs, getActiveCycles])

  // 待复习闪卡（取前 3 张）
  const dueCards = useMemo(() => getDueFlashcards().slice(0, 3), [flashcards, getDueFlashcards])

  // 复用 AudioContext 避免内存泄漏
  const beepCtxRef = useRef(null)

  const [duration, setDuration] = useState(25) // 番茄钟时长（分钟）
  const [elapsed, setElapsed] = useState(0) // 已过秒数
  const [isPaused, setIsPaused] = useState(false)
  const [selectedSound, setSelectedSound] = useState(null)
  const [volume, setVolume] = useState(50)
  const [showDistractionPicker, setShowDistractionPicker] = useState(false)
  const [distractionNote, setDistractionNote] = useState('')
  const [showReflectionPrompt, setShowReflectionPrompt] = useState(false)
  const [distractions, setDistractions] = useState(() => {
    try {
      const saved = localStorage.getItem('smartstudy_distractions')
      return saved ? JSON.parse(saved) : []
    } catch { return [] }
  })

  // 干扰记录持久化到 localStorage
  useEffect(() => {
    localStorage.setItem('smartstudy_distractions', JSON.stringify(distractions.slice(-50)))
  }, [distractions])

  const timerRef = useRef(null)
  const sound = useSoundGenerator()
  const todayCount = getTodayPomodoroCount()
  const todayMinutes = getTodayFocusMinutes()

  const isRunning = !!activePomodoro && !isPaused
  const remaining = Math.max(0, duration * 60 - elapsed)
  const totalSeconds = duration * 60
  const progress = totalSeconds > 0 ? (remaining / totalSeconds) : 1
  const radius = 120
  const circumference = 2 * Math.PI * radius

  // 计时器
  useEffect(() => {
    if (isRunning) {
      timerRef.current = setInterval(() => {
        setElapsed(prev => {
          const next = prev + 1
          if (next >= totalSeconds) {
            clearInterval(timerRef.current)
            handleComplete()
            return totalSeconds
          }
          return next
        })
      }, 1000)
    }
    return () => clearInterval(timerRef.current)
  }, [isRunning, totalSeconds])

  const handleStart = () => {
    if (!activePomodoro) {
      startPomodoro(null)
      setElapsed(0)
      setIsPaused(false)
    }
  }

  const handlePause = () => {
    setIsPaused(true)
  }

  const handleResume = () => {
    setIsPaused(false)
  }

  const handleComplete = () => {
    stopPomodoro(true)
    clearInterval(timerRef.current)
    setElapsed(0)
    setIsPaused(false)
    setShowReflectionPrompt(true)
    if (sound.isPlaying) {
      try {
        if (!beepCtxRef.current) {
          beepCtxRef.current = new (window.AudioContext || window.webkitAudioContext)()
        }
        const ctx = beepCtxRef.current
        if (ctx.state === 'suspended') ctx.resume()
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.value = 880
        gain.gain.value = 0.3
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5)
        osc.connect(gain)
        gain.connect(ctx.destination)
        osc.start()
        osc.stop(ctx.currentTime + 0.5)
      } catch (e) { /* ignore */ }
    }
  }

  const handleCancel = () => {
    stopPomodoro(false)
    clearInterval(timerRef.current)
    setElapsed(0)
    setIsPaused(false)
  }

  const handleSoundSelect = (soundId) => {
    if (selectedSound === soundId) {
      sound.stop()
      setSelectedSound(null)
    } else {
      sound.play(soundId, volume)
      setSelectedSound(soundId)
    }
  }

  // 音量变化时同步到音频引擎
  useEffect(() => {
    if (selectedSound && sound.setVolume) {
      sound.setVolume(volume)
    }
  }, [volume, selectedSound, sound])

  const handleRecordDistraction = () => {
    if (!distractionNote.trim()) return
    setDistractions(prev => [...prev, {
      text: distractionNote,
      time: new Date().toLocaleTimeString('zh-CN'),
      timestamp: new Date().toISOString(),
    }].slice(-20))
    setDistractionNote('')
    setShowDistractionPicker(false)
  }

  const formatTime = (secs) => {
    const m = Math.floor(secs / 60)
    const s = secs % 60
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
  }

  // 组件卸载时清理 AudioContext
  useEffect(() => {
    return () => {
      if (beepCtxRef.current) {
        beepCtxRef.current.close().catch(() => {})
        beepCtxRef.current = null
      }
    }
  }, [])

  // ==================== 计时器组件（两种模式共用） ====================
  const TimerSection = () => (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
      <div className="flex flex-col items-center mb-8">
        <div className="relative w-64 h-64 mb-6">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 280 280">
            <circle cx="140" cy="140" r={radius} fill="none" stroke="#f3f4f6" strokeWidth="12" />
            <circle
              cx="140" cy="140" r={radius}
              fill="none"
              stroke={isRunning ? '#3b82f6' : activePomodoro ? '#f59e0b' : '#22c55e'}
              strokeWidth="12" strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress)}
              className="transition-all duration-1000 ease-linear"
              style={{ filter: isRunning ? 'drop-shadow(0 0 8px rgba(59,130,246,0.5))' : 'none' }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className={`text-5xl font-bold tabular-nums ${isRunning ? 'text-blue-600' : activePomodoro ? 'text-amber-500' : 'text-gray-400'}`}>
              {formatTime(remaining)}
            </span>
            <span className="text-xs text-gray-400 mt-1">
              {isRunning ? '专注中...' : activePomodoro ? '已暂停' : '准备开始'}
            </span>
          </div>
        </div>

        {!activePomodoro && (
          <div className="flex gap-2 mb-4">
            {[15, 25, 30, 45, 60].map(mins => (
              <button
                key={mins}
                onClick={() => { setDuration(mins); setElapsed(0); }}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                  duration === mins ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {mins}m
              </button>
            ))}
            <input
              type="number" min={1} max={120}
              value={duration}
              onChange={e => setDuration(parseInt(e.target.value) || 25)}
              className="w-16 px-3 py-2 border border-gray-200 rounded-lg text-center text-sm outline-none focus:ring-2 focus:ring-primary/50"
            />
            <span className="self-center text-sm text-gray-400">min</span>
          </div>
        )}

        <div className="flex gap-3">
          {!activePomodoro ? (
            <button onClick={handleStart} className="px-8 py-3 bg-primary text-white rounded-xl hover:bg-primary/90 transition-all text-lg font-semibold shadow-lg shadow-primary/20 hover:shadow-xl hover:scale-105 active:scale-95">
              🍅 开始专注
            </button>
          ) : (
            <>
              {isPaused ? (
                <button onClick={handleResume} className="px-6 py-3 bg-green-500 text-white rounded-xl hover:bg-green-600 transition-all font-semibold">▶️ 继续</button>
              ) : (
                <button onClick={handlePause} className="px-6 py-3 bg-amber-500 text-white rounded-xl hover:bg-amber-600 transition-all font-semibold">⏸️ 暂停</button>
              )}
              <button onClick={handleComplete} className="px-6 py-3 bg-green-500 text-white rounded-xl hover:bg-green-600 transition-all font-semibold">✅ 完成</button>
              <button onClick={handleCancel} className="px-6 py-3 bg-red-100 text-red-600 rounded-xl hover:bg-red-200 transition-all font-medium">❌ 放弃</button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4 pt-6 border-t border-gray-100">
        <div className="text-center">
          <p className="text-3xl font-bold text-blue-600">{todayCount}</p>
          <p className="text-xs text-gray-500 mt-1">今日番茄钟</p>
        </div>
        <div className="text-center">
          <p className="text-3xl font-bold text-green-600">{todayMinutes}</p>
          <p className="text-xs text-gray-500 mt-1">专注分钟</p>
        </div>
        <div className="text-center">
          <p className="text-3xl font-bold text-purple-600">{distractions.length}</p>
          <p className="text-xs text-gray-500 mt-1">记录干扰</p>
        </div>
      </div>
    </div>
  )

  // ==================== 内容学习区域 ====================
  const ContentSection = () => {
    // 按优先级显示内容
    const hasContent = linkedNote || activeCycles.length > 0 || dueCards.length > 0

    if (!hasContent) {
      return (
        <div className="bg-gray-50 rounded-2xl border border-gray-200 p-8 text-center">
          <p className="text-4xl mb-3">📚</p>
          <p className="text-sm text-gray-500">暂无可嵌入的学习内容</p>
          <p className="text-xs text-gray-400 mt-1">去创建笔记或闪卡，下次专注时就能看到</p>
          <div className="flex gap-2 mt-4 justify-center">
            <button onClick={() => navigate('/notes')} className="px-3 py-2 text-xs bg-amber-50 text-amber-600 rounded-lg hover:bg-amber-100">📝 创建笔记</button>
            <button onClick={() => navigate('/flashcards')} className="px-3 py-2 text-xs bg-green-50 text-green-600 rounded-lg hover:bg-green-100">🃏 创建闪卡</button>
          </div>
        </div>
      )
    }

    return (
      <div className="space-y-4">
        {/* 1. 关联笔记摘要 */}
        {linkedNote && (
          <div className="bg-gradient-to-br from-amber-50 to-orange-50 rounded-xl border border-amber-200 p-4">
            <h4 className="text-sm font-semibold text-amber-700 mb-2 flex items-center gap-1">
              📝 关联笔记：{linkedNote.title}
            </h4>
            <p className="text-xs text-gray-600 line-clamp-4 leading-relaxed">
              {(linkedNote.content || '').slice(0, 200)}
            </p>
            <button onClick={() => navigate(`/notes/${linkedNote.id}`)} className="mt-2 text-xs text-amber-600 hover:text-amber-800 underline">
              查看完整笔记 →
            </button>
          </div>
        )}

        {/* 2. 进行中闭环 */}
        {activeCycles.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <h4 className="text-sm font-semibold text-gray-800 mb-2 flex items-center gap-1">
              🔄 学习闭环进度
            </h4>
            {activeCycles.slice(0, 2).map(cycle => {
              const note = notes.find(n => n.id === cycle.noteId)
              return (
                <div key={cycle.id} className="mb-3 last:mb-0">
                  <p className="text-xs text-gray-500 mb-1">{note?.title || '学习闭环'} · {cycle.completedSteps}/5 步</p>
                  <CycleProgressBar steps={cycle.steps} size="sm" allowSkip={false} />
                </div>
              )
            })}
            <button onClick={() => navigate('/notes')} className="mt-2 text-xs text-primary hover:underline">
              继续闭环 →
            </button>
          </div>
        )}

        {/* 3. 待复习闪卡 */}
        {dueCards.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-100 p-4">
            <h4 className="text-sm font-semibold text-gray-800 mb-2 flex items-center gap-1">
              🃏 待复习闪卡（点击翻转）
            </h4>
            <div className="space-y-3">
              {dueCards.map(card => (
                <FlipCard key={card.id} card={card} />
              ))}
            </div>
            <button onClick={() => navigate('/review')} className="mt-3 text-xs text-primary hover:underline">
              进入复习 →
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <PageTransition>
      <div className="p-8 max-w-5xl mx-auto">
        {/* 标题 + 模式切换 */}
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-gray-800 flex items-center gap-3">
              <span className="text-4xl">{focusMode === 'classic' ? '🧘' : '📚'}</span>
              专注模式
            </h1>
            <p className="text-gray-500 mt-2">
              {focusMode === 'classic' ? '基于心流理论设计，帮助你进入深度专注状态 ✨' : '专注学习 + 内容嵌入，边学边记 📖'}
            </p>
          </div>
          {/* T31: 模式切换按钮 */}
          <div className="flex gap-2">
            <button
              onClick={() => setFocusMode('classic')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                focusMode === 'classic' ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              🧘 经典纯净
            </button>
            <button
              onClick={() => setFocusMode('content')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                focusMode === 'content' ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              📚 内容学习
            </button>
          </div>
        </div>

        {/* ==================== 经典纯净模式（保持原有设计） ==================== */}
        {focusMode === 'classic' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* 左侧：计时器 + 控制 */}
            <div className="lg:col-span-2">
              <TimerSection />
            </div>

            {/* 右侧：白噪音 + 干扰记录 */}
            <div className="space-y-6">
              {/* 白噪音选择器 */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
                <h3 className="font-semibold text-gray-800 mb-3">🎵 白噪音</h3>
                <div className="space-y-2">
                  {SOUND_PRESETS.map(s => (
                    <button
                      key={s.id}
                      onClick={() => handleSoundSelect(s.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                        selectedSound === s.id ? s.activeClass : 'bg-gray-50 text-gray-600 hover:bg-gray-100'
                      }`}
                    >
                      <span className="text-lg">{s.icon}</span>
                      <div className="text-left flex-1">
                        <p className="font-medium">{s.name}</p>
                        <p className="text-xs opacity-70">{s.description}</p>
                      </div>
                      {selectedSound === s.id && <span className="text-xs">✓</span>}
                    </button>
                  ))}
                </div>
                {selectedSound && selectedSound !== 'none' && (
                  <div className="mt-3 pt-3 border-t border-gray-100">
                    <label className="text-xs text-gray-500 block mb-1">音量</label>
                    <input type="range" min={1} max={100} value={volume} onChange={e => setVolume(parseInt(e.target.value))} className="w-full" />
                  </div>
                )}
              </div>

              {/* 干扰记录 */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
                <h3 className="font-semibold text-gray-800 mb-3">⚠️ 干扰记录</h3>
                <p className="text-xs text-gray-500 mb-3">记录学习过程中的分心原因，帮助你了解自己的注意力模式</p>
                <div className="space-y-2 mb-4">
                  <div className="flex flex-wrap gap-1.5">
                    {DISTRACTION_TYPES.map(type => (
                      <button
                        key={type}
                        onClick={() => { setDistractionNote(type); setShowDistractionPicker(true); }}
                        className="px-2.5 py-1 rounded-full text-xs bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors"
                      >
                        {type}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    value={distractionNote}
                    onChange={e => setDistractionNote(e.target.value)}
                    placeholder="自定义干扰原因..."
                    className="w-full px-3 py-2 border border-gray-200 rounded-lg text-xs outline-none focus:ring-2 focus:ring-red-300"
                    onKeyDown={e => e.key === 'Enter' && handleRecordDistraction()}
                  />
                  <button
                    onClick={handleRecordDistraction}
                    disabled={!distractionNote.trim()}
                    className="w-full px-3 py-2 bg-red-100 text-red-600 rounded-lg hover:bg-red-200 transition-colors text-xs font-medium disabled:opacity-50"
                  >
                    📝 记录干扰
                  </button>
                </div>
                {distractions.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {[...distractions].reverse().map((d, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs text-gray-600 bg-gray-50 rounded px-2 py-1">
                        <span className="text-red-400">⚠️</span>
                        <span className="flex-1">{d.text}</span>
                        <span className="text-gray-400">{d.time}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 心流提示 */}
              <div className="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-2xl border border-indigo-100 p-5">
                <h3 className="font-semibold text-gray-800 mb-2 flex items-center gap-2">
                  <span>🧠</span> 心流提示
                </h3>
                <ul className="space-y-2 text-xs text-gray-600">
                  <li className="flex items-start gap-2"><span>🎯</span><span>设定明确的目标：一个番茄钟 = 一个任务</span></li>
                  <li className="flex items-start gap-2"><span>💬</span><span>即时反馈：每完成一个番茄钟都有成就感</span></li>
                  <li className="flex items-start gap-2"><span>⚖️</span><span>难度适中：任务太简单会无聊，太困难会焦虑</span></li>
                  <li className="flex items-start gap-2"><span>📵</span><span>排除干扰：手机静音、关闭通知、告知他人</span></li>
                </ul>
              </div>

              {/* T28: 快捷跳转按钮 */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
                <h3 className="font-semibold text-gray-800 mb-3 flex items-center gap-2">
                  <span>🚀</span> 快捷跳转
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => navigate('/notes')} className="px-3 py-2 rounded-lg text-sm bg-amber-50 text-amber-600 hover:bg-amber-100 transition-colors text-left">📝 笔记</button>
                  <button onClick={() => navigate('/flashcards')} className="px-3 py-2 rounded-lg text-sm bg-green-50 text-green-600 hover:bg-green-100 transition-colors text-left">🃏 闪卡</button>
                  <button onClick={() => navigate('/review')} className="px-3 py-2 rounded-lg text-sm bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors text-left">📖 复习</button>
                  <button onClick={() => navigate('/adaptive-path')} className="px-3 py-2 rounded-lg text-sm bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition-colors text-left">🕸️ 图谱</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 内容学习模式 ==================== */}
        {focusMode === 'content' && (
          /* 大屏(≥1024px)：左右分栏，左60%计时器，右40%内容 */
          /* 小屏(<1024px)：上下布局，上40%计时器，下60%内容 */
          <div className="flex flex-col lg:flex-row gap-6">
            {/* 计时器区域 */}
            <div className="lg:w-[60%] min-h-0">
              <TimerSection />
            </div>
            {/* 内容学习区域 */}
            <div className="lg:w-[40%] min-h-0">
              <ContentSection />
            </div>
          </div>
        )}

        {/* T17: 反思推送弹窗 */}
        {showReflectionPrompt && (
          <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowReflectionPrompt(false)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center" onClick={e => e.stopPropagation()}>
              <div className="text-4xl mb-3">💭</div>
              <h3 className="text-lg font-bold text-gray-800 mb-2">专注学习完成！</h3>
              <p className="text-sm text-gray-500 mb-6">
                刚刚专注学习了 {duration} 分钟，要不要记录一下学习反思？
              </p>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowReflectionPrompt(false)}
                  className="flex-1 py-2 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 transition-colors"
                >
                  稍后再说
                </button>
                <button
                  onClick={() => { setShowReflectionPrompt(false); navigate('/reflections') }}
                  className="flex-1 py-2 bg-gradient-to-r from-purple-500 to-indigo-600 text-white rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
                >
                  跳转反思 →
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </PageTransition>
  )
}
