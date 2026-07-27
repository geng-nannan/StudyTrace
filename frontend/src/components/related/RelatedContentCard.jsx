import { useMemo } from 'react'
import { useStore } from '../../store/useStore.js'

/**
 * 跨模块关联内容卡片 — 显示某内容在其他模块的关联情况
 * @param {string} sourceType - 当前内容类型
 * @param {string} sourceId - 当前内容 ID
 * @param {function} onNavigate - 跳转回调 (type, id) => void
 * @param {boolean} compact - 紧凑模式（只显示数字）
 */
export default function RelatedContentCard({ sourceType, sourceId, onNavigate, compact = false }) {
  const getLinkedContent = useStore((s) => s.getLinkedContent)
  const getLinkedContentSummary = useStore((s) => s.getLinkedContentSummary)

  const linked = useMemo(() => getLinkedContent(sourceType, sourceId), [sourceType, sourceId])
  const summary = useMemo(() => getLinkedContentSummary(sourceType, sourceId), [sourceType, sourceId])

  // 类型图标映射
  const typeIcons = {
    notes: '📝',
    flashcards: '🃏',
    nodes: '🕸️',
    feynman: '🎓',
    reflections: '💭',
  }
  const typeLabels = {
    notes: '笔记',
    flashcards: '闪卡',
    nodes: '图谱',
    feynman: '费曼',
    reflections: '反思',
  }

  const totalLinks = Object.values(summary).reduce((s, v) => s + v, 0)

  if (totalLinks === 0) {
    return (
      <div className="px-4 py-3 bg-gray-50 rounded-lg border border-gray-100 text-sm text-gray-400">
        🔗 暂无关联内容
      </div>
    )
  }

  if (compact) {
    return (
      <div className="flex items-center gap-2 text-xs text-gray-500">
        <span>🔗</span>
        {Object.entries(summary).filter(([, v]) => v > 0).map(([key, count]) => (
          <span key={key} className="cursor-pointer hover:text-primary transition-colors" onClick={() => {
            const items = linked[key]
            if (items?.length > 0) onNavigate?.(key, items[0].id)
          }}>
            {typeIcons[key]}{count}
          </span>
        ))}
      </div>
    )
  }

  return (
    <div className="bg-white rounded-lg border border-gray-100 shadow-sm">
      <div className="px-4 py-2.5 border-b border-gray-50 flex items-center justify-between">
        <h4 className="text-sm font-medium text-gray-700 flex items-center gap-1.5">
          🔗 关联内容
          <span className="text-[10px] text-gray-400">({totalLinks})</span>
        </h4>
      </div>
      {/* 统计概览 */}
      <div className="px-4 py-2 flex items-center gap-3 text-xs">
        {Object.entries(summary).map(([key, count]) => (
          <span
            key={key}
            className={`flex items-center gap-1 cursor-pointer transition-colors ${count > 0 ? 'text-gray-600 hover:text-primary' : 'text-gray-300'}`}
            onClick={() => {
              if (count > 0) {
                const items = linked[key]
                if (items?.length > 0) onNavigate?.(key, items[0].id)
              }
            }}
          >
            <span>{typeIcons[key]}</span>
            <span>{typeLabels[key]}</span>
            <span className={`font-bold ${count > 0 ? 'text-primary' : 'text-gray-300'}`}>{count}</span>
          </span>
        ))}
      </div>
      {/* 关联内容列表（非紧凑模式展示） */}
      <div className="px-4 pb-3 space-y-1">
        {Object.entries(linked).filter(([, items]) => items?.length > 0).map(([key, items]) => (
          <div key={key}>
            {items.slice(0, 3).map(item => (
              <button
                key={item.linkId}
                onClick={() => onNavigate?.(key, item.id)}
                className="w-full text-left px-2 py-1.5 rounded text-xs hover:bg-primary/5 flex items-center justify-between transition-colors group"
              >
                <span className="text-gray-600 truncate group-hover:text-primary">
                  {typeIcons[key]} {item.title || item.front || item.label || item.concept || '未命名'}
                </span>
                <span className="text-[10px] text-gray-400 shrink-0 ml-2">
                  {item.linkType}
                </span>
              </button>
            ))}
            {items.length > 3 && (
              <span className="text-[10px] text-gray-400 px-2">...还有 {items.length - 3} 项</span>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
