/**
 * WeeklyGoalCard — 每周目标卡片
 * 支持创建/编辑/完成/删除一条周目标
 */
import { memo, useState } from 'react'
import { useApplePress } from '../../utils/applePress.js'

function WeeklyGoalCard({
  goal,
  onComplete,
  onUpdate,
  onDelete,
  conqueredCount = 0,
  totalNodes = 0,
}) {
  const [editing, setEditing] = useState(false)
  const [draftText, setDraftText] = useState(goal.text)
  const press = useApplePress()
  const delPress = useApplePress({ scale: 0.88 })
  const savePress = useApplePress({ scale: 0.93 })
  const cancelPress = useApplePress({ scale: 0.93 })
  const togglePress = useApplePress({ spring: true })

  const progressPercent = totalNodes > 0
    ? Math.round((conqueredCount / totalNodes) * 100)
    : goal.completed ? 100 : 0

  const handleSave = () => {
    if (draftText.trim()) {
      onUpdate?.(goal.id, { text: draftText.trim() })
    }
    setEditing(false)
  }

  const handleToggle = () => {
    onComplete?.(goal.id)
  }

  return (
    <div className={`p-4 rounded-xl border transition-all ${
      goal.completed
        ? 'bg-green-50 border-green-200'
        : 'bg-white border-gray-200 hover:border-gray-300'
    }`}>
      {editing ? (
        <div className="space-y-2">
          <input
            type="text"
            value={draftText}
            onChange={e => setDraftText(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSave()}
            className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
            placeholder="这周我想..."
            autoFocus
          />
          <div className="flex gap-2">
            <button onClick={handleSave} {...savePress.handlers} style={savePress.style} className="px-3 py-1 bg-primary text-white rounded-lg text-xs hover:bg-primary/90">保存</button>
            <button onClick={() => { setDraftText(goal.text); setEditing(false) }} {...cancelPress.handlers} style={cancelPress.style} className="px-3 py-1 text-gray-500 hover:bg-gray-100 rounded-lg text-xs">取消</button>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-3">
            {/* 完成复选框 */}
            <button
              onClick={handleToggle}
              {...togglePress.handlers}
              style={togglePress.style}
              className={`mt-0.5 flex-shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                goal.completed
                  ? 'bg-green-500 border-green-500 text-white'
                  : 'border-gray-300 hover:border-primary'
              }`}
            >
              {goal.completed && <span className="text-[10px]">✓</span>}
            </button>

            {/* 目标文本 */}
            <div className="flex-1 min-w-0">
              <p className={`text-sm ${goal.completed ? 'text-gray-400 line-through' : 'text-gray-700 font-medium'}`}>
                "{goal.text}"
              </p>

              {/* 进度条 */}
              {totalNodes > 0 && (
                <div className="mt-2">
                  <div className="flex justify-between text-[10px] text-gray-400 mb-1">
                    <span>📊 攻克知识点</span>
                    <span>{conqueredCount}/{totalNodes}</span>
                  </div>
                  <div className="h-1.5 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${goal.completed ? 'bg-green-400' : 'bg-primary'}`}
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 操作按钮 */}
            <div className="flex gap-1 flex-shrink-0">
              <button
                onClick={() => setEditing(true)}
                className="text-xs text-gray-400 hover:text-gray-600 px-1"
                title="编辑"
              >
                ✏️
              </button>
              <button
                onClick={() => onDelete?.(goal.id)}
                {...delPress.handlers}
                style={delPress.style}
                className="text-xs text-gray-400 hover:text-red-500 px-1"
                title="删除"
              >
                🗑️
              </button>
            </div>
          </div>

          {/* 创建时间 */}
          <p className="text-[10px] text-gray-300 mt-2">
            创建于 {new Date(goal.createdAt).toLocaleDateString('zh-CN')}
          </p>
        </>
      )}
    </div>
  )
}

export default memo(WeeklyGoalCard)
