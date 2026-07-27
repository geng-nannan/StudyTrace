import { useState, useEffect } from 'react'
import { useStore } from '../../store/useStore.js'
import { useNavigate } from 'react-router-dom'

/**
 * T29+T30: 番茄钟闭环推进提示组件
 * 监听全局事件 'pomodoro-cycle-prompt'
 * 弹窗显示：
 * - 番茄钟完成数量
 * - 如果有活跃闭环，推荐下一步操作
 * - 可选择继续闭环或休息
 */
export default function PomodoroCyclePrompt() {
  const [promptData, setPromptData] = useState(null)
  const navigate = useNavigate()
  const getActiveCycles = useStore((s) => s.getActiveCycles)
  const getRecommendedNextStep = useStore((s) => s.getRecommendedNextStep)
  const getTodayPomodoroCount = useStore((s) => s.getTodayPomodoroCount)

  useEffect(() => {
    const handlePrompt = (event) => {
      const { completedPomodoros } = event.detail || {}
      setPromptData({
        completedPomodoros: completedPomodoros || getTodayPomodoroCount(),
        timestamp: Date.now(),
      })
    }

    window.addEventListener('pomodoro-cycle-prompt', handlePrompt)
    return () => {
      window.removeEventListener('pomodoro-cycle-prompt', handlePrompt)
    }
  }, [getTodayPomodoroCount])

  const handleClose = () => {
    setPromptData(null)
  }

  if (!promptData) return null

  // 查找活跃闭环和推荐下一步
  const activeCycles = getActiveCycles()
  const latestCycle = activeCycles.length > 0 ? activeCycles[0] : null
  const nextStep = latestCycle ? getRecommendedNextStep(latestCycle.id) : null

  const navMap = {
    note: '/notes',
    flashcard: '/flashcards',
    review: '/review',
    feynman: '/feynman',
    reflection: '/reflections',
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
      onClick={handleClose}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6"
        onClick={e => e.stopPropagation()}>
        <div className="text-center mb-5">
          <div className="text-5xl mb-2">🍅</div>
          <h3 className="text-xl font-bold text-gray-800 mb-1">
            番茄钟完成！
          </h3>
          <p className="text-sm text-gray-500">
            今日已完成 <strong className="text-primary">{promptData.completedPomodoros}</strong> 个番茄钟
          </p>
        </div>

        {/* 活跃闭环提示 */}
        {latestCycle && nextStep ? (
          <div className="bg-violet-50 rounded-xl p-4 mb-4 border border-violet-200">
            <p className="text-sm font-medium text-violet-700 mb-2">
              🔄 你有一个学习闭环正在进行中
            </p>
            <div className="flex items-center gap-2 mb-2">
              <span className="text-xs text-gray-500">推荐下一步：</span>
              <span className="text-sm font-bold text-violet-600">
                {nextStep.icon} {nextStep.label}
              </span>
            </div>
            <button
              onClick={() => { handleClose(); navigate(nextStep.path) }}
              className="w-full px-4 py-2.5 bg-violet-500 text-white rounded-xl font-medium hover:bg-violet-600 transition-all"
            >
              {nextStep.icon} 继续闭环 → {nextStep.label}
            </button>
          </div>
        ) : (
          <div className="bg-green-50 rounded-xl p-4 mb-4 border border-green-200">
            <p className="text-sm text-green-600">
              ✅ 当前没有活跃的学习闭环，可以休息一下或开始新闭环！
            </p>
          </div>
        )}

        {/* 操作按钮 */}
        <div className="grid grid-cols-2 gap-3">
          {latestCycle && (
            <button
              onClick={() => { handleClose(); navigate(navMap[nextStep?.step] || '/notes') }}
              className="px-4 py-2 bg-violet-50 text-violet-700 rounded-xl font-medium hover:bg-violet-100 transition-colors text-sm"
            >
              {nextStep?.icon || '📝'} 继续闭环
            </button>
          )}
          <button
            onClick={handleClose}
            className="px-4 py-2 bg-gray-100 text-gray-600 rounded-xl font-medium hover:bg-gray-200 transition-colors text-sm"
          >
            休息一下
          </button>
          <button
            onClick={() => { handleClose(); navigate('/notes') }}
            className="px-4 py-2 bg-primary/10 text-primary rounded-xl font-medium hover:bg-primary/20 transition-colors text-sm"
          >
            开始新闭环
          </button>
        </div>
      </div>
    </div>
  )
}
