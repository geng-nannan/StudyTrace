import { useRef, useState } from 'react'
import { useModalA11y } from '../../hooks/useModalA11y.js'
import { Sparkles, X } from 'lucide-react'
import { useStore } from '../../store/useStore.js'
import aiClient from '../../services/aiClient.js'

function normalizeGraph(data) {
  if (!Array.isArray(data?.nodes) || !Array.isArray(data?.links)) {
    throw new Error('AI 返回的图谱格式不完整')
  }

  const nodes = data.nodes.slice(0, 50).flatMap(node => {
    const id = node?.id == null ? '' : String(node.id).trim()
    const label = typeof node?.label === 'string' ? node.label.trim().replace(/\s+/g, ' ').slice(0, 100) : ''
    if (!id || !label) return []
    const group = Number(node.group)
    return [{ id, label, group: Number.isInteger(group) && group >= 1 && group <= 4 ? group : 4 }]
  })
  const nodeIds = new Set(nodes.map(node => node.id))
  const links = data.links.slice(0, 100).flatMap(link => {
    const source = link?.source == null ? '' : String(link.source)
    const target = link?.target == null ? '' : String(link.target)
    if (!source || !target || source === target || !nodeIds.has(source) || !nodeIds.has(target)) return []
    return [{ source, target, strength: Math.max(1, Math.min(3, Number(link.value) || 1)) }]
  })

  if (nodes.length < 2) throw new Error('AI 返回的有效知识点不足，无法生成图谱')
  return { nodes, links }
}

export default function AiGraphGenerator() {
  const graphNodes = useStore(state => state.graphNodes)
  const addGraphNode = useStore(state => state.addGraphNode)
  const addGraphLink = useStore(state => state.addGraphLink)
  const [open, setOpen] = useState(false)
  const { containerRef, onOverlayKeyDown } = useModalA11y({ open, onClose: () => setOpen(false) })
  const [topic, setTopic] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [draft, setDraft] = useState(null)
  const [applied, setApplied] = useState(null)

  const generate = async () => {
    if (!topic.trim() || loading) return
    setLoading(true)
    setError('')
    setDraft(null)
    setApplied(null)
    try {
      const response = await aiClient.generateGraph({ topic: topic.trim() })
      setDraft(normalizeGraph(response?.data))
    } catch (err) {
      setError(err.message || '生成失败，请稍后重试')
    } finally {
      setLoading(false)
    }
  }

  const applyDraft = () => {
    if (!draft) return
    const idByLabel = new Map(
      graphNodes.map(node => [String(node.label || '').trim().toLocaleLowerCase(), String(node.id)])
    )
    const idByGeneratedId = new Map()
    let addedNodes = 0
    let addedLinks = 0

    draft.nodes.forEach(node => {
      const key = node.label.toLocaleLowerCase()
      let localId = idByLabel.get(key)
      if (!localId) {
        const created = addGraphNode({ label: node.label, group: node.group })
        localId = String(created.id)
        idByLabel.set(key, localId)
        addedNodes += 1
      }
      idByGeneratedId.set(node.id, localId)
    })

    draft.links.forEach(link => {
      const source = idByGeneratedId.get(link.source)
      const target = idByGeneratedId.get(link.target)
      if (source && target && source !== target && addGraphLink(source, target, 'AI 生成关联', link.strength, 'related')) {
        addedLinks += 1
      }
    })

    setApplied({ addedNodes, addedLinks })
    setDraft(null)
  }

  return (
    <>
      <button
        onClick={() => { setOpen(true); setApplied(null); setError('') }}
        className="px-3 py-1.5 bg-violet-100 text-violet-700 rounded-lg text-sm font-medium hover:bg-violet-200 transition-colors inline-flex items-center gap-1.5"
      >
        <Sparkles size={15} />AI 生成图谱
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 bg-black/40 p-4 flex items-center justify-center"
          onClick={() => setOpen(false)}
          onKeyDown={onOverlayKeyDown}
        >
          <section
            ref={containerRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="ai-graph-title"
            tabIndex={-1}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-xl max-h-[90vh] overflow-hidden"
            onClick={event => event.stopPropagation()}>
            <header className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
              <div>
                <h2 id="ai-graph-title" className="font-semibold text-gray-800">AI 生成知识图谱</h2>
                <p className="text-xs text-gray-500 mt-1">先预览，再合并到现有图谱；不会覆盖已有知识点。</p>
              </div>
              <button onClick={() => setOpen(false)} aria-label="关闭" className="p-2 text-gray-400 hover:text-gray-700"><X size={18} /></button>
            </header>
            <div className="p-5 space-y-4 overflow-y-auto max-h-[70vh]">
              <label className="block text-sm font-medium text-gray-700">
                学习主题
                <input
                  value={topic}
                  onChange={event => setTopic(event.target.value)}
                  onKeyDown={event => { if (event.key === 'Enter') generate() }}
                  maxLength={120}
                  placeholder="例如：一次函数、细胞结构、文言文虚词"
                  className="mt-1.5 w-full px-3 py-2 border border-gray-200 rounded-lg outline-none focus:ring-2 focus:ring-violet-400"
                />
              </label>
              <p className="text-xs text-gray-400">主题会发送给已配置的 AI。生成结果先作为草稿展示，确认后才写入本地图谱。</p>
              {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
              {applied && <p role="status" className="text-sm text-emerald-700 bg-emerald-50 rounded-lg p-3">已合并 {applied.addedNodes} 个新知识点和 {applied.addedLinks} 条关联。</p>}
              {draft && (
                <div className="rounded-xl border border-violet-100 bg-violet-50/60 p-4 space-y-3">
                  <div className="flex items-center justify-between text-sm font-medium text-violet-900">
                    <span>生成结果预览</span>
                    <span>{draft.nodes.length} 个知识点 · {draft.links.length} 条有效关联</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {draft.nodes.slice(0, 14).map(node => (
                      <span key={node.id} className="px-2 py-1 bg-white border border-violet-100 rounded-full text-xs text-gray-700">{node.label}</span>
                    ))}
                    {draft.nodes.length > 14 && <span className="text-xs text-gray-500 py-1">另有 {draft.nodes.length - 14} 个</span>}
                  </div>
                  <button onClick={applyDraft} className="px-3 py-2 bg-violet-600 text-white rounded-lg text-sm font-medium hover:bg-violet-700">合并到现有图谱</button>
                </div>
              )}
            </div>
            <footer className="px-5 py-4 border-t border-gray-100 flex justify-end gap-2">
              <button onClick={() => setOpen(false)} className="px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg">关闭</button>
              <button onClick={generate} disabled={!topic.trim() || loading} className="px-4 py-2 text-sm text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50">
                {loading ? '正在生成…' : '生成预览'}
              </button>
            </footer>
          </section>
        </div>
      )}
    </>
  )
}
