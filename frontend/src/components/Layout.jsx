import { useState, useRef, useEffect, useCallback } from 'react'
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { useApplePress } from '../utils/applePress.js'
import { useToast } from './ToastProvider.jsx'
import KeyboardShortcuts from './KeyboardShortcuts.jsx'
import AchievementNotification from './AchievementNotification.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import AiAssistant from './ai/AiAssistant.jsx'
import UserMenu from './UserMenu.jsx'

const navItems = [
  { path: '/dashboard', label: '仪表盘', icon: '📊' },
  { path: '/notes', label: '笔记', icon: '📝' },
  { path: '/flashcards', label: '闪卡', icon: '🃏' },
  { path: '/wrong-answers', label: '错题库', icon: '📝' },
  { path: '/review', label: '复习', icon: '🧠' },
  { path: '/adaptive-path', label: '知识图谱', icon: '🧭' },
  { path: '/ai-chat', label: 'AI辅导', icon: '🤖' },
  { path: '/planner', label: '学习计划', icon: '🗓️' },
  { path: '/analytics', label: '学习报告', icon: '📈' },
  { path: '/weekly-report', label: '学习周报', icon: '📋' },
  { path: '/achievements', label: '成就', icon: '🏆' },
  { path: '/focus', label: '专注', icon: '🧘' },
  { path: '/focus-center', label: '专注中心', icon: '🎯' },
  { path: '/reflections', label: '反思', icon: '📝' },
  { path: '/feynman', label: '费曼学习', icon: '🎓' },
  { path: '/exam-papers', label: '试卷中心', icon: '📄' },
  { path: '/exams', label: '考试日程', icon: '📅' },
  { path: '/settings', label: '设置', icon: '⚙️' },
]

export default function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const clearAllCache = useStore((s) => s.clearAllCache)
  const globalSearch = useStore((s) => s.globalSearch)
  const exportAllData = useStore((s) => s.exportAllData)
  const importAllData = useStore((s) => s.importAllData)
  const recentlyDeleted = useStore((s) => s.recentlyDeleted)
  const undoDelete = useStore((s) => s.undoDelete)
  const dismissUndo = useStore((s) => s.dismissUndo)
  const showNotifications = useStore((s) => s.showNotifications)
  const getTodayGoalProgress = useStore((s) => s.getTodayGoalProgress)
  const getTodayStudyMinutes = useStore((s) => s.getTodayStudyMinutes)
  // T33: AI助手开关状态
  const aiAssistantEnabled = useStore((s) => s.aiAssistantEnabled)
  const setAiAssistantEnabled = useStore((s) => s.setAiAssistantEnabled)
  const loadAllDataFromDB = useStore((s) => s.loadAllDataFromDB)
  const dataLoaded = useStore((s) => s.dataLoaded)

  // 应用启动：加载 IndexedDB 数据（只运行一次）
  useEffect(() => {
    if (loadAllDataFromDB && !dataLoaded) {
      loadAllDataFromDB()
    }
  }, [loadAllDataFromDB, dataLoaded])

  // 学习提醒通知（首次加载时检查，之后每小时检查一次）
  useEffect(() => {
    if (!showNotifications || !('Notification' in window) || Notification.permission !== 'granted') return

    const checkAndNotify = () => {
      const progress = getTodayGoalProgress()
      const minutes = getTodayStudyMinutes()
      const hour = new Date().getHours()

      // 只在合理时间提醒 (9:00-21:00)
      if (hour < 9 || hour > 21) return

      // 如果今天还没开始学习，早上提醒
      if (minutes === 0 && hour < 12) {
        const notif = new Notification('📚 StudyTrace 学习提醒', {
          body: '早上好！今天还没有开始学习哦，快来复习一下闪卡吧~',
          icon: '/favicon.svg',
          tag: 'studytrace-morning',
        })
        setTimeout(() => notif.close(), 8000)
        return
      }

      // 下午提醒未完成的目标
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

    // 延迟 10 秒首次检查，避免页面加载时立即弹窗
    const initTimer = setTimeout(checkAndNotify, 10000)
    // 每小时检查一次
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
  const fileInputRef = useRef(null)
  const [confirmState, setConfirmState] = useState(null) // { title, message, onConfirm, danger }

  // 搜索防抖：300ms 后触发
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    searchTimerRef.current = setTimeout(() => {
      setDebouncedQuery(searchQuery)
    }, 300)
    return () => clearTimeout(searchTimerRef.current)
  }, [searchQuery])

  // 防抖后执行搜索
  useEffect(() => {
    if (debouncedQuery.trim().length >= 1) {
      const results = globalSearch(debouncedQuery)
      setSearchResults(results)
    } else {
      setSearchResults(null)
    }
  }, [debouncedQuery, globalSearch])

  // ESC 关闭搜索
  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape') setSearchOpen(false)
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  const handleClearCache = () => {
    setConfirmState({
      title: '清除所有缓存',
      message: '确定要清除所有缓存吗？\n\n这将删除：\n· 所有笔记\n· 所有闪卡\n· 知识图谱（恢复默认）\n· 复习记录\n· 番茄钟记录\n· 主题设置\n\n此操作不可撤销！',
      danger: true,
      onConfirm: () => {
        clearAllCache()
        window.location.reload()
      },
    })
  }

  const handleExport = () => {
    const data = exportAllData()
    const blob = new Blob([data], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `智学笔记备份_${new Date().toISOString().split('T')[0]}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleImport = (e) => {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const result = importAllData(ev.target.result)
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

  const searchBtn  = useApplePress()
  const exportBtn  = useApplePress()
  const importBtn  = useApplePress()
  const clearBtn   = useApplePress()
  const undoBtn    = useApplePress({ spring: true })
  const dismissBtn = useApplePress()

  const [showShortcuts, setShowShortcuts] = useState(false)

  // ========== 侧边栏宽度拖拽 ==========
  const SIDEBAR_MIN = 180
  const SIDEBAR_MAX = 400
  const SIDEBAR_KEY = 'studytrace-sidebar-width'
  const getInitialWidth = () => {
    try {
      const saved = localStorage.getItem(SIDEBAR_KEY)
      if (saved) {
        const w = parseInt(saved, 10)
        if (w >= SIDEBAR_MIN && w <= SIDEBAR_MAX) return w
      }
    } catch {}
    return 256 // 默认 w-64 = 256px
  }
  const [sidebarWidth, setSidebarWidth] = useState(getInitialWidth)
  const isDragging = useRef(false)
  const dragStartX = useRef(0)
  const dragStartWidth = useRef(0)

  const handleDragStart = useCallback((e) => {
    e.preventDefault()
    isDragging.current = true
    dragStartX.current = e.clientX
    dragStartWidth.current = sidebarWidth
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [sidebarWidth])

  const handleDragMove = useCallback((e) => {
    if (!isDragging.current) return
    const delta = e.clientX - dragStartX.current
    const newWidth = Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, dragStartWidth.current + delta))
    setSidebarWidth(newWidth)
  }, [])

  const handleDragEnd = useCallback(() => {
    if (!isDragging.current) return
    isDragging.current = false
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    try { localStorage.setItem(SIDEBAR_KEY, String(sidebarWidth)) } catch {}
  }, [sidebarWidth])

  useEffect(() => {
    window.addEventListener('mousemove', handleDragMove)
    window.addEventListener('mouseup', handleDragEnd)
    return () => {
      window.removeEventListener('mousemove', handleDragMove)
      window.removeEventListener('mouseup', handleDragEnd)
    }
  }, [handleDragMove, handleDragEnd])
  // ==========================================

  const handleSearchClick = (type, item) => {
    setSearchOpen(false)
    setSearchQuery('')
    if (type === 'note') navigate(`/notes/${item.id}`)
    else if (type === 'flashcard') navigate('/flashcards')
    else if (type === 'node') navigate('/adaptive-path')
    else if (type === 'reflection') navigate('/reflections')
    else if (type === 'feynman') navigate('/feynman')
  }

  return (
    <div className="flex h-screen bg-gray-50">
      {/* 侧边栏 */}
      <aside
        style={{ width: sidebarWidth }}
        className="bg-white border-r border-gray-200 flex flex-col h-screen overflow-hidden flex-shrink-0 relative"
      >
        <div className="p-6 border-b border-gray-200 flex-shrink-0">
          <h1 className="text-2xl font-bold text-primary">智学笔记</h1>
          <p className="text-sm text-gray-500 mt-1">AI 自学助手</p>
        </div>
        <nav className="flex-1 p-4 space-y-2 overflow-y-auto">
          {navItems.map((item) => (
            <Link
              key={item.path}
              to={item.path}
              className={`apple-touch flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${
                location.pathname === item.path
                  ? 'bg-primary/10 text-primary font-semibold'
                  : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              <span className="text-xl">{item.icon}</span>
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
        <div className="p-4 border-t border-gray-200 space-y-2 flex-shrink-0">
          {/* 快捷键帮助 */}
          <button
            onClick={() => setShowShortcuts(true)}
            {...searchBtn.handlers}
            style={searchBtn.style}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            title="键盘快捷键 (Ctrl+/)"
          >
            <span>⌨️</span>
            <span>快捷键</span>
            <span className="ml-auto text-xs text-gray-400 border border-gray-200 rounded px-1.5">?</span>
          </button>
          {/* 全局搜索按钮 */}
          <button
            onClick={() => setSearchOpen(true)}
            {...searchBtn.handlers} style={searchBtn.style}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            title="全局搜索 (Ctrl+K)"
          >
            <span>🔍</span>
            <span>全局搜索</span>
            <span className="ml-auto text-xs text-gray-400 border border-gray-200 rounded px-1.5">Ctrl K</span>
          </button>
          {/* 数据导出 */}
          <button
            onClick={handleExport}
            {...exportBtn.handlers} style={exportBtn.style}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            title="导出所有数据为 JSON"
          >
            <span>💾</span>
            <span>导出备份</span>
          </button>
          {/* 数据导入 */}
          <button
            onClick={() => fileInputRef.current?.click()}
            {...importBtn.handlers} style={importBtn.style}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
            title="从 JSON 文件导入数据"
          >
            <span>📂</span>
            <span>导入备份</span>
          </button>
          <input ref={fileInputRef} type="file" accept=".json" className="hidden" onChange={handleImport} />
          {/* 清除缓存 */}
          <button
            onClick={handleClearCache}
            {...clearBtn.handlers} style={clearBtn.style}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors"
            title="清除所有本地缓存数据"
          >
            <span>🗑️</span>
            <span>清除缓存</span>
          </button>
          {/* T33: AI助手开关 */}
          <button
            onClick={() => setAiAssistantEnabled(!aiAssistantEnabled)}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm rounded-lg transition-colors"
            title="切换 AI 学习助手显示"
          >
            <span>🤖</span>
            <span>AI助手</span>
            <span className={`ml-auto text-xs font-medium px-1.5 py-0.5 rounded ${aiAssistantEnabled ? 'bg-green-100 text-green-600' : 'bg-gray-100 text-gray-400'}`}>
              {aiAssistantEnabled ? '开' : '关'}
            </span>
          </button>
          {/* 用户菜单 */}
          <UserMenu />

          <p className="text-xs text-gray-400 text-center">v1.2.0 · 智学笔记</p>
        </div>

        {/* 拖拽手柄 */}
        <div
          onMouseDown={handleDragStart}
          className="absolute top-0 right-0 w-[3px] h-full cursor-col-resize hover:bg-blue-400 hover:w-[4px] transition-all z-10"
          title="拖拽调整侧边栏宽度"
        />
      </aside>

      {/* 主内容区 */}
      <main className="flex-1 overflow-y-auto relative">
        {/* 全局撤销提示条 */}
        {recentlyDeleted && (
          <div className="sticky top-0 z-40 flex items-center justify-between bg-amber-50 border-b border-amber-200 px-6 py-3 animate-slide-down">
            <div className="flex items-center gap-3">
              <span className="text-amber-600 text-lg">🗑️</span>
              <span className="text-sm text-amber-800">
                已删除{recentlyDeleted.type === 'note' ? '笔记' : '闪卡'}
                「{recentlyDeleted.item.title || recentlyDeleted.item.front || ''}」
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={undoDelete}
                {...undoBtn.handlers} style={undoBtn.style}
                className="px-3 py-1 text-sm bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition-colors font-medium">
                ↩️ 撤销
              </button>
              <button onClick={dismissUndo}
                {...dismissBtn.handlers} style={dismissBtn.style}
                className="px-2 py-1 text-xs text-amber-600 hover:text-amber-800 transition-colors">
                ✕
              </button>
            </div>
          </div>
        )}
        <Outlet />
      </main>

      {/* 快捷键帮助模态框 */}
      {showShortcuts && (
        <KeyboardShortcuts
          isOpen={showShortcuts}
          onClose={() => setShowShortcuts(false)}
        />
      )}

      {/* 成就解锁通知 */}
      <AchievementNotification />

      {/* T29+T33: AI学习助手悬浮按钮（根据开关状态显示） */}
      {aiAssistantEnabled && <AiAssistant />}

      {/* 全局搜索弹窗 */}
      {searchOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-start justify-center z-50 pt-20 px-4" onClick={() => setSearchOpen(false)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[70vh] overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-100 flex items-center gap-3">
              <span className="text-gray-400 text-lg">🔍</span>
              <input
                ref={searchRef}
                autoFocus
                type="text"
                placeholder="搜索笔记、闪卡、知识节点、反思、费曼学习..."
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
                          className="apple-touch w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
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
                          className="apple-touch w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800 truncate">{card.front}</p>
                          <p className="text-xs text-gray-400 truncate">{card.back.slice(0, 60)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.nodes.length > 0 && (
                    <div className="p-2 border-t border-gray-100">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-2 py-1">知识节点</p>
                      {searchResults.nodes.map(node => (
                        <button key={node.id} onClick={() => handleSearchClick('node', node)}
                          className="apple-touch w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800">{node.label}</p>
                          <p className="text-xs text-gray-400">{(node.content || '').slice(0, 60)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.reflections?.length > 0 && (
                    <div className="p-2 border-t border-gray-100">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-2 py-1">📝 反思日记</p>
                      {searchResults.reflections.map(ref => (
                        <button key={ref.id} onClick={() => handleSearchClick('reflection', ref)}
                          className="apple-touch w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800 truncate">{ref.title || '无标题'}</p>
                          <p className="text-xs text-gray-400 truncate">{(ref.content || '').slice(0, 60)}</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.feynmanSessions?.length > 0 && (
                    <div className="p-2 border-t border-gray-100">
                      <p className="text-xs font-semibold text-gray-400 uppercase px-2 py-1">🎓 费曼学习</p>
                      {searchResults.feynmanSessions.map(session => (
                        <button key={session.id} onClick={() => handleSearchClick('feynman', session)}
                          className="apple-touch w-full text-left px-3 py-2 hover:bg-gray-50 rounded-lg transition-colors">
                          <p className="text-sm font-medium text-gray-800 truncate">{session.concept || '未命名概念'}</p>
                          <p className="text-xs text-gray-400 truncate">{session.finalRating || '—'} · {session.finalLevel || 0}%</p>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.notes.length === 0 && searchResults.flashcards.length === 0 && searchResults.nodes.length === 0 && !searchResults.reflections?.length && !searchResults.feynmanSessions?.length && (
                    <p className="text-center text-gray-400 py-8 text-sm">没有找到匹配的结果</p>
                  )}
                </>
              )}
              {!searchResults && (
                <div className="p-6 text-center text-gray-400 text-sm">
                  <p className="mb-2">输入关键词开始搜索</p>
                  <p>支持搜索笔记、闪卡、知识节点、反思日记、费曼学习</p>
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
