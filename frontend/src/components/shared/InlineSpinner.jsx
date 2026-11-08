/**
 * InlineSpinner — 按钮/区块内的加载指示（ST-P1-06）。
 *
 * 盘点发现 Planner 与 ScanModal 各自手写 animate-spin 圆圈，
 * 边框粗细、颜色、尺寸互不相同。统一到这里。
 *
 * 尺寸对齐 --st-control-h-*；颜色跟随当前文字色（currentColor），
 * 所以放在主按钮里就是白色转圈，放在浅色卡片里就是灰色转圈。
 */
export default function InlineSpinner({ size = 'md', className = '', label = '加载中' }) {
  const sizeMap = {
    sm: 'w-3.5 h-3.5 border-2',
    md: 'w-5 h-5 border-2',
    lg: 'w-8 h-8 border-[3px]',
  }
  return (
    <span
      role="status"
      aria-label={label}
      className={`inline-block rounded-full border-current border-t-transparent animate-spin ${sizeMap[size] || sizeMap.md} ${className}`}
    />
  )
}
