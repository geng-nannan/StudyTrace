/**
 * 日期工具
 * 统一的日期计算函数
 */

/** 获取给定日期所在周的周一（返回 ISO 日期字符串 YYYY-MM-DD） */
export function getMonday(date = new Date()) {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  return d.toISOString().split('T')[0]
}

/** 获取给定日期所在周的周一（返回 Date 对象，时间归零） */
export function getMondayDate(date) {
  const d = new Date(date)
  const day = d.getDay()
  const diff = d.getDate() - day + (day === 0 ? -6 : 1)
  d.setDate(diff)
  d.setHours(0, 0, 0, 0)
  return d
}

/** 获取当前周日期范围 [周一日期, 周日日期]（ISO 字符串） */
export function getWeekRange(date = new Date()) {
  const monday = getMonday(date)
  const sun = new Date(monday)
  sun.setDate(sun.getDate() + 6)
  return [monday, sun.toISOString().split('T')[0]]
}

/** 获取周一至周日 7 天日期列表（ISO 字符串数组） */
export function getWeekDateList(weekStart) {
  const dates = []
  const start = new Date(weekStart + 'T00:00:00')
  for (let i = 0; i < 7; i++) {
    const d = new Date(start)
    d.setDate(d.getDate() + i)
    dates.push(d.toISOString().split('T')[0])
  }
  return dates
}
