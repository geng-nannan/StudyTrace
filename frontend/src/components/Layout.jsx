import { useState, useRef, useEffect } from 'react'
import { useModalA11y } from '../hooks/useModalA11y.js'
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useToast } from './ToastProvider.jsx'
import KeyboardShortcuts from './KeyboardShortcuts.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import AiAssistant from './ai/AiAssistant.jsx'
import UserMenu from './UserMenu.jsx'
import CuteIcon from './CuteIcon.jsx'
// 按图标子路径导入：Layout 是应用外壳，每个页面都会经过它；
// 从图标桶导入等于给全站每个页面都加上 7000+ 图标的编译成本（本机实测 ≈744ms）。
import { MagnifyingGlass } from '@phosphor-icons/react/dist/icons/MagnifyingGlass'
import { Keyboard as KeyboardIcon } from '@phosphor-icons/react/dist/icons/Keyboard'
import { FloppyDisk } from '@phosphor-icons/react/dist/icons/FloppyDisk'
import { FolderOpen } from '@phosphor-icons/react/dist/icons/FolderOpen'
import { Question } from '@phosphor-icons/react/dist/icons/Question'
import { X } from '@phosphor-icons/react/dist/icons/X'
import { DotsThree } from '@phosphor-icons/react/dist/icons/DotsThree'
import { User } from '@phosphor-icons/react/dist/icons/User'
import { SignOut } from '@phosphor-icons/react/dist/icons/SignOut'
import { Cloud } from '@phosphor-icons/react/dist/icons/Cloud'
import { PRODUCT } from '../config/product.js'
import { describeAccount } from './accountStatus.js'
import { APP_VERSION_LABEL } from '../config/version.js'
import { NAV_ITEMS as navItems, MOBILE_NAV, MORE_NAV_SECTIONS, isNavItemActive, isMoreNavActive } from './navigation.js'

const ICON_PROPS = { size: 20, weight: 'bold' }

export default function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const globalSearch = useStore((s) => s.globalSearch)
  const recentlyDeleted = useStore((s) => s.recentlyDeleted)
  const undoDelete = useStore((s) => s.undoDelete)
  const dismissUndo = useStore((s) => s.dismissUndo)
  const showNotifications = useStore((s) => s.showNotifications)
  const getTodayGoalProgress = useStore((s) => s.getTodayGoalProgress)
  const getTodayStudyMinutes = useStore((s) => s.getTodayStudyMinutes)
  const loadAllDataFromDB = useStore((s) => s.loadAllDataFromDB)
  const loadGraphFromDB = useStore((s) => s.loadGraphFromDB)
  const graphLoadStatus = useStore((s) => s.graphLoadStatus)
  const graphLoadWarning = useStore((s) => s.graphLoadWarning)

  // 应用启动：加载 IndexedDB 数据（仅当状态为 idle 时执行一次）
  const dataLoadStatus = useStore((s) => s.dataLoadStatus)
  useEffect(() => {
    if (loadAllDataFromDB && dataLoadStatus === 'idle') {
      loadAllDataFromDB()
    }
  }, [loadAllDataFromDB, dataLoadStatus])

  // 学习提醒通知（首次加载时检查，之后每小时检查一次）
  useEffect(() => {
    if (!showNotifications || !('Notification' in window) || Notification.permission !== 'granted') return

    const checkAndNotify = () => {
      const progress = getTodayGoalProgress()
      const minutes = getTodayStudyMinutes()
      const hour = new Date().getHours()

      if (hour < 9 || hour > 21) return

      if (minutes === 0 && hour < 12) {
        const notif = new Notification('📚 StudyTrace 学习提醒', {
          body: '早上好！今天还没有开始学习哦，快来复习一下闪卡吧~',
          icon: '/favicon.svg',
          tag: 'studytrace-morning',
        })
        setTimeout(() => notif.close(), 8000)
        return
      }

      const incomplete = []
      if (progress.review.current < progress.review.target) incomplete.push(`复习 (${progress.review.current}/${progress.review.target})`)
      if (progress.note.current < progress.note.target) incomplete.push(`笔记 (${progress.note.current}/${progress.note.target})`)
      if (progress.newCards.current < progress.newCards.target) incomplete.push(`新闪卡 (${progress.newCards.current}/${progress.newCards.target})`)

      if (incomplete.length > 0 && hour >= 15) {
        const notif = new Notification('🎯 今日目标尚未完成', {
          body: `还有 ${incomplete.join('、')} 未达成，加油！`,
          icon: '/favicon.svg',
          tag: 'studytrace-goals',
        })
        setTimeout(() => notif.close(), 8000)
      }
    }

    const initTimer = setTimeout(checkAndNotify, 10000)
    const interval = setInterval(checkAndNotify, 3600000)

    return () => {
      clearTimeout(initTimer)
      clearInterval(interval)
    }
  }, [showNotifications, getTodayGoalProgress, getTodayStudyMinutes])

  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const searchTimerRef = useRef(null)
  const [searchResults, setSearchResults] = useState(null)
  const searchRef = useRef(null)
  const [confirmState, setConfirmState] = useState(null)
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchLoadError, setSearchLoadError] = useState('')
  const [searchDataReady, setSearchDataReady] = useState(false)

  const openSearch = async () => {
    setSearchOpen(true)
    setSearchResults(null)
    setSearchLoadError('')
    setSearchLoading(true)
    try {
      const loaderNames = [
        'loadNotesFromDB', 'loadFlashcardsFromDB', 'loadWrongAnswersFromDB',
        'loadGraphFromDB', 'loadLearningFromDB',
      ]
      const results = await Promise.all(loaderNames.map(name => {
        const loader = useStore.getState()[name]
        return typeof loader === 'function' ? loader() : { success: false, error: `缺少 ${name}` }
      }))
      const failed = results.find(result => result?.success !== true)
      if (failed) throw new Error(failed.error || '部分本地内容未能加载')
      setSearchDataReady(true)
    } catch (error) {
      setSearchLoadError(error.message || '本地内容加载失败，请重试')
    } finally {
      setSearchLoading(false)
    }
  }

  // 搜索防抖
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    searchTimerRef.current = setTimeout(() => {
      setDebouncedQuery(searchQuery)
    }, 300)
    return () => clearTimeout(searchTimerRef.current)
  }, [searchQuery])

  // 防抖后执行搜索
  useEffect(() => {
    if (debouncedQuery.trim().length >= 1 && searchDataReady) {
      const results = globalSearch(debouncedQuery)
      setSearchResults(results)
    } else {
      setSearchResults(null)
    }
  }, [debouncedQuery, globalSearch, searchDataReady])

  // ESC 关闭 / Ctrl+K 打开搜索
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape') setSearchOpen(false)
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        openSearch()
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  const [showShortcuts, setShowShortcuts] = useState(false)

  const handleSearchClick = (type, item) => {
    setSearchOpen(false)
    setSearchQuery('')
    if (type === 'note') navigate(`/notes/${item.id}`)
    else if (type === 'flashcard') navigate('/flashcards')
    else if (type === 'node') navigate('/adaptive-path')
    else if (type === 'wrongAnswer') navigate(`/wrong-answers/${item.id}`)
    else if (type === 'reflection') navigate('/reflections')
    else if (type === 'feynman') navigate('/feynman')
  }

  const isActive = (path) => isNavItemActive(location.pathname, path)

  // ── 移动端「更多」面板（ST-P1-04）──
  // 窄屏下侧边栏隐藏，设置/分析/备份/帮助与二级学习页必须有入口，否则只能靠记 URL。
  const [moreOpen, setMoreOpen] = useState(false)
  const moreBtnRef = useRef(null)
  // 面板的焦点管理（ST-P1-04 验收补）：手写实现只做了 Esc，没有把焦点移入面板、
  // 也没有把 Tab 圈住——面板打开时按 Tab 会跑到背后的页面/底部导航上。
  // 这里交给全站统一的 useModalA11y：打开移入焦点、Tab/Shift+Tab 圈定、
  // 关闭归还焦点（原触发按钮不可聚焦时回落到 fallbackFocusRef，绝不落在 body）。
  const {
    containerRef: morePanelRef,
    onOverlayKeyDown: onMorePanelKeyDown,
  } = useModalA11y({
    open: moreOpen,
    onClose: () => setMoreOpen(false),
    fallbackFocusRef: moreBtnRef,
  })

  // 账户区（ST-P1-04b）：与桌面 UserMenu 共用 accountStatus 的文案与动作，只做显示
  const supabaseUser = useStore((s) => s.supabaseUser)
  const syncStatus = useStore((s) => s.syncStatus)
  const lastSyncAt = useStore((s) => s.lastSyncAt)
  const signOut = useStore((s) => s.signOut)
  const account = describeAccount({ supabaseUser, syncStatus, lastSyncAt })

  const handleMobileLogin = () => {
    setMoreOpen(false)
    navigate('/auth')
  }

  const handleMobileLogout = async () => {
    setMoreOpen(false)
    await signOut?.()
  }
  const exportAllData = useStore((s) => s.exportAllData)
  const prepareDataExport = useStore((s) => s.prepareDataExport)
  const importAllData = useStore((s) => s.importAllData)
  const moreFileInputRef = useRef(null)

  useEffect(() => {
    if (!moreOpen) return
    const onKey = (e) => {
      if (e.key === 'Escape') {
        // 焦点归还在 useModalA11y 的 effect 清理里统一处理（含回落），
        // 这里再 focus 一次会和它抢顺序。
        setMoreOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [moreOpen])

  // 路由变化即收起面板，避免打开新页面后遮罩仍盖着
  useEffect(() => {
    setMoreOpen(false)
  }, [location.pathname])

  const handleMoreExport = async () => {
    try {
      await prepareDataExport?.()
      const data = await exportAllData?.()
      if (data === undefined || data === null) throw new Error('导出内容为空')
      const blob = new Blob([data], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `StudyTrace备份_${new Date().toISOString().split('T')[0]}.json`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('数据已导出')
    } catch {
      toast.error('导出失败，请重试')
    }
    setMoreOpen(false)
  }

  const handleMoreImport = (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async (ev) => {
      try {
        const result = await importAllData?.(ev.target.result)
        if (result && result.success === false) throw new Error(result.error || '导入失败')
        toast.success('数据已导入，页面将刷新')
        setTimeout(() => window.location.reload(), 800)
      } catch {
        toast.error('导入失败，请检查备份文件')
      }
    }
    reader.readAsText(file)
    e.target.value = ''
    setMoreOpen(false)
  }

  return (
    <div className="flex h-screen bg-gray-50">
      {/* ── 侧边栏（桌面端） ── */}
      <aside className="hidden md:flex bg-white border-r border-gray-200 flex-col h-screen overflow-hidden flex-shrink-0 w-56">
        <div className="p-5 border-b border-gray-200 flex-shrink-0 flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold text-primary">StudyTrace</h1>
            <p className="text-xs text-gray-400 mt-0.5">{PRODUCT.descriptor}</p>
          </div>
          {/* 全局搜索小图标 */}
          <button
            onClick={openSearch}
            className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            title="全局搜索 (Ctrl+K)"
          >
            <MagnifyingGlass size={18} weight="bold" />
          </button>
        </div>

        <nav aria-label="主导航" className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              aria-current={isActive(item.path) ? 'page' : undefined}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors text-sm ${
                isActive(item.path)
                  ? 'bg-primary/10 text-primary font-semibold'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <item.icon {...ICON_PROPS} />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>

        <div className="p-3 border-t border-gray-200 space-y-1 flex-shrink-0">
          <UserMenu />
          <p className="text-xs text-gray-400 text-center pt-2">{APP_VERSION_LABEL} · StudyTrace</p>
        </div>
      </aside>

      {/* ── 主内容区 ── */}
      <main className="flex-1 overflow-y-auto relative pb-16 md:pb-0">
        {/* 桌面端头部搜索/快捷键入口 */}
        <div className="hidden md:flex items-center justify-end gap-1 px-4 py-2 border-b border-gray-100 bg-white/80 backdrop-blur-sm sticky top-0 z-30">
          <button
            onClick={() => setShowShortcuts(true)}
            className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-md transition-colors"
            title="快捷键"
          >
            <KeyboardIcon size={16} weight="bold" />
          </button>
        </div>

        {/* 全局撤销提示条 */}
        {recentlyDeleted && (
          <div className="sticky top-0 z-40 flex items-center justify-between bg-amber-50 border-b border-amber-200 px-4 py-2.5 animate-slide-down md:relative">
            <span className="text-sm text-amber-800 truncate inline-flex items-center gap-1.5">
              <CuteIcon name="trash" size={15} />
              已删除{recentlyDeleted.type === 'note' ? '笔记' : '闪卡'}
              「{recentlyDeleted.item.title || recentlyDeleted.item.front || ''}」
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button onClick={async () => {
                const res = await undoDelete()
                if (res && res.ok === false) toast.error('撤销失败：' + (res.error || '请重试'))
              }} className="px-3 py-1 text-sm bg-amber-500 text-white rounded-lg hover:bg-amber-600 font-medium inline-flex items-center gap-1.5">
                <CuteIcon name="refresh" size={14} />
                撤销
              </button>
              <button onClick={dismissUndo} aria-label="关闭撤销提示" className="px-2 py-1 text-xs text-amber-600 hover:text-amber-800 tap-target">
                ✕
              </button>
            </div>
          </div>
        )}
        {graphLoadStatus === 'fallback' && (
          <div role="status" className="flex items-center justify-between gap-3 bg-amber-50 border-b border-amber-200 px-4 py-2 text-sm text-amber-900">
            <span>{graphLoadWarning || '图谱正在使用浏览器缓存，可能不是最新数据。'}</span>
            <button
              onClick={async () => {
                const result = await loadGraphFromDB()
                if (result?.success && result.source !== 'fallback') toast.success('图谱已从 IndexedDB 重新加载')
                else toast.warning('仍在使用本地缓存，请检查浏览器存储状态')
              }}
              className="shrink-0 rounded-md border border-amber-300 px-2.5 py-1 text-xs font-medium hover:bg-amber-100"
            >
              重试读取
            </button>
          </div>
        )}
        <Outlet />
      </main>

      {/* ── 移动端「更多」面板（ST-P1-04）── */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-[60]" onClick={() => setMoreOpen(false)} onKeyDown={onMorePanelKeyDown}>
          <div className="absolute inset-0 bg-black/40" />
          <div
            ref={morePanelRef}
            role="dialog"
            aria-modal="true"
            aria-label="更多"
            className="absolute bottom-0 left-0 right-0 bg-white rounded-t-2xl max-h-[80vh] overflow-y-auto pb-[env(safe-area-inset-bottom)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 sticky top-0 bg-white">
              <span className="text-sm font-semibold text-gray-700">更多</span>
              <button
                type="button"
                aria-label="关闭更多面板"
                onClick={() => setMoreOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-md"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            {/* ── 账户区（ST-P1-04b）：一个分组、最多 2 行信息 + 1 个动作 ── */}
            <div
              role="region"
              aria-label="账户"
              className="px-4 py-3 border-b border-gray-100"
              data-testid="mobile-account"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                  {account.signedIn
                    ? <span className="text-sm font-bold">{account.title.charAt(0).toUpperCase()}</span>
                    : <User size={16} weight="bold" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-700 truncate">{account.title}</p>
                  <div className="flex items-center gap-1.5 mt-0.5">
                    <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${account.dot}`} aria-hidden="true" />
                    <span className="text-xs text-gray-400 truncate">
                      {account.detail}
                      {account.lastSync && <> · {account.lastSync}</>}
                    </span>
                  </div>
                </div>
                {account.signedIn ? (
                  <button
                    type="button"
                    onClick={handleMobileLogout}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                  >
                    <SignOut size={14} weight="bold" />
                    退出登录
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleMobileLogin}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-primary hover:bg-primary/10 rounded-lg transition-colors"
                  >
                    <Cloud size={14} weight="bold" />
                    登录
                  </button>
                )}
              </div>
            </div>

            {MORE_NAV_SECTIONS.map((section) => (
              <div key={section.title} className="px-2 py-2 border-b border-gray-100 last:border-b-0">
                <p className="px-2 py-1 text-xs font-semibold text-gray-400">{section.title}</p>
                <div className="grid grid-cols-2 gap-1">
                  {section.items.map((item) => (
                    <Link
                      key={item.path}
                      to={item.path}
                      onClick={() => setMoreOpen(false)}
                      className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                        isActive(item.path) ? 'bg-primary/10 text-primary font-semibold' : 'text-gray-600 hover:bg-gray-100'
                      }`}
                    >
                      <item.icon size={18} weight={isActive(item.path) ? 'bold' : 'regular'} />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}

            <div className="px-2 py-2">
              <p className="px-2 py-1 text-xs font-semibold text-gray-400">数据与帮助</p>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={handleMoreExport}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm text-gray-600 hover:bg-gray-100 text-left"
                >
                  <FloppyDisk size={18} weight="bold" />
                  <span className="truncate">导出备份</span>
                </button>
                <button
                  type="button"
                  onClick={() => moreFileInputRef.current?.click()}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm text-gray-600 hover:bg-gray-100 text-left"
                >
                  <FolderOpen size={18} weight="bold" />
                  <span className="truncate">导入备份</span>
                </button>
                <button
                  type="button"
                  onClick={() => { setMoreOpen(false); setShowShortcuts(true) }}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm text-gray-600 hover:bg-gray-100 text-left"
                >
                  <KeyboardIcon size={18} weight="bold" />
                  <span className="truncate">帮助与快捷键</span>
                </button>
                <button
                  type="button"
                  onClick={openSearch}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm text-gray-600 hover:bg-gray-100 text-left"
                >
                  <Question size={18} weight="bold" />
                  <span className="truncate">搜索全部内容</span>
                </button>
              </div>
              <input
                ref={moreFileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleMoreImport}
              />
            </div>
          </div>
        </div>
      )}

      {/* ── 移动端底部导航 ── */}
      <nav
        aria-label="移动端主导航"
        className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 flex items-center justify-around z-50 safe-area-bottom"
      >
        {MOBILE_NAV.map((item) => (
          item.type === 'more' ? (
            <button
              key="more"
              ref={moreBtnRef}
              type="button"
              aria-label="更多"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              className={`flex flex-col items-center gap-0.5 py-2 px-3 min-w-0 flex-1 transition-colors ${
                moreOpen || isMoreNavActive(location.pathname) ? 'text-primary' : 'text-gray-400'
              }`}
            >
              <DotsThree size={20} weight={moreOpen || isMoreNavActive(location.pathname) ? 'bold' : 'regular'} />
              <span className="text-[10px] font-medium">更多</span>
            </button>
          ) : (
            <Link
              key={item.path}
              to={item.path}
              aria-current={isActive(item.path) ? 'page' : undefined}
              className={`flex flex-col items-center gap-0.5 py-2 px-3 min-w-0 flex-1 transition-colors ${
                isActive(item.path) ? 'text-primary' : 'text-gray-400'
              }`}
            >
              <item.icon size={20} weight={isActive(item.path) ? 'bold' : 'regular'} />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          )
        ))}
      </nav>

      {/* 快捷键帮助模态框 */}
      {showShortcuts && (
        <KeyboardShortcuts isOpen={showShortcuts} onClose={() => setShowShortcuts(false)} />
      )}

      {/* AI 助手（仅限笔记/错题/图谱/复习页面） */}
      <AiAssistant />

      {/* 全局搜索弹窗 */}
      {searchOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-start justify-center z-50 pt-20 px-4" onClick={() => setSearchOpen(false)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[70vh] overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-100 flex items-center gap-3">
              <span className="text-gray-400"><MagnifyingGlass size={18} weight="bold" /></span>
              <input
                ref={searchRef}
                autoFocus
                type="text"
                placeholder="搜索笔记、闪卡、知识点、错题..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="flex-1 outline-none text-gray-800 placeholder-gray-400"
              />
              <span className="text-xs text-gray-400 border border-gray-200 rounded px-1.5 py-0.5">ESC</span>
            </div>
            <div className="overflow-y-auto max-h-[50vh]">
              {searchResults && (
                <>
                  {searchResults.notes.length > 0 && (
                    <div className="p-2">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-2 py-1">笔记</p>
                      {searchResults.notes.map(note => (
                        <button key={note.id} onClick={() => handleSearchClick('note', note)}
                          className="w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800 truncate">{note.title}</p>
                          <p className="text-xs text-gray-400 truncate">{(note.content || '').slice(0, 60)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.flashcards.length > 0 && (
                    <div className="p-2 border-t border-gray-100">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-2 py-1">闪卡</p>
                      {searchResults.flashcards.map(card => (
                        <button key={card.id} onClick={() => handleSearchClick('flashcard', card)}
                          className="w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800 truncate">{card.front}</p>
                          <p className="text-xs text-gray-400 truncate">{card.back.slice(0, 60)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.nodes.length > 0 && (
                    <div className="p-2 border-t border-gray-100">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-2 py-1">知识点</p>
                      {searchResults.nodes.map(node => (
                        <button key={node.id} onClick={() => handleSearchClick('node', node)}
                          className="w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800">{node.label}</p>
                          <p className="text-xs text-gray-400">{(node.content || '').slice(0, 60)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.wrongAnswers.length > 0 && (
                    <div className="p-2 border-t border-gray-100">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-2 py-1">错题</p>
                      {searchResults.wrongAnswers.map(item => (
                        <button key={item.id} onClick={() => handleSearchClick('wrongAnswer', item)}
                          className="w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800 truncate">{item.questionText || '未命名错题'}</p>
                          <p className="text-xs text-gray-400 truncate">{item.subject || '未分类'} · {(item.correctAnswer || '').slice(0, 60)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.reflections.length > 0 && (
                    <div className="p-2 border-t border-gray-100">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-2 py-1">反思</p>
                      {searchResults.reflections.map(item => (
                        <button key={item.id} onClick={() => handleSearchClick('reflection', item)}
                          className="w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800 truncate">{item.title || '学习反思'}</p>
                          <p className="text-xs text-gray-400 truncate">{(item.content || '').slice(0, 60)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.feynmanSessions.length > 0 && (
                    <div className="p-2 border-t border-gray-100">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-2 py-1">费曼学习</p>
                      {searchResults.feynmanSessions.map(item => (
                        <button key={item.id} onClick={() => handleSearchClick('feynman', item)}
                          className="w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800 truncate">{item.concept || '费曼学习记录'}</p>
                          <p className="text-xs text-gray-400 truncate">{(item.explanation || '').slice(0, 60)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {Object.values(searchResults).every(items => items.length === 0) && (
                    <p className="text-center text-gray-400 py-8 text-sm">没有找到匹配的结果</p>
                  )}
                </>
              )}
              {!searchResults && (
                <div className="p-6 text-center text-gray-400 text-sm">
                  {searchLoading ? <p>正在加载本地内容…</p> : searchLoadError ? <p className="text-red-500">{searchLoadError}</p> : <>
                    <p className="mb-2">输入关键词开始搜索</p>
                    <p>可以搜索笔记、闪卡、错题、知识点与学习记录</p>
                  </>}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {/* 确认弹窗 */}
      <ConfirmDialog
        open={!!confirmState}
        title={confirmState?.title}
        message={confirmState?.message}
        danger={confirmState?.danger}
        onConfirm={() => { confirmState?.onConfirm(); setConfirmState(null) }}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  )
}
