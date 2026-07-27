/**
 * NodePicker — 知识节点选择器
 * 从知识图谱中自主选择"今天学什么"
 */
import { memo, useMemo, useState } from 'react'
import { useStore } from '../../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { useApplePress } from '../../utils/applePress.js'
import { getPLColor, getPLStageLabel } from './MasteryGlow.jsx'

function NodePicker({ maxNodes = 6, onSelect }) {
  const navigate = useNavigate()
  const skillTreeData = useStore(s => s.getSkillTreeData?.()) || []
  const selectedDailyNode = useStore(s => s.selectedDailyNode)
  const setDailyNode = useStore(s => s.setDailyNode)
  const graphNodes = useStore(s => s.graphNodes) || []

  const [search, setSearch] = useState('')
  const press = useApplePress()
  const nodePress = useApplePress({ scale: 0.93 })

  // 推荐节点：ZPD 区 + 未掌握 + 按 P(L) 排序
  const recommendations = useMemo(() => {
    if (!skillTreeData.length) return []
    return skillTreeData
      .filter(n => n.pL < 0.85 && n.pL >= 0.15)
      .sort((a, b) => {
        // ZPD sweet spot (0.3-0.7) 优先
        const aZPD = a.pL >= 0.3 && a.pL <= 0.7 ? 1 : 0
        const bZPD = b.pL >= 0.3 && b.pL <= 0.7 ? 1 : 0
        if (aZPD !== bZPD) return bZPD - aZPD
        return a.pL - b.pL
      })
      .slice(0, maxNodes)
  }, [skillTreeData, maxNodes])

  // 搜索结果
  const searchResults = useMemo(() => {
    if (!search.trim()) return []
    const q = search.toLowerCase()
    return skillTreeData
      .filter(n => n.label.toLowerCase().includes(q))
      .slice(0, 10)
  }, [skillTreeData, search])

  const handleSelect = (node) => {
    setDailyNode(node.id)
    onSelect?.(node)
  }

  const currentSelection = selectedDailyNode?.nodeId
  const currentNode = currentSelection
    ? graphNodes.find(n => String(n.id) === String(currentSelection))
    : null

  return (
    <div className="space-y-4">
      {/* 搜索 */}
      <div className="relative">
        <input
          type="text"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="🔍 搜索知识点..."
          className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
        />
        {searchResults.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-lg z-30 max-h-60 overflow-y-auto">
            {searchResults.map(node => (
              <button
                key={node.id}
                onClick={() => { handleSelect(node); setSearch('') }}
                {...nodePress.handlers}
                style={nodePress.style}
                className="w-full px-4 py-2.5 text-left hover:bg-gray-50 flex items-center gap-3 text-sm"
              >
                <span className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: getPLColor(node.pL) }} />
                <span className="text-gray-700">{node.label}</span>
                <span className="ml-auto text-xs text-gray-400">{Math.round(node.pL * 100)}%</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 当前选择 */}
      {currentNode && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-center gap-3">
          <span className="text-lg">🎯</span>
          <div className="flex-1">
            <p className="text-sm font-medium text-gray-800">今日攻克目标</p>
            <p className="text-xs text-amber-600">{currentNode.label}</p>
          </div>
          <button
            onClick={() => navigate(`/adaptive-path`)}
            className="text-xs text-primary hover:underline"
          >
            开始学习 →
          </button>
        </div>
      )}

      {/* 推荐节点 */}
      {!search && (
        <div>
          <p className="text-xs text-gray-400 mb-2 font-medium">
            📚 {currentNode ? '其他推荐节点' : '选择今天攻克的知识点'}
          </p>
          <div className="grid grid-cols-3 gap-2">
            {recommendations.map(node => {
              const stage = getPLStageLabel(node.pL)
              const isSelected = String(node.id) === String(currentSelection)
              return (
                <button
                  key={node.id}
                  onClick={() => handleSelect(node)}
                  {...press.handlers}
                  style={press.style}
                  className={`p-3 rounded-xl border-2 text-left transition-all ${
                    isSelected
                      ? 'border-amber-400 bg-amber-50 shadow-sm'
                      : 'border-gray-150 hover:border-gray-300 bg-white'
                  }`}
                >
                  <div className="flex items-center gap-1.5 mb-1">
                    <span
                      className="w-2 h-2 rounded-full flex-shrink-0"
                      style={{ backgroundColor: getPLColor(node.pL) }}
                    />
                    <span className="text-xs font-medium text-gray-700 truncate">
                      {node.label?.length > 5 ? node.label.slice(0, 5) : node.label}
                    </span>
                  </div>
                  <p className="text-[10px] text-gray-400">
                    {stage.emoji} {Math.round(node.pL * 100)}%
                  </p>
                </button>
              )
            })}
          </div>
          {recommendations.length === 0 && (
            <p className="text-xs text-gray-400 text-center py-4">
              暂无知识节点，去图谱添加 →
            </p>
          )}
        </div>
      )}
    </div>
  )
}

export default memo(NodePicker)
