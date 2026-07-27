/**
 * GuidedEmptyState — 引导式空状态
 *
 * 数据为空时展示具体操作指引，而非简单的"暂无数据"。
 */
export default function GuidedEmptyState({
  icon,
  title,
  description,
  primaryAction,
  secondaryAction,
  exampleText,
}) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-6 text-center">
      {icon && (
        <div className="mb-4 text-gray-300">
          {icon}
        </div>
      )}
      <h3 className="text-lg font-semibold text-gray-700 mb-1">{title}</h3>
      <p className="text-sm text-gray-500 mb-2 max-w-md">{description}</p>
      {exampleText && (
        <p className="text-xs text-gray-400 mb-6 italic">{exampleText}</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {primaryAction && (
          <button
            onClick={primaryAction.onClick}
            className="px-4 py-2 bg-primary text-white rounded-lg text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            {primaryAction.label}
          </button>
        )}
        {secondaryAction && (
          <button
            onClick={secondaryAction.onClick}
            className="px-4 py-2 text-gray-600 border border-gray-200 rounded-lg text-sm hover:bg-gray-50 transition-colors"
          >
            {secondaryAction.label}
          </button>
        )}
      </div>
    </div>
  )
}
