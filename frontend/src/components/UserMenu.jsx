/**
 * UserMenu — 侧边栏用户菜单
 *
 * 固定顺序：学习进展 / 使用帮助 / 导出备份 / 导入备份 / 设置 / 登录退出
 */
import { useRef } from 'react'
// 按图标子路径导入（桶导入冷加载 ≈900ms，见 pages/Dashboard.jsx 同处说明）
import { Gear } from '@phosphor-icons/react/dist/icons/Gear'
import { Cloud } from '@phosphor-icons/react/dist/icons/Cloud'
import { SignOut } from '@phosphor-icons/react/dist/icons/SignOut'
import { ChartLineUp } from '@phosphor-icons/react/dist/icons/ChartLineUp'
import { FloppyDisk } from '@phosphor-icons/react/dist/icons/FloppyDisk'
import { FolderOpen } from '@phosphor-icons/react/dist/icons/FolderOpen'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useApplePress } from '../utils/applePress.js'
import { useToast } from './ToastProvider.jsx'
import { isOnline } from '../lib/supabase.js'
import HelpMenu from './guidance/HelpMenu.jsx'
import { describeAccount } from './accountStatus.js'

export default function UserMenu() {
  const navigate = useNavigate()
  const toast = useToast()
  const supabaseUser = useStore((s) => s.supabaseUser)
  const syncStatus = useStore((s) => s.syncStatus)
  const lastSyncAt = useStore((s) => s.lastSyncAt)
  const signOut = useStore((s) => s.signOut)
  const exportAllData = useStore((s) => s.exportAllData)
  const prepareDataExport = useStore((s) => s.prepareDataExport)
  const importAllData = useStore((s) => s.importAllData)
  const fileInputRef = useRef(null)

  const loginBtn = useApplePress()
  const logoutBtn = useApplePress()

  const handleLogout = async () => {
    await signOut()
  }

  const handleLogin = () => {
    navigate('/auth')
  }

  const handleExport = async () => {
    try {
      await prepareDataExport()
      const data = await exportAllData()
      const blob = new Blob([data], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `StudyTrace备份_${new Date().toISOString().split('T')[0]}.json`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('数据已导出')
    } catch (error) {
      console.error('[UserMenu] 导出失败:', error)
      toast.error('导出失败，请重试')
    }
  }

  const handleImport = (e) => {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async (ev) => {
      // 必须 await：导入要先真的写进 IndexedDB 才算成功（ST-AUD-002）
      const result = await importAllData(ev.target.result)
      if (result.success) {
        toast.success('数据导入成功！页面将刷新。')
        setTimeout(() => window.location.reload(), 800)
      } else {
        toast.error('导入失败：' + result.error)
      }
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  // ST-P1-04b：文案与色点统一来自 accountStatus，移动端账户区读同一份
  const account = describeAccount({ supabaseUser, syncStatus, lastSyncAt })

  // ─── 通用菜单项（登录/未登录都显示） ───

  const commonItems = (
    <>
      {/* 1. 学习进展 */}
      <button
        onClick={() => navigate('/analytics')}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
      >
        <ChartLineUp size={18} weight="bold" />
        <span>学习进展</span>
      </button>
      {/* 2. 使用帮助 */}
      <HelpMenu />
      {/* 3. 导出备份 */}
      <button
        onClick={handleExport}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
        title="导出所有数据为 JSON"
      >
        <FloppyDisk size={18} weight="bold" />
        <span>导出备份</span>
      </button>
      {/* 4. 导入备份 */}
      <button
        onClick={() => fileInputRef.current?.click()}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
        title="从 JSON 文件导入数据"
      >
        <FolderOpen size={18} weight="bold" />
        <span>导入备份</span>
      </button>
      <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImport} />
    </>
  )

  // 已登录状态
  if (account.signedIn) {
    const avatarLetter = account.title.charAt(0).toUpperCase() || 'U'

    return (
      <div className="space-y-1">
        {/* 用户信息 */}
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-bold flex-shrink-0">
            {avatarLetter}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-gray-700 truncate">
              {account.title}
            </p>
            <div className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full ${account.dot}`} />
              <span className="text-xs text-gray-400">
                {account.detail}
                {account.lastSync && (
                  <> · {account.lastSync}</>
                )}
              </span>
            </div>
          </div>
        </div>

        {commonItems}

        {/* 5. 设置 */}
        <button
          onClick={() => navigate('/settings')}
          className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
        >
          <Gear size={18} weight="bold" />
          <span>设置</span>
        </button>
        {/* 6. 退出 */}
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
    <div className="space-y-1">
      {commonItems}
      <button
        onClick={() => navigate('/settings')}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
      >
        <Gear size={18} weight="bold" />
        <span>设置</span>
      </button>
      <button
        onClick={handleLogin}
        {...loginBtn.handlers}
        style={loginBtn.style}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
      >
        <Cloud size={18} weight="bold" className="shrink-0" />
        <span className="whitespace-nowrap">登录以同步学习统计</span>
        <span className="ml-auto shrink-0 whitespace-nowrap text-xs text-gray-400">
          {isOnline() ? '在线' : '离线'}
        </span>
      </button>
    </div>
  )
}
