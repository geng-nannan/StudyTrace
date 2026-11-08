/**
 * PageGuide — 页面引导浮层
 *
 * 首次进入页面时展示，说明页面的作用和推荐操作。
 * 不遮挡全屏，内联在当前页面内容上方。
 * 可在 HelpMenu 中重新打开。
 */
import { useState } from 'react'
import { Lightbulb } from '@phosphor-icons/react/dist/icons/Lightbulb'
import { X } from '@phosphor-icons/react/dist/icons/X'

export default function PageGuide({ title, description, steps, onDismiss }) {
  const [dismissed, setDismissed] = useState(false)

  if (dismissed) return null

  return (
    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl border border-blue-200 p-5 mb-6">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Lightbulb size={20} weight="fill" className="text-amber-500 mt-0.5 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-gray-800 mb-1">{title}</h3>
            <p className="text-xs text-gray-600 mb-3 max-w-lg">{description}</p>
            <ol className="space-y-1.5 mb-3">
              {steps.map((step, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-gray-600">
                  <span className="w-4 h-4 rounded-full bg-primary/10 text-primary flex items-center justify-center text-[10px] font-bold shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <div className="flex items-center gap-3">
              <button
                onClick={() => { setDismissed(true); onDismiss?.() }}
                className="px-4 py-2 bg-primary text-white rounded-lg text-xs font-medium hover:bg-primary/90 transition-colors"
              >
                知道了
              </button>
              <span className="text-[10px] text-gray-400">以后可从帮助菜单重新查看</span>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => { setDismissed(true); onDismiss?.() }}
          aria-label="关闭页面引导"
          className="text-gray-300 hover:text-gray-500 transition-colors shrink-0 min-h-[24px] min-w-[24px]"
        >
          <X size={16} weight="bold" />
        </button>
      </div>
    </div>
  )
}
