/**
 * 登录回跳的开放重定向防护（ST-AUD-014）
 *
 * 对应前端依赖告警的可达项：react-router 的开放重定向公告在
 * `Auth.jsx` 的 `returnTo` 参数上有现成汇聚点——登录态一旦成立就 navigate(returnTo)。
 * 这里只放行站内相对路径。
 */
import { describe, it, expect } from 'vitest'
import { safeReturnTo } from '../../utils/safeReturnTo.js'

describe('safeReturnTo', () => {
  it('放行站内相对路径', () => {
    expect(safeReturnTo('/notes')).toBe('/notes')
    expect(safeReturnTo('/wrong-answers?capture=scan')).toBe('/wrong-answers?capture=scan')
    expect(safeReturnTo('/notes/abc#section')).toBe('/notes/abc#section')
  })

  it('拦截协议相对、绝对地址与伪协议', () => {
    const bad = [
      '//evil.com',
      '///evil.com',
      'https://evil.com',
      'http://evil.com/x',
      '/\\evil.com',
      '\\\\evil.com',
      'javascript:alert(1)',
      'data:text/html,<script>x</script>',
      'notes', // 非绝对路径
    ]
    for (const value of bad) {
      expect(safeReturnTo(value), `${value} 应被拦截`).toBe('/dashboard')
    }
  })

  it('空值与非法类型回退到默认页（可自定义）', () => {
    expect(safeReturnTo(null)).toBe('/dashboard')
    expect(safeReturnTo(undefined)).toBe('/dashboard')
    expect(safeReturnTo('')).toBe('/dashboard')
    expect(safeReturnTo(123)).toBe('/dashboard')
    expect(safeReturnTo(null, '/notes')).toBe('/notes')
  })
})
