import { useState, useMemo, useEffect, useRef, useCallback } from 'react'
import { useStore } from '../store/useStore.js'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import '../utils/applePress.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import '../components/Skeleton.jsx'
import ContextMenu, { useContextMenu } from '../components/ContextMenu.jsx'
import SplitPane from '../components/SplitPane.jsx'
import GlobalTagSelector from '../components/tags/GlobalTagSelector.jsx'
import { db } from '../db/db.js'
import useGuidance from '../hooks/useGuidance.js'
import PageGuide from '../components/guidance/PageGuide.jsx'
import GuidedEmptyState from '../components/guidance/GuidedEmptyState.jsx'
import NoteCompletionGuide from '../components/notes/NoteCompletionGuide.jsx'
import NoteMindmapTool from '../components/notes/NoteMindmapTool.jsx'
import { useToast } from '../components/ToastProvider.jsx'
import aiClient from '../services/aiClient.js'
import CuteIcon from '../components/CuteIcon.jsx'
// 按图标的子路径导入：首屏冷启动成本与图标总数无关。
// 直接从 '@phosphor-icons/react' 桶导入会把 7000+ 图标一次性编译并求值
// （本机实测 ≈744ms，慢机器上线性放大，Notes 首屏因此撞超时）。
// 新图标从这里继续按需加，不要退回桶导入（有守卫测试盯着）。
import { NotePencil } from '@phosphor-icons/react/dist/icons/NotePencil'
import { MagnifyingGlass } from '@phosphor-icons/react/dist/icons/MagnifyingGlass'
import { Cards } from '@phosphor-icons/react/dist/icons/Cards'
import { BookOpenText } from '@phosphor-icons/react/dist/icons/BookOpenText'
import { Graph } from '@phosphor-icons/react/dist/icons/Graph'
import { Link as LinkIcon } from '@phosphor-icons/react/dist/icons/Link'
import { Notebook } from '@phosphor-icons/react/dist/icons/Notebook'
const ICON = { size: 18, weight: 'bold' }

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
  const [searchParams, setSearchParams] = useSearchParams()
  const { noteId: urlNoteId } = useParams()
  const notes = useStore((s) => s.notes)
  const flashcards = useStore((s) => s.flashcards)
  const addNote = useStore((s) => s.addNote)
  const updateNote = useStore((s) => s.updateNote)
  const deleteWithUndo = useStore((s) => s.deleteWithUndo)
  const getAllTags = useStore((s) => s.getAllTags)
  const previewFlashcardsFromNote = useStore((s) => s.previewFlashcardsFromNote)
  const previewFlashcardsFromContent = useStore((s) => s.previewFlashcardsFromContent)
  const persistNote = useStore((s) => s.persistNote)
  const confirmFlashcardsFromNote = useStore((s) => s.confirmFlashcardsFromNote)
  const getRelatedNotes = useStore((s) => s.getRelatedNotes)
  const exportNoteAsMarkdown = useStore((s) => s.exportNoteAsMarkdown)
  // ==================== 互联升级新增 ====================
  const getNoteCycleProgress = useStore((s) => s.getNoteCycleProgress)
  const graphNodes = useStore((s) => s.graphNodes)

  // 首次笔记检测
  const { completeMilestone, isMilestoneComplete, shouldShowPageGuide, dismissPageGuide } = useGuidance()
  const initialNoteCountRef = useRef(notes.length)
  const toast = useToast()

  // Obsidian 本地文件模式（必须声明在下方首次笔记检测 useEffect 之前，否则 TDZ 崩溃）
  const [localMode, setLocalMode] = useState(false)
  const [localNotes, setLocalNotes] = useState([])
  // vault 是否已配置：只有配置好才显示本地模式入口，不给用户不可用的承诺（C-04）
  const [vaultReady, setVaultReady] = useState(false)

  useEffect(() => {
    if (localMode) return // 本地笔记不触发首次录入引导
    const initial = initialNoteCountRef.current
    if (initial === 0 && notes.length === 1 && !isMilestoneComplete('first_note')) {
      completeMilestone('first_note')
    }
  }, [notes.length, localMode, completeMilestone, isMilestoneComplete])

  /** 拉取本地笔记列表；失败时抛出且不改动现有列表（HTTP 错误不能退化成空列表） */
  const fetchLocalNotes = useCallback(async () => {
    const { localNotesApi } = await import('../services/apiClient.js')
    const json = await localNotesApi.list()
    setLocalNotes(json.data || [])
  }, [])

  /** 本地笔记保存/创建（按 id 有无判定 PUT / POST）；失败抛出，由调用方保持未保存状态 */
  const saveLocalNote = useCallback(async (noteId, data) => {
    const { localNotesApi } = await import('../services/apiClient.js')
    let newId
    if (noteId) {
      await localNotesApi.save(noteId, data)
    } else {
      newId = await localNotesApi.create(data)
    }
    await fetchLocalNotes()
    return newId
  }, [fetchLocalNotes])

  /** 本地笔记删除；失败抛出，不假定已删除 */
  const deleteLocalNote = useCallback(async (noteId) => {
    const { localNotesApi } = await import('../services/apiClient.js')
    await localNotesApi.remove(noteId)
    await fetchLocalNotes()
  }, [fetchLocalNotes])

  useEffect(() => {
    if (localMode) fetchLocalNotes().catch(err => console.warn('[LocalNotes] 列表加载失败:', err))
  }, [localMode, fetchLocalNotes])

  // 探测 vault 配置：未配置（或探测失败）则不显示本地模式入口
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const { vaultApi } = await import('../services/apiClient.js')
        const json = await vaultApi.get()
        if (!cancelled) setVaultReady(Boolean(json?.data?.effectivePath))
      } catch {
        if (!cancelled) setVaultReady(false)
      }
    })()
    return () => { cancelled = true }
  }, [])

  /**
   * 切换浏览器笔记 / Obsidian 本地笔记。
   * 进入前先试读一次列表：读不到就不切换，避免切过去看到空列表还以为笔记丢了。
   * 退出时只切标记，浏览器笔记始终在 store 里，不受影响。
   */
  const toggleLocalMode = useCallback(async () => {
    if (localMode) {
      setLocalMode(false)
      return
    }
    try {
      await fetchLocalNotes()
      setLocalMode(true)
    } catch (err) {
      toast?.error?.(`本地笔记读取失败：${err.message || '请检查 vault 路径设置'}`)
    }
  }, [localMode, fetchLocalNotes, toast])

  const [search, setSearch] = useState('')
  const [selectedTag, setSelectedTag] = useState('')
  const [editingNote, setEditingNote] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [formTitle, setFormTitle] = useState('')
  const [formContent, setFormContent] = useState('')
  const [formTags, setFormTags] = useState([])
  const [formCategory, setFormCategory] = useState('')
  const [organizationDraft, setOrganizationDraft] = useState(null)
  const [organizing, setOrganizing] = useState(false)
  const [classifying, setClassifying] = useState(false)
  const [categoryFilter, setCategoryFilter] = useState('')
  const [sortMode, setSortMode] = useState('updatedAt')

  /**
   * 当前编辑内容的权威来源：编辑器打开时以表单为准（用户看到的即最新），
   * 否则退回 editingNote。AI 生成与知识点写回一律经此取值，避免用过期对象（C-04 B）。
   * 注意：必须在上述 state 声明之后定义，否则依赖数组会触发 TDZ。
   */
  const currentEdit = useCallback(() => {
    const base = editingNote || {}
    return {
      id: base.id,
      title: showForm ? formTitle.trim() : (base.title || ''),
      content: showForm ? formContent : (base.content || ''),
      tags: showForm ? formTags : (base.tags || []),
      category: showForm ? formCategory : (base.category || ''),
    }
  }, [editingNote, showForm, formTitle, formContent, formTags, formCategory])

  /**
   * 本地笔记关联知识点：写回 vault 的 frontmatter（后端 PUT 支持 knowledgePointIds）。
   * 失败只提示、不改本地状态，也不显示"已关联"——不能改浏览器 store 后谎报成功（C-04）。
   */
  const linkLocalKnowledgePoints = useCallback(async (updated) => {
    const cur = currentEdit()
    if (!cur.id) return
    try {
      const { localNotesApi } = await import('../services/apiClient.js')
      await localNotesApi.save(cur.id, {
        title: cur.title || cur.id,
        content: cur.content,
        tags: cur.tags,
        category: cur.category,
        knowledgePointIds: updated,
      })
      setEditingNote(prev => (prev ? { ...prev, knowledgePointIds: updated } : prev))
      await fetchLocalNotes()
      toast.success('已关联知识点（已写回 vault）')
    } catch (err) {
      toast.error('关联知识点失败：' + (err.message || '请重试'))
    }
  }, [currentEdit, fetchLocalNotes, toast])
  const [generating, setGenerating] = useState(false)

  // Handle URL action params (from FirstRunGuide)
  useEffect(() => {
    if (searchParams.get('action') === 'new') {
      setShowForm(true)
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams])
  const [genResult, setGenResult] = useState(null)
  const [previewMode, setPreviewMode] = useState(false)
  const [relatedNotes, setRelatedNotes] = useState([])
  const [lastSaved, setLastSaved] = useState(null)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const autoSaveTimerRef = useRef(null)
  const pendingNewNoteIdRef = useRef(null)
  const pendingDraftRef = useRef(null)
  const closeEditorRef = useRef(() => Promise.resolve(false))
  const [confirmState, setConfirmState] = useState(null)
  // 只保留 setter：当前没有消费方读取开关值，但打开/关闭动作仍要写入状态
  const [, setShowTemplatePicker] = useState(false)
  const { contextMenu, showContextMenu, hideContextMenu } = useContextMenu()
  // ==================== 互联升级新增 ====================
  const [, setActiveCycleId] = useState(null)
  const [savedNoteId, setSavedNoteId] = useState(null)
  const [generatedCards, setGeneratedCards] = useState([])

  // ==================== 知识体系侧栏 ====================
  const [showKnowledgeSidebar, setShowKnowledgeSidebar] = useState(false)
  const [knowledgeSubjects, setKnowledgeSubjects] = useState([])
  const [knowledgeCourses, setKnowledgeCourses] = useState([])
  const [knowledgeChapters, setKnowledgeChapters] = useState([])
  const [expandedSubjects, setExpandedSubjects] = useState(new Set())
  const [expandedCourses, setExpandedCourses] = useState(new Set())
  const [expandedChapters, setExpandedChapters] = useState(new Set())
  const [knowledgeFilter, setKnowledgeFilter] = useState(null)
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768)

  const [saveFailed, setSaveFailed] = useState(false)
  const [isSaving, setIsSaving] = useState(false)

  // 自动保存：停止输入 1000ms 后保存
  useEffect(() => {
    // 新笔记尚无持久化 ID，必须等用户显式保存，不能把未落库内容标成已保存。
    if (!hasUnsavedChanges || !formTitle.trim() || !editingNote) return
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
    autoSaveTimerRef.current = setTimeout(async () => {
      setIsSaving(true)
      try {
        if (editingNote) {
          if (localMode) {
            await saveLocalNote(editingNote.id, { title: formTitle.trim(), content: formContent, tags: formTags, category: formCategory })
          } else {
            // 必须等待真实落库结果，否则数据库写失败也会显示已保存（ST-AUD-019）
            const ok = await updateNote(editingNote.id, { title: formTitle.trim(), content: formContent, tags: formTags, category: formCategory })
            if (!ok) throw new Error('本地数据库写入失败，内容仍在编辑框中')
          }
        }
        setLastSaved(new Date())
        setHasUnsavedChanges(false)
        setSaveFailed(false)
      } catch {
        setSaveFailed(true)
      } finally {
        setIsSaving(false)
      }
      autoSaveTimerRef.current = null
    }, 1000)
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
        autoSaveTimerRef.current = null
      }
    }
  }, [formTitle, formContent, formTags, formCategory, editingNote, hasUnsavedChanges, updateNote, localMode, saveLocalNote])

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
          if (localMode) {
            saveLocalNote(editingNote.id, { title: formTitle.trim(), content: formContent, tags: formTags, category: formCategory })
              .then(() => {
                setHasUnsavedChanges(false)
                setLastSaved(new Date())
                setSaveFailed(false)
              })
              .catch((err) => {
                console.error('[Notes] 本地笔记保存失败:', err)
                setSaveFailed(true)
                toast.error('保存失败：' + (err.message || '请重试'))
              })
          } else {
            updateNote(editingNote.id, { title: formTitle.trim(), content: formContent, tags: formTags, category: formCategory })
              .then((ok) => {
                if (!ok) {
                  setSaveFailed(true)
                  toast.error('保存失败：本地数据库写入失败，内容仍在编辑框中')
                  return
                }
                setHasUnsavedChanges(false)
                setLastSaved(new Date())
                setSaveFailed(false)
              })
          }
        } else if (!editingNote && formTitle.trim()) {
          if (localMode) {
            saveLocalNote(null, { title: formTitle.trim(), content: formContent, tags: formTags, category: formCategory })
              .then((newId) => {
                if (newId) setEditingNote(prev => ({ ...prev, id: newId }))
                setHasUnsavedChanges(false)
                setSaveFailed(false)
              })
              .catch((err) => {
                console.error('[Notes] 本地笔记创建失败:', err)
                setSaveFailed(true)
                toast.error('保存失败：' + (err.message || '请重试'))
              })
          } else {
            const newNote = addNote({ title: formTitle.trim(), content: formContent, tags: formTags, category: formCategory })
            setEditingNote(newNote)
            persistNote(newNote.id).then((ok) => {
              if (!ok) {
                setSaveFailed(true)
                toast.error('保存失败：本地数据库写入失败，内容仍在编辑框中')
                return
              }
              setHasUnsavedChanges(false)
              setSaveFailed(false)
            })
          }
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
        e.preventDefault()
        if (showForm && hasUnsavedChanges) {
          closeEditorRef.current().then(closed => { if (closed) openNew() })
        } else {
          openNew()
        }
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
        closeEditorRef.current()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [editingNote, hasUnsavedChanges, formTitle, formContent, formTags, formCategory, showForm])

  // 路由参数打开笔记
  useEffect(() => {
    if (urlNoteId && urlNoteId !== lastUrlNoteId.current) {
      const source = localMode ? localNotes : notes
      const note = source.find(n => n.id === urlNoteId)
      if (note) {
        lastUrlNoteId.current = urlNoteId
        if (showForm && hasUnsavedChanges && editingNote?.id !== note.id) {
          closeEditorRef.current().then(closed => { if (closed) openEdit(note) })
        } else {
          openEdit(note)
        }
      }
    }
  }, [urlNoteId, notes, localNotes, localMode, showForm, hasUnsavedChanges, editingNote])

  // 加载知识体系数据
  useEffect(() => {
    const loadKnowledgeData = async () => {
      try {
        const [subjects, courses, chapters] = await Promise.all([
          db.subjects.toArray(),
          db.courses.toArray(),
          db.chapters.toArray(),
        ])
        setKnowledgeSubjects(subjects)
        setKnowledgeCourses(courses)
        setKnowledgeChapters(chapters)
      } catch (err) {
        console.warn('[Notes] 加载知识体系失败:', err)
      }
    }
    loadKnowledgeData()
  }, [])

  // 移动端检测
  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  const sourceNotes = localMode ? localNotes : notes
  const availableCategories = useMemo(
    () => [...new Set(sourceNotes.map(note => note.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [sourceNotes]
  )

  const filteredNotes = useMemo(() => {
    let result = [...sourceNotes]
    if (search.trim()) {
      const q = search.toLowerCase()
      result = result.filter(n => n.title.toLowerCase().includes(q) || n.content.toLowerCase().includes(q))
    }
    if (selectedTag) {
      result = result.filter(n => (n.tags || []).includes(selectedTag))
    }
    if (categoryFilter) {
      result = result.filter(n => (n.category || '') === categoryFilter)
    }
    if (knowledgeFilter) {
      let targetIds = new Set()
      if (knowledgeFilter.type === 'subject') {
        const cIds = knowledgeCourses.filter(c => c.subjectId === knowledgeFilter.id).map(c => c.id)
        const chIds = knowledgeChapters.filter(ch => cIds.includes(ch.courseId)).map(ch => ch.id)
        graphNodes.forEach(n => {
          if (n.subjectId === knowledgeFilter.id || chIds.includes(n.chapterId)) targetIds.add(n.id)
        })
      } else if (knowledgeFilter.type === 'course') {
        const chIds = knowledgeChapters.filter(ch => ch.courseId === knowledgeFilter.id).map(ch => ch.id)
        graphNodes.forEach(n => {
          if (n.courseId === knowledgeFilter.id || chIds.includes(n.chapterId)) targetIds.add(n.id)
        })
      } else if (knowledgeFilter.type === 'chapter') {
        graphNodes.forEach(n => { if (n.chapterId === knowledgeFilter.id) targetIds.add(n.id) })
      } else if (knowledgeFilter.type === 'knowledgePoint') {
        targetIds.add(knowledgeFilter.id)
      }
      if (targetIds.size > 0) {
        result = result.filter(n => (n.knowledgePointIds || []).some(kpId => targetIds.has(kpId)))
      } else {
        result = []
      }
    }
    const byUpdatedAt = (a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)
    // custom 档直接沿用 loadNotesFromDB 恢复的 order 顺序，不再重排——
    // 这样 reorderNotes 的落库结果才能真正体现在界面上。
    if (sortMode === 'custom') {
      const byOrder = (a, b) => {
        const ao = typeof a.order === 'number' ? a.order : Number.MAX_SAFE_INTEGER
        const bo = typeof b.order === 'number' ? b.order : Number.MAX_SAFE_INTEGER
        if (ao !== bo) return ao - bo
        return String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
      }
      result.sort(byOrder)
    } else if (sortMode === 'title') result.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'zh-CN'))
    else if (sortMode === 'category') {
      result.sort((a, b) => (a.category || '未分类').localeCompare(b.category || '未分类', 'zh-CN') || byUpdatedAt(a, b))
    } else result.sort(byUpdatedAt)
    return result
  }, [sourceNotes, search, selectedTag, categoryFilter, sortMode, knowledgeFilter, knowledgeCourses, knowledgeChapters, graphNodes])

  const openNew = () => {
    pendingNewNoteIdRef.current = null
    setEditingNote(null)
    setFormTitle('')
    setFormContent('')
    setFormTags([])
    setFormCategory('')
    setOrganizationDraft(null)
    setShowForm(true)
    setGenResult(null)
    setPreviewMode(false)
    setShowTemplatePicker(false)
    setHasUnsavedChanges(false)
    setActiveCycleId(null)
  }

  const openEdit = (note) => {
    pendingNewNoteIdRef.current = null
    setEditingNote(note)
    setFormTitle(note.title)
    setFormContent(note.content || '')
    setFormTags(note.tags || [])
    setFormCategory(note.category || '')
    setOrganizationDraft(null)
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

  const handleSave = async () => {
    if (!formTitle.trim()) return
    const data = { title: formTitle.trim(), content: formContent, tags: formTags, category: formCategory }
    let noteId = editingNote?.id
    try {
      if (localMode) {
        if (editingNote) {
          await saveLocalNote(editingNote.id, data)
          // 保存成功后把最新内容同步进编辑状态：否则随后的 AI 生成与知识点写回
          // 会拿到打开时的旧正文，后者还会把旧正文写回 vault（C-04 B）
          setEditingNote(prev => (prev ? { ...prev, ...data } : prev))
        } else {
          const newId = await saveLocalNote(null, data)
          if (newId) { noteId = newId; setEditingNote(prev => ({ ...prev, id: newId, ...data })) }
        }
      } else {
        if (editingNote) {
          const ok = await updateNote(editingNote.id, data)
          if (!ok) throw new Error('本地数据库写入失败，内容仍在编辑框中')
        } else {
          const newNote = addNote(data)
          pendingNewNoteIdRef.current = newNote.id
          setEditingNote(newNote)
          noteId = newNote.id
          const ok = await persistNote(newNote.id)
          if (!ok) throw new Error('本地数据库写入失败，内容仍在编辑框中')
          pendingNewNoteIdRef.current = null
        }
      }
      setHasUnsavedChanges(false)
      setLastSaved(new Date())
      setSaveFailed(false)
      if (noteId) setSavedNoteId(noteId)
    } catch (err) {
      // 本地笔记写入失败：保留未保存状态并提示，不能显示为已保存
      console.error('[Notes] 保存失败:', err)
      setSaveFailed(true)
      toast.error('保存失败：' + (err.message || '请重试'))
    }
  }

  const handleDelete = (id, title) => {
    setConfirmState({
      title: '删除笔记',
      message: `确定要删除笔记"${title}"吗？${localMode ? '' : '\n\n（删除后可在5秒内撤销）'}`,
      danger: true,
      onConfirm: async () => {
        try {
          if (localMode) {
            await deleteLocalNote(id)
          } else {
            const note = notes.find(n => n.id === id)
            if (note) {
              const res = await deleteWithUndo('note', note)
              if (!res?.ok) throw new Error(res?.error || '删除失败，记录已保留')
            }
          }
          if (editingNote?.id === id) handleCloseEditor({ discard: true })
        } catch (err) {
          console.error('[Notes] 删除失败:', err)
          toast.error('删除失败：' + (err.message || '请重试'))
        }
      },
    })
  }

  const persistCurrentDraft = useCallback(async () => {
    if (!hasUnsavedChanges) return true
    if (!formTitle.trim()) {
      toast.error('请先填写标题，再关闭编辑器')
      return false
    }
    const data = { title: formTitle.trim(), content: formContent, tags: formTags, category: formCategory }
    setIsSaving(true)
    try {
      if (localMode) {
        const id = editingNote?.id || savedNoteId || null
        const newId = await saveLocalNote(id, data)
        if (!id && newId) setEditingNote({ ...data, id: newId })
      } else {
        let note = editingNote
        if (!note) {
          note = addNote(data)
          pendingNewNoteIdRef.current = note.id
          setEditingNote(note)
        } else if (pendingNewNoteIdRef.current === note.id) {
          useStore.setState(state => ({ notes: state.notes.map(item => item.id === note.id ? { ...item, ...data } : item) }))
        }
        const saved = pendingNewNoteIdRef.current === note.id
          ? await persistNote(note.id)
          : await updateNote(note.id, data)
        if (!saved) throw new Error('本地数据库写入失败，内容仍在编辑框中')
        pendingNewNoteIdRef.current = null
        setEditingNote({ ...note, ...data })
      }
      setHasUnsavedChanges(false)
      setLastSaved(new Date())
      setSaveFailed(false)
      return true
    } catch (error) {
      setSaveFailed(true)
      toast.error('保存失败：' + (error.message || '请重试'))
      return false
    } finally {
      setIsSaving(false)
    }
  }, [hasUnsavedChanges, formTitle, formContent, formTags, formCategory, toast, localMode, editingNote, savedNoteId, saveLocalNote, addNote, persistNote, updateNote])

  const handleCloseEditor = useCallback(async ({ discard = false } = {}) => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = null
    }
    if (!discard && !(await persistCurrentDraft())) return false
    pendingNewNoteIdRef.current = null
    setShowForm(false)
    setEditingNote(null)
    setHasUnsavedChanges(false)
    setGenResult(null)
    setActiveCycleId(null)
    setSavedNoteId(null)
    setGeneratedCards([])
    return true
  }, [persistCurrentDraft])
  closeEditorRef.current = handleCloseEditor

  pendingDraftRef.current = {
    showForm, hasUnsavedChanges, formTitle, formContent, formTags, formCategory,
    editingNote, savedNoteId, localMode, addNote, updateNote, persistNote, saveLocalNote, toast,
  }
  useEffect(() => () => {
    const draft = pendingDraftRef.current
    if (!draft?.showForm || !draft.hasUnsavedChanges || !draft.formTitle.trim()) return
    const data = { title: draft.formTitle.trim(), content: draft.formContent, tags: draft.formTags, category: draft.formCategory }
    const flush = async () => {
      try {
        if (draft.localMode) {
          await draft.saveLocalNote(draft.editingNote?.id || draft.savedNoteId || null, data)
        } else if (draft.editingNote) {
          const saved = await draft.updateNote(draft.editingNote.id, data)
          if (!saved) throw new Error('本地数据库写入失败')
        } else {
          const note = draft.addNote(data)
          const saved = await draft.persistNote(note.id)
          if (!saved) throw new Error('本地数据库写入失败')
        }
      } catch (error) {
        draft.toast.error('离开前保存失败：' + (error.message || '请重新打开笔记检查'))
      }
    }
    flush()
  }, [])

  // ==================== 互联升级新增：闭环操作 ====================
  /** 开始学习闭环 */

  /** 闭环步骤点击跳转 */

  /** 闭环步骤跳过 */

  const handleGenerate = async (noteId) => {
    // 右键菜单：打开编辑器 + 完成引导，不立即保存
    const note = notes.find(n => n.id === noteId)
    if (note) {
      openEdit(note)
      setGenerating(false)
      setGenResult(null)
    }
  }

  const handleOrganizeNote = async () => {
    if (!formContent.trim() || organizing) return
    setOrganizing(true)
    setOrganizationDraft(null)
    try {
      const response = await aiClient.organizeNote({ noteTitle: formTitle.trim(), noteContent: formContent })
      if (!response?.success || !response.data?.organizedContent) throw new Error('AI 没有返回可用的整理结果')
      setOrganizationDraft(response.data)
    } catch (err) {
      toast.error(`AI 整理失败：${err.message || '请稍后重试'}`)
    } finally {
      setOrganizing(false)
    }
  }

  const applyOrganizationDraft = () => {
    if (!organizationDraft) return
    setFormTitle(organizationDraft.title || formTitle)
    setFormContent(organizationDraft.organizedContent || formContent)
    setFormCategory(organizationDraft.category || formCategory)
    setFormTags(previous => [...new Set([...previous, ...(organizationDraft.tags || [])])])
    setOrganizationDraft(null)
    setHasUnsavedChanges(true)
    setSaveFailed(false)
  }

  const handleClassifyAllNotes = async () => {
    if (classifying || sourceNotes.length === 0) return
    setClassifying(true)
    try {
      const suggestions = []
      const knownCategories = new Set(sourceNotes.map(note => note.category).filter(Boolean))
      // 每批最多 50 篇，匹配后端载荷上限；正文只发送短摘录用于主题判断。
      for (let start = 0; start < sourceNotes.length; start += 50) {
        const batch = sourceNotes.slice(start, start + 50)
        const response = await aiClient.classifyNotes({
          categories: [...knownCategories].slice(0, 30),
          notes: batch.map(note => ({
            id: note.id,
            title: note.title || '',
            content: (note.content || '').slice(0, 600),
          })),
        })
        if (!response?.success || !Array.isArray(response.data)) throw new Error('AI 没有返回有效分类')
        suggestions.push(...response.data)
        response.data.forEach(item => { if (item.category) knownCategories.add(item.category) })
      }
      if (suggestions.length === 0) throw new Error('没有可应用的分类结果')

      const noteById = new Map(sourceNotes.map(note => [note.id, note]))
      const outcomes = await Promise.allSettled(suggestions.map(async suggestion => {
        const note = noteById.get(suggestion.id)
        if (!note || !suggestion.category) return false
        if (localMode) {
          const { localNotesApi } = await import('../services/apiClient.js')
          await localNotesApi.save(note.id, { category: suggestion.category })
          return true
        }
        return updateNote(note.id, { category: suggestion.category })
      }))
      const saved = outcomes.filter(result => result.status === 'fulfilled' && result.value === true).length
      const notSaved = sourceNotes.length - saved
      const activeSuggestion = suggestions.find(item => item.id === editingNote?.id)
      if (activeSuggestion?.category) {
        setFormCategory(activeSuggestion.category)
        setEditingNote(previous => previous ? { ...previous, category: activeSuggestion.category } : previous)
      }
      if (localMode && saved > 0) await fetchLocalNotes()
      setSortMode('category')
      if (saved > 0) {
        if (notSaved) toast.warning(`已分类 ${saved} 篇，${notSaved} 篇未完成`)
        else toast.success(`已为 ${saved} 篇笔记分类并按分类排列`)
      } else {
        toast.error('分类结果没有成功写入，请重试')
      }
    } catch (err) {
      toast.error(`AI 分类失败：${err.message || '请稍后重试'}`)
    } finally {
      setClassifying(false)
    }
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
          <h2 className="text-2xl font-bold text-gray-800 inline-flex items-center gap-2"><NotePencil size={24} weight="bold" /> 笔记</h2>
          <p className="text-sm text-gray-500 mt-0.5">记录你的学习笔记，随时回顾 · 支持 [[双向链接]]</p>
        </div>
        <div className="flex gap-2 items-center">
          {editingNote && (
            <span className="text-xs flex items-center gap-1.5 mr-2">
              {saveFailed && (
                <span className="text-red-500" title="当前内容仍保留在编辑框中，请不要关闭页面。">
                  ● 保存失败
                </span>
              )}
              {isSaving && <span className="text-gray-400 animate-pulse">正在保存</span>}
              {lastSaved && !hasUnsavedChanges && !isSaving && !saveFailed && (
                <span className="text-green-600">已保存</span>
              )}
            </span>
          )}
          <button onClick={openNew}
            className="px-4 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors font-medium text-sm">
            ＋ 新建
          </button>
        </div>
      </div>

      {shouldShowPageGuide('notes') && (
        <div className="px-6 py-2 flex-shrink-0">
          <PageGuide
            title="知识库页面"
            description="在这里创建和组织你的学习笔记，支持 Markdown 和 [[双向链接]]"
            steps={[
              '点击「+ 新建」或使用快捷键 Ctrl+N 创建笔记',
              '使用模板快速开始（康奈尔、费曼技巧等）',
              '关联章节和知识点，让笔记融入知识体系',
            ]}
            onDismiss={() => dismissPageGuide('notes')}
          />
        </div>
      )}

      {/* 可拖拽分栏：左侧列表 | 右侧编辑区 */}
      <div className="flex-1 overflow-hidden">
        <SplitPane
          left={
            <div className="h-full flex flex-col bg-white border-r border-gray-200">
              {/* 搜索和过滤（固定区） */}
              <div className="p-4 pb-2 flex-shrink-0 space-y-2">
                {/* 知识体系切换 */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowKnowledgeSidebar(!showKnowledgeSidebar)}
                    className={`flex items-center gap-1 text-xs font-medium px-2 py-1 rounded-lg transition-colors ${
                      showKnowledgeSidebar ? 'bg-primary/10 text-primary' : 'text-gray-500 hover:bg-gray-100'
                    }`}
                  >
                    <span className="text-sm">{showKnowledgeSidebar ? '◀' : '▶'}</span>
                    知识体系
                  </button>
                  {knowledgeFilter && (
                    <span className="text-xs text-primary bg-primary/5 px-2 py-0.5 rounded-full flex items-center gap-1 truncate max-w-[180px]">
                      <span className="truncate">{knowledgeFilter.name}</span>
                      <button onClick={() => setKnowledgeFilter(null)} aria-label="清除知识点筛选" className="hover:text-primary/70 shrink-0">&times;</button>
                    </span>
                  )}
                </div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><MagnifyingGlass size={16} weight="bold" /></span>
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
                <div className="grid grid-cols-2 gap-1.5">
                  <select
                    aria-label="按分类筛选"
                    value={categoryFilter}
                    onChange={e => setCategoryFilter(e.target.value)}
                    className="min-w-0 px-2 py-1.5 text-xs border border-gray-200 rounded-lg bg-white text-gray-600"
                  >
                    <option value="">全部分类</option>
                    {availableCategories.map(category => <option key={category} value={category}>{category}</option>)}
                  </select>
                  <select
                    aria-label="笔记排序方式"
                    value={sortMode}
                    onChange={e => setSortMode(e.target.value)}
                    className="min-w-0 px-2 py-1.5 text-xs border border-gray-200 rounded-lg bg-white text-gray-600"
                  >
                    <option value="updatedAt">最近更新</option>
                    <option value="category">按分类排列</option>
                    <option value="title">按标题排列</option>
                    <option value="custom">自定义顺序</option>
                  </select>
                </div>
                <button
                  onClick={handleClassifyAllNotes}
                  disabled={classifying || sourceNotes.length === 0}
                  title="标题和正文短摘录会发送给已配置的 AI；只更新分类，不修改笔记正文"
                  className="w-full inline-flex justify-center items-center gap-1 px-2 py-1.5 rounded-lg text-xs bg-violet-50 text-violet-700 hover:bg-violet-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  <CuteIcon name="robot" size={14} />
                  {classifying ? 'AI 正在分类…' : `AI 自动分类全部（${sourceNotes.length}）`}
                </button>
                {/* T25: 快捷跳转按钮 */}
                <div className="flex gap-1.5 pt-1">
                  <button onClick={() => navigate('/flashcards')} className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs bg-green-50 text-green-600 hover:bg-green-100 transition-colors"><Cards {...ICON} /> 闪卡</button>
                  <button onClick={() => navigate('/review')} className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors"><BookOpenText {...ICON} /> 复习</button>
                  <button onClick={() => navigate('/adaptive-path')} className="inline-flex items-center gap-1 px-2 py-1 rounded text-xs bg-indigo-50 text-indigo-600 hover:bg-indigo-100 transition-colors"><Graph {...ICON} /> 图谱</button>
                  {vaultReady && (
                    <button
                      onClick={toggleLocalMode}
                      disabled={classifying}
                      aria-pressed={localMode}
                      title={localMode ? '切回浏览器笔记' : '读取 Obsidian vault 中的 Markdown 笔记'}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors disabled:opacity-50 ${localMode ? 'bg-amber-100 text-amber-700 hover:bg-amber-200' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                    >
                      <Notebook {...ICON} /> {localMode ? '本地模式（Obsidian）' : '切换到本地模式'}
                    </button>
                  )}
                </div>
              </div>

              {/* 主体区域：知识侧栏 + 笔记列表 */}
              <div className="flex-1 flex overflow-hidden relative">
                {/* 知识体系侧栏 */}
                {showKnowledgeSidebar && (
                  <div data-knowledge-section className={`${isMobile ? 'absolute inset-0 z-10 bg-white' : 'w-60 flex-shrink-0 border-r border-gray-100'} overflow-y-auto`}>
                    <div className="p-3">
                      {isMobile && (
                        <div className="flex items-center justify-between mb-2">
                          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">知识体系</h3>
                          <button onClick={() => setShowKnowledgeSidebar(false)} aria-label="收起知识体系侧栏" className="text-gray-400 hover:text-gray-600 text-xl leading-none">&times;</button>
                        </div>
                      )}
                      {!isMobile && <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider mb-3">知识体系</h3>}
                      {knowledgeSubjects.length === 0 ? (
                        <p className="text-xs text-gray-400 py-6 text-center leading-relaxed">
                          暂无知识体系数据<br />在知识图谱中创建知识点后，<br />可在笔记中关联知识点
                        </p>
                      ) : (
                        <div className="space-y-0.5">
                          {knowledgeSubjects.map(subj => {
                            const subjExpanded = expandedSubjects.has(subj.id)
                            const subjActive = knowledgeFilter?.type === 'subject' && knowledgeFilter?.id === subj.id
                            return (
                              <div key={subj.id}>
                                <button
                                  onClick={() => setExpandedSubjects(prev => { const n = new Set(prev); subjExpanded ? n.delete(subj.id) : n.add(subj.id); return n })}
                                  onContextMenu={(e) => { e.preventDefault(); setKnowledgeFilter(subjActive ? null : { type: 'subject', id: subj.id, name: subj.name }) }}
                                  className={`flex items-center gap-1 w-full text-left px-2 py-1.5 text-sm rounded-md hover:bg-gray-50 transition-colors ${subjActive ? 'bg-primary/5' : ''}`}
                                >
                                  <span className="text-gray-400 text-xs shrink-0">{subjExpanded ? '▼' : '▶'}</span>
                                  <span className={`truncate ${subjActive ? 'text-primary font-medium' : 'text-gray-700'}`}>{subj.name}</span>
                                </button>
                                {subjExpanded && knowledgeCourses.filter(c => c.subjectId === subj.id).map(course => {
                                  const courseExpanded = expandedCourses.has(course.id)
                                  const courseActive = knowledgeFilter?.type === 'course' && knowledgeFilter?.id === course.id
                                  return (
                                    <div key={course.id} className="ml-3">
                                      <button
                                        onClick={() => setExpandedCourses(prev => { const n = new Set(prev); courseExpanded ? n.delete(course.id) : n.add(course.id); return n })}
                                        onContextMenu={(e) => { e.preventDefault(); setKnowledgeFilter(courseActive ? null : { type: 'course', id: course.id, name: course.name }) }}
                                        className={`flex items-center gap-1 w-full text-left px-2 py-1 text-xs rounded-md hover:bg-gray-50 transition-colors ${courseActive ? 'bg-primary/5' : ''}`}
                                      >
                                        <span className="text-gray-400 text-xs shrink-0">{courseExpanded ? '▼' : '▶'}</span>
                                        <span className={`truncate ${courseActive ? 'text-primary font-medium' : 'text-gray-600'}`}>{course.name}</span>
                                      </button>
                                      {courseExpanded && knowledgeChapters.filter(ch => ch.courseId === course.id).map(chapter => {
                                        const chExpanded = expandedChapters.has(chapter.id)
                                        const chActive = knowledgeFilter?.type === 'chapter' && knowledgeFilter?.id === chapter.id
                                        return (
                                          <div key={chapter.id} className="ml-3">
                                            <button
                                              onClick={() => setExpandedChapters(prev => { const n = new Set(prev); chExpanded ? n.delete(chapter.id) : n.add(chapter.id); return n })}
                                              onContextMenu={(e) => { e.preventDefault(); setKnowledgeFilter(chActive ? null : { type: 'chapter', id: chapter.id, name: chapter.name }) }}
                                              className={`flex items-center gap-1 w-full text-left px-2 py-1 text-xs rounded-md hover:bg-gray-50 transition-colors ${chActive ? 'bg-primary/5' : ''}`}
                                            >
                                              <span className="text-gray-400 text-xs shrink-0">{chExpanded ? '▼' : '▶'}</span>
                                              <span className={`truncate ${chActive ? 'text-primary font-medium' : 'text-gray-600'}`}>{chapter.name}</span>
                                            </button>
                                            {chExpanded && graphNodes.filter(n => n.chapterId === chapter.id).map(kp => {
                                              const kpActive = knowledgeFilter?.type === 'knowledgePoint' && knowledgeFilter?.id === kp.id
                                              return (
                                                <button
                                                  key={kp.id}
                                                  onClick={() => setKnowledgeFilter(kpActive ? null : { type: 'knowledgePoint', id: kp.id, name: kp.label })}
                                                  className={`w-full text-left px-2 py-0.5 text-xs rounded-md hover:bg-gray-50 transition-colors flex items-center gap-1 ${kpActive ? 'text-primary font-medium bg-primary/5' : 'text-gray-500'}`}
                                                >
                                                  <span className="text-gray-300">•</span>
                                                  <span className="truncate">{kp.label}</span>
                                                </button>
                                              )
                                            })}
                                          </div>
                                        )
                                      })}
                                    </div>
                                  )
                                })}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 笔记列表（可滚动区） */}
                <div className={`flex-1 overflow-y-auto px-4 pb-4 ${showKnowledgeSidebar && !isMobile ? 'w-[calc(100%-15rem)]' : ''}`}>
                  {filteredNotes.length === 0 ? (
                    notes.length === 0 && !search && !selectedTag && !knowledgeFilter ? (
                      <GuidedEmptyState
                        icon={<NotePencil size={48} weight="thin" />}
                        title="知识库"
                        description="在这里创建和组织学习笔记。还没有笔记，创建一个来开始。"
                        primaryAction={{ label: '新建笔记', onClick: openNew }}
                        secondaryAction={{ label: '去扫描错题', onClick: () => navigate('/wrong-answers?capture=scan') }}
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center py-12 text-gray-400">
                        <p className="text-sm">{search || selectedTag || knowledgeFilter ? '没有找到匹配的笔记' : '还没有笔记'}</p>
                      </div>
                    )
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
                                  { icon: <CuteIcon name="pen" size={15} />, label: '编辑', onClick: () => openEdit(note) },
                                  { icon: <CuteIcon name="trash" size={15} />, label: '删除', onClick: () => handleDelete(note.id, note.title) },
                                  { icon: <CuteIcon name="clipboard" size={15} />, label: '复制内容', onClick: () => { navigator.clipboard.writeText(note.content); toast.success('已复制到剪贴板') } },
                                  { icon: <CuteIcon name="book" size={15} />, label: '生成闪卡', onClick: () => handleGenerate(note.id) },
                                  { icon: <CuteIcon name="network" size={15} />, label: '查看知识图谱', onClick: () => navigate('/adaptive-path') },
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
                            {note.category && (
                              <span className="inline-flex mt-1.5 text-[10px] px-1.5 py-0.5 bg-violet-50 text-violet-700 rounded-full">
                                {note.category}
                              </span>
                            )}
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
            </div>
          }
          right={
            showForm ? (
              <div className="h-full flex flex-col bg-white">
                {/* 编辑区头部 */}
                <div className="flex items-center justify-between px-6 py-3 border-b border-gray-100 flex-shrink-0">
                  <h3 className="text-base font-semibold text-gray-800 inline-flex items-center gap-1.5">
                    {editingNote ? <><CuteIcon name="pen" size={16} />编辑笔记</> : <>＋ 新建笔记</>}
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleOrganizeNote}
                      disabled={organizing || !formContent.trim()}
                      title="当前标题和正文会发送给已配置的 AI；结果会先预览，不会自动覆盖"
                      className="text-xs px-2.5 py-1.5 bg-violet-50 text-violet-700 rounded-lg hover:bg-violet-100 disabled:opacity-50 disabled:cursor-not-allowed transition-colors inline-flex items-center gap-1"
                    >
                      <CuteIcon name="robot" size={14} />{organizing ? '整理中…' : 'AI 整理'}
                    </button>
                    <NoteMindmapTool
                      title={formTitle}
                      content={formContent}
                      onInsert={(markdown) => {
                        setFormContent(previous => [previous.trimEnd(), markdown].filter(Boolean).join('\n\n') + '\n')
                        markUnsaved()
                      }}
                    />
                    <button onClick={() => setPreviewMode(!previewMode)}
                      className="text-xs px-2.5 py-1.5 bg-gray-100 text-gray-600 rounded-lg hover:bg-gray-200 transition-colors inline-flex items-center gap-1">
                      {previewMode ? <><CuteIcon name="pen" size={13} />编辑</> : <><CuteIcon name="eye" size={13} />预览</>}
                    </button>
                    <button onClick={handleCloseEditor}
                      aria-label="关闭笔记编辑器"
                      className="text-gray-400 hover:text-gray-600 text-lg leading-none">&times;</button>
                  </div>
                </div>

                {/* 编辑表单（可滚动区） */}
                <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
                  <div>
                    <label htmlFor="note-form-title" className="block text-xs font-medium text-gray-600 mb-1">标题</label>
                    <input id="note-form-title" type="text" value={formTitle} onChange={e => { setOrganizationDraft(null); setFormTitle(e.target.value); markUnsaved() }} placeholder="输入笔记标题..."
                      className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50" />
                  </div>
                  <div className="flex-1 flex flex-col min-h-0">
                    <span id="note-form-content-label" className="block text-xs font-medium text-gray-600 mb-1">{previewMode ? '内容预览' : '内容（支持 Markdown 和 [[双向链接]]）'}</span>
                    {previewMode ? (
                      <div role="region" aria-labelledby="note-form-content-label"
                        className="flex-1 px-4 py-3 border border-gray-200 rounded-lg bg-gray-50 overflow-y-auto text-sm prose prose-sm max-w-none"
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(formContent) }} />
                    ) : (
                      <textarea id="note-form-content" aria-labelledby="note-form-content-label" value={formContent} onChange={e => { setOrganizationDraft(null); setFormContent(e.target.value); markUnsaved() }} placeholder="记录你的学习笔记..."
                        rows={12}
                        className="flex-1 min-h-[300px] px-4 py-3 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none font-mono" />
                    )}
                  </div>

                  {organizationDraft && (
                    <section aria-label="AI整理预览" className="p-3 border border-violet-200 rounded-xl bg-violet-50/70 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-sm font-semibold text-violet-900">AI 整理预览</h4>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-white text-violet-700">{organizationDraft.category}</span>
                      </div>
                      <p className="text-xs text-violet-900"><strong>标题：</strong>{organizationDraft.title}</p>
                      <p className="text-xs text-gray-600"><strong>摘要：</strong>{organizationDraft.summary}</p>
                      {organizationDraft.tags?.length > 0 && (
                        <p className="text-xs text-gray-600"><strong>标签：</strong>{organizationDraft.tags.join(' · ')}</p>
                      )}
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-white p-3 text-xs text-gray-700 font-mono">{organizationDraft.organizedContent}</pre>
                      <div className="flex justify-end gap-2">
                        <button onClick={() => setOrganizationDraft(null)} className="px-3 py-1.5 text-xs text-gray-600 rounded-lg hover:bg-white">放弃</button>
                        <button onClick={applyOrganizationDraft} className="px-3 py-1.5 text-xs text-white bg-violet-600 rounded-lg hover:bg-violet-700">应用到笔记草稿</button>
                      </div>
                    </section>
                  )}

                  {/* 更多选项（折叠） */}
                  <details className="group">
                    <summary className="text-xs text-gray-400 hover:text-gray-600 cursor-pointer select-none py-1">
                      更多选项
                    </summary>
                    <div className="pt-3 space-y-4">
                      {/* 模板选择器 */}
                      {!editingNote && (
                        <div>
                          <span id="note-template-label" className="block text-xs font-medium text-gray-600 mb-2">模板</span>
                          <div role="group" aria-labelledby="note-template-label" className="flex flex-wrap gap-2">
                            {NOTE_TEMPLATES.map(tpl => (
                              <button key={tpl.name} onClick={() => applyTemplate(tpl)}
                                className="px-3 py-1.5 text-xs bg-white rounded-lg border border-gray-200 hover:border-primary hover:text-primary transition-all">
                                {tpl.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      <div>
                        <label htmlFor="note-form-category" className="block text-xs font-medium text-gray-600 mb-1">分类</label>
                        <input
                          id="note-form-category"
                          type="text"
                          value={formCategory}
                          onChange={e => { setOrganizationDraft(null); setFormCategory(e.target.value); markUnsaved() }}
                          placeholder="AI 可自动推荐分类，也可手动填写"
                          className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/50"
                        />
                      </div>
                      {/* 标签 */}
                      <div>
                        <span id="note-form-tags-label" className="block text-xs font-medium text-gray-600 mb-1">标签</span>
                        <GlobalTagSelector
                          mode="multi"
                          selected={formTags}
                          onChange={(tags) => { setOrganizationDraft(null); setFormTags(tags); markUnsaved() }}
                          allowCreate={true}
                        />
                      </div>
                    </div>
                  </details>

                  {/* 相关笔记 */}
                  {editingNote && relatedNotes.length > 0 && (
                    <div>
                      <span id="note-related-label" className="block text-xs font-medium text-gray-600 mb-1"><LinkIcon size={14} weight="bold" className="inline" /> 相关笔记</span>
                      <div role="group" aria-labelledby="note-related-label" className="flex flex-wrap gap-1.5">
                        {relatedNotes.map(rn => (
                          <button key={rn.id} onClick={() => openEdit(rn)}
                            className="text-xs px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full hover:bg-primary/10 hover:text-primary transition-colors">
                            {rn.title}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 笔记完成引导 */}
                  {savedNoteId && editingNote && (
                    <NoteCompletionGuide
                      noteId={savedNoteId}
                      noteKnowledgePointIds={editingNote.knowledgePointIds || []}
                      allKnowledgePoints={graphNodes}
                      flashcardCount={flashcards.filter(card => card.noteId === savedNoteId).length}
                      generatedCards={generatedCards}
                      onLinkKnowledge={(kpId) => {
                        const current = editingNote.knowledgePointIds || []
                        if (!current.includes(kpId)) {
                          const updated = [...current, kpId]
                          if (localMode) {
                            // vault 笔记只有写回 .md 才算真的关联上（C-04）
                            linkLocalKnowledgePoints(updated)
                          } else {
                            updateNote(savedNoteId, { knowledgePointIds: updated })
                            setEditingNote(prev => ({ ...prev, knowledgePointIds: updated }))
                            toast.success('已关联知识点')
                          }
                        }
                      }}
                      onGenerateCards={async () => {
                        try {
                          // 本地模式必须用当前编辑中的 vault 笔记标题/正文：
                          // vault 笔记不在浏览器 notes 表里，按 noteId 反查只会得到空数组（C-04）
                          const cur = currentEdit()
                          const previews = localMode
                            ? await previewFlashcardsFromContent({
                                noteId: cur.id,
                                title: cur.title,
                                content: cur.content,
                              })
                            : await previewFlashcardsFromNote(savedNoteId)
                          setGeneratedCards(previews || [])
                          return previews
                        } catch (err) {
                          toast.error('生成失败：' + err.message)
                          return []
                        }
                      }}
                      onDeleteCard={(i) => {
                        setGeneratedCards(prev => prev.filter((_, idx) => idx !== i))
                      }}
                      onConfirmCards={async () => {
                        const previews = generatedCards
                        if (!previews || previews.length === 0) {
                          toast.warning('没有可确认的复习卡')
                          return []
                        }
                        try {
                          const saved = await confirmFlashcardsFromNote(savedNoteId, previews)
                          if (saved.length > 0) {
                            setGeneratedCards([])
                            toast.success(`已加入 ${saved.length} 张复习卡`)
                          }
                          return saved
                        } catch (err) {
                          toast.error('保存失败：' + (err.message || '请重试'))
                          return []
                        }
                      }}
                      onSkipDraft={() => {
                        setGeneratedCards([])
                        toast.info('已跳过生成复习卡')
                      }}
                      onNavigateReview={async () => { const closed = await handleCloseEditor(); if (closed) navigate('/dashboard') }}
                    />
                  )}
                  {/* 生成结果提示 */}
                  {generating && (
                    <div className="text-xs text-amber-600 animate-pulse inline-flex items-center gap-1.5"><CuteIcon name="robot" size={14} />AI 正在分析笔记内容...</div>
                  )}
                  {genResult && genResult.noteId === editingNote?.id && (
                    <div className={`text-xs px-3 py-2 rounded-lg ${genResult.success ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                      {genResult.success ? `成功生成 ${genResult.count} 张闪卡！` : `生成失败: ${genResult.error}`}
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
                      className="px-4 py-2 text-sm bg-primary text-white rounded-lg hover:bg-primary/90 transition-colors disabled:opacity-50">
                      {editingNote ? '保存修改' : '创建笔记'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* 右侧空状态 */
              <div className="h-full flex items-center justify-center bg-white">
                <div className="text-center text-gray-400 max-w-sm">
                  <NotePencil size={60} weight="bold" className="mx-auto mb-4 text-gray-300" />
                  <p className="text-lg font-medium text-gray-600">记录第一条知识</p>
                  <p className="text-sm mt-2 leading-relaxed">
                    可以从课堂内容、教材章节或老师讲解中开始。写完后，系统会帮你生成复习内容。
                  </p>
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
