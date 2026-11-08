/**
 * 账户与云同步状态的唯一来源（ST-P1-04b）
 *
 * 桌面侧边栏的 UserMenu 与移动端「更多」面板的账户区都从这里读文案与色点。
 * 之前 syncLabels / syncDotColors / formatSyncTime 是 UserMenu 里的局部常量，
 * 移动端要用只能复制一份，两处必然漂移（改了一边另一边还是旧文案）。
 *
 * 只做「显示」，不含任何同步能力或产品规则变更。
 */

/** 云同步状态 → 中文文案 */
export const SYNC_STATUS_LABELS = Object.freeze({
  idle: '学习统计已同步',
  syncing: '正在同步学习统计',
  error: '学习统计同步失败',
  offline: '离线',
})

/** 云同步状态 → 圆点配色（Tailwind class） */
export const SYNC_STATUS_DOTS = Object.freeze({
  idle: 'bg-green-400',
  syncing: 'bg-yellow-400 animate-pulse',
  error: 'bg-red-400',
  offline: 'bg-gray-300',
})

/** 取某个同步状态的文案，未知状态按离线处理 */
export function syncLabel(status) {
  return SYNC_STATUS_LABELS[status] || SYNC_STATUS_LABELS.offline
}

/** 取某个同步状态的色点，未知状态按离线处理 */
export function syncDot(status) {
  return SYNC_STATUS_DOTS[status] || SYNC_STATUS_DOTS.offline
}

/**
 * 把 ISO 时间格式化成「刚刚 / N 分钟前 / N 小时前 / 日期」
 * @param {string|null|undefined} isoStr
 * @returns {string}
 */
export function formatSyncTime(isoStr) {
  if (!isoStr) return ''
  const now = new Date()
  const synced = new Date(isoStr)
  const diffMin = Math.round((now - synced) / 60000)

  if (diffMin < 1) return '刚刚'
  if (diffMin < 60) return `${diffMin}分钟前`
  const diffHour = Math.round(diffMin / 60)
  if (diffHour < 24) return `${diffHour}小时前`
  return synced.toLocaleDateString('zh-CN')
}

/**
 * 账户区的显示模型
 *
 * @param {{ supabaseUser?: { email?: string } | null, syncStatus?: string, lastSyncAt?: string | null }} input
 * @returns {{ signedIn: boolean, title: string, detail: string, syncStatus: string, dot: string, lastSync: string }}
 */
export function describeAccount({ supabaseUser = null, syncStatus = 'idle', lastSyncAt = null } = {}) {
  if (supabaseUser && supabaseUser.email) {
    return {
      signedIn: true,
      title: supabaseUser.email,
      detail: syncLabel(syncStatus),
      syncStatus,
      dot: syncDot(syncStatus),
      lastSync: syncStatus === 'idle' ? formatSyncTime(lastSyncAt) : '',
    }
  }

  return {
    signedIn: false,
    title: '本地模式',
    detail: '学习内容保存在当前设备',
    syncStatus: 'offline',
    dot: syncDot('offline'),
    lastSync: '',
  }
}

export default {
  SYNC_STATUS_LABELS,
  SYNC_STATUS_DOTS,
  syncLabel,
  syncDot,
  formatSyncTime,
  describeAccount,
}
