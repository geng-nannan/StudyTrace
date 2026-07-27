/**
 * FlowReport — Flow session report modal with radar chart and AI suggestion
 */
import { memo, useMemo } from 'react'
import { useStore } from '../../store/useStore.js'
import FlowRadar from './FlowRadar.jsx'
import { getFlowLevelLabel } from '../../utils/flowScorer.js'

function FlowReport({ session, onContinue, onClose }) {
  const flowScore = session?.flowScore || 0
  const levelLabel = getFlowLevelLabel(flowScore)

  const distractionSummary = useMemo(() => {
    if (!session?.distractions?.length) return null
    return session.distractions.sort((a, b) => b.count - a.count)
  }, [session])

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="bg-gradient-to-r from-indigo-500 to-purple-600 rounded-t-2xl p-6 text-white text-center">
          <div className="text-5xl mb-3">
            {flowScore >= 80 ? '🌟' : flowScore >= 60 ? '✨' : '💪'}
          </div>
          <h2 className="text-xl font-bold mb-1">心流报告</h2>
          <div className="flex items-center justify-center gap-2">
            <span className="text-4xl font-black">{flowScore}</span>
            <span className="text-white/70 text-sm">/ 100</span>
          </div>
          <p className="text-white/80 mt-1 text-sm">{levelLabel}</p>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {/* Radar chart */}
          <div>
            <h3 className="text-sm font-semibold text-gray-700 mb-3">📊 九维心流分析</h3>
            <FlowRadar session={session} />
          </div>

          {/* Stats grid */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-blue-50 rounded-xl p-3 text-center">
              <p className="text-xl font-bold text-blue-600">{session?.totalDurationMin || 0}m</p>
              <p className="text-xs text-blue-500">专注时长</p>
            </div>
            <div className="bg-green-50 rounded-xl p-3 text-center">
              <p className="text-xl font-bold text-green-600">{session?.mode || '—'}</p>
              <p className="text-xs text-green-500">模式</p>
            </div>
            <div className="bg-amber-50 rounded-xl p-3 text-center">
              <p className="text-xl font-bold text-amber-600">{session?.energyLevelBefore || '—'}</p>
              <p className="text-xs text-amber-500">开始能量/5</p>
            </div>
          </div>

          {/* Distractions */}
          {distractionSummary && distractionSummary.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-gray-700 mb-2">⚠️ 干扰记录</h3>
              <div className="space-y-1">
                {distractionSummary.slice(0, 5).map((d, i) => (
                  <div key={i} className="flex items-center justify-between text-sm bg-red-50 rounded-lg px-3 py-2">
                    <span className="text-red-700">{d.type}</span>
                    <span className="text-red-500 text-xs">{d.count}次</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* AI suggestion */}
          {session?.aiSuggestion && (
            <div className="bg-gradient-to-r from-indigo-50 to-purple-50 rounded-xl p-4">
              <p className="text-xs text-indigo-500 mb-1">🤖 AI 点评</p>
              <p className="text-sm text-indigo-800">{session.aiSuggestion}</p>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-2">
            <button
              onClick={onClose}
              className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm text-gray-600 hover:bg-gray-50 transition-colors"
            >
              返回
            </button>
            {onContinue && (
              <button
                onClick={onContinue}
                className="flex-1 py-2.5 bg-gradient-to-r from-amber-400 to-orange-500 text-white rounded-xl text-sm font-medium hover:from-amber-500 hover:to-orange-600 transition-all shadow-sm"
              >
                🚀 继续下一个
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default memo(FlowReport)
