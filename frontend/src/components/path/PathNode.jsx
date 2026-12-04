/**
 * PathNode — Custom DAG node for @xyflow/react
 * Pure SVG implementation for Safari compatibility (no foreignObject)
 */
import { memo } from 'react'
import { Handle, Position } from '@xyflow/react'

// 本组件是纯 SVG 实现（Safari 兼容，不用 foreignObject），所以这里的标记只能是
// 文本字符，不能用 <CuteIcon>。改用 Unicode 符号替代 emoji：emoji 在 SVG <text> 里
// 宽度与基线随字体变化，会把右侧标签挤歪；几何符号在所有平台渲染一致。
const STATUS_STYLES = {
  mastered: {
    fill: '#22c55e',
    stroke: '#16a34a',
    textFill: '#ffffff',
    badge: '✓',
    badgeBg: '#15803d',
  },
  zpd: {
    fill: '#f59e0b',
    stroke: '#d97706',
    textFill: '#ffffff',
    badge: '◎',
    badgeBg: '#b45309',
    animation: 'animate-pulse-gold',
  },
  unlocked: {
    fill: '#3b82f6',
    stroke: '#2563eb',
    textFill: '#ffffff',
    badge: '○',
    badgeBg: '#1d4ed8',
  },
  locked: {
    fill: '#9ca3af',
    stroke: '#6b7280',
    textFill: '#ffffff',
    badge: '×',
    badgeBg: '#4b5563',
  },
}

const CATEGORY_ICONS = {
  concept: '◆',
  skill: '⚙',
  fact: '▪',
  method: '◈',
}

function PathNode({ data, selected }) {
  const label = data?.label || '未命名知识点'
  const status = data?.status || 'unlocked'
  const difficultyLevel = data?.difficultyLevel || 3
  const isZPD = data?.isZPD
  const zpdHighlight = data?.zpdHighlight
  const style = STATUS_STYLES[status] || STATUS_STYLES.unlocked
  const categoryIcon = CATEGORY_ICONS[data?.category] || '◆'

  const width = 160
  const height = 72
  const rx = 10

  return (
    <>
      <Handle
        type="target"
        position={Position.Left}
        style={{ background: style.stroke, width: 8, height: 8 }}
      />
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className={`${isZPD && zpdHighlight ? 'animate-pulse-gold' : ''} ${selected ? 'drop-shadow-lg' : 'drop-shadow-sm'}`}
      >
        {/* Background rect */}
        <rect
          x={0}
          y={0}
          width={width}
          height={height}
          rx={rx}
          ry={rx}
          fill={style.fill}
          stroke={selected ? '#000' : style.stroke}
          strokeWidth={selected ? 2.5 : 1.5}
          opacity={status === 'locked' ? 0.6 : 1}
        />

        {/* Difficulty dots */}
        {[...Array(difficultyLevel || 3)].map((_, i) => (
          <circle
            key={i}
            cx={width - 14 - i * 14}
            cy={14}
            r={4}
            fill="rgba(255,255,255,0.7)"
          />
        ))}

        {/* Category icon + Label */}
        <text
          x={14}
          y={32}
          fontSize={16}
          fill={style.textFill}
          fontWeight="bold"
          textAnchor="start"
          dominantBaseline="middle"
        >
          {categoryIcon}
        </text>
        <text
          x={42}
          y={32}
          fontSize={13}
          fill={style.textFill}
          fontWeight="semibold"
          textAnchor="start"
          dominantBaseline="middle"
        >
          {label.length > 8 ? label.slice(0, 8) + '…' : label}
        </text>

        {/* Status badge */}
        <rect
          x={width - 28}
          y={height - 24}
          width={22}
          height={18}
          rx={6}
          ry={6}
          fill={style.badgeBg}
          opacity={0.8}
        />
        <text
          x={width - 17}
          y={height - 12}
          fontSize={11}
          fill="#fff"
          textAnchor="middle"
          dominantBaseline="middle"
        >
          {style.badge}
        </text>
      </svg>
      <Handle
        type="source"
        position={Position.Right}
        style={{ background: style.stroke, width: 8, height: 8 }}
      />
    </>
  )
}

export default memo(PathNode)
