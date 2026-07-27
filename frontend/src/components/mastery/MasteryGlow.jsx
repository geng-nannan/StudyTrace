/**
 * MasteryGlow — 掌握度光晕动画包装器
 * P(L) ≥ 0.85 时触发 CSS pulse-glow 动画
 */
import { memo } from 'react'

function MasteryGlow({ pL, children, className = '', size = 'md' }) {
  const isMastered = pL >= 0.85
  const isNearMastery = pL >= 0.6 && pL < 0.85

  const glowClass = isMastered
    ? 'mastery-glow-pulse'
    : isNearMastery
    ? 'mastery-glow-soft'
    : ''

  // 微光强度随 P(L) 增长
  const glowOpacity = Math.min(0.6, pL * 0.7)
  const glowColor = getPLColor(pL)

  return (
    <div className={`relative inline-flex ${className}`}>
      {/* 光晕层 */}
      {pL >= 0.3 && (
        <div
          className={`absolute inset-0 rounded-full pointer-events-none transition-all duration-700 ${glowClass}`}
          style={{
            boxShadow: `0 0 ${8 + pL * 16}px ${glowColor}${Math.round(glowOpacity * 255).toString(16).padStart(2, '0')}`,
            transform: `scale(${1 + pL * 0.2})`,
          }}
        />
      )}
      {/* 内容 */}
      <div className="relative z-10">
        {children}
      </div>
      <style>{`
        @keyframes pulse-glow {
          0%, 100% { box-shadow: 0 0 8px currentColor; }
          50% { box-shadow: 0 0 20px currentColor, 0 0 32px currentColor; }
        }
        .mastery-glow-pulse {
          animation: pulse-glow 2s ease-in-out infinite;
        }
        .mastery-glow-soft {
          animation: pulse-glow 4s ease-in-out infinite;
        }
      `}</style>
    </div>
  )
}

/**
 * P(L) → 颜色映射
 */
export function getPLColor(pL) {
  if (pL >= 0.85) return '#f59e0b'  // 金色 — 已掌握
  if (pL >= 0.6) return '#8b5cf6'   // 紫色 — 接近掌握
  if (pL >= 0.3) return '#3b82f6'   // 蓝色 — 学习中
  return '#d1d5db'                   // 灰色 — 未接触
}

/**
 * P(L) → 阶段标签
 */
export function getPLStageLabel(pL) {
  if (pL >= 0.85) return { label: '已掌握', emoji: '✅', color: 'text-amber-600 bg-amber-50' }
  if (pL >= 0.6) return { label: '接近掌握', emoji: '🌿', color: 'text-purple-600 bg-purple-50' }
  if (pL >= 0.3) return { label: '学习中', emoji: '🌱', color: 'text-blue-600 bg-blue-50' }
  return { label: '未接触', emoji: '📘', color: 'text-gray-400 bg-gray-50' }
}

export default memo(MasteryGlow)
