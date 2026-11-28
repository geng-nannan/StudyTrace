import { useMemo } from 'react'
import { useStore } from '../../store/useStore.js'
import CuteIcon from '../CuteIcon.jsx'

/**
 * T23: 费曼覆盖率评分面板
 * 显示：
 * - 覆盖率分数条（0-100%）
 * - 已覆盖概念标签（绿色）
 * - 未覆盖概念标签（灰色）
 * - 掌握度变化（before → after + delta）
 */
export default function FeynmanCoveragePanel({ sessionId, nodeId }) {
  const calculateCoverageScore = useStore((s) => s.calculateCoverageScore)
  const getNodeMastery = useStore((s) => s.getNodeMastery)
  const getMasteryColor = useStore((s) => s.getMasteryColor)
  const masteryMilestones = useStore((s) => s.masteryMilestones)

  const coverage = useMemo(() => {
    if (!sessionId) return null
    return calculateCoverageScore(sessionId)
  }, [sessionId, calculateCoverageScore])

  const masteryBefore = useMemo(() => {
    if (!nodeId) return 0
    // 从里程碑记录中找该节点的掌握度历史
    const milestoneEntry = masteryMilestones.find(m => m.nodeId === nodeId)
    return milestoneEntry?.currentMastery || 0
  }, [nodeId, masteryMilestones])

  const masteryAfter = useMemo(() => {
    if (!nodeId) return 0
    return getNodeMastery(nodeId)
  }, [nodeId, getNodeMastery])

  const masteryDelta = masteryAfter - masteryBefore
  const masteryColor = getMasteryColor(masteryAfter)

  if (!coverage) return null

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-5">
      <h4 className="text-sm font-bold text-gray-800 mb-3 flex items-center gap-1.5">
        <CuteIcon name="analytics" size={16} />
        费曼覆盖率评分
      </h4>

      {/* 覆盖率分数条 */}
      <div className="mb-4">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs text-gray-600">覆盖率</span>
          <span className="text-sm font-bold text-violet-600">{coverage.score}%</span>
        </div>
        <div className="h-3 bg-gray-100 rounded-full overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-700"
            style={{
              width: `${coverage.score}%`,
              background: coverage.score >= 80
                ? 'linear-gradient(90deg, #22c55e, #4ade80)'
                : coverage.score >= 60
                ? 'linear-gradient(90deg, #eab308, #facc15)'
                : coverage.score >= 40
                ? 'linear-gradient(90deg, #f97316, #fb923c)'
                : 'linear-gradient(90deg, #ef4444, #f87171)',
            }}
          />
        </div>
      </div>

      {/* 已覆盖概念 */}
      {coverage.coveredConcepts.length > 0 && (
        <div className="mb-3">
          <p className="text-xs text-green-600 font-medium mb-1 flex items-center gap-1"><CuteIcon name="checkCircle" size={14} />已覆盖概念</p>
          <div className="flex flex-wrap gap-1.5">
            {coverage.coveredConcepts.map((c, i) => (
              <span key={i} className="px-2 py-0.5 bg-green-100 text-green-700 text-xs rounded-lg font-medium">
                {c}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 未覆盖概念 */}
      {coverage.missedConcepts.length > 0 && (
        <div className="mb-3">
          <p className="text-xs text-gray-500 font-medium mb-1 flex items-center gap-1"><CuteIcon name="warning" size={14} />未覆盖概念</p>
          <div className="flex flex-wrap gap-1.5">
            {coverage.missedConcepts.map((c, i) => (
              <span key={i} className="px-2 py-0.5 bg-gray-100 text-gray-500 text-xs rounded-lg font-medium">
                {c}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* 掌握度变化 */}
      {nodeId && (
        <div className="mt-3 pt-3 border-t border-gray-100">
          <p className="text-xs text-gray-600 font-medium mb-1 flex items-center gap-1"><CuteIcon name="analytics" size={14} />知识掌握度变化</p>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <span className="text-xs text-gray-400">之前</span>
              <span className="text-sm font-bold text-gray-500">{masteryBefore}%</span>
            </div>
            <span className="text-gray-300">→</span>
            <div className="flex items-center gap-1">
              <span className="text-xs text-gray-400">现在</span>
              <span className="text-sm font-bold" style={{ color: masteryColor }}>{masteryAfter}%</span>
            </div>
            {masteryDelta !== 0 && (
              <span className={`text-xs font-bold px-2 py-0.5 rounded-lg ${
                masteryDelta > 0 ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'
              }`}>
                {masteryDelta > 0 ? '+' : ''}{masteryDelta}%
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
