import { useMemo } from 'react'
import { useApplePress } from '../../utils/applePress.js'
import CuteIcon from '../CuteIcon.jsx'

const TYPE_ICONS = {
  flashcard: 'book',
  wrongAnswer: 'warning',
  weakKnowledge: 'brain',
  plannerTask: 'clipboard',
  exam: 'calendar',
  staleKnowledge: 'refresh',
}

// Labels instead of P1/P2/P3
const PRIORITY_LABELS = {
  1: { label: '建议优先', color: 'bg-red-100 text-red-700 border-red-200' },
  2: { label: '今天完成', color: 'bg-orange-100 text-orange-700 border-orange-200' },
  3: { label: '可以稍后', color: 'bg-gray-100 text-gray-600 border-gray-200' },
  4: { label: '可以稍后', color: 'bg-gray-50 text-gray-400 border-gray-100' },
  5: { label: '可以稍后', color: 'bg-gray-50 text-gray-400 border-gray-100' },
}

export default function ReviewQueueItem({ item, onAction }) {
  const actionPress = useApplePress({ spring: true })

  const typeIcon = useMemo(() => TYPE_ICONS[item.type] || 'help', [item.type])
  const priorityMeta = useMemo(() => PRIORITY_LABELS[item.priority] || PRIORITY_LABELS[3], [item.priority])

  return (
    <div className="flex items-center gap-3 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-black/5">
      {/* Type icon */}
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-lg">
        <CuteIcon name={typeIcon} size={21} className="text-primary" />
      </span>

      {/* Content */}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-gray-800">{item.title}</span>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none border ${priorityMeta.color}`}>
            {priorityMeta.label}
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs text-gray-500">
          <span>{item.priorityLabel}</span>
          {item.estimatedMinutes != null && (
            <>
              <span className="text-gray-300">·</span>
              <span>{item.estimatedMinutes} 分钟</span>
            </>
          )}
        </div>
      </div>

      {/* Action button only (skip is hidden unless explicitly needed) */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 active:bg-blue-800"
          style={actionPress.style}
          {...actionPress.handlers}
          onClick={onAction}
        >
          去复习
        </button>
      </div>
    </div>
  )
}
