import { useMemo, memo } from 'react'
import { useStore } from '../../store/useStore.js'

/**
 * SVG 圆形 5 步闭环进度环组件
 * T18: 替代 Dashboard 中的线性 CycleProgressBar（保留线性版用于笔记详情页等小空间）
 *
 * 5 步节点等距分布在圆环上（72° 间隔）：
 * - completed: 绿色填充 + ✓ 标记
 * - recommended (下一步): 紫色 + 脉冲动画
 * - skipped: 灰色虚线
 * - pending: 空心灰色圆环
 *
 * 中心文字：微闭环时显示 ⚡微闭环 / 完整闭环显示 🌟完整闭环 / 否则 N/5
 * 底部显示推荐下一步按钮（如有活跃闭环）
 */
const CycleProgressRing = memo(function CycleProgressRing({ steps, cycleId, onStepClick, size = 'md' }) {
  const getRecommendedNextStep = useStore((s) => s.getRecommendedNextStep)
  const navigateHook = null // 导航由外部传入或 onStepClick 处理

  const stepDefs = [
    { key: 'note',      icon: '📝', label: '笔记', angle: 0 },
    { key: 'flashcard',  icon: '🃏', label: '闪卡', angle: 72 },
    { key: 'review',     icon: '📖', label: '复习', angle: 144 },
    { key: 'feynman',    icon: '🎓', label: '费曼', angle: 216 },
    { key: 'reflection', icon: '💭', label: '反思', angle: 288 },
  ]

  const sizeConfig = {
    sm: { svgSize: 160, radius: 60, nodeR: 12, fontSize: 9, centerFontSize: 12 },
    md: { svgSize: 220, radius: 80, nodeR: 16, fontSize: 10, centerFontSize: 14 },
    lg: { svgSize: 280, radius: 100, nodeR: 20, fontSize: 11, centerFontSize: 16 },
  }
  const cfg = sizeConfig[size] || sizeConfig.md

  const getStatus = (stepData) => {
    if (!stepData) return 'pending'
    if (stepData.completed) return 'completed'
    if (stepData.skipped) return 'skipped'
    return 'pending'
  }

  const nodeData = useMemo(() => {
    const completedCount = stepDefs.filter(d => getStatus(steps?.[d.key]) === 'completed').length
    const skippedCount = stepDefs.filter(d => getStatus(steps?.[d.key]) === 'skipped').length
    const effectiveCompleted = completedCount

    // 找推荐下一步
    let recommendedStep = null
    if (cycleId) {
      const next = getRecommendedNextStep(cycleId)
      if (next) recommendedStep = next
    }
    // 如果没有 cycleId，也通过步骤状态推断
    if (!recommendedStep && steps) {
      for (const d of stepDefs) {
        const st = getStatus(steps[d.key])
        if (st === 'pending') break
        if (st === 'pending' && !steps[d.key]?.skipped) {
          recommendedStep = { step: d.key, label: d.label, icon: d.icon }
          break
        }
      }
    }

    // 微闭环判定
    const INPUT = ['note', 'review']
    const OUTPUT = ['flashcard', 'feynman', 'reflection']
    const inputCompleted = stepDefs.filter(d => INPUT.includes(d.key) && getStatus(steps?.[d.key]) === 'completed').length
    const outputCompleted = stepDefs.filter(d => OUTPUT.includes(d.key) && getStatus(steps?.[d.key]) === 'completed').length
    const isMicroCycle = effectiveCompleted >= 3 && inputCompleted >= 1 && outputCompleted >= 1
    const isFullCycle = effectiveCompleted === 5

    let centerLabel = `${effectiveCompleted}/5`
    let centerEmoji = ''
    if (isFullCycle) { centerEmoji = '🌟'; centerLabel = '完整闭环' }
    else if (isMicroCycle) { centerEmoji = '⚡'; centerLabel = '微闭环' }

    return { completedCount, skippedCount, recommendedStep, isMicroCycle, isFullCycle, centerLabel, centerEmoji, effectiveCompleted }
  }, [steps, cycleId, getRecommendedNextStep])

  const cx = cfg.svgSize / 2
  const cy = cfg.svgSize / 2

  const getNodePos = (angle) => {
    const rad = (angle - 90) * (Math.PI / 180) // 从顶部开始
    return {
      x: cx + cfg.radius * Math.cos(rad),
      y: cy + cfg.radius * Math.sin(rad),
    }
  }

  const getNodeColor = (key) => {
    const status = getStatus(steps?.[key])
    const isRecommended = nodeData.recommendedStep?.step === key
    if (status === 'completed') return { fill: '#22c55e', stroke: '#16a34a', textColor: '#fff', ringColor: '#22c55e' }
    if (isRecommended) return { fill: '#8b5cf6', stroke: '#7c3aed', textColor: '#fff', ringColor: '#8b5cf6', pulse: true }
    if (status === 'skipped') return { fill: '#e5e7eb', stroke: '#d1d5db', textColor: '#9ca3af', ringColor: '#e5e7eb', dashed: true }
    return { fill: '#f9fafb', stroke: '#d1d5db', textColor: '#9ca3af', ringColor: '#e5e7eb' }
  }

  // 圆环弧段
  const arcSegments = useMemo(() => {
    const segs = []
    for (let i = 0; i < stepDefs.length; i++) {
      const current = stepDefs[i]
      const next = stepDefs[(i + 1) % stepDefs.length]
      const startAngle = current.angle
      const endAngle = next.angle
      const currentStatus = getStatus(steps?.[current.key])
      const nextStatus = getStatus(steps?.[next.key])

      // 弧段颜色：如果当前步和下一步都是 completed，弧段为绿色；否则灰色
      const isCompleteArc = currentStatus === 'completed' && nextStatus === 'completed'
      const color = isCompleteArc ? '#22c55e' : '#d1d5db'

      const startRad = (startAngle - 90) * (Math.PI / 180)
      const endRad = (endAngle - 90) * (Math.PI / 180)

      const x1 = cx + cfg.radius * Math.cos(startRad)
      const y1 = cy + cfg.radius * Math.sin(startRad)
      const x2 = cx + cfg.radius * Math.cos(endRad)
      const y2 = cy + cfg.radius * Math.sin(endRad)

      // 用弧路径而非直线
      const largeArc = (endAngle - startAngle) > 180 ? 1 : 0
      const path = `M${x1},${y1} A${cfg.radius},${cfg.radius} 0 ${largeArc},1 ${x2},${y2}`

      segs.push({ path, color, completed: isCompleteArc })
    }
    return segs
  }, [steps, cfg, cx, cy])

  return (
    <div className="flex flex-col items-center gap-2">
      <svg width={cfg.svgSize} height={cfg.svgSize} viewBox={`0 0 ${cfg.svgSize} ${cfg.svgSize}`}>
        {/* 弧段 */}
        {arcSegments.map((seg, i) => (
          <path key={`arc-${i}`} d={seg.path} fill="none" stroke={seg.color}
            strokeWidth={3} strokeLinecap="round" opacity={seg.completed ? 0.8 : 0.3} />
        ))}

        {/* 节点 */}
        {stepDefs.map((def) => {
          const pos = getNodePos(def.angle)
          const colors = getNodeColor(def.key)
          const status = getStatus(steps?.[def.key])
          const isRecommended = nodeData.recommendedStep?.step === def.key

          return (
            <g key={def.key} transform={`translate(${pos.x},${pos.y})`}
              onClick={() => onStepClick?.(def.key)} style={{ cursor: 'pointer' }}>
              {/* 脉冲动画（推荐下一步） */}
              {isRecommended && (
                <circle r={cfg.nodeR + 4} fill="none" stroke={colors.ringColor} strokeWidth={2} opacity={0.6}>
                  <animate attributeName="r" from={`${cfg.nodeR + 2}`} to={`${cfg.nodeR + 8}`} dur="1.5s" repeatCount="indefinite" />
                  <animate attributeName="opacity" from="0.6" to="0.2" dur="1.5s" repeatCount="indefinite" />
                </circle>
              )}
              {/* 主节点圆 */}
              <circle r={cfg.nodeR} fill={colors.fill} stroke={colors.stroke}
                strokeWidth={2.5} strokeDasharray={colors.dashed ? '3,3' : 'none'} />
              {/* 步骤图标 */}
              <text textAnchor="middle" dy="-0.1em" fontSize={cfg.fontSize} fill={colors.textColor}
                dominantBaseline="central" fontWeight="600">
                {status === 'completed' ? '✓' : def.icon}
              </text>
              {/* 步骤标签 */}
              <text y={cfg.nodeR + 10} textAnchor="middle" fontSize={cfg.fontSize - 2}
                fill="#6b7280" fontWeight="500">{def.label}</text>
            </g>
          )
        })}

        {/* 中心文字 */}
        <text x={cx} y={cy - 6} textAnchor="middle" fontSize={cfg.centerFontSize}
          fill="#374151" fontWeight="700" dominantBaseline="central">
          {nodeData.centerEmoji ? nodeData.centerEmoji : nodeData.effectiveCompleted}
        </text>
        {nodeData.centerEmoji && (
          <text x={cx} y={cy + 10} textAnchor="middle" fontSize={cfg.centerFontSize - 3}
            fill="#6b7280" fontWeight="500">{nodeData.centerLabel}</text>
        )}
        {!nodeData.centerEmoji && (
          <text x={cx} y={cy + 10} textAnchor="middle" fontSize={cfg.centerFontSize - 3}
            fill="#6b7280" fontWeight="500">/5 步</text>
        )}
      </svg>

      {/* 推荐下一步按钮 */}
      {nodeData.recommendedStep && onStepClick && (
        <button
          onClick={() => onStepClick(nodeData.recommendedStep.step || nodeData.recommendedStep)}
          className="px-4 py-2 bg-violet-500 text-white rounded-xl text-sm font-medium hover:bg-violet-600 transition-all shadow-sm shadow-violet-200"
        >
          {nodeData.recommendedStep.icon || ''} 推荐下一步：{nodeData.recommendedStep.label || ''}
        </button>
      )}
    </div>
  )
})

export default CycleProgressRing
