import { useStore } from '../../store/useStore.js'

/**
 * 5 步闭环进度可视化组件
 * 📝笔记 → 🃏闪卡 → 📖复习 → 🎓费曼 → 💭反思
 * @param {object} steps - 闭环 steps 对象 (来自 learningCycleLog.steps)
 * @param {function} onStepClick - 点击某步骤的回调 (stepName) => void
 * @param {string} size - 'sm' | 'md' | 'lg'
 * @param {boolean} allowSkip - 是否显示跳过按钮
 * @param {function} onSkip - 跳过回调 (stepName) => void
 */
export default function CycleProgressBar({ steps, onStepClick, size = 'md', allowSkip = true, onSkip }) {
  const skipCycleStep = useStore((s) => s.skipCycleStep)

  if (!steps) return null

  const stepDefs = [
    { key: 'note',      icon: '📝', label: '笔记' },
    { key: 'flashcard',  icon: '🃏', label: '闪卡' },
    { key: 'review',     icon: '📖', label: '复习' },
    { key: 'feynman',    icon: '🎓', label: '费曼' },
    { key: 'reflection', icon: '💭', label: '反思' },
  ]

  const sizeClasses = {
    sm: { step: 'text-xs px-1.5 py-1', connector: 'w-4 h-0.5', icon: 'text-sm' },
    md: { step: 'text-sm px-2.5 py-1.5', connector: 'w-6 h-1', icon: 'text-base' },
    lg: { step: 'text-sm px-3 py-2', connector: 'w-8 h-1', icon: 'text-lg' },
  }
  const cls = sizeClasses[size] || sizeClasses.md

  const getStatus = (step) => {
    if (!step) return 'pending'
    if (step.completed) return 'completed'
    if (step.skipped) return 'skipped'
    return 'pending'
  }

  const handleSkip = (stepName) => {
    if (onSkip) {
      onSkip(stepName)
    } else {
      // 默认行为：直接调用 store 的 skipCycleStep
      // 需要外部传入 cycleId
    }
  }

  return (
    <div className="flex items-center gap-0">
      {stepDefs.map((def, i) => {
        const stepData = steps[def.key]
        const status = getStatus(stepData)
        const isLast = i === stepDefs.length - 1

        return (
          <div key={def.key} className="flex items-center">
            {/* 步骤节点 */}
            <div
              className={`flex items-center gap-1 rounded-lg border transition-all cursor-pointer select-none ${cls.step}
                ${status === 'completed'
                  ? 'bg-green-50 border-green-300 text-green-700'
                  : status === 'skipped'
                  ? 'bg-gray-50 border-gray-300 text-gray-400'
                  : 'bg-white border-gray-200 text-gray-500 hover:border-primary/50 hover:bg-primary/5'}
              `}
              onClick={() => onStepClick?.(def.key)}
              title={status === 'completed' ? `${def.label}已完成` : status === 'skipped' ? `${def.label}已跳过` : `${def.label}未完成`}
            >
              <span className={cls.icon}>{def.icon}</span>
              <span className="font-medium">{def.label}</span>
              <span className="text-[10px]">
                {status === 'completed' ? '✅' : status === 'skipped' ? '⏭' : '○'}
              </span>
              {/* 跳过按钮：只在未完成且允许跳过时显示 */}
              {allowSkip && status === 'pending' && onSkip && size !== 'sm' && (
                <button
                  onClick={(e) => { e.stopPropagation(); handleSkip(def.key) }}
                  className="ml-0.5 text-[10px] text-gray-400 hover:text-gray-600 border border-gray-200 rounded px-1 hover:bg-gray-100"
                  title={`跳过${def.label}`}
                >
                  跳过
                </button>
              )}
            </div>

            {/* 连接线 */}
            {!isLast && (
              <div
                className={`${cls.connector} rounded-full transition-all mx-1
                  ${status === 'completed'
                    ? 'bg-green-400'
                    : 'bg-gray-200 border border-dashed border-gray-300'}
                `}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
