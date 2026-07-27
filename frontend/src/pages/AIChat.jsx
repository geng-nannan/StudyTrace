import { useState, useRef, useEffect } from 'react'
import { Send, Bot, User, Trash2, Sparkles } from 'lucide-react'
import { useStore } from '../store/useStore.js'
import { useApplePress } from '../utils/applePress.js'
import { useToast } from '../components/ToastProvider.jsx'
import { env } from '../config/env.js'

export default function AIChat() {
  const toast = useToast()
  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [subject, setSubject] = useState('通用')
  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)
  const clearBtn = useApplePress()

  const subjects = ['通用', '数学', '物理', '化学', '生物', '历史', '地理', '政治', '英语', '语文']

  // 自动滚动到最新消息
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // 自动聚焦输入框
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!input.trim() || loading) return

    const userMessage = input.trim()
    setInput('')
    setMessages(prev => [...prev, { role: 'user', content: userMessage }])
    setLoading(true)

    try {
      const response = await fetch(`${env.apiBase}/ai/quiz`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: userMessage,
          mode: 'creative',
          context: `[学科：${subject}] 你是一位经验丰富、思维活跃的初中${subject}老师。请用发散、启发的方式回答学生的问题：\n1) 先直接解答问题核心；\n2) 拓展相关知识和背景；\n3) 从不同角度分析，提供跨学科联系；\n4) 用生动的类比和生活实例帮助理解；\n5) 结尾提出1-2个延伸思考问题，激发学生好奇心。\n回答要详尽但不啰嗦，适合初中生理解。`
        })
      })

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.error || '网络响应不正常')
      }

      const data = await response.json()

      if (!data.answer) {
        throw new Error('AI 返回内容为空')
      }

      setMessages(prev => [...prev, { role: 'assistant', content: data.answer }])
    } catch (error) {
      console.error('AI聊天错误:', error)
      toast.error('AI辅导请求失败：' + error.message)
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: '抱歉，我遇到了一些问题，请稍后再试。\n\n提示：请确认后端服务已启动（`cd backend && node src/index.js`）。'
      }])
    } finally {
      setLoading(false)
    }
  }

  const handleClear = () => {
    setMessages([])
    toast.success('对话已清空')
  }

  const handleQuickQuestion = (question) => {
    setInput(question)
    inputRef.current?.focus()
  }

  return (
    <div className="max-w-4xl mx-auto p-6 h-[calc(100vh-120px)] flex flex-col">
      {/* 标题栏 */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
            <Sparkles className="w-7 h-7 text-primary" />
            AI 智能辅导
          </h2>
          <p className="text-gray-700 mt-1">随时提问，AI老师为你详细解答</p>
        </div>
        <div className="flex items-center gap-3">
          {/* 学科选择 */}
          <select
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
          >
            {subjects.map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          {/* 清除按钮 */}
          <button
            onClick={handleClear}
            {...clearBtn.handlers}
            style={clearBtn.style}
            className="flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 rounded-lg transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            清空对话
          </button>
        </div>
      </div>

      {/* 聊天区域 */}
      <div className="flex-1 bg-white rounded-xl shadow-sm border border-gray-100 flex flex-col overflow-hidden">
        {/* 消息列表 */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400">
              <Bot className="w-16 h-16 mb-4 text-gray-300" />
              <p className="text-lg font-medium">你好！我是你的AI辅导老师</p>
              <p className="text-sm mt-2">你可以问我任何学习问题，我会详细为你解答</p>
              <div className="mt-6 grid grid-cols-2 gap-3">
                {[
                  '什么是光合作用？',
                  '如何求函数的导数？',
                  '解释一下牛顿第一定律',
                  '如何提高英语写作能力？'
                ].map((q, i) => (
                  <button
                    key={i}
                    onClick={() => handleQuickQuestion(q)}
                    className="px-4 py-3 text-sm text-left text-gray-600 bg-gray-50 rounded-lg hover:bg-primary/5 hover:text-primary transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg, i) => (
              <div key={i} className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>
                {/* 头像 */}
                <div className={`w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0 ${
                  msg.role === 'user' ? 'bg-primary text-white' : 'bg-gray-100 text-gray-600'
                }`}>
                  {msg.role === 'user' ? <User className="w-5 h-5" /> : <Bot className="w-5 h-5" />}
                </div>
                {/* 消息内容 */}
                <div className={`max-w-[70%] ${msg.role === 'user' ? 'items-end' : 'items-start'} flex flex-col`}>
                  <div className={`px-4 py-3 rounded-2xl ${
                    msg.role === 'user'
                      ? 'bg-primary text-white rounded-tr-sm'
                      : 'bg-gray-100 text-gray-800 rounded-tl-sm'
                  }`}>
                    <p className="text-sm whitespace-pre-wrap">{msg.content}</p>
                  </div>
                  <span className="text-xs text-gray-400 mt-1">
                    {msg.role === 'user' ? '你' : 'AI老师'} · {new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </div>
            ))
          )}
          {loading && (
            <div className="flex gap-3">
              <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center flex-shrink-0">
                <Bot className="w-5 h-5 text-gray-600" />
              </div>
              <div className="bg-gray-100 rounded-2xl rounded-tl-sm px-4 py-3">
                <div className="flex gap-1">
                  <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></span>
                  <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></span>
                  <span className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></span>
                </div>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* 输入区域 */}
        <form onSubmit={handleSubmit} className="border-t border-gray-100 p-4">
          <div className="flex gap-3">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="输入你的问题..."
              className="flex-1 px-4 py-3 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 text-sm"
              disabled={loading}
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              className="px-6 py-3 bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
            >
              <Send className="w-4 h-4" />
              发送
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
