import { useState, useEffect, useRef } from 'react'

/**
 * T27: 掌握度里程碑动画组件
 * 监听全局事件 'mastery-milestone'
 * 显示 🥉40% / 🥈60% / 🥇80% 徽章动画 2.5秒后自动消失
 */
export default function MasteryMilestoneAnimation() {
  const [milestone, setMilestone] = useState(null)
  const timerRef = useRef(null)

  useEffect(() => {
    const handleMilestone = (event) => {
      const { nodeId, level } = event.detail || {}

      // 徽章配置
      const badgeConfig = {
        40: { emoji: '🥉', label: '初步理解', color: '#f97316' },
        60: { emoji: '🥈', label: '稳步学习', color: '#eab308' },
        80: { emoji: '🥇', label: '深度掌握', color: '#22c55e' },
      }

      const badge = badgeConfig[level]
      if (!badge) return

      setMilestone({ nodeId, level, ...badge })

      // 2.5秒后自动消失
      if (timerRef.current) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        setMilestone(null)
      }, 2500)
    }

    window.addEventListener('mastery-milestone', handleMilestone)
    return () => {
      window.removeEventListener('mastery-milestone', handleMilestone)
      if (timerRef.current) clearTimeout(timerRef.current)
    }
  }, [])

  if (!milestone) return null

  return (
    <div className="fixed top-6 right-6 z-50 animate-slide-in-right">
      <div
        className="bg-white rounded-2xl shadow-xl border-2 p-5 flex items-center gap-4"
        style={{ borderColor: milestone.color }}
      >
        <div className="text-4xl animate-bounce">{milestone.emoji}</div>
        <div>
          <p className="text-lg font-bold text-gray-800">
            掌握度里程碑达成！
          </p>
          <p className="text-sm text-gray-500">
            {milestone.label} — {milestone.level}% 掌握度
          </p>
          {milestone.nodeId && (
            <p className="text-xs text-gray-400 mt-1">
              知识点 #{milestone.nodeId.slice(0, 8)}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
