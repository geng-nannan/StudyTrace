/**
 * HabitRitual — BJ Fogg B=MAP 习惯仪式创建器
 * 仪式模板："当 [时机] 时，我会 [行动]，庆祝 [庆祝]"
 */
import { memo, useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { useApplePress } from '../../utils/applePress.js'

const TIME_SLOTS = [
  { value: '07:00', label: '早上 7:00' },
  { value: '08:00', label: '早上 8:00' },
  { value: '09:00', label: '上午 9:00' },
  { value: '12:00', label: '中午 12:00' },
  { value: '14:00', label: '下午 2:00' },
  { value: '16:00', label: '下午 4:00' },
  { value: '18:00', label: '傍晚 6:00' },
  { value: '20:00', label: '晚上 8:00' },
  { value: '21:00', label: '晚上 9:00' },
]

const LOCATIONS = ['书桌前', '客厅', '图书馆', '咖啡馆', '卧室', '阳台', '任何地方']

const CELEBRATIONS = [
  { emoji: '👏', text: '在心里给自己鼓掌' },
  { emoji: '📝', text: '在日记里记录今日收获' },
  { emoji: '🎵', text: '听一首喜欢的歌' },
  { emoji: '☕', text: '泡一杯热饮' },
  { emoji: '🧘', text: '做一次深呼吸' },
  { emoji: '✅', text: '在日历上打勾' },
]

const TEMPLATES = [
  {
    label: '🌅 晨间启动',
    timeSlot: '07:00',
    location: '书桌前',
    action: '快速复习 5 张闪卡，激活大脑',
    durationMin: 10,
    motivation: '用学习开启元气满满的一天',
  },
  {
    label: '🌙 晚间复盘',
    timeSlot: '21:00',
    location: '卧室',
    action: '写一段反思日记 + 查看今日掌握的知识点',
    durationMin: 15,
    motivation: '每天进步一点点',
  },
  {
    label: '🍅 午后专注',
    timeSlot: '14:00',
    location: '书桌前',
    action: '完成一个深度专注时段',
    durationMin: 25,
    motivation: '克服午后倦怠，保持学习节奏',
  },
  {
    label: '📚 放学充电',
    timeSlot: '16:00',
    location: '书桌前',
    action: '整理今日笔记 + 制作 3 张闪卡',
    durationMin: 20,
    motivation: '及时巩固，胜过临时抱佛脚',
  },
]

function HabitRitual({ onClose }) {
  const createRitual = useStore(s => s.createRitual)
  const rituals = useStore(s => s.rituals) || []
  const deleteRitual = useStore(s => s.deleteRitual)
  const triggerRitual = useStore(s => s.triggerRitual)

  const [step, setStep] = useState(1)
  const [timeSlot, setTimeSlot] = useState('')
  const [location, setLocation] = useState('')
  const [action, setAction] = useState('')
  const [durationMin, setDurationMin] = useState(25)
  const [motivation, setMotivation] = useState('')
  const [celebration, setCelebration] = useState('')
  const press = useApplePress()

  const handleCreate = () => {
    if (!timeSlot || !action) return
    createRitual({
      prompt: `每天 ${timeSlot}`,
      timeSlot,
      location,
      action: `${action}（${durationMin} 分钟）`,
      durationMin,
      motivation,
      celebration: celebration || '在心里给自己点个赞',
    })
    onClose?.()
  }

  const handleTemplate = (tpl) => {
    setTimeSlot(tpl.timeSlot)
    setLocation(tpl.location)
    setAction(tpl.action)
    setDurationMin(tpl.durationMin)
    setMotivation(tpl.motivation)
    setStep(3)
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6">
      <div className="flex items-center justify-between mb-5">
        <h3 className="text-lg font-semibold text-gray-800 flex items-center gap-2">
          🔄 习惯仪式
        </h3>
        <span className="text-xs text-gray-400">B=MAP 行为模型</span>
      </div>

      {/* 现有仪式列表 */}
      {rituals.length > 0 && (
        <div className="space-y-2 mb-5">
          {rituals.filter(r => r.active).slice(0, 3).map(ritual => (
            <div key={ritual.id} className="flex items-center gap-3 p-3 bg-gray-50 rounded-xl">
              <span className="text-lg">⏰</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-700 truncate">{ritual.action}</p>
                <p className="text-xs text-gray-400">
                  {ritual.timeSlot} · {ritual.location} · 连续 {ritual.streak || 0} 天
                </p>
              </div>
              <div className="flex gap-1">
                <button
                  onClick={() => triggerRitual(ritual.id)}
                  className="px-2 py-1 bg-green-100 text-green-600 rounded-lg text-xs hover:bg-green-200"
                  title="完成仪式"
                >
                  ✅
                </button>
                <button
                  onClick={() => deleteRitual(ritual.id)}
                  className="px-2 py-1 text-gray-400 hover:text-red-500 text-xs"
                  title="删除"
                >
                  🗑️
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 创建向导 */}
      {step === 1 && (
        <div className="space-y-4">
          <p className="text-sm text-gray-600 mb-3">
            设计你的学习仪式。基于 BJ Fogg 模型：<strong>当 [时机] 时，我会 [行动]，庆祝 [小胜利]</strong>
          </p>
          <div className="grid grid-cols-2 gap-2">
            {TEMPLATES.map((tpl, i) => (
              <button
                key={i}
                onClick={() => handleTemplate(tpl)}
                className="p-3 rounded-xl border border-gray-200 hover:border-primary hover:bg-primary/5 text-left transition-colors"
              >
                <p className="text-sm font-medium text-gray-700">{tpl.label}</p>
                <p className="text-xs text-gray-400 mt-1 truncate">{tpl.action}</p>
              </button>
            ))}
          </div>
          <button
            onClick={() => setStep(2)}
            className="w-full py-2.5 text-sm text-primary hover:bg-primary/5 rounded-lg transition-colors"
          >
            ✏️ 自定义仪式 →
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          {/* 时机 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">⏰ 时机（Prompt）</label>
            <div className="flex flex-wrap gap-2">
              {TIME_SLOTS.map(slot => (
                <button
                  key={slot.value}
                  onClick={() => setTimeSlot(slot.value)}
                  className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${
                    timeSlot === slot.value
                      ? 'bg-primary text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {slot.label}
                </button>
              ))}
            </div>
          </div>

          {/* 地点 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">📍 地点</label>
            <div className="flex flex-wrap gap-2">
              {LOCATIONS.map(loc => (
                <button
                  key={loc}
                  onClick={() => setLocation(loc)}
                  className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${
                    location === loc
                      ? 'bg-primary text-white'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {loc}
                </button>
              ))}
            </div>
          </div>

          {/* 时长 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">⏱️ 时长：{durationMin} 分钟</label>
            <input
              type="range"
              min={5}
              max={90}
              step={5}
              value={durationMin}
              onChange={e => setDurationMin(Number(e.target.value))}
              className="w-full accent-primary"
            />
          </div>

          <div className="flex gap-2">
            <button onClick={() => setStep(1)} className="flex-1 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">← 上一步</button>
            <button
              onClick={() => setStep(3)}
              disabled={!timeSlot}
              className="flex-1 py-2 bg-primary text-white rounded-lg text-sm disabled:opacity-50"
            >
              下一步 →
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          {/* 行动 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">🎯 微行动（Behavior）</label>
            <input
              type="text"
              value={action}
              onChange={e => setAction(e.target.value)}
              placeholder="例如：快速复习 3 张闪卡，然后进入深度学习"
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>

          {/* 动机 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">💪 动机（Motivation）</label>
            <input
              type="text"
              value={motivation}
              onChange={e => setMotivation(e.target.value)}
              placeholder="例如：为了期末考试考好数学"
              className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>

          {/* 庆祝 */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">🎉 庆祝（Celebration）</label>
            <div className="flex flex-wrap gap-2">
              {CELEBRATIONS.map((cel, i) => (
                <button
                  key={i}
                  onClick={() => setCelebration(cel.text)}
                  className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${
                    celebration === cel.text
                      ? 'bg-amber-100 text-amber-700 border border-amber-300'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  {cel.emoji} {cel.text}
                </button>
              ))}
            </div>
          </div>

          {/* 预览 */}
          <div className="p-4 bg-gradient-to-r from-indigo-50 to-purple-50 rounded-xl border border-indigo-100">
            <p className="text-xs text-indigo-500 mb-1">📋 仪式预览</p>
            <p className="text-sm text-gray-700">
              当 <strong className="text-indigo-600">{timeSlot || '...'}</strong> 在 <strong className="text-indigo-600">{location || '...'}</strong> 时，
            </p>
            <p className="text-sm text-gray-700">
              我会 <strong className="text-indigo-600">{action || '...'}</strong>（{durationMin} 分钟），
            </p>
            <p className="text-sm text-gray-700">
              庆祝：<strong className="text-indigo-600">{celebration || '(选择一种庆祝方式)'}</strong>
            </p>
          </div>

          <div className="flex gap-2">
            <button onClick={() => setStep(2)} className="flex-1 py-2 text-sm text-gray-500 hover:bg-gray-100 rounded-lg">← 上一步</button>
            <button
              onClick={handleCreate}
              disabled={!timeSlot || !action}
              className="flex-1 py-2 bg-primary text-white rounded-lg text-sm font-medium disabled:opacity-50"
            >
              ✨ 创建仪式
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default memo(HabitRitual)
