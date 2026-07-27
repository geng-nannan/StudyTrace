/**
 * GoalCommander — 目标指挥中心
 * 周目标卡片 + 今日攻克节点选择器
 */
import { memo, useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { useApplePress } from '../../utils/applePress.js'
import WeeklyGoalCard from './WeeklyGoalCard.jsx'
import NodePicker from './NodePicker.jsx'

function GoalCommander() {
  const weeklyGoals = useStore(s => s.weeklyGoals) || []
  const addWeeklyGoal = useStore(s => s.addWeeklyGoal)
  const updateWeeklyGoal = useStore(s => s.updateWeeklyGoal)
  const deleteWeeklyGoal = useStore(s => s.deleteWeeklyGoal)
  const completeWeeklyGoal = useStore(s => s.completeWeeklyGoal)
  const getSkillTreeData = useStore(s => s.getSkillTreeData)

  const [showAddGoal, setShowAddGoal] = useState(false)
  const [newGoalText, setNewGoalText] = useState('')
  const press = useApplePress()
  const addPress = useApplePress({ scale: 0.93 })
  const cancelPress = useApplePress({ scale: 0.93 })
  const ctaPress = useApplePress({ spring: true })

  // 当前周的目标
  const currentWeekStart = (() => {
    const d = new Date()
    const day = d.getDay()
    const diff = d.getDate() - day + (day === 0 ? -6 : 1)
    d.setDate(diff)
    return d.toISOString().split('T')[0]
  })()

  const thisWeekGoals = weeklyGoals.filter(g => g.weekStart === currentWeekStart)
  const completedCount = thisWeekGoals.filter(g => g.completed).length

  const handleAddGoal = () => {
    if (newGoalText.trim()) {
      addWeeklyGoal({ text: newGoalText.trim() })
      setNewGoalText('')
      setShowAddGoal(false)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-6">
      {/* 头部 */}
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-gray-800 flex items-center gap-2">
          🎯 学习指挥中心
        </h3>
        <div className="flex items-center gap-2">
          {thisWeekGoals.length > 0 && (
            <span className="text-xs text-gray-400">
              本周完成 {completedCount}/{thisWeekGoals.length}
            </span>
          )}
          <button
            onClick={() => setShowAddGoal(true)}
            {...press.handlers}
            style={press.style}
            className="px-3 py-1.5 bg-primary/10 text-primary rounded-lg text-xs font-medium hover:bg-primary/20 transition-colors"
          >
            + 添加周目标
          </button>
        </div>
      </div>

      {/* 添加目标表单 */}
      {showAddGoal && (
        <div className="mb-4 p-3 bg-gray-50 rounded-xl border border-gray-150">
          <div className="flex gap-2">
            <input
              type="text"
              value={newGoalText}
              onChange={e => setNewGoalText(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAddGoal()}
              placeholder="这周我想..."
              className="flex-1 px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
              autoFocus
            />
            <button
              onClick={handleAddGoal}
              disabled={!newGoalText.trim()}
              {...addPress.handlers}
              style={addPress.style}
              className="px-4 py-2 bg-primary text-white rounded-lg text-sm disabled:opacity-50"
            >
              添加
            </button>
            <button
              onClick={() => { setShowAddGoal(false); setNewGoalText('') }}
              {...cancelPress.handlers}
              style={cancelPress.style}
              className="px-3 py-2 text-gray-500 hover:bg-gray-100 rounded-lg text-sm"
            >
              取消
            </button>
          </div>
          <p className="text-[10px] text-gray-400 mt-2">
            💡 设定你真正想达成的目标，而非系统预设的数字。自主性是内在动机的第一支柱。
          </p>
        </div>
      )}

      {/* 本周目标列表 */}
      {thisWeekGoals.length > 0 ? (
        <div className="space-y-3 mb-6">
          {thisWeekGoals.map(goal => {
            const skillData = getSkillTreeData?.() || []
            const totalNodes = goal.dailyNodes?.length || 0
            const conqueredCount = totalNodes > 0
              ? goal.dailyNodes.filter(nid =>
                  skillData.find(n => String(n.id) === String(nid) && n.isMastered)
                ).length
              : 0
            return (
              <WeeklyGoalCard
                key={goal.id}
                goal={goal}
                onComplete={() => completeWeeklyGoal(goal.id)}
                onUpdate={updateWeeklyGoal}
                onDelete={deleteWeeklyGoal}
                conqueredCount={conqueredCount}
                totalNodes={totalNodes}
              />
            )
          })}
        </div>
      ) : !showAddGoal ? (
        <div className="text-center py-8 mb-4">
          <p className="text-3xl mb-3">🎯</p>
          <p className="text-gray-400 text-sm mb-1">还没有本周目标</p>
          <p className="text-xs text-gray-300 mb-4">自主设定目标，让学习更有方向</p>
          <button
            onClick={() => setShowAddGoal(true)}
            {...ctaPress.handlers}
            style={ctaPress.style}
            className="px-4 py-2 bg-primary/10 text-primary rounded-lg text-sm font-medium hover:bg-primary/20 transition-colors"
          >
            设定我的第一个周目标
          </button>
        </div>
      ) : null}

      {/* 今日攻克节点选择器 */}
      <div className="border-t border-gray-100 pt-4">
        <NodePicker />
      </div>
    </div>
  )
}

export default memo(GoalCommander)
