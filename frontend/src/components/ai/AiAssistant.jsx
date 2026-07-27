import { useState, useRef, useEffect, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { env } from '../../config/env.js'

/** 页面上下文感知：根据当前路由和数据自动构建 AI 提示 */
function buildPageContext(location, store) {
  const path = location.pathname
  const ctx = { page: '', hint: '' }

  if (path.startsWith('/notes')) {
    ctx.page = '笔记'
    const noteId = path.split('/notes/')[1]
    if (noteId) {
      const note = store.notes.find(n => n.id === noteId)
      if (note) ctx.hint = `当前正在查看笔记「${note.title}」，内容摘要：${(note.content || '').slice(0, 200)}`
    } else {
      ctx.hint = `共有 ${store.notes.length} 篇笔记`
    }
  } else if (path === '/flashcards') {
    ctx.page = '闪卡'
    ctx.hint = `共有 ${store.flashcards.length} 张闪卡`
  } else if (path === '/review') {
    ctx.page = '复习'
    const due = store.getDueFlashcards ? store.getDueFlashcards().length : 0
    ctx.hint = `今日待复习 ${due} 张闪卡`
  } else if (path === '/graph' || path === '/adaptive-path') {
    ctx.page = '知识图谱'
    ctx.hint = `共有 ${store.graphNodes.length} 个知识节点`
  } else if (path === '/feynman') {
    ctx.page = '费曼学习'
    ctx.hint = `已完成 ${store.feynmanSessions.length} 次费曼学习`
  } else if (path === '/focus') {
    ctx.page = '专注模式'
    const active = store.activePomodoro
    if (active) ctx.hint = `正在进行番茄钟专注学习`
  } else if (path === '/dashboard') {
    ctx.page = '仪表盘'
    ctx.hint = `学习闭环 ${store.learningCycleLogs.length} 个`
  } else if (path === '/exams') {
    ctx.page = '考试日程'
    ctx.hint = `共有 ${store.exams.length} 个考试计划`
  } else if (path === '/achievements') {
    ctx.page = '成就'
  } else if (path.startsWith('/reflections') || path.startsWith('/journal')) {
    ctx.page = '反思'
  }

  return ctx
}

export default function AiAssistant() {
  const location = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)

  // 细粒度订阅，避免订阅整个 store 导致每次状态变更都触发重渲染
  const aiConfig = useStore(s => s.aiConfig)
  const store = {
    notes: useStore(s => s.notes),
    flashcards: useStore(s => s.flashcards),
    graphNodes: useStore(s => s.graphNodes),
    feynmanSessions: useStore(s => s.feynmanSessions),
    learningCycleLogs: useStore(s => s.learningCycleLogs),
    exams: useStore(s => s.exams),
    getDueFlashcards: useStore(s => s.getDueFlashcards),
    activePomodoro: useStore(s => s.activePomodoro),
  }

  // 页面上下文（仅当相关切片变化时重新计算）
  const pageCtx = useMemo(() => buildPageContext(location, store), [location.pathname, store.notes.length, store.flashcards.length, store.graphNodes.length, store.feynmanSessions.length, store.learningCycleLogs.length, store.exams.length])

  // 自动滚动
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // 打开时自动聚焦
  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!input.trim() || loading) return

    const userMessage = input.trim()
    setInput('')
    setMessages(prev => [...prev, { role: 'user', content: userMessage }])
    setLoading(true)

    try {
      // 构建对话上下文摘要
      const recentMessages = messages.slice(-6)
      const conversationHistory = recentMessages.length > 0
        ? '\n\n--- 对话历史 ---\n' + recentMessages.map(m => `[${m.role === 'user' ? '学生' : 'AI'}]: ${m.content}`).join('\n')
        : ''

      // 通过后端 KeyPool 调用 DeepSeek，使用 env.apiBase 替代硬编码
      const apiBase = aiConfig.baseUrl || env.apiBase
      const response = await fetch(`${apiBase}/api/ai/quiz`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: userMessage + conversationHistory,
          context: pageCtx.hint || undefined,
          mode: 'creative',
        }),
      })

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.error || 'AI 服务暂时不可用')
      }
      const data = await response.json()
      const answer = data.answer || '抱歉，AI 暂时无法回答'
      setMessages(prev => [...prev, { role: 'assistant', content: answer }])
    } catch (err) {
      setMessages(prev => [...prev, { role: 'assistant', content: `❌ ${err.message}。请检查后端服务是否已启动。` }])
    } finally {
      setLoading(false)
    }
  }

  // 清空对话
  const handleClear = () => {
    setMessages([])
  }

  return (
    <>
      {/* 悬浮按钮 */}
      <button
        onClick={() => setOpen(!open)}
        className="fixed bottom-6 right-6 w-14 h-14 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-full shadow-lg shadow-violet-200 flex items-center justify-center text-white text-2xl hover:scale-110 transition-transform z-40"
        title="AI 学习助手"
      >
        {open ? '✕' : '🤖'}
      </button>

      {/* 侧边抽屉面板 */}
      {open && (
        <div className="fixed top-0 right-0 h-full w-[350px] bg-white shadow-2xl z-50 flex flex-col border-l border-gray-200 animate-slide-in-right">
          {/* 面板头部 */}
          <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gradient-to-r from-violet-50 to-indigo-50">
            <div className="flex items-center gap-2">
              <span className="text-xl">🤖</span>
              <div>
                <h3 className="font-bold text-gray-800 text-sm">AI 学习助手</h3>
                {pageCtx.page && <p className="text-xs text-gray-400">当前页面：{pageCtx.page}</p>}
              </div>
            </div>
            <button onClick={handleClear} className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1 rounded hover:bg-gray-100 transition-colors" title="清空对话">
              🗑️
            </button>
          </div>

          {/* 上下文提示 */}
          {pageCtx.hint && (
            <div className="px-4 py-2 bg-indigo-50/50 border-b border-indigo-100/50">
              <p className="text-xs text-indigo-600 flex items-center gap-1">
                <span>💡</span> {pageCtx.hint}
              </p>
            </div>
          )}

          {/* 消息列表 */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 && (
              <div className="text-center text-gray-400 py-8">
                <p className="text-4xl mb-3">🤓</p>
                <p className="text-sm">AI 学习助手已就绪</p>
                <p className="text-xs mt-1">可以向我提问知识点、复习策略、学习建议</p>
                <div className="mt-4 space-y-1.5">
                  {pageCtx.page === '笔记' && <button onClick={() => setInput('帮我总结这篇笔记的核心知识点')} className="block w-full text-xs text-left px-3 py-1.5 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors">💡 帮我总结这篇笔记的核心知识点</button>}
                  {pageCtx.page === '闪卡' && <button onClick={() => setInput('哪些闪卡需要重点复习？')} className="block w-full text-xs text-left px-3 py-1.5 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors">💡 哪些闪卡需要重点复习？</button>}
                  {pageCtx.page === '复习' && <button onClick={() => setInput('给我一些复习记忆技巧')} className="block w-full text-xs text-left px-3 py-1.5 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors">💡 给我一些复习记忆技巧</button>}
                  {pageCtx.page === '知识图谱' && <button onClick={() => setInput('帮我梳理这些知识点之间的关联')} className="block w-full text-xs text-left px-3 py-1.5 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors">💡 帮我梳理这些知识点之间的关联</button>}
                  <button onClick={() => setInput('推荐下一步应该复习什么')} className="block w-full text-xs text-left px-3 py-1.5 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors">💡 推荐下一步应该复习什么</button>
                </div>
              </div>
            )}
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] px-3 py-2 rounded-xl text-sm ${
                  msg.role === 'user'
                    ? 'bg-primary text-white'
                    : 'bg-gray-50 text-gray-800 border border-gray-100'
                }`}>
                  {msg.role === 'assistant' && <span className="text-xs text-gray-400 block mb-1">🤖 AI</span>}
                  <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="bg-gray-50 px-3 py-2 rounded-xl text-sm text-gray-400 border border-gray-100 animate-pulse">
                  🤖 AI 正在思考...
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* 输入区 */}
          <div className="p-3 border-t border-gray-100 bg-white">
            <form onSubmit={handleSubmit} className="flex gap-2">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={e => setInput(e.target.value)}
                placeholder="提问学习相关问题..."
                className="flex-1 px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-400/50"
                disabled={loading}
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="px-4 py-2 bg-gradient-to-r from-violet-500 to-indigo-600 text-white rounded-lg text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                发送
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
