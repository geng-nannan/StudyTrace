/**
 * PathRecommendation — Recommendation card for a learning path node
 */
import { memo } from 'react'
import CuteIcon from '../CuteIcon.jsx'

function PathRecommendation({ recommendation, onStartLearning }) {
  const handleStart = () => {
    if (onStartLearning) {
      onStartLearning(recommendation.nodeId)
    }
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2">
          <CuteIcon name="book" size={20} className="text-indigo-400" />
          <h4 className="font-semibold text-gray-800">{recommendation.label || recommendation.nodeId}</h4>
        </div>
        <span className="px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700">
          推荐度 {recommendation.zpdScore}分
        </span>
      </div>

      <p className="text-sm text-gray-500 mb-3">{recommendation.reason}</p>

      <div className="grid grid-cols-3 gap-2 mb-3">
        <div className="text-center bg-gray-50 rounded-lg py-2">
          <p className="text-lg font-bold text-blue-600">{recommendation.difficultyLevel || '—'}</p>
          <p className="text-[10px] text-gray-400">难度档位</p>
        </div>
        <div className="text-center bg-gray-50 rounded-lg py-2">
          <p className="text-lg font-bold text-green-600">{Math.round((recommendation.masteryProbability || 0) * 100)}%</p>
          <p className="text-[10px] text-gray-400">掌握度</p>
        </div>
        <div className="text-center bg-gray-50 rounded-lg py-2">
          <p className="text-lg font-bold text-purple-600">{recommendation.estimatedTimeMin || '—'}m</p>
          <p className="text-[10px] text-gray-400">预估时间</p>
        </div>
      </div>

      {recommendation.prerequisites && recommendation.prerequisites.length > 0 && (
        <div className="mb-3">
          <p className="text-xs text-gray-400 mb-1">前置依赖:</p>
          <div className="flex flex-wrap gap-1">
            {recommendation.prerequisites.slice(0, 3).map(pid => (
              <span key={pid} className="px-2 py-0.5 text-xs bg-indigo-50 text-indigo-600 rounded-full">
                {pid}
              </span>
            ))}
            {recommendation.prerequisites.length > 3 && (
              <span className="text-xs text-gray-400">+{recommendation.prerequisites.length - 3}</span>
            )}
          </div>
        </div>
      )}

      <button
        onClick={handleStart}
        className="w-full py-2 bg-gradient-to-r from-amber-400 to-orange-500 text-white rounded-lg text-sm font-medium hover:from-amber-500 hover:to-orange-600 transition-all shadow-sm"
      >
        <span className="inline-flex items-center gap-1.5"><CuteIcon name="wand" size={15} />开始学习</span>
      </button>
    </div>
  )
}

export default memo(PathRecommendation)
