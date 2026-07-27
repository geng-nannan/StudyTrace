/**
 * EnergyCurve — Energy level curve visualization for today
 */
import { memo, useMemo } from 'react'

const TIME_SLOTS = [
  { label: '6-9', hour: 7, slot: 'morning', range: '清晨' },
  { label: '9-12', hour: 10, slot: 'morning', range: '上午' },
  { label: '12-15', hour: 14, slot: 'afternoon', range: '午后' },
  { label: '15-18', hour: 16, slot: 'afternoon', range: '下午' },
  { label: '18-21', hour: 19, slot: 'evening', range: '傍晚' },
  { label: '21-24', hour: 22, slot: 'evening', range: '夜间' },
]

const ENERGY_COLORS = {
  1: 'bg-red-400',
  2: 'bg-orange-400',
  3: 'bg-yellow-400',
  4: 'bg-green-400',
  5: 'bg-emerald-500',
}

function EnergyCurve({ energyProfile }) {
  const currentHour = new Date().getHours()

  const slots = useMemo(() => {
    return TIME_SLOTS.map(slot => {
      let level = 3
      if (energyProfile) {
        if (slot.slot === 'morning' && energyProfile.morningLevel) level = energyProfile.morningLevel
        else if (slot.slot === 'afternoon' && energyProfile.afternoonLevel) level = energyProfile.afternoonLevel
        else if (slot.slot === 'evening' && energyProfile.eveningLevel) level = energyProfile.eveningLevel
      } else {
        // Default estimation
        if (slot.hour >= 6 && slot.hour < 9) level = 4
        else if (slot.hour >= 9 && slot.hour < 12) level = 5
        else if (slot.hour >= 12 && slot.hour < 15) level = 2
        else if (slot.hour >= 15 && slot.hour < 18) level = 4
        else if (slot.hour >= 18 && slot.hour < 21) level = 3
        else level = 2
      }
      return { ...slot, level, isCurrent: Math.abs(slot.hour - currentHour) <= 3 }
    })
  }, [energyProfile, currentHour])

  const maxHeight = 80
  const maxLevel = 5

  return (
    <div className="bg-white rounded-xl p-4">
      <h4 className="text-sm font-semibold text-gray-700 mb-3">⚡ 能量曲线</h4>
      <div className="flex items-end justify-between gap-2 h-24">
        {slots.map((slot, i) => {
          const height = (slot.level / maxLevel) * maxHeight
          return (
            <div key={i} className="flex-1 flex flex-col items-center gap-1">
              <div
                className={`w-full rounded-t-lg transition-all duration-500 ${ENERGY_COLORS[slot.level] || 'bg-gray-300'} ${slot.isCurrent ? 'ring-2 ring-blue-400 ring-offset-1' : ''}`}
                style={{ height: `${height}px` }}
                title={`${slot.range}: 能量 ${slot.level}/5`}
              />
              <span className="text-[10px] text-gray-400">{slot.label}</span>
            </div>
          )
        })}
      </div>
      <div className="flex items-center justify-between mt-2">
        <div className="flex items-center gap-1 text-xs text-gray-400">
          <span className="w-2 h-2 rounded-full bg-red-400" /> 低
          <span className="w-2 h-2 rounded-full bg-yellow-400" />
          <span className="w-2 h-2 rounded-full bg-emerald-500" /> 高
        </div>
        <p className="text-xs text-gray-400">
          最高效: {(() => {
            const best = [...slots].sort((a, b) => b.level - a.level)[0]
            return best ? `${best.range} 时段` : '—'
          })()}
        </p>
      </div>
    </div>
  )
}

export default memo(EnergyCurve)
