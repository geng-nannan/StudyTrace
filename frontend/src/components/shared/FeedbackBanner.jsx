/**
 * FeedbackBanner — 成功 / 失败 / 提示反馈条（ST-P1-06）。
 *
 * 盘点发现页面上至少有 5 种写法的行内反馈：绿底绿字、绿底浅绿字、
 * 带图标 / 不带图标、圆角 lg / xl / 2xl 混用。这里统一形状，
 * 并强制带上图标与文案前缀 —— 错误不能只靠颜色区分（ST-P1-05 的同一原则）。
 */
import CuteIcon from '../CuteIcon.jsx'

const TONE = {
  success: {
    box: 'bg-emerald-50 border-emerald-200 text-emerald-800',
    icon: 'checkCircle',
    prefix: '成功：',
  },
  error: {
    box: 'bg-rose-50 border-rose-200 text-rose-800',
    icon: 'warning',
    prefix: '错误：',
  },
  warning: {
    box: 'bg-amber-50 border-amber-200 text-amber-900',
    icon: 'warning',
    prefix: '注意：',
  },
  info: {
    box: 'bg-sky-50 border-sky-200 text-sky-800',
    icon: 'insight',
    prefix: '提示：',
  },
}

/**
 * @param {Object} props
 * @param {'success'|'error'|'warning'|'info'} [props.tone]
 * @param {string} [props.title]    - 可选标题
 * @param {string} [props.message]  - 正文
 * @param {boolean} [props.prefix]  - 是否在正文前加类型前缀（默认 false，title 已带语义时可关）
 * @param {React.ReactNode} [props.children] - 标题下方的补充内容（明细列表等），
 *   用于替代此前页面里手写的「绿底 div + emoji + 列表」。
 */
export default function FeedbackBanner({ tone = 'info', title, message, prefix = false, className = '', onDismiss, children }) {
  const config = TONE[tone] || TONE.info
  const role = tone === 'error' ? 'alert' : 'status'
  return (
    <div role={role} className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${config.box} ${className}`}>
      <CuteIcon name={config.icon} size={16} className="mt-0.5 flex-shrink-0" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-medium">{title}</p>}
        {message && (
          <p className={`${title ? 'mt-0.5 text-xs' : ''} break-words`}>
            {prefix && <span className="font-medium">{config.prefix}</span>}
            {message}
          </p>
        )}
        {children && <div className={title ? 'mt-1' : ''}>{children}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="关闭提示"
          className="tap-target flex-shrink-0 opacity-70 hover:opacity-100"
        >
          ✕
        </button>
      )}
    </div>
  )
}
