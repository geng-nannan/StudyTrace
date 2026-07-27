/**
 * RitualReminder — 仪式提醒卡片
 * 显示在 Dashboard 顶部，提醒当前时段的仪式
 */
import { memo, useMemo } from 'react'
import { useStore } from '../../store/useStore.js'
import { useApplePress } from '../../utils/applePress.js'

function RitualReminder() {
  const rituals = useStore(s => s.rituals) || []
  const triggerRitual = useStore(s => s.triggerRitual)
  const press = useApplePress()

  const dueRituals = useMemo(() => {
    const now = new Date()
    const hour = now.getHours()
    return rituals.filter(r => {
      if (!r.active) return false
      const ritualHour = parseInt(r.timeSlot?.split(':')[0])
      if (isNaN(ritualHour)) return false
      return Math.abs(ritualHour - hour) <= 1
    })
  }, [rituals])

  if (!dueRituals.length) return null

  return (
    <div className="bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-150 rounded-xl p-4 mb-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-lg">⏰</span>
          <div>
            <p className="text-sm font-semibold text-indigo-700">仪式时间到！</p>
            <p className="text-xs text-indigo-500">
              {dueRituals.length === 1
                ? '你有一个仪式可以完成了'
                : `你有 ${dueRituals.length} 个仪式可以完成`}
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          {dueRituals.slice(0, 3).map(ritual => (
            <button
              key={ritual.id}
              onClick={() => triggerRitual(ritual.id)}
              {...press.handlers}
              style={press.style}
              className="px-3 py-1.5 bg-indigo-500 text-white rounded-lg text-xs font-medium hover:bg-indigo-600 transition-colors"
            >
              ✅ {ritual.action?.slice(0, 15)}...
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

export default memo(RitualReminder)
