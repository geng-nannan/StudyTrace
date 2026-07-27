/**
 * WhyRecommended — 复习推荐理由
 *
 * 默认显示简短原因，点击"为什么？"后展开详细解释。
 */
import { useState } from 'react'

const DEFAULT_REASONS = {
  overdue: (days) => `已逾期 ${days} 天`,
  recentMistakes: () => '最近连续答错',
  examSoon: (days) => `距离考试还有 ${days} 天`,
  staleKnowledge: () => '该知识点较久未复习',
  lowMastery: () => '该知识点掌握度偏低',
  dueToday: () => '今日到期',
  planned: () => '计划任务待完成',
}

export function formatReason(key, ...args) {
  const fn = DEFAULT_REASONS[key]
  return fn ? fn(...args) : key
}

export default function WhyRecommended({ reasonKey, reasonArgs = [], detail }) {
  const [expanded, setExpanded] = useState(false)
  const shortLabel = formatReason(reasonKey, ...reasonArgs)

  return (
    <span className="inline-flex items-center gap-1">
      <span className="text-xs text-gray-500">{shortLabel}</span>
      {detail && (
        <>
          <button
            onClick={(e) => { e.stopPropagation(); setExpanded(!expanded) }}
            className="text-xs text-primary hover:underline ml-0.5"
          >
            {expanded ? '收起' : '为什么？'}
          </button>
          {expanded && (
            <span className="text-xs text-gray-400 ml-1">{detail}</span>
          )}
        </>
      )}
    </span>
  )
}
