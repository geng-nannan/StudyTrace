import { useMemo, useState } from 'react'
import ReviewQueueItem from './ReviewQueueItem.jsx'
import CuteIcon from '../CuteIcon.jsx'

const TABS = [
  { key: 'all', label: '全部' },
  { key: 'flashcard', label: '闪卡' },
  { key: 'wrongAnswer', label: '错题' },
  { key: 'weakKnowledge', label: '薄弱知识点' },
  { key: 'exam', label: '模拟练习' },
]

const TAB_FILTERS = {
  all: () => true,
  flashcard: (item) => item.type === 'flashcard',
  wrongAnswer: (item) => item.type === 'wrongAnswer',
  weakKnowledge: (item) => item.type === 'weakKnowledge' || item.type === 'staleKnowledge',
  exam: (item) => item.type === 'exam' || item.type === 'plannerTask',
}

export default function ReviewQueue({ items = [], onItemAction }) {
  const [activeTab, setActiveTab] = useState('all')

  const filtered = useMemo(() => {
    const filter = TAB_FILTERS[activeTab] || TAB_FILTERS.all
    return items
      .filter(filter)
      .sort((a, b) => {
        // Ascending priority: P1 before P2 before P3
        const pa = a.priority || 5
        const pb = b.priority || 5
        if (pa !== pb) return pa - pb
        if (a.dueAt && b.dueAt) return new Date(a.dueAt) - new Date(b.dueAt)
        if (a.dueAt) return -1
        if (b.dueAt) return 1
        return 0
      })
  }, [items, activeTab])

  const summary = useMemo(() => {
    const count = filtered.length
    const totalMinutes = filtered.reduce((sum, item) => sum + (item.estimatedMinutes || 0), 0)
    return { count, totalMinutes }
  }, [filtered])

  if (!items.length) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-20 text-gray-400">
        <CuteIcon name="package" size={48} className="text-indigo-300" />
        <p className="text-sm">队列空了，去学习吧</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Tab bar */}
      <div className="flex gap-1 rounded-xl bg-gray-100 p-1">
        {TABS.map(({ key, label }) => (
          <button key={key}
            className={`flex-1 rounded-lg py-2 text-sm font-medium transition-colors ${
              activeTab === key ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'
            }`}
            onClick={() => setActiveTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {/* Summary */}
      <div className="flex items-center gap-2 text-xs text-gray-500">
        <span>待复习 {summary.count} 项</span>
        <span className="text-gray-300">·</span>
        <span>预计 {summary.totalMinutes} 分钟</span>
      </div>

      {/* Empty state for filtered results */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-4 py-16 text-gray-400">
          <CuteIcon name="checkCircle" size={38} className="text-emerald-400" />
          <p className="text-sm">当前标签下没有待复习项</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((item, index) => (
            <ReviewQueueItem
              key={item.id ?? index}
              item={item}
              onAction={() => onItemAction?.(item)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
