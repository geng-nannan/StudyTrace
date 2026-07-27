/**
 * FlowChannelIndicator — 心流通道位置指示器
 * 可视化显示：焦虑区 ←●→ 无聊区
 */
import { memo } from 'react'

const CHANNEL_COLORS = {
  flow: 'bg-green-500',
  boredom: 'bg-amber-400',
  anxiety: 'bg-red-400',
  edge: 'bg-blue-400',
}

const CHANNEL_LABELS = {
  flow: '心流通道',
  boredom: '挑战不足',
  anxiety: '难度偏高',
  edge: '能力边缘',
}

function FlowChannelIndicator({
  channel = 'edge',
  suggestion = '',
  size = 'md',
}) {
  // 位置映射：anxiety=左, edge=中左, flow=中, boredom=右
  const positionMap = { anxiety: 10, edge: 38, flow: 62, boredom: 88 }
  const position = positionMap[channel] || 50

  return (
    <div className="space-y-2">
      {/* 通道条 */}
      <div className="relative h-2 bg-gray-100 rounded-full overflow-hidden">
        {/* 渐变色带 */}
        <div className="absolute inset-0 rounded-full"
          style={{
            background: 'linear-gradient(to right, #ef4444 0%, #f59e0b 30%, #10b981 50%, #f59e0b 70%, #ef4444 100%)',
            opacity: 0.3,
          }}
        />
        {/* 当前位置指示器 */}
        <div
          className={`absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-white shadow-md transition-all duration-700 ${CHANNEL_COLORS[channel] || CHANNEL_COLORS.edge}`}
          style={{ left: `${position}%`, transform: `translate(-50%, -50%)` }}
        />
      </div>

      {/* 标签 */}
      <div className="flex justify-between text-[10px] text-gray-400">
        <span>焦虑 😰</span>
        <span className={`font-medium ${channel === 'flow' ? 'text-green-600' : channel === 'anxiety' ? 'text-red-500' : 'text-gray-500'}`}>
          {CHANNEL_LABELS[channel] || '能力边缘'}
        </span>
        <span>无聊 🥱</span>
      </div>

      {/* 建议 */}
      {suggestion && (
        <p className="text-xs text-gray-500 mt-1 leading-relaxed">
          💡 {suggestion}
        </p>
      )}
    </div>
  )
}

export default memo(FlowChannelIndicator)
