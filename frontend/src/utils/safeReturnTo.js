/**
 * 登录回跳路径白名单（ST-AUD-014）
 *
 * 背景：`Auth.jsx` 会把 URL 参数 `returnTo` 直接交给 `navigate()`，
 * 与 react-router 的两条开放重定向公告（GHSA-jjmj-jmhj-qwj2、GHSA-wrjc-x8rr-h8h6）
 * 的触发条件吻合——攻击者可构造 `/auth?returnTo=//evil.com` 把用户在登录后带走。
 *
 * 规则：只放行**站内相对路径**，其余一律回退到 fallback。
 * 拦截协议相对（`//host`）、绝对 URL（含反斜杠变体 `/\host`、`\\host`）与伪协议（`javascript:`、`data:`）。
 */
export function safeReturnTo(raw, fallback = '/dashboard') {
  if (typeof raw !== 'string') return fallback
  const value = raw.trim()
  if (value.length === 0) return fallback
  if (!value.startsWith('/')) return fallback
  if (value.startsWith('//')) return fallback
  if (value.includes('\\')) return fallback
  // 兜底：控制字符（含 \t \n）可能被浏览器在解析时忽略，从而拼出 `//host`
  // eslint-disable-next-line no-control-regex -- 检测控制字符本身就是这段的目的
  if (/[\u0000-\u001f\u007f]/.test(value)) return fallback
  return value
}
