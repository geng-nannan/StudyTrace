import { useState, useMemo, useEffect, useCallback } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../components/ToastProvider.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { SkeletonCard } from '../components/Skeleton.jsx'
import SortableList from '../components/SortableList.jsx'
import ContextMenu, { useContextMenu } from '../components/ContextMenu.jsx'
import SplitPane from '../components/SplitPane.jsx'
import GlobalTagSelector from '../components/tags/GlobalTagSelector.jsx'
import CuteIcon from '../components/CuteIcon.jsx'

export default function Flashcards() {
  const navigate = useNavigate()
  const toast = useToast()
  const flashcards = useStore((s) => s.flashcards)
  const notes = useStore((s) => s.notes)
  const addFlashcard = useStore((s) => s.addFlashcard)
  const deleteFlashcard = useStore((s) => s.deleteFlashcard)
  const deleteWithUndo = useStore((s) => s.deleteWithUndo)
  const reorderFlashcards = useStore((s) => s.reorderFlashcards)
  const updateFlashcard = useStore((s) => s.updateFlashcard)
  const previewFlashcardsFromNote = useStore((s) => s.previewFlashcardsFromNote)
  const confirmFlashcardsFromNote = useStore((s) => s.confirmFlashcardsFromNote)
  const cardTags = useStore((s) => s.cardTags)
  const addCardTag = useStore((s) => s.addCardTag)
  const starredCards = useStore((s) => s.starredCards)
  const toggleStarCard = useStore((s) => s.toggleStarCard)

  const [search, setSearch] = useState('')
  const [filterNoteId, setFilterNoteId] = useState('')
  const [filterTag, setFilterTag] = useState('')
  const [showStarredOnly, setShowStarredOnly] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [formFront, setFormFront] = useState('')
  const [formBack, setFormBack] = useState('')
  const [formTags, setFormTags] = useState([])
  const [editingCard, setEditingCard] = useState(null)
  const [generating, setGenerating] = useState(false)
  const [genNoteId, setGenNoteId] = useState('')
  const [generatedDrafts, setGeneratedDrafts] = useState([])
  const [genResult, setGenResult] = useState(null)
  const [showImport, setShowImport] = useState(false)
  const [importText, setImportText] = useState('')
  const [confirmState, setConfirmState] = useState(null)
  const { contextMenu, showContextMenu, hideContextMenu } = useContextMenu()

  const filteredCards = useMemo(() => {
    let result = [...flashcards].sort((a, b) => new Date(a.nextReviewDate) - new Date(b.nextReviewDate))
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(c => c.front.toLowerCase().includes(q) || c.back.toLowerCase().includes(q))
    }
    if (filterNoteId) {
      result = result.filter(c => c.noteId === filterNoteId)
    }
    if (filterTag) {
      result = result.filter(c => (c.tags || []).includes(filterTag))
    }
    if (showStarredOnly) {
      result = result.filter(c => starredCards.includes(c.id))
    }
    return result
  }, [flashcards, search, filterNoteId, filterTag, showStarredOnly, starredCards])

  const dueCount = flashcards.filter(c => new Date(c.nextReviewDate) <= new Date()).length
  const newCount = flashcards.filter(c => (c.repetitions || 0) === 0).length
  const masteredCount = flashcards.filter(c => (c.repetitions || 0) >= 4).length

  // 键盘快捷键
  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
        e.preventDefault()
        openNew()
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault()
        document.querySelector('input[placeholder*="搜索"]')?.focus()
      }
      if (e.key === 'Escape' && showForm) {
        e.preventDefault()
        handleCloseEditor()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [showForm])

  const openNew = () => {
    setEditingCard(null)
    setFormFront('')
    setFormBack('')
    setFormTags([])
    setShowForm(true)
  }

  const openEdit = (card) => {
    setEditingCard(card)
    setFormFront(card.front)
    setFormBack(card.back)
    setFormTags(card.tags || [])
    setShowForm(true)
  }

  const handleCloseEditor = () => {
    setShowForm(false)
    setEditingCard(null)
    setGenResult(null)
  }

  const handleSave = () => {
    if (!formFront.trim() || !formBack.trim()) return
    if (editingCard) {
      updateFlashcard(editingCard.id, { front: formFront.trim(), back: formBack.trim(), tags: formTags })
    } else {
      addFlashcard({ front: formFront.trim(), back: formBack.trim(), tags: formTags })
    }
    setShowForm(false)
  }

  const handleDelete = (id, front) => {
    setConfirmState({
      title: '删除闪卡',
      message: `确定要删除这张闪卡吗？\n\n"${front.slice(0, 30)}"\n\n（删除后可在5秒内撤销）`,
      danger: true,
      onConfirm: async () => {
        const card = flashcards.find(c => c.id === id)
        if (card) {
          // 必须等待真实删除结果：只改内存会让闪卡在刷新后从 IndexedDB 复活（ST-AUD-018）
          const res = await deleteWithUndo('flashcard', card)
          if (!res?.ok) {
            toast.error('删除失败：' + (res?.error || '记录已保留，请重试'))
            return
          }
        }
        if (editingCard?.id === id) handleCloseEditor()
      },
    })
  }

  const handleGenerate = async () => {
    if (!genNoteId) return
    setGenerating(true)
    try {
      const previews = await previewFlashcardsFromNote(genNoteId)
      setGeneratedDrafts(previews || [])
    } catch (err) {
      setGenResult({ success: false, error: err.message })
    } finally {
      setGenerating(false)
    }
  }

  const handleConfirmDrafts = async () => {
    if (generatedDrafts.length === 0) return
    setGenerating(true)
    try {
      const cards = await confirmFlashcardsFromNote(genNoteId, generatedDrafts)
      setGenResult({ success: true, count: cards.length })
      setGeneratedDrafts([])
    } catch (err) {
      setGenResult({ success: false, error: err.message })
    } finally {
      setGenerating(false)
    }
  }

  const handleCancelDrafts = () => {
    setGeneratedDrafts([])
    setGenResult(null)
  }

  // 批量导入（Q:...\nA:...格式）
  const handleImport = () => {
    const lines = importText.split('\n')
    const hasQ = lines.some(l => l.trim().startsWith('Q:') || l.trim().startsWith('Q：'))
    const hasA = lines.some(l => l.trim().startsWith('A:') || l.trim().startsWith('A：'))
    if (!hasQ || !hasA) {
      toast.error('导入格式错误！请使用 Q: / A: 格式，每行一对。')
      return
    }
    const cards = []
    let currentQ = null
    for (const line of lines) {
      const trimmed = line.trim()
      if (trimmed.startsWith('Q:') || trimmed.startsWith('Q：')) {
        currentQ = trimmed.replace(/^[Qq][：:]\s*/, '').trim()
      } else if ((trimmed.startsWith('A:') || trimmed.startsWith('A：')) && currentQ) {
        const answer = trimmed.replace(/^[Aa][：:]\s*/, '').trim()
        if (currentQ && answer) {
          cards.push({ front: currentQ, back: answer })
          currentQ = null
        }
      }
    }
    if (cards.length === 0) {
      toast.error('未找到有效的 Q:A 配对，请检查格式！')
      return
    }
    cards.forEach(c => addFlashcard(c))
    setImportText('')
    setShowImport(false)
    toast.success(`成功导入 ${cards.length} 张闪卡！`)
  }

  // 导出所有闪卡
  const handleExportAll = () => {
    const text = flashcards.map(c => `Q: ${c.front}\nA: ${c.back}\n`).join('\n')
    const blob = new Blob([text], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `闪卡备份_${new Date().toISOString().split('T')[0]}.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  const noteMap = useMemo(() => {
    const map = {}
    notes.forEach(n => { map[n.id] = n.title })
    return map
  }, [notes])

  const allCardTags = useMemo(() => {
    const set = new Set(cardTags)
    flashcards.forEach(c => (c.tags || []).forEach(t => set.add(t)))
    return Array.from(set).sort()
  }, [cardTags, flashcards])

  return (
    <div className="h-screen flex flex-col bg-gray-50 overflow-hidden">
      {/* 顶部标题栏 */}
      <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-gray-200 flex-shrink-0">
        <div>
          <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2"><CuteIcon name="book" size={24} className="text-amber-500" />闪卡</h2>
          <p className="text-sm text-gray-500 mt-0.5">SM-2 间隔重复 · 科学记忆</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowImport(true)}
            className="px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors text-sm">
            <CuteIcon name="upload" size={16} />导入
          </button>
          <button onClick={handleExportAll}
            className="px-3 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors text-sm">
            <CuteIcon name="archive" size={16} />导出
          </button>
          <button onClick={openNew}
            className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors font-medium text-sm">
            ＋ 新建
          </button>
        </div>
      </div>

      {/* 可拖拽分栏：左侧列表 | 右侧编辑区 */}
      <div className="flex-1 overflow-hidden">
        <SplitPane
          left={
            <div className="h-full flex flex-col bg-white border-r border-gray-200">
              {/* 搜索和过滤（固定区） */}
              <div className="p-4 pb-2 flex-shrink-0 space-y-2">
                <div className="relative">
                  <CuteIcon name="search" size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input type="text" placeholder="搜索闪卡..." value={search} onChange={e => setSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50" />
                </div>
                <div className="flex gap-2">
                  <select value={filterNoteId} onChange={e => setFilterNoteId(e.target.value)}
                    className="flex-1 px-2 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 bg-white">
                    <option value="">全部来源</option>
                    {notes.map(n => <option key={n.id} value={n.id}>{n.title}</option>)}
                  </select>
                  <div className="flex-1">
                    <GlobalTagSelector
                      mode="single"
                      selected={filterTag ? [filterTag] : []}
                      onChange={(tags) => setFilterTag(tags[0] || '')}
                      allowCreate={false}
                      showCounts={true}
                    />
                  </div>
                  <button onClick={() => setShowStarredOnly(!showStarredOnly)}
                    className={`px-2 py-1.5 rounded-lg border text-xs transition-colors ${showStarredOnly ? 'bg-amber-50 border-amber-300 text-amber-700' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
                    {showStarredOnly ? '★' : '☆'}
                  </button>
                </div>
                {/* AI 生成 */}
                <div className="flex gap-2 items-center">
                  <select value={genNoteId} onChange={e => setGenNoteId(e.target.value)}
                    className="flex-1 px-2 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 bg-white">
                    <option value="">选择笔记生成...</option>
                    {notes.map(n => <option key={n.id} value={n.id}>{n.title}</option>)}
                  </select>
                  <button onClick={handleGenerate} disabled={!genNoteId || generating}
                    className="px-3 py-1.5 bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition-colors disabled:opacity-50 text-xs whitespace-nowrap">
                    {generating ? '生成中…' : <><CuteIcon name="wand" size={14} />生成</>}
                  </button>
                </div>
                {genResult && (
                  <div className={`text-xs px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 ${genResult.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                    <CuteIcon name={genResult.success ? 'checkCircle' : 'warning'} size={14} />
                    {genResult.success ? `成功生成 ${genResult.count} 张闪卡！` : genResult.error}
                  </div>
                )}
                {/* 草稿预览：显示已生成但未确认的闪卡 */}
                {generatedDrafts.length > 0 && !genResult?.success && (
                  <div className="bg-white rounded-lg border border-amber-200 p-3 space-y-3">
                    {generatedDrafts.some(c => c?._source === 'local-fallback') && (
                      <p className="text-xs px-2 py-1.5 rounded bg-amber-100 text-amber-800 leading-relaxed">
                        ⚠️ AI 生成失败，下面是按笔记前几行拼出的<b>本地草稿</b>，<b>不是 AI</b> 结果。
                      </p>
                    )}
                    {generatedDrafts.some(c => c?._noteTruncated === true) && (
                      <p className="text-xs text-amber-700">
                        笔记较长，发送给 AI 的内容<b>已截断</b>（仅前 256KB）。
                      </p>
                    )}
                    <p className="text-xs font-semibold text-amber-700">
                      草稿 ({generatedDrafts.length} 张) — 确认后加入复习
                    </p>
                    <div className="space-y-2 max-h-48 overflow-y-auto">
                      {generatedDrafts.map((card, i) => (
                        <div key={i} className="p-2 bg-amber-50 rounded-md">
                          <p className="text-xs font-medium text-gray-800">{card.front || card.question}</p>
                          <p className="text-xs text-gray-500 mt-0.5">{card.back || card.answer}</p>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={handleConfirmDrafts}
                        disabled={generating}
                        className="flex-1 py-1.5 bg-green-600 text-white rounded text-xs font-medium hover:bg-green-700 disabled:bg-gray-300 disabled:text-gray-500"
                      >
                        {generating ? '正在加入…' : '✓ 确认加入'}
                      </button>
                      <button
                        onClick={handleCancelDrafts}
                        disabled={generating}
                        className="flex-1 py-1.5 bg-white text-gray-600 border border-gray-200 rounded text-xs hover:bg-gray-50 disabled:opacity-50"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}
                {/* T26: 快捷跳转按钮 */}
                <div className="flex gap-1.5">
                  <button onClick={() => navigate('/notes')} className="px-2 py-1 rounded text-xs bg-amber-50 text-amber-600 hover:bg-amber-100 transition-colors inline-flex items-center gap-1"><CuteIcon name="note" size={13} />笔记</button>
                  <button onClick={() => navigate('/review')} className="px-2 py-1 rounded text-xs bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors inline-flex items-center gap-1"><CuteIcon name="book" size={13} />复习</button>
                  <button onClick={() => navigate('/adaptive-path')} className="px-2 py-1 rounded text-xs bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition-colors inline-flex items-center gap-1"><CuteIcon name="network" size={13} />图谱</button>
                </div>
              </div>

              {/* 闪卡列表（可滚动区） */}
              <div className="flex-1 overflow-y-auto px-4 pb-4">
                {filteredCards.length === 0 ? (
                  <div className="text-center text-gray-400 py-12">
                    <CuteIcon name="book" size={36} className="text-amber-400 mb-2" />
                    <p className="text-sm">{search || filterNoteId || filterTag || showStarredOnly ? '没有找到匹配的闪卡' : '还没有闪卡'}</p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {filteredCards.map(card => {
                      const isActive = editingCard?.id === card.id
                      const isDue = new Date(card.nextReviewDate) <= new Date()
                      const rep = (card.repetitions !== undefined ? card.repetitions : (card.intervalLevel || 0))
                      return (
                        <div
                          key={card.id}
                          onClick={() => openEdit(card)}
                          className={`group px-3 py-2.5 rounded-lg cursor-pointer transition-all text-sm
                            ${isActive
                              ? 'bg-primary/10 border border-primary/30'
                              : 'hover:bg-gray-50 border border-transparent'}
                          `}>
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-medium line-clamp-1 flex-1 text-gray-800">{card.front}</h4>
                            <div className="flex items-center gap-1 shrink-0">
                              {starredCards.includes(card.id) && <span className="text-amber-400 text-xs">★</span>}
                              {isDue && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-danger/10 text-danger">待复习</span>}
                            </div>
                          </div>
                          <p className="text-xs text-gray-500 mt-1 line-clamp-2">{card.back}</p>
                          <div className="flex items-center justify-between mt-1.5">
                            <span className="text-[10px] text-gray-400">
                              {new Date(card.nextReviewDate).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}
                              {' · '}复习{rep}次
                            </span>
                            {(card.tags || []).length > 0 && (
                              <div className="flex gap-1">
                                {(card.tags || []).slice(0, 2).map(tag => (
                                  <span key={tag} className="text-[10px] px-1.5 py-0.5 bg-gray-100 text-gray-500 rounded-full">{tag}</span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          }
          right={
            showForm ? (
              <div className="h-full flex flex-col bg-white">
                {/* 编辑区头部 */}
                <div className="flex items-center justify-between px-6 py-3 border-b border-gray-100 flex-shrink-0">
                  <h3 className="text-base font-semibold text-gray-800 inline-flex items-center gap-1.5">
                    {editingCard ? <><CuteIcon name="pen" size={16} />编辑闪卡</> : <>＋ 新建闪卡</>}
                  </h3>
                  <button onClick={handleCloseEditor}
                    className="text-gray-400 hover:text-gray-600 text-lg leading-none">&times;</button>
                </div>

                {/* 编辑表单（可滚动区） */}
                <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">正面（问题）</label>
                    <textarea value={formFront} onChange={e => setFormFront(e.target.value)} rows={3}
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">背面（答案）</label>
                    <textarea value={formBack} onChange={e => setFormBack(e.target.value)} rows={5}
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">标签</label>
                    <GlobalTagSelector
                      mode="multi"
                      selected={formTags}
                      onChange={(tags) => setFormTags(tags)}
                      allowCreate={true}
                    />
                  </div>
                </div>

                {/* 编辑区底部保存栏 */}
                <div className="flex items-center justify-end gap-3 px-6 py-3 border-t border-gray-100 flex-shrink-0">
                  <button onClick={handleCloseEditor}
                    className="px-4 py-1.5 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">取消</button>
                  <button onClick={handleSave} disabled={!formFront.trim() || !formBack.trim()}
                    className="px-4 py-1.5 text-sm bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50">
                    {editingCard ? '保存' : '创建'}
                  </button>
                </div>
              </div>
            ) : (
              /* 右侧空状态 */
              <div className="h-full flex items-center justify-center bg-white">
                <div className="text-center text-gray-400">
                  <p className="text-5xl mb-4">🃏</p>
                  <p className="text-lg font-medium">选择左侧闪卡开始编辑</p>
                  <p className="text-sm mt-1">或点击"新建"创建一张闪卡</p>
                </div>
              </div>
            )
          }
          minLeft={250}
          minRight={380}
          defaultLeftRatio={0.3}
          storageKey="studytrace-flashcards-split"
        />
      </div>

      {/* 批量导入弹窗 */}
      {showImport && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setShowImport(false)}>
          <div className="bg-white rounded-xl shadow-xl w-full max-w-lg" onClick={e => e.stopPropagation()}>
            <div className="p-6 border-b border-gray-100">
              <h3 className="text-xl font-semibold text-gray-800 inline-flex items-center gap-1.5"><CuteIcon name="download" size={20} />批量导入闪卡</h3>
              <p className="text-sm text-gray-500 mt-1">格式：每对闪卡用 Q: 和 A: 开头</p>
            </div>
            <div className="p-6">
              <textarea value={importText} onChange={e => setImportText(e.target.value)} rows={12} placeholder={`Q: 什么是艾宾浩斯遗忘曲线？\nA: 描述人类记忆随时间衰减的规律\n\nQ: 间隔重复的核心原理\nA: 在遗忘即将发生时进行复习`}
                className="w-full px-4 py-2.5 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y font-mono text-sm" />
            </div>
            <div className="p-6 border-t border-gray-100 flex justify-end gap-3">
              <button onClick={() => setShowImport(false)}
                className="px-5 py-2 text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">取消</button>
              <button onClick={handleImport} disabled={!importText.trim()}
                className="px-5 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 disabled:opacity-50">导入</button>
            </div>
          </div>
        </div>
      )}

      {/* 右键菜单 */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={hideContextMenu}
        />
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
