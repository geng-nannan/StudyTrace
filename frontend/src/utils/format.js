/**
 * 格式化工具
 * 统一的时间、数字等格式化函数
 */

/** 秒数 → MM:SS */
export function formatTime(seconds) {
  if (seconds == null) return '—'
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
}

/** 秒数 → M 分 S 秒（中文） */
export function formatTimeChinese(seconds) {
  if (seconds == null) return '—'
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}分${s}秒`
}

/** ISO 日期字符串 → YYYY-MM-DD */
export function formatDate(isoString) {
  if (!isoString) return ''
  const d = new Date(isoString)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

/** ISO 日期字符串 → M/D */
export function formatDateShort(isoString) {
  if (!isoString) return ''
  const d = new Date(isoString + 'T00:00:00')
  return `${d.getMonth() + 1}/${d.getDate()}`
}

/** ISO 日期字符串 → M/D HH:MM */
export function formatDateTime(isoString) {
  if (!isoString) return ''
  const d = new Date(isoString)
  const month = d.getMonth() + 1
  const day = d.getDate()
  const hours = String(d.getHours()).padStart(2, '0')
  const mins = String(d.getMinutes()).padStart(2, '0')
  return `${month}/${day} ${hours}:${mins}`
}
