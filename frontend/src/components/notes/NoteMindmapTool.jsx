import { useRef, useState } from 'react'
import { useModalA11y } from '../../hooks/useModalA11y.js'
import { BrainCircuit, Copy, X } from 'lucide-react'
import aiClient from '../../services/aiClient.js'

function normalizeMindmap(data) {
  let remainingNodes = 80
  const normalizeNode = (node, depth) => {
    if (!node || depth > 6 || remainingNodes <= 0) return null
    const topic = typeof node.topic === 'string' ? node.topic.trim().replace(/\s+/g, ' ').slice(0, 120) : ''
    if (!topic) return null
    remainingNodes -= 1
    const children = Array.isArray(node.children)
      ? node.children.map(child => normalizeNode(child, depth + 1)).filter(Boolean)
      : []
    return { topic, children }
  }

  return normalizeNode({ topic: data?.topic, children: data?.children }, 0)
}

function mindmapToMarkdown(node, depth = 0) {
  const line = `${'  '.repeat(depth)}- ${node.topic}`
  return [line, ...node.children.flatMap(child => mindmapToMarkdown(child, depth + 1))].join('\n')
}

function MindmapTree({ node, depth = 0 }) {
  return (
    <li className="text-sm text-gray-700">
      <span className={depth === 0 ? 'font-semibold text-violet-900' : ''}>{node.topic}</span>
      {node.children.length > 0 && (
        <ul className="ml-4 mt-1 space-y-1 border-l border-violet-100 pl-3">
          {node.children.map((child, index) => <MindmapTree key={`${depth}-${index}-${child.topic}`} node={child} depth={depth + 1} />)}
        </ul>
      )}
    </li>
  )
}

export default function NoteMindmapTool({ title, content, onInsert }) {
  const [open, setOpen] = useState(false)
  const { containerRef, onOverlayKeyDown } = useModalA11y({ open, onClose: () => setOpen(false) })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [mindmap, setMindmap] = useState(null)
  const [copied, setCopied] = useState(false)

  const generate = async () => {
    if (!content?.trim() || loading) return
    setLoading(true)
    setError('')
    setMindmap(null)
    setCopied(false)
    try {
      const response = await aiClient.mindmap({
        noteTitle: title?.trim() || '无标题',
        // 后端默认单字段载荷预算为 64KB，限制字符数以给中文和请求元数据留余量。
        noteContent: Array.from(content).slice(0, 12000).join(''),
      })
      const normalized = normalizeMindmap(response?.data)
      if (!normalized?.children?.length) throw new Error('AI 返回的思维导图没有可用分支')
      setMindmap(normalized)
    } catch (err) {
      setError(err.message || '生成失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  const copyMarkdown = async () => {
    if (!mindmap) return
    try {
      await navigator.clipboard.writeText(`## ${mindmap.topic}\n\n${mindmapToMarkdown(mindmap)}`)
      setCopied(true)
    } catch {
      setError('复制失败，请检查浏览器剪贴板权限')
    }
  }

  return (
    <>
      <button
        onClick={() => { setOpen(true); setError('') }}
        disabled={!content?.trim()}
        title="当前标题和正文会发送给已配置的 AI；原笔记不会自动修改"
        className="text-xs px-2.5 py-1.5 bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1"
      >
        <BrainCircuit size={14} />AI 思维导图
      </button>

      {open && (
        <div
          className="fixed inset-0 z-[60] bg-black/40 p-4 flex items-center justify-center"
          onClick={() => setOpen(false)}
          onKeyDown={onOverlayKeyDown}
        >
          <section
            ref={containerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="mindmap-title"
            tabIndex={-1}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col"
            onClick={event => event.stopPropagation()}>
            <header className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h2 id="mindmap-title" className="font-semibold text-gray-800">从笔记生成思维导图</h2>
                <p className="text-xs text-gray-500 mt-1">点击生成后会发送当前标题和正文；结果先预览，不会自动保存到笔记。</p>
              </div>
              <button onClick={() => setOpen(false)} aria-label="关闭" className="p-2 text-gray-400 hover:text-gray-700"><X size={18} /></button>
            </header>
            <div className="p-5 overflow-y-auto space-y-4">
              {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
              {mindmap ? (
                <div className="rounded-xl border border-violet-100 bg-violet-50/50 p-4">
                  <ul><MindmapTree node={mindmap} /></ul>
                </div>
              ) : (
                <p className="text-sm text-gray-500">生成结果会以可编辑的 Markdown 插入当前笔记草稿。</p>
              )}
            </div>
            <footer className="px-5 py-4 border-t border-gray-100 flex flex-wrap justify-end gap-2">
              {mindmap && (
                <>
                  <button onClick={copyMarkdown} className="px-3 py-2 text-sm text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg inline-flex items-center gap-1.5"><Copy size={14} />{copied ? '已复制' : '复制 Markdown'}</button>
                  <button onClick={() => { onInsert?.(`## ${mindmap.topic}\n\n${mindmapToMarkdown(mindmap)}`); setOpen(false) }} className="px-3 py-2 text-sm text-white bg-violet-600 hover:bg-violet-700 rounded-lg">插入到笔记草稿</button>
                </>
              )}
              <button onClick={() => setOpen(false)} className="px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">关闭</button>
              <button onClick={generate} disabled={!content?.trim() || loading} className="px-4 py-2 text-sm text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50">
                {loading ? '正在生成…' : mindmap ? '重新生成' : '生成预览'}
              </button>
            </footer>
          </section>
        </div>
      )}
    </>
  )
}
