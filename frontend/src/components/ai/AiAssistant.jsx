/**
 * AiAssistant — 页面上下文 AI 助手
 *
 * 仅限 Notes / WrongAnswerDetail / AdaptivePath / Review 页面显示。
 * 提供基于当前页面的快捷提问。
 */
import { useState, useRef, useEffect, useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import { useStore } from '../../store/useStore.js'
import { env } from '../../config/env.js'

const ALLOWED_PAGES = /^\/(notes(\/[^?]*)?|wrong-answers\/[^/]+|adaptive-path|review)(\?|$)/

const QUICK_QUESTIONS = {
  notes: [
    '帮我概括这篇内容',
    '哪些地方适合做成闪卡',
    '我可能遗漏了什么',
  ],
  wrongAnswer: [
    '解释我为什么会错',
    '给我一个更简单的理解方式',
    '帮我总结解题步骤',
  ],
  knowledge: [
    '这个知识点的前置内容是什么',
    '给我一个生活中的例子',
    '如何判断我是否掌握',
  ],
}

function detectPage(pathname) {
  if (pathname.startsWith('/notes')) return 'notes'
  if (pathname.startsWith('/wrong-answers')) return 'wrongAnswer'
  if (pathname.startsWith('/adaptive-path') || pathname.startsWith('/graph')) return 'knowledge'
  if (pathname.startsWith('/review')) return 'review'
  return null
}

function buildPageContext(pageType, pathname, store) {
  const ctx = { hint: '' }
  if (pageType === 'notes') {
    const noteId = pathname.split('/notes/')[1]
    if (noteId) {
      const note = store.notes.find(n => n.id === noteId)
      if (note) ctx.hint = `当前笔记「${note.title}」：${(note.content || '').slice(0, 200)}`
    }
  } else if (pageType === 'review') {
    const due = store.getDueFlashcards ? store.getDueFlashcards().length : 0
    ctx.hint = `今日待复习 ${due} 项`
  } else if (pageType === 'knowledge') {
    ctx.hint = `共 ${store.graphNodes.length} 个知识点`
  } else if (pageType === 'wrongAnswer') {
    ctx.hint = '查看错题详情'
  }
  return ctx
}

export default function AiAssistant() {
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)

  const aiConfig = useStore(s => s.aiConfig)
  const notes = useStore(s => s.notes)
  const graphNodes = useStore(s => s.graphNodes)
  const getDueFlashcards = useStore(s => s.getDueFlashcards)

  const pageType = useMemo(() => detectPage(location.pathname), [location.pathname])
  const pageCtx = useMemo(
    () => buildPageContext(pageType, location.pathname, { notes, graphNodes, getDueFlashcards }),
    [pageType, location.pathname, notes.length, graphNodes.length, getDueFlashcards]
  )
  const quickQuestions = useMemo(() => QUICK_QUESTIONS[pageType] || [], [pageType])

  // 是否允许页面（仅用于决定最终是否渲染 UI，绝不能提前 return，否则 hooks 数量随路由变化导致白屏）
  const isAllowedPage = !!pageType && ALLOWED_PAGES.test(location.pathname)

  // 路由变化到不允许页面时关闭抽屉并清理上下文（直接在 effect 内判断，不依赖 render 闭包的值）
  useEffect(() => {
    const newPath = location.pathname
    const newPageType = detectPage(newPath)
    const allowed = !!newPageType && ALLOWED_PAGES.test(newPath)
    if (!allowed) {
      setOpen(false)
      setMessages([])
    }
  }, [location.pathname])

  useEffect(() => {
    if (!isAllowedPage) return
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isAllowedPage])

  useEffect(() => {
    if (!isAllowedPage) return
    if (open) inputRef.current?.focus()
  }, [open, isAllowedPage])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!input.trim() || loading) return
    const userMessage = input.trim()
    setInput('')
    setMessages(prev => [...prev, { role: 'user', content: userMessage }])
    setLoading(true)

    // AI 生成在后端最长可跑到 170s（backend/src/routes/ai.js:138 REQUEST_DEADLINE_MS），
    // 前端必须给足同样预算，否则正常的长回答会被提前取消。
    let aiTimeout
    try {
      const recentMessages = messages.slice(-6)
      const conversationHistory = recentMessages.length > 0
        ? '\n\n--- 对话历史 ---\n' + recentMessages.map(m => `[${m.role === 'user' ? '学生' : 'AI'}]: ${m.content}`).join('\n')
        : ''
      const apiBase = aiConfig.baseUrl || env.apiBase
      const { buildAuthHeaders, AI_TIMEOUT_MS, createTimeoutSignal } = await import('../../services/apiClient.js')
      aiTimeout = createTimeoutSignal(AI_TIMEOUT_MS)
      const response = await fetch(`${apiBase}/ai/quiz`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await buildAuthHeaders()) },
        signal: aiTimeout.signal,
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
      setMessages(prev => [...prev, { role: 'assistant', content: data.answer || '抱歉，AI 暂时无法回答' }])
    } catch (err) {
      setMessages(prev => [...prev, { role: 'assistant', content: `❌ ${err.message}。请检查后端服务是否已启动。` }])
    } finally {
      // 请求结束（成功 / 失败 / 超时）都要清掉超时定时器，避免残留
      aiTimeout?.cleanup()
      setLoading(false)
    }
  }

  const handleClear = () => setMessages([])

  // 非允许页面：所有 hooks 已无条件执行，这里再决定是否渲染 UI
  if (!isAllowedPage) return null

  return (
    <>
      <button
        onClick={() => setOpen(!open)}
        className="fixed bottom-6 right-6 px-4 py-2.5 bg-gradient-to-r from-violet-500 to-indigo-600 rounded-full shadow-lg shadow-violet-200 flex items-center gap-2 text-white text-sm font-medium hover:scale-105 transition-transform z-40"
        title="就当前内容提问"
      >
        {open ? '✕' : '🤖 就当前内容提问'}
      </button>

      {open && (
        <div className="fixed top-0 right-0 h-full w-[350px] bg-white shadow-2xl z-50 flex flex-col border-l border-gray-200">
          <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-gradient-to-r from-violet-50 to-indigo-50">
            <div className="flex items-center gap-2">
              <span className="text-xl">🤖</span>
              <h3 className="font-bold text-gray-800 text-sm">就当前内容提问</h3>
            </div>
            <button onClick={handleClear} className="text-xs text-gray-400 hover:text-gray-600 px-2 py-1 rounded hover:bg-gray-100 transition-colors">清空</button>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 && (
              <div className="text-center text-gray-400 py-8">
                <p className="text-sm mb-3">可以问我关于当前内容的任何问题</p>
                <div className="space-y-1.5">
                  {quickQuestions.map((q, i) => (
                    <button key={i} onClick={() => setInput(q)}
                      className="block w-full text-xs text-left px-3 py-1.5 bg-gray-50 rounded-lg hover:bg-gray-100 transition-colors">
                      💡 {q}
                    </button>
                  ))}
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
                  {msg.role === 'assistant' && <span className="text-xs text-gray-400 block mb-1">AI</span>}
                  <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
                <div className="bg-gray-50 px-3 py-2 rounded-xl text-sm text-gray-400 border border-gray-100 animate-pulse">AI 正在思考...</div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          <div className="p-3 border-t border-gray-100 bg-white">
            <form onSubmit={handleSubmit} className="flex gap-2">
              <input ref={inputRef} type="text" value={input} onChange={e => setInput(e.target.value)}
                placeholder="提问..." className="flex-1 px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-400/50" disabled={loading} />
              <button type="submit" disabled={loading || !input.trim()}
                className="px-4 py-2 bg-gradient-to-r from-violet-500 to-indigo-600 text-white rounded-lg text-sm font-medium hover:opacity-90 disabled:opacity-50">
                发送
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
