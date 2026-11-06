/**
 * ClickEffects — 交互式点击动态效果系统（单文件版）
 *
 * 特性：
 * - 7 种动画效果（涟漪、粒子、缩放、脉冲、星光、爆炸、波浪）
 * - 完整撤销/重做（Ctrl+Z / Ctrl+Y）
 * - 随时更改配置（通过 useClickEffects Hook）
 * - 随时回退（删 2 文件 + 删 1 行 App.jsx 引用）
 * - 零路径问题（所有代码在此单文件）
 *
 * 使用方法：
 * 1. 在 App.jsx 中添加 <ClickEffectsProvider><App /></ClickEffectsProvider>
 * 2. 在任意组件中使用 useClickEffects() Hook
 * 3. 或在任意组件中添加 <ClickEffectsOverlay /> 全局启用
 */

import { createContext, useContext, useReducer, useEffect, useCallback, useRef } from 'react'

// ==================== 类型定义 ====================

const ANIMATION_TYPES = {
  RIPPLE: 'ripple',
  PARTICLE: 'particle',
  SCALE: 'scale',
  PULSE: 'pulse',
  SPARKLE: 'sparkle',
  EXPLOSION: 'explosion',
  WAVE: 'wave',
}

const DEFAULT_CONFIG = {
  duration: 600,
  maxHistory: 50,
  throttle: 50,
  particleCount: 12,
  rippleCount: 3,
  enabled: true,
  autoCleanup: 1000,
}

// ==================== Context ====================

const ClickEffectsContext = createContext(null)

// ==================== Reducer ====================

function clickEffectsReducer(state, action) {
  switch (action.type) {
    case 'ADD_CLICK': {
      const { x, y, animationType, timestamp } = action.payload
      const record = {
        id: `click_${timestamp}_${Math.random().toString(36).slice(2, 8)}`,
        x,
        y,
        timestamp,
        animationType: animationType || ANIMATION_TYPES.RIPPLE,
        status: 'active',
      }

      return {
        ...state,
        effects: [...state.effects, record],
        undoStack: [...state.undoStack, record].slice(-state.config.maxHistory),
        redoStack: [],
        lastClickTime: timestamp,
        stats: {
          ...state.stats,
          total: state.stats.total + 1,
        },
      }
    }

    case 'UNDO': {
      if (state.undoStack.length === 0 || state.isReversing) return state

      const record = state.undoStack[state.undoStack.length - 1]

      return {
        ...state,
        undoStack: state.undoStack.slice(0, -1),
        redoStack: [...state.redoStack, record],
        effects: state.effects.map(e =>
          e.id === record.id ? { ...e, status: 'undone' } : e
        ),
        isReversing: true,
        stats: {
          ...state.stats,
          undo: state.stats.undo + 1,
        },
      }
    }

    case 'REDO': {
      if (state.redoStack.length === 0 || state.isReversing) return state

      const record = state.redoStack[state.redoStack.length - 1]

      return {
        ...state,
        redoStack: state.redoStack.slice(0, -1),
        undoStack: [...state.undoStack, record],
        effects: state.effects.map(e =>
          e.id === record.id ? { ...e, status: 'redone' } : e
        ),
        isReversing: true,
        stats: {
          ...state.stats,
          redo: state.stats.redo + 1,
        },
      }
    }

    case 'STOP_REVERSING':
      return {
        ...state,
        isReversing: false,
      }

    case 'CLEANUP': {
      // 移除已播放完成的效果：active 超过 autoCleanup、或已完成反转的 undone/redone
      const now = action.payload?.now ?? Date.now()
      const kept = state.effects.filter(e =>
        e.status === 'active' && now - e.timestamp <= state.config.autoCleanup
      )
      if (kept.length === state.effects.length) return state
      return { ...state, effects: kept }
    }

    case 'CLEAR_ALL':
      return {
        ...state,
        effects: [],
        undoStack: [],
        redoStack: [],
        isReversing: false,
        lastClickTime: 0,
        stats: { total: 0, undo: 0, redo: 0 },
      }

    case 'UPDATE_CONFIG':
      return {
        ...state,
        config: { ...state.config, ...action.payload },
      }

    case 'TOGGLE_ENABLED':
      return {
        ...state,
        config: { ...state.config, enabled: !state.config.enabled },
      }

    default:
      return state
  }
}

// ==================== 初始状态 ====================

const initialState = {
  effects: [],
  undoStack: [],
  redoStack: [],
  isReversing: false,
  lastClickTime: 0,
  config: { ...DEFAULT_CONFIG },
  stats: { total: 0, undo: 0, redo: 0 },
}

// ==================== Provider 组件 ====================

export function ClickEffectsProvider({ children }) {
  const [state, dispatch] = useReducer(clickEffectsReducer, initialState)
  const cleanupTimerRef = useRef(null)

  // 自动清理已完成的动画
  useEffect(() => {
    if (cleanupTimerRef.current) {
      clearTimeout(cleanupTimerRef.current)
    }

    cleanupTimerRef.current = setTimeout(() => {
      dispatch({ type: 'CLEANUP' })
    }, state.config.autoCleanup)

    return () => {
      if (cleanupTimerRef.current) {
        clearTimeout(cleanupTimerRef.current)
      }
    }
  }, [state.effects, state.config.autoCleanup])

  // 键盘快捷键监听
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!state.config.enabled) return

      // Ctrl+Z / Cmd+Z 撤销
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        e.preventDefault()
        dispatch({ type: 'UNDO' })
        // 延迟重置 reversing 状态
        setTimeout(() => dispatch({ type: 'STOP_REVERSING' }), state.config.duration)
      }

      // Ctrl+Y / Cmd+Shift+Z 重做
      if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
        e.preventDefault()
        dispatch({ type: 'REDO' })
        setTimeout(() => dispatch({ type: 'STOP_REVERSING' }), state.config.duration)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [state.config.enabled, state.config.duration])

  const value = {
    state,
    dispatch,
    ANIMATION_TYPES,
  }

  return (
    <ClickEffectsContext.Provider value={value}>
      {children}
    </ClickEffectsContext.Provider>
  )
}

// ==================== 动画组件 ====================

function RippleEffect({ x, y, config, isReversing }) {
  return (
    <div
      style={{
        position: 'fixed',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 9999,
        transform: 'translate(-50%, -50%)',
      }}
    >
      {[...Array(config.rippleCount)].map((_, i) => (
        <div
          key={i}
          style={{
            position: 'absolute',
            width: 20,
            height: 20,
            borderRadius: '50%',
            border: '2px solid rgba(99, 102, 241, 0.6)',
            animation: isReversing
              ? `ripple-reverse ${config.duration}ms ease-out`
              : `ripple-spread ${config.duration}ms ease-out ${i * (config.duration / config.rippleCount * 0.4)}ms both`,
          }}
        />
      ))}
      <style>{`
        @keyframes ripple-spread {
          0% { transform: scale(0); opacity: 1; }
          100% { transform: scale(4); opacity: 0; }
        }
        @keyframes ripple-reverse {
          0% { transform: scale(4); opacity: 0; }
          100% { transform: scale(0); opacity: 1; }
        }
      `}</style>
    </div>
  )
}

function ParticleBurst({ x, y, config, isReversing }) {
  const particles = [...Array(config.particleCount)].map((_, i) => {
    const angle = (360 / config.particleCount) * i
    const distance = 40 + Math.random() * 60
    const size = 4 + Math.random() * 6
    const colors = ['#6366f1', '#a855f7', '#ec4899', '#22d3ee']
    return {
      id: i,
      angle,
      distance,
      size,
      color: colors[i % colors.length],
      delay: Math.random() * 100,
    }
  })

  return (
    <div
      style={{
        position: 'fixed',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 9999,
        transform: 'translate(-50%, -50%)',
      }}
    >
      {particles.map(p => (
        <div
          key={p.id}
          style={{
            position: 'absolute',
            width: p.size,
            height: p.size,
            borderRadius: '50%',
            backgroundColor: p.color,
            boxShadow: `0 0 ${p.size}px ${p.color}`,
            animation: isReversing
              ? `particle-converge ${config.duration}ms ease-out`
              : `particle-explode ${config.duration}ms ease-out ${p.delay}ms both`,
            '--angle': `${p.angle}deg`,
            '--distance': `${p.distance}px`,
          }}
        />
      ))}
      <style>{`
        @keyframes particle-explode {
          0% { transform: translate(0, 0) scale(1); opacity: 1; }
          100% {
            transform: translate(
              calc(cos(var(--angle)) * var(--distance)),
              calc(sin(var(--angle)) * var(--distance))
            ) scale(0);
            opacity: 0;
          }
        }
        @keyframes particle-converge {
          0% {
            transform: translate(
              calc(cos(var(--angle)) * var(--distance)),
              calc(sin(var(--angle)) * var(--distance))
            ) scale(0);
            opacity: 0;
          }
          100% { transform: translate(0, 0) scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  )
}

function ScaleEffect({ x, y, config, isReversing }) {
  return (
    <div
      style={{
        position: 'fixed',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 9999,
        transform: 'translate(-50%, -50%)',
      }}
    >
      <div
        style={{
          width: 30,
          height: 30,
          borderRadius: '50%',
          background: 'radial-gradient(circle, rgba(99, 102, 241, 0.7) 0%, transparent 70%)',
          animation: isReversing
            ? `scale-shrink ${config.duration}ms ease-out`
            : `scale-grow ${config.duration}ms cubic-bezier(0.68, -0.55, 0.265, 1.55)`,
        }}
      />
      <style>{`
        @keyframes scale-grow {
          0% { transform: scale(0); opacity: 1; }
          50% { transform: scale(2); opacity: 0.8; }
          100% { transform: scale(1.5); opacity: 0; }
        }
        @keyframes scale-shrink {
          0% { transform: scale(1.5); opacity: 0; }
          50% { transform: scale(2); opacity: 0.8; }
          100% { transform: scale(0); opacity: 1; }
        }
      `}</style>
    </div>
  )
}

function PulseEffect({ x, y, config, isReversing }) {
  return (
    <div
      style={{
        position: 'fixed',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 9999,
        transform: 'translate(-50%, -50%)',
      }}
    >
      {[0, 1, 2].map(i => (
        <div
          key={i}
          style={{
            position: 'absolute',
            width: 10,
            height: 10,
            borderRadius: '50%',
            border: '3px solid rgba(168, 85, 247, 0.7)',
            animation: isReversing
              ? `pulse-in ${config.duration}ms ease-out`
              : `pulse-out ${config.duration}ms ease-out ${i * (config.duration / 3)}ms both`,
          }}
        />
      ))}
      <style>{`
        @keyframes pulse-out {
          0% { transform: scale(0.5); opacity: 1; }
          100% { transform: scale(3); opacity: 0; }
        }
        @keyframes pulse-in {
          0% { transform: scale(3); opacity: 0; }
          100% { transform: scale(0.5); opacity: 1; }
        }
      `}</style>
    </div>
  )
}

function SparkleEffect({ x, y, config, isReversing }) {
  const sparkles = [...Array(8)].map((_, i) => ({
    id: i,
    offsetX: (Math.random() - 0.5) * 80,
    offsetY: (Math.random() - 0.5) * 80,
    size: 3 + Math.random() * 5,
    delay: Math.random() * 150,
    rotation: Math.random() * 360,
  }))

  return (
    <div
      style={{
        position: 'fixed',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 9999,
        transform: 'translate(-50%, -50%)',
      }}
    >
      {sparkles.map(s => (
        <div
          key={s.id}
          style={{
            position: 'absolute',
            width: s.size,
            height: s.size,
            backgroundColor: '#fbbf24',
            clipPath: 'polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)',
            animation: isReversing
              ? `sparkle-dim ${config.duration}ms ease-out`
              : `sparkle-shine ${config.duration}ms ease-out ${s.delay}ms both`,
            '--offset-x': `${s.offsetX}px`,
            '--offset-y': `${s.offsetY}px`,
            '--rotation': `${s.rotation}deg`,
          }}
        />
      ))}
      <style>{`
        @keyframes sparkle-shine {
          0% { transform: translate(0, 0) rotate(0deg) scale(0); opacity: 0; }
          50% { opacity: 1; }
          100% {
            transform: translate(var(--offset-x), var(--offset-y)) rotate(var(--rotation)) scale(1);
            opacity: 0;
          }
        }
        @keyframes sparkle-dim {
          0% {
            transform: translate(var(--offset-x), var(--offset-y)) rotate(var(--rotation)) scale(1);
            opacity: 0;
          }
          50% { opacity: 1; }
          100% { transform: translate(0, 0) rotate(0deg) scale(0); opacity: 0; }
        }
      `}</style>
    </div>
  )
}

function ExplosionEffect({ x, y, config, isReversing }) {
  const debris = [...Array(16)].map((_, i) => ({
    id: i,
    angle: (360 / 16) * i + (Math.random() - 0.5) * 20,
    distance: 60 + Math.random() * 80,
    size: 3 + Math.random() * 5,
    color: ['#ef4444', '#f59e0b', '#fbbf24'][i % 3],
    shape: i % 3 === 0 ? 'circle' : i % 3 === 1 ? 'square' : 'triangle',
  }))

  return (
    <div
      style={{
        position: 'fixed',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 9999,
        transform: 'translate(-50%, -50%)',
      }}
    >
      <div
        style={{
          position: 'absolute',
          width: 15,
          height: 15,
          borderRadius: '50%',
          background: 'radial-gradient(circle, white 0%, #fbbf24 50%, transparent 70%)',
          animation: isReversing
            ? `flash-dim ${config.duration * 0.3}ms ease-out`
            : `flash-bright ${config.duration * 0.3}ms ease-out`,
        }}
      />
      {debris.map(d => (
        <div
          key={d.id}
          style={{
            position: 'absolute',
            width: d.size,
            height: d.size,
            backgroundColor: d.color,
            borderRadius: d.shape === 'circle' ? '50%' : d.shape === 'square' ? '2px' : '0',
            clipPath: d.shape === 'triangle' ? 'polygon(50% 0%, 0% 100%, 100% 100%)' : undefined,
            animation: isReversing
              ? `debris-return ${config.duration}ms ease-out`
              : `debris-fly ${config.duration}ms ease-out ${Math.random() * 80}ms both`,
            '--angle': `${d.angle}deg`,
            '--distance': `${d.distance}px`,
          }}
        />
      ))}
      <style>{`
        @keyframes flash-bright {
          0% { transform: scale(0); opacity: 1; }
          100% { transform: scale(3); opacity: 0; }
        }
        @keyframes flash-dim {
          0% { transform: scale(3); opacity: 0; }
          100% { transform: scale(0); opacity: 1; }
        }
        @keyframes debris-fly {
          0% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
          100% {
            transform: translate(
              calc(cos(var(--angle)) * var(--distance)),
              calc(sin(var(--angle)) * var(--distance))
            ) rotate(720deg);
            opacity: 0;
          }
        }
        @keyframes debris-return {
          0% {
            transform: translate(
              calc(cos(var(--angle)) * var(--distance)),
              calc(sin(var(--angle)) * var(--distance))
            ) rotate(720deg);
            opacity: 0;
          }
          100% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
        }
      `}</style>
    </div>
  )
}

function WaveEffect({ x, y, config, isReversing }) {
  return (
    <div
      style={{
        position: 'fixed',
        left: x,
        top: y,
        pointerEvents: 'none',
        zIndex: 9999,
        transform: 'translate(-50%, -50%)',
      }}
    >
      {[0, 1, 2, 3].map(i => (
        <div
          key={i}
          style={{
            position: 'absolute',
            width: 10,
            height: 10,
            borderRadius: '50%',
            border: '2px solid rgba(34, 211, 238, 0.6)',
            animation: isReversing
              ? `wave-retreat ${config.duration}ms ease-out`
              : `wave-expand ${config.duration}ms ease-out ${i * (config.duration / 4)}ms both`,
          }}
        />
      ))}
      <style>{`
        @keyframes wave-expand {
          0% { transform: scale(0) rotate(0deg); opacity: 1; border-width: 3px; }
          100% { transform: scale(5) rotate(180deg); opacity: 0; border-width: 1px; }
        }
        @keyframes wave-retreat {
          0% { transform: scale(5) rotate(180deg); opacity: 0; border-width: 1px; }
          100% { transform: scale(0) rotate(0deg); opacity: 1; border-width: 3px; }
        }
      `}</style>
    </div>
  )
}

// ==================== 主覆盖层组件 ====================

export function ClickEffectsOverlay() {
  const context = useContext(ClickEffectsContext)
  const state = context?.state

  // 全局点击监听
  // Hook 必须无条件调用：context 缺失时提前 return 会让 Hook 顺序随渲染变化，
  // Provider 一旦晚挂载/被卸载就会触发 React 的 Hook 顺序错误，所以守卫放进 effect 内。
  useEffect(() => {
    if (!context || !state) return undefined

    const handleClick = (e) => {
      // 忽略特定元素
      if (e.target.closest('button, a, input, textarea, select, [role="button"], .no-click-effect')) {
        return
      }

      // 节流检查
      const now = Date.now()
      if (now - state.lastClickTime < state.config.throttle) return

      context.dispatch({
        type: 'ADD_CLICK',
        payload: {
          x: e.clientX,
          y: e.clientY,
          timestamp: now,
        },
      })
    }

    if (state.config.enabled) {
      window.addEventListener('click', handleClick, true)
    }

    return () => window.removeEventListener('click', handleClick, true)
  }, [context, state])

  if (!context) {
    console.warn('[ClickEffects] 请先使用 <ClickEffectsProvider> 包裹你的应用')
    return null
  }

  const { ANIMATION_TYPES } = context

  // 渲染动画
  const renderEffect = (effect) => {
    const isReversing = effect.status === 'undone'
    const props = {
      x: effect.x,
      y: effect.y,
      config: state.config,
      isReversing,
    }

    switch (effect.animationType) {
      case ANIMATION_TYPES.PARTICLE:
        return <ParticleBurst {...props} key={effect.id} />
      case ANIMATION_TYPES.SCALE:
        return <ScaleEffect {...props} key={effect.id} />
      case ANIMATION_TYPES.PULSE:
        return <PulseEffect {...props} key={effect.id} />
      case ANIMATION_TYPES.SPARKLE:
        return <SparkleEffect {...props} key={effect.id} />
      case ANIMATION_TYPES.EXPLOSION:
        return <ExplosionEffect {...props} key={effect.id} />
      case ANIMATION_TYPES.WAVE:
        return <WaveEffect {...props} key={effect.id} />
      case ANIMATION_TYPES.RIPPLE:
      default:
        return <RippleEffect {...props} key={effect.id} />
    }
  }

  if (!state.config.enabled || state.effects.length === 0) {
    return null
  }

  return (
    <div aria-hidden="true">
      {state.effects.map(renderEffect)}
    </div>
  )
}

// ==================== Hook ====================

export function useClickEffects() {
  const context = useContext(ClickEffectsContext)

  if (!context) {
    throw new Error('useClickEffects 必须在 ClickEffectsProvider 内使用')
  }

  const { state, dispatch, ANIMATION_TYPES } = context

  // 触发点击效果
  const triggerClick = useCallback((x, y, animationType) => {
    const now = Date.now()
    if (now - state.lastClickTime < state.config.throttle) return null

    dispatch({
      type: 'ADD_CLICK',
      payload: { x, y, animationType, timestamp: now },
    })
  }, [state.lastClickTime, state.config.throttle, dispatch])

  // 从事件触发
  const triggerFromEvent = useCallback((e, animationType) => {
    const x = e.clientX ?? e.touches?.[0]?.clientX
    const y = e.clientY ?? e.touches?.[0]?.clientY

    if (x == null || y == null) return null

    return triggerClick(x, y, animationType)
  }, [triggerClick])

  // 撤销
  const undo = useCallback(() => {
    if (state.undoStack.length === 0 || state.isReversing) return null

    dispatch({ type: 'UNDO' })
    setTimeout(() => dispatch({ type: 'STOP_REVERSING' }), state.config.duration)
  }, [state.undoStack.length, state.isReversing, state.config.duration, dispatch])

  // 重做
  const redo = useCallback(() => {
    if (state.redoStack.length === 0 || state.isReversing) return null

    dispatch({ type: 'REDO' })
    setTimeout(() => dispatch({ type: 'STOP_REVERSING' }), state.config.duration)
  }, [state.redoStack.length, state.isReversing, state.config.duration, dispatch])

  // 更新配置
  const updateConfig = useCallback((updates) => {
    dispatch({ type: 'UPDATE_CONFIG', payload: updates })
  }, [dispatch])

  // 清除所有
  const clearAll = useCallback(() => {
    dispatch({ type: 'CLEAR_ALL' })
  }, [dispatch])

  // 切换启用状态
  const toggleEnabled = useCallback(() => {
    dispatch({ type: 'TOGGLE_ENABLED' })
  }, [dispatch])

  return {
    // 状态
    effects: state.effects,
    undoStack: state.undoStack,
    redoStack: state.redoStack,
    config: state.config,
    stats: state.stats,
    isReversing: state.isReversing,
    isEnabled: state.config.enabled,

    // 计算属性
    canUndo: state.undoStack.length > 0 && !state.isReversing,
    canRedo: state.redoStack.length > 0 && !state.isReversing,
    activeCount: state.effects.filter(e => e.status === 'active').length,

    // 方法
    triggerClick,
    triggerFromEvent,
    undo,
    redo,
    updateConfig,
    clearAll,
    toggleEnabled,

    // 常量
    ANIMATION_TYPES,
  }
}
