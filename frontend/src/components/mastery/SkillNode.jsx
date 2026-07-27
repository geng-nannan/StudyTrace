/**
 * SkillNode — 单个技能节点
 * 圆形节点 + P(L) 光环 + 掌握度百分比标签 + 生长动画
 */
import { memo } from 'react'
import { useApplePress } from '../../utils/applePress.js'
import MasteryGlow, { getPLColor, getPLStageLabel } from './MasteryGlow.jsx'

function SkillNode({
  node,
  size = 'md',       // 'sm' | 'md' | 'lg'
  selected = false,
  onClick,
  showLabel = true,
}) {
  const press = useApplePress()
  const { pL = 0.15, label, isMastered, totalAttempts } = node

  const sizeMap = {
    sm: { radius: 12, fontSize: 'text-[10px]', labelClass: 'text-[9px]' },
    md: { radius: 16, fontSize: 'text-xs', labelClass: 'text-[10px]' },
    lg: { radius: 22, fontSize: 'text-sm', labelClass: 'text-xs' },
  }
  const { radius, fontSize, labelClass } = sizeMap[size]

  // 动态大小：基础半径 + P(L) 增长
  const dynamicRadius = radius + (pL * (size === 'lg' ? 12 : size === 'md' ? 8 : 4))
  const nodeColor = getPLColor(pL)
  const stage = getPLStageLabel(pL)

  return (
    <MasteryGlow pL={pL}>
      <button
        onClick={() => onClick?.(node)}
        {...press.handlers}
        style={press.style}
        className={`
          relative flex flex-col items-center justify-center
          rounded-full transition-all duration-500 ease-out
          cursor-pointer select-none
          ${selected ? 'scale-110 z-20' : 'hover:scale-105 z-10'}
        `}
        title={`${label}\nP(L)=${Math.round(pL * 100)}% · ${stage.label}\n尝试 ${totalAttempts} 次`}
      >
        {/* SVG 节点圆 */}
        <svg
          width={dynamicRadius * 2 + 4}
          height={dynamicRadius * 2 + 4}
          className="drop-shadow-sm"
        >
          {/* 外环 — 掌握进度 */}
          <circle
            cx={dynamicRadius + 2}
            cy={dynamicRadius + 2}
            r={dynamicRadius}
            fill="white"
            stroke={nodeColor}
            strokeWidth={isMastered ? 3 : 2}
            strokeDasharray={2 * Math.PI * dynamicRadius}
            strokeDashoffset={2 * Math.PI * dynamicRadius * (1 - Math.max(0.05, pL))}
            strokeLinecap="round"
            className="transition-all duration-700"
            style={{
              filter: isMastered ? `drop-shadow(0 0 4px ${nodeColor})` : 'none',
            }}
          />
          {/* 内填充 */}
          <circle
            cx={dynamicRadius + 2}
            cy={dynamicRadius + 2}
            r={dynamicRadius - 3}
            fill={nodeColor}
            opacity={0.12 + pL * 0.15}
            className="transition-all duration-700"
          />
        </svg>

        {/* 文字叠加 */}
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          {/* 掌握度百分比 */}
          <span className={`${fontSize} font-bold tabular-nums`} style={{ color: nodeColor }}>
            {Math.round(pL * 100)}%
          </span>
          {/* 节点标签 */}
          {showLabel && (
            <span className={`${labelClass} text-gray-600 mt-0.5 leading-tight max-w-[${dynamicRadius * 2}px] truncate px-0.5`}>
              {label?.length > 4 ? label.slice(0, 4) + '…' : label}
            </span>
          )}
        </div>

        {/* 掌握徽章 */}
        {isMastered && (
          <span className="absolute -top-0.5 -right-0.5 text-xs z-20">⭐</span>
        )}
      </button>
    </MasteryGlow>
  )
}

export default memo(SkillNode)
