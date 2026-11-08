/**
 * InlineEmptyState — 卡片/区块内的「没有数据」提示（ST-P1-06）。
 *
 * 和 GuidedEmptyState 的分工：
 *  - GuidedEmptyState：整页没有任何内容，需要引导用户下一步做什么。
 *  - InlineEmptyState：页面其它部分有数据、只有这一块为空，不需要引导动作。
 *
 * 之所以抽出来：盘点发现至少有 4 处各写各的「暂无数据」，
 * 字号（text-sm / text-xs）、颜色（gray-400 / gray-500）、内边距全都不一致。
 */
import CuteIcon from '../CuteIcon.jsx'

export default function InlineEmptyState({ text = '暂无数据', icon, hint, className = '' }) {
  return (
    <div className={`flex flex-col items-center justify-center gap-1 py-6 text-center ${className}`}>
      {icon && <CuteIcon name={icon} size={22} className="st-text-muted" />}
      <p className="text-sm st-text-muted">{text}</p>
      {hint && <p className="text-xs st-text-subtle">{hint}</p>}
    </div>
  )
}
