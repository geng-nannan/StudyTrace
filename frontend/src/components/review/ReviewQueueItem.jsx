import { useMemo } from 'react'
import { useApplePress } from '../../utils/applePress.js'

const TYPE_ICONS = {
  flashcard: '🎃',
  wrongAnswer: '❌',
  weakKnowledge: '🧠',
  plannerTask: '📋',
  exam: '📅',
  staleKnowledge: '🔄',
}

const PRIORITY_COLORS = {
  1: 'bg-red-500 text-white',
  2: 'bg-orange-500 text-white',
  3: 'bg-blue-500 text-white',
  4: 'bg-gray-400 text-white',
  5: 'bg-gray-200 text-gray-500',
}

export default function ReviewQueueItem({ item, onAction, onSkip }) {
  const actionPress = useApplePress({ spring: true })
  const skipPress = useApplePress({ scale: 0.88 })

  const typeIcon = useMemo(() => TYPE_ICONS[item.type] || '❓', [item.type])
  const priorityClass = useMemo(() => PRIORITY_COLORS[item.priority] || PRIORITY_COLORS[4], [item.priority])

  return (
    <div className="flex items-center gap-3 rounded-xl bg-white px-4 py-3 shadow-sm ring-1 ring-black/5">
      {/* Type icon */}
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-lg">
        {typeIcon}
      </span>

      {/* Content */}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-medium text-gray-800">{item.title}</span>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none ${priorityClass}`}>
            P{item.priority}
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

      {/* Actions */}
      <div className="flex shrink-0 items-center gap-2">
        <button
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-700 active:bg-blue-800"
          style={actionPress.style}
          {...actionPress.handlers}
          onClick={onAction}
        >
          去复习
        </button>
        <button
          className="rounded-lg bg-gray-100 px-3 py-1.5 text-xs font-medium text-gray-500 transition-colors hover:bg-gray-200 active:bg-gray-300"
          style={skipPress.style}
          {...skipPress.handlers}
          onClick={onSkip}
        >
          跳过
        </button>
      </div>
    </div>
  )
}
