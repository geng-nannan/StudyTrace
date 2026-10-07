import { describe, expect, it } from 'vitest'
import { getLocalDayRange, getMonday, getWeekDateList, parseLocalDate, toLocalDateKey } from '../../utils/date.js'

describe('本地日历日期工具', () => {
  it('将日期字符串解析为本地日历日，而不是 UTC 日期', () => {
    const date = parseLocalDate('2026-09-30')
    expect(date.getFullYear()).toBe(2026)
    expect(date.getMonth()).toBe(8)
    expect(date.getDate()).toBe(30)
    expect(toLocalDateKey(date)).toBe('2026-09-30')
  })

  it('本地日期范围以本地午夜开始，并跨到下一个日历日', () => {
    const [start, end] = getLocalDayRange('2026-09-30')
    expect(start.getHours()).toBe(0)
    expect(start.getMinutes()).toBe(0)
    expect(toLocalDateKey(start)).toBe('2026-09-30')
    expect(toLocalDateKey(new Date(end.getTime() - 1))).toBe('2026-09-30')
    expect(toLocalDateKey(end)).toBe('2026-10-01')
  })

  it('周起始与日期列表保持本地年月日', () => {
    expect(getMonday('2026-09-30')).toBe('2026-09-28')
    expect(getWeekDateList('2026-09-28')).toEqual([
      '2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02', '2026-10-03', '2026-10-04',
    ])
  })
})
