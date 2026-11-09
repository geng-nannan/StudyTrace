/**
 * NextStepBanner — 下一步行动引导条
 *
 * 用于首次操作后或关键动作完成后引导用户执行后续步骤。
 */
import { useState } from 'react'
import { X } from '@phosphor-icons/react/dist/icons/X'

export default function NextStepBanner({
  title,
  description,
  primaryAction,
  secondaryAction,
  dismissible = true,
  onDismiss,
}) {
  const [dismissed, setDismissed] = useState(false)

  if (dismissed) return null

  const handleDismiss = () => {
    setDismissed(true)
    onDismiss?.()
  }

  return (
    <div className="relative bg-gradient-to-r from-green-50 to-emerald-50 rounded-xl border border-green-200 p-5 mb-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-green-800">{title}</p>
          {description && (
            <p className="text-xs text-green-600 mt-0.5">{description}</p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {secondaryAction && (
            <button
              onClick={secondaryAction.onClick}
              className="px-3 py-1.5 text-xs text-green-700 border border-green-300 rounded-lg hover:bg-green-100 transition-colors"
            >
              {secondaryAction.label}
            </button>
          )}
          {primaryAction && (
            <button
              onClick={primaryAction.onClick}
              className="px-4 py-1.5 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700 transition-colors"
            >
              {primaryAction.label}
            </button>
          )}
        </div>
      </div>
      {dismissible && (
        <button
          onClick={handleDismiss}
          className="absolute top-2 right-2 text-green-400 hover:text-green-600 transition-colors"
          aria-label="关闭"
        >
          <X size={14} weight="bold" />
        </button>
      )}
    </div>
  )
}
