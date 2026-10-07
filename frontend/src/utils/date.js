/**
 * 日期工具
 * 统一的日期计算函数
 */

/** 获取给定日期所在周的周一（返回 ISO 日期字符串 YYYY-MM-DD） */
export function getMonday(date = new Date()) {
  const d = typeof date === 'string' ? parseLocalDate(date) : new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  return toLocalDateKey(d)
}

/** 获取给定日期所在周的周一（返回 Date 对象，时间归零） */
export function getMondayDate(date) {
  const d = typeof date === 'string' ? parseLocalDate(date) : new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  d.setHours(0, 0, 0, 0)
  return d
}

/** 获取当前周日期范围 [周一日期, 周日日期]（ISO 字符串） */
export function getWeekRange(date = new Date()) {
  const monday = getMonday(date)
  const sun = parseLocalDate(monday)
  sun.setDate(sun.getDate() + 6)
  return [monday, toLocalDateKey(sun)]
}

/** 获取周一至周日 7 天日期列表（ISO 字符串数组） */
export function getWeekDateList(weekStart) {
  const dates = []
  const start = parseLocalDate(weekStart)
  for (let i = 0; i < 7; i++) {
    const d = new Date(start)
    d.setDate(d.getDate() + i)
    dates.push(toLocalDateKey(d))
  }
  return dates
}

/** 格式化当前设备所在时区的日历日期，避免 UTC 日界前后错一天。 */
export function toLocalDateKey(value = new Date()) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** 把 YYYY-MM-DD 当作本地日历日解析；带时间的字符串按其偏移解析。 */
export function parseLocalDate(value) {
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  }
  return new Date(value)
}

/** 本地日历日的半开区间，适合按时间戳查询当天记录。 */
export function getLocalDayRange(value = new Date()) {
  const start = value instanceof Date ? new Date(value) : parseLocalDate(value)
  start.setHours(0, 0, 0, 0)
  const end = new Date(start)
  end.setDate(end.getDate() + 1)
  return [start, end]
}
