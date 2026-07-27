/**
 * SkillTree — 技能树网格画布
 * 从 graphLinks 提取层级（tier），以 tier-row 布局渲染节点
 * 复用 getPLColor / getPLStageLabel 颜色映射
 */
import { memo, useMemo } from 'react'
import { useStore } from '../../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { useApplePress } from '../../utils/applePress.js'
import SkillNode from './SkillNode.jsx'
import { getPLColor, getPLStageLabel } from './MasteryGlow.jsx'

function SkillTree({
  maxNodes = 20,
  compact = false,
  onNodeClick,
}) {
  const navigate = useNavigate()
  const press = useApplePress()
  const skillTreeData = useStore(s => s.getSkillTreeData?.()) || []

  // 过滤 + 排序：优先展示 ZPD 区节点（中等 P(L)）
  const nodes = useMemo(() => {
    if (!skillTreeData.length) return []

    // 按 tier 分组
    const byTier = {}
    skillTreeData.forEach(n => {
      const t = n.tier ?? 0
      if (!byTier[t]) byTier[t] = []
      byTier[t].push(n)
    })

    // 每层最多 maxNodes/maxTier 个节点，优先展示低 P(L) 的（未掌握的更有展示价值）
    const tiers = Object.keys(byTier).sort((a, b) => Number(a) - Number(b))
    const perTier = Math.max(3, Math.ceil(maxNodes / Math.max(1, tiers.length)))
    const result = []
    tiers.forEach(tier => {
      const tierNodes = (byTier[tier] || [])
        .sort((a, b) => a.pL - b.pL)  // 未掌握的排前面
        .slice(0, perTier)
      result.push({ tier: Number(tier), nodes: tierNodes })
    })
    return result
  }, [skillTreeData, maxNodes])

  // 统计
  const stats = useMemo(() => {
    const mastered = skillTreeData.filter(n => n.isMastered).length
    const learning = skillTreeData.filter(n => n.pL >= 0.3 && n.pL < 0.85).length
    const untouched = skillTreeData.filter(n => n.pL < 0.3).length
    return { total: skillTreeData.length, mastered, learning, untouched }
  }, [skillTreeData])

  const handleNodeClick = (node) => {
    if (onNodeClick) {
      onNodeClick(node)
    } else {
      navigate('/adaptive-path')
    }
  }

  // 空状态
  if (!nodes.length) {
    return (
      <div className="bg-white rounded-xl border border-gray-100 p-6 text-center">
        <p className="text-3xl mb-3">🌱</p>
        <p className="text-gray-500 text-sm mb-4">还没有知识节点数据</p>
        <button
          onClick={() => navigate('/adaptive-path')}
          className="px-4 py-2 bg-primary/10 text-primary rounded-lg text-sm font-medium hover:bg-primary/20 transition-colors"
        >
          前往知识图谱添加节点 →
        </button>
      </div>
    )
  }

  return (
    <div className="bg-white rounded-xl border border-gray-100 p-6">
      {/* 标题栏 + 统计 */}
      <div className="flex items-center justify-between mb-5">
        <h3 className="text-lg font-semibold text-gray-800 flex items-center gap-2">
          🌳 技能树
        </h3>
        <div className="flex items-center gap-3 text-xs text-gray-400">
          <span title="已掌握">⭐ {stats.mastered}</span>
          <span title="学习中">🌿 {stats.learning}</span>
          <span title="未接触">📘 {stats.untouched}</span>
          <span className="text-gray-300">|</span>
          <span>{stats.total} 节点</span>
        </div>
      </div>

      {/* 图例 */}
      <div className="flex items-center gap-3 mb-5 text-xs text-gray-400">
        {[
          { color: getPLColor(0.9), label: '已掌握' },
          { color: getPLColor(0.7), label: '接近掌握' },
          { color: getPLColor(0.5), label: '学习中' },
          { color: getPLColor(0.1), label: '未接触' },
        ].map(leg => (
          <span key={leg.label} className="flex items-center gap-1">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: leg.color }}
            />
            {leg.label}
          </span>
        ))}
      </div>

      {/* 层级树 */}
      <div className="space-y-4">
        {nodes.map(({ tier, nodes: tierNodes }) => (
          <div key={tier} className="flex items-start gap-3">
            {/* Tier 标签 */}
            <div className="flex-shrink-0 w-10 pt-1">
              <span className="text-[10px] text-gray-400 font-medium">
                L{tier}
              </span>
            </div>
            {/* 连接线 + 节点 */}
            <div className="flex-1">
              <div className="flex flex-wrap gap-3 items-center">
                {tierNodes.map((node, idx) => (
                  <div key={node.id} className="flex items-center">
                    {idx > 0 && (
                      <svg width="16" height="2" className="text-gray-200 mx-0.5">
                        <line x1="0" y1="1" x2="16" y2="1" stroke="currentColor" strokeWidth="1" strokeDasharray="2,2" />
                      </svg>
                    )}
                    <SkillNode
                      node={node}
                      size={compact ? 'sm' : 'md'}
                      onClick={handleNodeClick}
                      showLabel={!compact || tierNodes.length <= 6}
                    />
                  </div>
                ))}
              </div>
              {/* 连接到下一层的虚线 */}
              {tier < nodes[nodes.length - 1]?.tier && (
                <div className="ml-4 mt-2 mb-1 border-l-2 border-dashed border-gray-150 h-3" />
              )}
            </div>
          </div>
        ))}
      </div>

      {/* 底部操作 */}
      <div className="mt-5 pt-4 border-t border-gray-100 flex items-center justify-between">
        <p className="text-xs text-gray-400">
          💡 节点越大 = 掌握度越高。点击可前往知识图谱查看详情。
        </p>
        <button
          onClick={() => navigate('/adaptive-path')}
          className="text-sm text-primary hover:underline font-medium"
          {...press.handlers}
          style={press.style}
        >
          查看完整图谱 →
        </button>
      </div>
    </div>
  )
}

export default memo(SkillTree)
