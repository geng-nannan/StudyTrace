import { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { useStore } from '../store/useStore.js'
import { useParams, useNavigate } from 'react-router-dom'
import { useApplePress } from '../utils/applePress.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { SkeletonBlock } from '../components/Skeleton.jsx'
import ContextMenu, { useContextMenu } from '../components/ContextMenu.jsx'
import SplitPane from '../components/SplitPane.jsx'
import GlobalTagSelector from '../components/tags/GlobalTagSelector.jsx'
import CycleProgressBar from '../components/cycle/CycleProgressBar.jsx'
import RelatedContentCard from '../components/related/RelatedContentCard.jsx'

const NOTE_TEMPLATES = [
  {
    name: '空白笔记',
    title: '',
    content: '',
  },
  {
    name: '康奈尔笔记',
    title: '康奈尔笔记',
    content: `## 线索/问题
-

## 笔记内容
（在此记录课堂/阅读的核心内容）

## 总结
（用几句话总结本节要点）`,
  },
  {
    name: '费曼技巧',
    title: '费曼学习',
    content: `## 概念
（要学习的概念是什么？）

## 用简单语言解释
（想象你在教一个12岁孩子）

## 卡住的地方
（哪里解释不清楚？）

## 类比/比喻
（用什么生活中的例子类比？）

## 最终简化版
（最简洁的表述）`,
  },
  {
    name: '问题-答案',
    title: '问题探索',
    content: `## 核心问题
（你要解决什么问题？）

## 已知信息
-

## 假设
-

## 推理过程
（逐步推导）

## 结论
（最终答案）`,
  },
]

export default function Notes() {
  const navigate = useNavigate()
  const { noteId: urlNoteId } = useParams()
  const notes = useStore((s) => s.notes)
  const addNote = useStore((s) => s.addNote)
  const updateNote = useStore((s) => s.updateNote)
  const deleteNote = useStore((s) => s.deleteNote)
  const deleteWithUndo = useStore((s) => s.deleteWithUndo)
  const reorderNotes = useStore((s) => s.reorderNotes)
  const getAllTags = useStore((s) => s.getAllTags)
  const generateFlashcardsFromNote = useStore((s) => s.generateFlashcardsFromNote)
  const getRelatedNotes = useStore((s) => s.getRelatedNotes)
  const parseNoteLinks = useStore((s) => s.parseNoteLinks)
  const exportNoteAsMarkdown = useStore((s) => s.exportNoteAsMarkdown)
  const autoSaveInterval = useStore((s) => s.autoSaveInterval)
  // ==================== 互联升级新增 ====================
  const startLearningCycle = useStore((s) => s.startLearningCycle)
  const getNoteCycleProgress = useStore((s) => s.getNoteCycleProgress)
  const skipCycleStep = useStore((s) => s.skipCycleStep)
  const globalTags = useStore((s) => s.globalTags)

  const [search, setSearch] = useState('')
  const [selectedTag, setSelectedTag] = useState('')
  const [editingNote, setEditingNote] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [formTitle, setFormTitle] = useState('')
  const [formContent, setFormContent] = useState('')
  const [formTags, setFormTags] = useState([])
  const [generating, setGenerating] = useState(false)
  const [genResult, setGenResult] = useState(null)
  const [previewMode, setPreviewMode] = useState(false)
  const [showTemplatePicker, setShowTemplatePicker] = useState(false)
  const [relatedNotes, setRelatedNotes] = useState([])
  const [lastSaved, setLastSaved] = useState(null)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const autoSaveTimerRef = useRef(null)
  const [confirmState, setConfirmState] = useState(null)
  const { contextMenu, showContextMenu, hideContextMenu } = useContextMenu()
  // ==================== 互联升级新增 ====================
  const [activeCycleId, setActiveCycleId] = useState(null)

  // 自动保存：根据设置间隔防抖
  useEffect(() => {
    if (!hasUnsavedChanges || !formTitle.trim()) return
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    autoSaveTimerRef.current = setTimeout(() => {
      if (editingNote) {
        updateNote(editingNote.id, { title: formTitle.trim(), content: formContent, tags: formTags })
      }
      setLastSaved(new Date())
      setHasUnsavedChanges(false)
      autoSaveTimerRef.current = null
    }, autoSaveInterval * 1000)
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
      }
    }
  }, [formTitle, formContent, formTags, editingNote, hasUnsavedChanges, updateNote, autoSaveInterval])

  // 标记有未保存的更改
  const markUnsaved = useCallback(() => {
    if (formTitle.trim()) {
      setHasUnsavedChanges(true)
    }
  }, [formTitle])

  const lastUrlNoteId = useRef(null)
  const allTags = getAllTags()

  // 键盘快捷键
  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        if (editingNote && hasUnsavedChanges) {
          updateNote(editingNote.id, { title: formTitle.trim(), content: formContent, tags: formTags })
          setHasUnsavedChanges(false)
          setLastSaved(new Date())
        } else if (!editingNote && formTitle.trim()) {
          const newNote = addNote({ title: formTitle.trim(), content: formContent, tags: formTags })
          setEditingNote(newNote)
          setHasUnsavedChanges(false)
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
        e.preventDefault()
        openNew()
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'e') {
        e.preventDefault()
        if (editingNote) {
          exportNoteAsMarkdown(editingNote.id)
        }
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
  }, [editingNote, hasUnsavedChanges, formTitle, formContent, formTags, showForm])

  // 路由参数打开笔记
  useEffect(() => {
    if (urlNoteId && urlNoteId !== lastUrlNoteId.current) {
      lastUrlNoteId.current = urlNoteId
      const note = notes.find(n => n.id === urlNoteId)
      if (note) {
        openEdit(note)
      }
    }
  }, [urlNoteId, notes])

  const filteredNotes = useMemo(() => {
    let result = [...notes].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(n => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q))
    }
    if (selectedTag) {
      result = result.filter(n => (n.tags || []).includes(selectedTag))
    }
    return result
  }, [notes, search, selectedTag])

  const openNew = () => {
    setEditingNote(null)
    setFormTitle('')
    setFormContent('')
    setFormTags([])
    setShowForm(true)
    setGenResult(null)
    setPreviewMode(false)
    setShowTemplatePicker(false)
    setHasUnsavedChanges(false)
    setActiveCycleId(null)
  }

  const openEdit = (note) => {
    setEditingNote(note)
    setFormTitle(note.title)
    setFormContent(note.content || '')
    setFormTags(note.tags || [])
    setShowForm(true)
    setGenResult(null)
    setPreviewMode(false)
    setRelatedNotes(getRelatedNotes(note.id))
    setHasUnsavedChanges(false)
    // 检查是否有进行中的闭环
    const cycleProgress = getNoteCycleProgress(note.id)
    if (cycleProgress) {
      setActiveCycleId(cycleProgress.id)
    } else {
      setActiveCycleId(null)
    }
  }

  const applyTemplate = (tpl) => {
    setFormTitle(tpl.title)
    setFormContent(tpl.content)
    setShowTemplatePicker(false)
  }

  const handleSave = () => {
    if (!formTitle.trim()) return
    if (editingNote) {
      updateNote(editingNote.id, { title: formTitle.trim(), content: formContent, tags: formTags })
    } else {
      const newNote = addNote({ title: formTitle.trim(), content: formContent, tags: formTags })
      setEditingNote(newNote)
    }
    setHasUnsavedChanges(false)
    setLastSaved(new Date())
    setShowForm(false)
  }

  const handleDelete = (id, title) => {
    setConfirmState({
      title: '删除笔记',
      message: `确定要删除笔记"${title}"吗？\n\n（删除后可在5秒内撤销）`,
      danger: true,
      onConfirm: () => {
        const note = notes.find(n => n.id === id)
        if (note) deleteWithUndo('note', note)
        if (editingNote?.id === id) handleCloseEditor()
      },
    })
  }

  const handleCloseEditor = () => {
    setShowForm(false)
    setEditingNote(null)
    setGenResult(null)
    setActiveCycleId(null)
  }

  // ==================== 互联升级新增：闭环操作 ====================
  /** 开始学习闭环 */
  const handleStartCycle = () => {
    if (!editingNote) return
    const cycle = startLearningCycle(editingNote.id)
    if (cycle) {
      setActiveCycleId(cycle.id)
    }
  }

  /** 闭环步骤点击跳转 */
  const handleCycleStepClick = (stepName) => {
    if (!editingNote) return
    const navMap = {
      flashcard: '/flashcards',
      review: '/review',
      feynman: '/feynman',
      reflection: '/reflections',
    }
    if (navMap[stepName]) {
      navigate(navMap[stepName])
    }
  }

  /** 闭环步骤跳过 */
  const handleCycleSkip = (stepName) => {
    if (!activeCycleId) return
    skipCycleStep(activeCycleId, stepName)
  }

  const handleGenerate = async (noteId) => {
    setGenerating(true)
    setGenResult(null)
    try {
      const cards = await generateFlashcardsFromNote(noteId)
      setGenResult({ noteId, success: true, count: cards.length })
    } catch (err) {
      setGenResult({ noteId, success: false, error: err.message })
    } finally {
      setGenerating(false)
    }
  }

  const handleExportMarkdown = (noteId) => {
    const md = exportNoteAsMarkdown(noteId)
    const blob = new Blob([md], { type: 'text/markdown' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const note = notes.find(n => n.id === noteId)
    a.href = url
    a.download = `${(note?.title || '笔记').replace(/[^\w\u4e00-\u9fa5]/g, '_')}.md`
    a.click()
    URL.revokeObjectURL(url)
  }

  // 简单的 Markdown 渲染（带 HTML 转义防 XSS）
  const escapeHtml = (unsafe) => {
    return unsafe
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
  }
  const renderMarkdown = (text) => {
    if (!text) return ''
    let html = escapeHtml(text)
      .replace(/^### (.*$)/gim, '<h3 class="text-lg font-semibold text-gray-800 mt-4 mb-2">$1</h3>')
      .replace(/^## (.*$)/gim, '<h2 class="text-xl font-bold text-gray-800 mt-5 mb-2">$1</h2>')
      .replace(/^# (.*$)/gim, '<h1 class="text-2xl font-bold text-gray-800 mt-6 mb-3">$1</h1>')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/^- (.*$)/gim, '<li class="ml-4 text-gray-700">$1</li>')
      .replace(/`([^`]+)`/g, '<code class="bg-gray-100 px-1 rounded text-sm text-red-600">$1</code>')
      .replace(/\[\[([^\]]+)\]\]/g, '<span class="text-primary bg-primary/10 px-1 rounded cursor-pointer">[[ $1 ]]</span>')
    return html.replace(/\n/g, '<br/>')
  }

  return (
    <div className="h-screen flex flex-col bg-gray-50 overflow-hidden">
      {/* 顶部标题栏 */}
      <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-gray-200 flex-shrink-0">
        <div>
          <h2 className="text-2xl font-bold text-gray-800">📝 笔记</h2>
          <p className="text-sm text-gray-500 mt-0.5">记录你的学习笔记，随时回顾 · 支持 [[双向链接]]</p>
        </div>
        <div className="flex gap-2 items-center">
          {editingNote && (
            <span className="text-xs flex items-center gap-1.5 mr-2">
              {hasUnsavedChanges && <span className="text-amber-500 animate-pulse">● 未保存</span>}
              {lastSaved && !hasUnsavedChanges && <span className="text-green-500">✓ 已保存</span>}
            </span>
          )}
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
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
                  <input type="text" placeholder="搜索笔记标题或内容..." value={search} onChange={e => setSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50" />
                </div>
                {allTags.length > 0 && (
                  <GlobalTagSelector
                    mode="single"
                    selected={selectedTag ? [selectedTag] : []}
                    onChange={(tags) => setSelectedTag(tags[0] || '')}
                    allowCreate={false}
                    showCounts={true}
                  />
                )}
                {/* T25: 快捷跳转按钮 */}
                <div className="flex gap-1.5 pt-1">
                  <button onClick={() => navigate('/flashcards')} className="px-2 py-1 rounded text-xs bg-green-50 text-green-600 hover:bg-green-100 transition-colors">🃏 闪卡</button>
                  <button onClick={() => navigate('/review')} className="px-2 py-1 rounded text-xs bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors">📖 复习</button>
                  <button onClick={() => navigate('/adaptive-path')} className="px-2 py-1 rounded text-xs bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition-colors">🕸️ 图谱</button>
                  <button onClick={() => navigate('/feynman')} className="px-2 py-1 rounded text-xs bg-violet-50 text-violet-600 hover:bg-violet-100 transition-colors">🎓 费曼</button>
                </div>
              </div>

              {/* 笔记列表（可滚动区） */}
              <div className="flex-1 overflow-y-auto px-4 pb-4">
                {filteredNotes.length === 0 ? (
                  <div className="text-center text-gray-400 py-12">
                    <p className="text-3xl mb-2">📝</p>
                    <p className="text-sm">{search || selectedTag ? '没有找到匹配的笔记' : '还没有笔记'}</p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    {filteredNotes.map(note => {
                      const isActive = editingNote?.id === note.id
                      return (
                        <div
                          key={note.id}
                          onClick={() => openEdit(note)}
                          onContextMenu={(e) => {
                            e.preventDefault()
                            showContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              items: [
                                { icon: '✏️', label: '编辑', onClick: () => openEdit(note) },
                                { icon: '🗑️', label: '删除', onClick: () => handleDelete(note.id, note.title) },
                                { icon: '📋', label: '复制内容', onClick: () => { navigator.clipboard.writeText(note.content); toast.success('已复制到剪贴板') } },
                                { icon: '🃏', label: '生成闪卡', onClick: () => handleGenerate(note.id) },
                                { icon: '🕸️', label: '查看知识图谱', onClick: () => navigate('/adaptive-path') },
                              ]
                            })
                          }}
                          className={`group px-3 py-2.5 rounded-lg cursor-pointer transition-all text-sm
                            ${isActive
                              ? 'bg-primary/10 border border-primary/30 text-primary font-medium'
                              : 'hover:bg-gray-50 border border-transparent text-gray-700'}
                          `}>
                          <div className="flex items-start justify-between gap-2">
                            <h4 className="font-medium line-clamp-1 flex-1">{note.title || '（无标题）'}</h4>
                            <span className="text-xs text-gray-400 shrink-0 whitespace-nowrap">
                              {new Date(note.updatedAt).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })}
                            </span>
                          </div>
                          <p className="text-xs text-gray-500 mt-1 line-clamp-2">{note.content?.slice(0, 80) || '（无内容）'}</p>
                          {(note.tags || []).length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {(note.tags || []).slice(0, 3).map(tag => (
                                <span key={tag} className="text-[10px] px-1.5 py-0.5 bg-gray-100 text-gray-500 rounded-full">{tag}</span>
                              ))}
                            </div>
                          )}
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
                  <h3 className="text-base font-semibold text-gray-800">{editingNote ? '✏️ 编辑笔记' : '＋ 新建笔记'}</h3>
                  <div className="flex items-center gap-2">
                    {!editingNote && (
                      <button onClick={() => setShowTemplatePicker(!showTemplatePicker)}
                        className="text-xs px-2.5 py-1.5 bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 transition-colors">
                        📋 模板
                      </button>
                    )}
                    {editingNote && formContent.trim().length > 20 && (
                      <button onClick={async () => {
                        if (!confirm('确定要根据当前笔记内容生成闪卡吗？')) return
                        try {
                          const result = await generateFlashcardsFromNote(editingNote.id)
                          toast.success(`✅ 成功生成 ${result.length} 张闪卡！`)
                        } catch (err) { toast.error('生成失败：' + err.message) }
                      }}
                        className="text-xs px-2.5 py-1.5 bg-indigo-100 text-indigo-700 rounded-lg hover:bg-indigo-200 transition-colors">
                        🃏 生成闪卡
                      </button>
                    )}
                    <button onClick={() => setPreviewMode(!previewMode)}
                      className="text-xs px-2.5 py-1.5 bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 transition-colors">
                      {previewMode ? '✏️ 编辑' : '👁️ 预览'}
                    </button>
                    <button onClick={handleCloseEditor}
                      className="text-gray-400 hover:text-gray-600 text-lg leading-none">&times;</button>
                  </div>
                </div>

                {/* 模板选择器 */}
                {showTemplatePicker && (
                  <div className="px-6 py-2 bg-gray-50 border-b border-gray-100 flex gap-2 overflow-x-auto">
                    {NOTE_TEMPLATES.map(tpl => (
                      <button key={tpl.name} onClick={() => applyTemplate(tpl)}
                        className="shrink-0 px-3 py-1.5 text-xs bg-white rounded-lg border border-gray-200 hover:border-primary hover:text-primary transition-all">
                        {tpl.name}
                      </button>
                    ))}
                  </div>
                )}

                {/* 编辑表单（可滚动区） */}
                <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">标题</label>
                    <input type="text" value={formTitle} onChange={e => { setFormTitle(e.target.value); markUnsaved() }} placeholder="输入笔记标题..."
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">标签</label>
                    <GlobalTagSelector
                      mode="multi"
                      selected={formTags}
                      onChange={(tags) => { setFormTags(tags); markUnsaved() }}
                      allowCreate={true}
                    />
                  </div>
                  <div className="flex-1 flex flex-col min-h-0">
                    <label className="block text-xs font-medium text-gray-600 mb-1">{previewMode ? '内容预览' : '内容（支持 Markdown 和 [[双向链接]]）'}</label>
                    {previewMode ? (
                      <div className="flex-1 px-4 py-3 border border-gray-200 rounded-lg bg-gray-50 overflow-y-auto text-sm prose prose-sm max-w-none"
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(formContent) }} />
                    ) : (
                      <textarea value={formContent} onChange={e => { setFormContent(e.target.value); markUnsaved() }} placeholder="记录你的学习笔记..."
                        rows={12}
                        className="flex-1 min-h-[300px] px-4 py-3 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none font-mono" />
                    )}
                  </div>
                  {/* 相关笔记 */}
                  {editingNote && relatedNotes.length > 0 && (
                    <div>
                      <label className="block text-xs font-medium text-gray-600 mb-1">🔗 相关笔记</label>
                      <div className="flex flex-wrap gap-1.5">
                        {relatedNotes.map(rn => (
                          <button key={rn.id} onClick={() => openEdit(rn)}
                            className="text-xs px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full hover:bg-primary/10 hover:text-primary transition-colors">
                            {rn.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* ==================== 互联升级新增：学习闭环入口 ==================== */}
                  {editingNote && (
                    <div className="border border-gray-100 rounded-lg p-3 bg-gradient-to-r from-indigo-50/50 to-violet-50/50">
                      <div className="flex items-center justify-between mb-2">
                        <h4 className="text-xs font-semibold text-gray-700 flex items-center gap-1">
                          🚀 学习闭环
                        </h4>
                        {!activeCycleId && (
                          <button
                            onClick={handleStartCycle}
                            className="px-3 py-1.5 text-xs bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors font-medium"
                          >
                            开始闭环
                          </button>
                        )}
                        {activeCycleId && (
                          <span className="text-[10px] text-primary">进行中</span>
                        )}
                      </div>
                      {activeCycleId && (() => {
                        const cycleLog = useStore.getState().learningCycleLogs.find(c => c.id === activeCycleId)
                        if (!cycleLog) return null
                        return (
                          <CycleProgressBar
                            steps={cycleLog.steps}
                            size="md"
                            onStepClick={handleCycleStepClick}
                            allowSkip={true}
                            onSkip={handleCycleSkip}
                          />
                        )
                      })()}
                      {!activeCycleId && (
                        <p className="text-xs text-gray-500">笔记 → 闪卡 → 复习 → 费曼 → 反思，完整学习闭环</p>
                      )}
                    </div>
                  )}

                  {/* ==================== 互联升级新增：关联内容卡片 ==================== */}
                  {editingNote && (
                    <RelatedContentCard
                      sourceType="note"
                      sourceId={editingNote.id}
                      onNavigate={(type, id) => {
                        const navMap = { notes: '/notes', flashcards: '/flashcards', nodes: '/adaptive-path', feynman: '/feynman', reflections: '/reflections' }
                        if (type === 'notes') navigate(`/notes/${id}`)
                        else if (navMap[type]) navigate(navMap[type])
                      }}
                    />
                  )}
                  {/* 生成结果提示 */}
                  {generating && (
                    <div className="text-xs text-amber-600 animate-pulse">🤖 AI 正在分析笔记内容...</div>
                  )}
                  {genResult && genResult.noteId === editingNote?.id && (
                    <div className={`text-xs px-3 py-2 rounded-lg ${genResult.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                      {genResult.success ? `✅ 成功生成 ${genResult.count} 张闪卡！` : `❌ 生成失败: ${genResult.error}`}
                    </div>
                  )}
                </div>

                {/* 编辑区底部保存栏 */}
                <div className="flex items-center justify-between px-6 py-3 border-t border-gray-100 flex-shrink-0">
                  <div className="text-xs text-gray-400">
                    {lastSaved && !hasUnsavedChanges && `上次保存：${new Date(lastSaved).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`}
                  </div>
                  <div className="flex gap-2">
                    <button onClick={handleCloseEditor}
                      className="px-4 py-1.5 text-sm text-gray-600 hover:bg-gray-100 rounded-lg transition-colors">取消</button>
                    <button onClick={handleSave} disabled={!formTitle.trim()}
                      className="px-4 py-1.5 text-sm bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50">
                      {editingNote ? '保存修改' : '创建笔记'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* 右侧空状态 */
              <div className="h-full flex items-center justify-center bg-white">
                <div className="text-center text-gray-400">
                  <p className="text-5xl mb-4">📝</p>
                  <p className="text-lg font-medium">选择左侧笔记开始编辑</p>
                  <p className="text-sm mt-1">或点击"新建"创建一篇笔记</p>
                </div>
              </div>
            )
          }
          minLeft={220}
          minRight={380}
          defaultLeftRatio={0.28}
          storageKey="studytrace-notes-split"
        />
      </div>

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
