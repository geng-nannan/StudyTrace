/**
 * UserMenu — 侧边栏用户菜单
 * 登录状态：显示头像 + 邮箱 + 同步状态 + 退出
 * 未登录：显示登录按钮
 */
import { User, Gear, Cloud, SignOut, FloppyDisk } from '@phosphor-icons/react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useApplePress } from '../utils/applePress.js'
import { isOnline } from '../lib/supabase.js'
import HelpMenu from './guidance/HelpMenu.jsx'

export default function UserMenu() {
  const navigate = useNavigate()
  const supabaseUser = useStore((s) => s.supabaseUser)
  const syncStatus = useStore((s) => s.syncStatus)
  const lastSyncAt = useStore((s) => s.lastSyncAt)
  const signOut = useStore((s) => s.signOut)

  const loginBtn = useApplePress()
  const logoutBtn = useApplePress()

  const handleLogout = async () => {
    await signOut()
  }

  const handleLogin = () => {
    navigate('/auth')
  }

  const syncDotColors = {
    idle: 'bg-green-400',
    syncing: 'bg-yellow-400 animate-pulse',
    error: 'bg-red-400',
    offline: 'bg-gray-300',
  }

  const syncLabels = {
    idle: '学习统计已同步',
    syncing: '正在同步学习统计',
    error: '学习统计同步失败',
    offline: '离线',
  }

  // 已登录状态
  if (supabaseUser) {
    const avatarLetter = supabaseUser.email?.charAt(0).toUpperCase() || 'U'

    return (
      <div className="space-y-2">
        {/* 用户信息 */}
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-bold flex-shrink-0">
            {avatarLetter}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-700 truncate">
              {supabaseUser.email}
            </p>
            <div className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${syncDotColors[syncStatus] || syncDotColors.offline}`} />
              <span className="text-xs text-gray-400">
                {syncLabels[syncStatus] || syncLabels.offline}
                {lastSyncAt && syncStatus === 'idle' && (
                  <> · {formatSyncTime(lastSyncAt)}</>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* 设置 */}
        <button
          onClick={() => navigate('/settings')}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
        >
          <Gear size={18} weight="bold" />
          <span>设置</span>
        </button>
        {/* 使用帮助 */}
        <HelpMenu />
        {/* 数据备份 */}
        <button
          onClick={() => navigate('/settings?tab=data')}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
        >
          <FloppyDisk size={18} weight="bold" />
          <span>数据备份</span>
        </button>
        {/* 退出 */}
        <button
          onClick={handleLogout}
          {...logoutBtn.handlers}
          style={logoutBtn.style}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
        >
          <SignOut size={18} weight="bold" />
          <span>退出登录</span>
        </button>
      </div>
    )
  }

  // 未登录状态
  return (
    <button
      onClick={handleLogin}
      {...loginBtn.handlers}
      style={loginBtn.style}
      className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
    >
      <Cloud size={18} weight="bold" />
      <span>登录以同步学习统计</span>
      <span className="ml-auto text-xs text-gray-400">
        {isOnline() ? '在线' : '离线'}
      </span>
    </button>
  )
}

/** 格式化同步时间 */
function formatSyncTime(isoStr) {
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
