import { useState, useRef, useEffect, useMemo } from 'react'
import { useStore } from '../store/useStore.js'
import { useToast } from '../components/ToastProvider.jsx'
import { useNavigate } from 'react-router-dom'
import SkeletonBlock from '../components/Skeleton.jsx'
import SortableList from '../components/SortableList.jsx'
import FeynmanTemplateSelector from '../components/feynman/FeynmanTemplateSelector.jsx'
import FeynmanCoveragePanel from '../components/feynman/FeynmanCoveragePanel.jsx'
import MasteryMilestoneAnimation from '../components/mastery/MasteryMilestoneAnimation.jsx'
import CuteIcon from '../components/CuteIcon.jsx'
import { useModalA11y } from '../hooks/useModalA11y.js'

// ==================== 步骤定义 ====================
const STEPS = [
  { id: 'pick', label: '选择概念', icon: 'target', desc: '从知识图谱选一个想深入理解的概念' },
  { id: 'explain', label: '像教小孩一样解释', icon: 'pen', desc: '用最简单的话写下来，假设你正在教一个12岁的孩子' },
  { id: 'review', label: 'AI 评审', icon: 'robot', desc: 'AI 会像一个好奇的学生一样追问你' },
  { id: 'refine', label: '精炼打磨', icon: 'wrench', desc: '根据 AI 的反馈，改进你的解释' },
  { id: 'done', label: '完成', icon: 'trophy', desc: '保存笔记、生成闪卡，巩固学习成果' },
]

// ==================== 评分等级映射 ====================
const RATING_COLORS = {
  '优秀': 'text-green-600 bg-green-100',
  '良好': 'text-blue-600 bg-blue-100',
  '一般': 'text-yellow-600 bg-yellow-100',
  '还需努力': 'text-orange-600 bg-orange-100',
}

// 评级前的图标统一走 CuteIcon 名称（与全站图标系统一致，不再使用 emoji）
const RATING_ICON = {
  '优秀': 'trophy',
  '良好': 'checkCircle',
  '一般': 'book',
  '还需努力': 'target',
}

// ==================== 首次使用引导内容 ====================
const FIRST_TIME_GUIDE = [
  { icon: 'target', title: '选一个概念', desc: '从知识图谱中选一个你想彻底理解的概念，也可以自己输入' },
  { icon: 'pen', title: '假装在教小孩', desc: '用最简单的语言解释它，假设你在教一个12岁的孩子。用生活例子，不要用课本原话' },
  { icon: 'robot', title: 'AI 当学生追问', desc: 'AI 会扮演好奇的学生找出你的知识漏洞，追问你没讲清楚的地方' },
  { icon: 'refresh', title: '反复打磨', desc: '根据 AI 反馈精炼你的解释，直到能真正讲清楚为止' },
  { icon: 'package', title: '产出学习成果', desc: '把最终的解释保存为笔记，自动生成闪卡，巩固长期记忆' },
]

// 按钮样式沿用错题库页头的做法：主操作用 primary 实心，次操作用 primary 描边，
// 强调色跟随全站主色（primary），不再单独使用一套紫色渐变。
// 内边距统一取 px-5 py-2.5（对应 --st-control-h-md），与 tokenGuards 守卫允许的档位一致。
const BTN_PRIMARY = 'apple-touch px-5 py-2.5 bg-primary text-white font-medium rounded-xl hover:bg-primary/90 transition-all shadow-sm inline-flex items-center gap-2'
const BTN_SECONDARY = 'apple-touch px-5 py-2.5 bg-white text-primary border border-primary font-medium rounded-xl hover:bg-primary/5 transition-all shadow-sm inline-flex items-center gap-2'

export default function Feynman() {
  const toast = useToast()
  const navigate = useNavigate()

  // ==================== Store ====================
  const graphNodes = useStore((s) => s.graphNodes)
  const graphLinks = useStore((s) => s.graphLinks)
  const notes = useStore((s) => s.notes)
  const feynmanSessions = useStore((s) => s.feynmanSessions)
  const addFeynmanSession = useStore((s) => s.addFeynmanSession)
  const addFlashcard = useStore((s) => s.addFlashcard)
  const addNote = useStore((s) => s.addNote)
  const reorderFeynmanSessions = useStore((s) => s.reorderFeynmanSessions)
  const getFeynmanStats = useStore((s) => s.getFeynmanStats)
  const getFeynmanTemplate = useStore((s) => s.getFeynmanTemplate)

  // ==================== 视图模式 ====================
  const [viewMode, setViewMode] = useState('new') // 'new' | 'history'

  // ==================== 步骤状态 ====================
  const [step, setStep] = useState('pick')
  const [showFirstGuide, setShowFirstGuide] = useState(feynmanSessions.length === 0)

  // 步骤1：选概念
  const [selectedConcept, setSelectedConcept] = useState('')
  const [customConcept, setCustomConcept] = useState('')
  const [selectedNodeId, setSelectedNodeId] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')

  // 步骤2：解释
  const [explanation, setExplanation] = useState('')
  const [selectedTemplateId, setSelectedTemplateId] = useState(null)

  // 步骤3：AI 评审
  const [reviewLoading, setReviewLoading] = useState(false)
  const [reviewResult, setReviewResult] = useState(null)
  const [reviewError, setReviewError] = useState('')
  const [iteration, setIteration] = useState(0)
  const [allIterations, setAllIterations] = useState([])

  // 计时
  const [startTime, setStartTime] = useState(null)
  const [elapsedTime, setElapsedTime] = useState(0)
  const timerRef = useRef(null)

  // 步骤5：生成的闪卡
  const [generatedCards, setGeneratedCards] = useState([])
  const [cardsAddedIds, setCardsAddedIds] = useState([])

  // 步骤5：保存为笔记
  const [savedNoteId, setSavedNoteId] = useState(null)
  const [savingNote, setSavingNote] = useState(false)

  // 历史记录详情弹窗
  const [historyDetail, setHistoryDetail] = useState(null)

  // ST-P1-05：学习记录详情弹窗的 a11y 绑定（必须在 historyDetail 之后）
  const historyModalA11y = useModalA11y({ open: Boolean(historyDetail), onClose: () => setHistoryDetail(null) })

  const explainRef = useRef(null)

  // ==================== 计时器 ====================
  useEffect(() => {
    if (step === 'explain' && !startTime) {
      setStartTime(Date.now())
    }
    if (step !== 'explain' && startTime && timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [step, startTime])

  useEffect(() => {
    if (startTime && step === 'explain') {
      timerRef.current = setInterval(() => {
        setElapsedTime(Math.floor((Date.now() - startTime) / 1000))
      }, 1000)
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current) }
  }, [startTime, step])

  // ==================== 概念关联数据 ====================
  // 过滤知识点
  const filteredNodes = searchQuery.trim()
    ? graphNodes.filter(n => n.label.toLowerCase().includes(searchQuery.toLowerCase()))
    : graphNodes.slice(0, 20)

  // 选中概念后：查找关联节点（图谱中相连的节点）
  const relatedGraphNodes = useMemo(() => {
    if (!selectedConcept || !selectedNodeId) return []
    const relatedIds = new Set()
    graphLinks.forEach(link => {
      const sourceId = typeof link.source === 'object' ? link.source.id : link.source
      const targetId = typeof link.target === 'object' ? link.target.id : link.target
      if (sourceId === selectedNodeId) relatedIds.add(String(targetId))
      if (targetId === selectedNodeId) relatedIds.add(String(sourceId))
    })
    return graphNodes.filter(n => relatedIds.has(String(n.id))).slice(0, 6)
  }, [selectedConcept, selectedNodeId, graphLinks, graphNodes])

  // 选中概念后：查找相关笔记
  const relatedNotes = useMemo(() => {
    if (!selectedConcept) return []
    const keyword = selectedConcept.toLowerCase()
    return notes
      .filter(n => {
        const titleMatch = (n.title || '').toLowerCase().includes(keyword)
        const tagMatch = (n.tags || []).some(t => t.toLowerCase().includes(keyword))
        const contentMatch = (n.content || '').toLowerCase().includes(keyword)
        return titleMatch || tagMatch || contentMatch
      })
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .slice(0, 5)
  }, [selectedConcept, notes])

  // 历史会话（按时间倒序）
  const historySessions = useMemo(() => {
    return [...feynmanSessions].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 30)
  }, [feynmanSessions])

  // ==================== 操作函数 ====================
  const handleSelectConcept = (label, nodeId) => {
    setSelectedConcept(label)
    setSelectedNodeId(nodeId || null)
    setCustomConcept('')
  }

  const handleCustomConcept = () => {
    const trimmed = customConcept.trim()
    if (!trimmed) return
    setSelectedConcept(trimmed)
    setSelectedNodeId(null)
    setSearchQuery('')
  }

  // 提交解释给 AI 评审
  const handleSubmitForReview = async () => {
    if (!explanation.trim() || explanation.trim().length < 10) {
      toast.error('请至少写10个字再提交哦～')
      return
    }
    setReviewLoading(true)
    setReviewError('')
    setStep('review')
    const knownGaps = allIterations.flatMap(it => it.gaps || [])
    try {
      const { default: aiClient } = await import('../services/aiClient.js')
      const result = await aiClient.feynmanReview({
        concept: selectedConcept,
        explanation: explanation.trim(),
        iteration,
        knownGaps,
      })
      if (result.error) throw new Error(result.error)
      const review = result.review
      setReviewResult(review)
      const iterRecord = {
        iteration,
        explanation: explanation.trim(),
        understandingLevel: review.understandingLevel,
        rating: review.rating,
        gaps: review.gaps || [],
        strengths: review.strengths || [],
      }
      setAllIterations(prev => [...prev, iterRecord])
    } catch (err) {
      setReviewError(err.message || 'AI 评审失败，请稍后重试')
    } finally {
      setReviewLoading(false)
    }
  }

  const handleRefineResubmit = () => {
    setIteration(prev => prev + 1)
    setStep('explain')
    setStartTime(null)
    setElapsedTime(0)
    setReviewResult(null)
  }

  const handleMarkGapResolved = (gapIndex) => {
    setReviewResult(prev => {
      if (!prev) return prev
      const gaps = [...(prev.gaps || [])]
      if (gapIndex >= 0 && gapIndex < gaps.length) gaps.splice(gapIndex, 1)
      return { ...prev, gaps }
    })
  }

  // 保存为笔记
  const handleSaveAsNote = async () => {
    if (savedNoteId) return
    setSavingNote(true)
    try {
      const note = addNote({
        title: `费曼学习：${selectedConcept}`,
        content: `# ${selectedConcept} — 费曼学习笔记\n\n## 核心解释（用自己的话）\n\n${explanation.trim()}\n\n---\n\n## AI 评测结果\n- 理解度：${reviewResult?.understandingLevel}%\n- 评级：${reviewResult?.rating || '—'}\n- 迭代次数：${iteration + 1}\n- 学习用时：${formatTime(elapsedTime)}\n\n## AI 反馈的关键点\n${(reviewResult?.keyPoints || []).map(kp => `- ${kp}`).join('\n')}\n\n## 留下的漏洞\n${(reviewResult?.gaps || []).map(g => `- ${g}`).join('\n')}\n\n---\n> 用费曼学习法生成 · ${new Date().toLocaleDateString('zh-CN')}`,
        tags: [selectedConcept, '费曼学习法', 'AI辅助'],
      })
      setSavedNoteId(note.id)
      toast.success('笔记已保存！可以在笔记页面查看')
    } catch {
      toast.error('保存笔记失败，请重试')
    } finally {
      setSavingNote(false)
    }
  }

  // 完成
  const handleFinish = () => {
    const cards = (reviewResult?.keyPoints || []).map((kp) => ({
      front: `关于「${selectedConcept}」：请解释什么是"${kp.length > 20 ? kp.slice(0, 20) + '...' : kp}"？`,
      back: kp,
    }))
    cards.unshift({
      front: `请用费曼学习法解释「${selectedConcept}」`,
      back: explanation.trim(),
    })
    setGeneratedCards(cards)
    addFeynmanSession({
      concept: selectedConcept,
      nodeId: selectedNodeId,
      explanation: explanation.trim(),
      iterations: allIterations,
      finalLevel: reviewResult?.understandingLevel || 0,
      finalRating: reviewResult?.rating || '一般',
      gapsResolved: reviewResult?.gaps || [],
      duration: elapsedTime,
    })
    setStep('done')
  }

  const handleAddCard = (card) => {
    const newCard = addFlashcard({ front: card.front, back: card.back, tags: [selectedConcept, '费曼学习法'] })
    setCardsAddedIds(prev => [...prev, newCard.id])
    toast.success('闪卡已添加！')
  }

  const handleAddAllCards = () => {
    generatedCards.forEach(card => {
      const newCard = addFlashcard({ front: card.front, back: card.back, tags: [selectedConcept, '费曼学习法'] })
      setCardsAddedIds(prev => [...prev, newCard.id])
    })
    toast.success(`已添加 ${generatedCards.length} 张闪卡！`)
  }

  // 历史记录详情弹窗由 historyDetail state 控制，见底部 modal

  const handleReset = () => {
    setStep('pick')
    setSelectedConcept('')
    setCustomConcept('')
    setSelectedNodeId(null)
    setSearchQuery('')
    setExplanation('')
    setReviewResult(null)
    setReviewError('')
    setIteration(0)
    setAllIterations([])
    setStartTime(null)
    setElapsedTime(0)
    setGeneratedCards([])
    setCardsAddedIds([])
    setSavedNoteId(null)
    setSavingNote(false)
    if (timerRef.current) clearInterval(timerRef.current)
  }

  // 自动聚焦
  useEffect(() => {
    if (step !== 'explain' || !explainRef.current) return
    const timer = setTimeout(() => explainRef.current?.focus(), 300)
    return () => clearTimeout(timer)
  }, [step])

  const stats = getFeynmanStats()
  const currentStepIndex = STEPS.findIndex(s => s.id === step)

  const formatTime = (seconds) => {
    const m = Math.floor(seconds / 60)
    const s = seconds % 60
    return `${m}:${s.toString().padStart(2, '0')}`
  }

  const formatDate = (iso) => {
    const d = new Date(iso)
    return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  }

  // ==================== 渲染 ====================
  return (
    <div className="max-w-4xl mx-auto px-6 py-8 animate-fade-in">
      {/* 头部 */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
          <CuteIcon name="graduation" size={28} className="text-indigo-600" />
          费曼学习法
        </h1>
        <p className="text-sm text-gray-500 mt-1">说清楚才是真学会 — 诺贝尔物理学奖得主费曼的学习秘诀</p>

        {/* 模式切换 + 统计摘要 */}
        <div className="flex items-center gap-3 mt-4">
          <div className="flex bg-gray-100 rounded-xl p-1">
            <button
              onClick={() => { setViewMode('new'); handleReset() }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all inline-flex items-center justify-center gap-1.5 ${
                viewMode === 'new' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <CuteIcon name="plus" size={16} />
              新建学习
            </button>
            <button
              onClick={() => setViewMode('history')}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-all inline-flex items-center justify-center gap-1.5 ${
                viewMode === 'history' ? 'bg-white text-gray-800 shadow-sm' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <CuteIcon name="clipboard" size={16} />
              历史记录 ({feynmanSessions.length})
            </button>
          </div>
          {stats.totalSessions > 0 && (
            <div className="hidden sm:flex items-center gap-3 ml-auto text-xs text-gray-500">
              <span className="px-2 py-1 bg-amber-50 rounded-lg inline-flex items-center gap-1"><CuteIcon name="book" size={14} />{stats.totalSessions} 次</span>
              <span className="px-2 py-1 bg-green-50 rounded-lg inline-flex items-center gap-1"><CuteIcon name="target" size={14} />{stats.totalConcepts} 个概念</span>
              <span className="px-2 py-1 bg-blue-50 rounded-lg inline-flex items-center gap-1"><CuteIcon name="analytics" size={14} />{stats.avgLevel}%</span>
            </div>
          )}
        </div>
      </div>

      {/* ==================== 历史记录视图 ==================== */}
      {viewMode === 'history' && (
        <div className="space-y-4">
              {historySessions.length === 0 ? (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-12 text-center">
                  <div className="mb-4 flex justify-center text-gray-300"><CuteIcon name="archive" size={48} /></div>
                  <h3 className="text-lg font-bold text-gray-700 mb-2">还没有费曼学习记录</h3>
                  <p className="text-sm text-gray-500 mb-6">完成第一次费曼学习后，你的记录会出现在这里</p>
                  <button
                    onClick={() => { setViewMode('new'); handleReset() }}
                    className={BTN_PRIMARY}
                  >
                    开始第一次费曼学习 →
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 mb-4">
                    <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2"><CuteIcon name="clipboard" size={18} className="text-indigo-600" />历史费曼学习记录</h3>
                    <span className="text-xs text-gray-400">共 {feynmanSessions.length} 条</span>
                  </div>
                  <SortableList
                    items={historySessions}
                    onReorder={reorderFeynmanSessions}
                    getItemKey={(s) => s.id}
                    className="flex flex-col gap-3 outline-none"
                    renderItem={(session) => (
                      <div
                        className="bg-white rounded-xl shadow-sm border border-gray-100 p-5 hover:border-indigo-200 transition-all cursor-pointer"
                        onClick={() => setHistoryDetail(session)}
                      >
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <span className="font-bold text-gray-800">{session.concept || '未命名概念'}</span>
                              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${RATING_COLORS[session.finalRating] || 'text-gray-600 bg-gray-100'}`}>
                                {session.finalRating || '—'}
                              </span>
                              <span className="text-xs text-gray-400">{session.finalLevel || 0}%</span>
                            </div>
                            <p className="text-sm text-gray-500 line-clamp-2 mb-2">{session.explanation || '无解释内容'}</p>
                            <div className="flex items-center gap-3 text-xs text-gray-400">
                              <span className="inline-flex items-center gap-1"><CuteIcon name="calendar" size={14} />{formatDate(session.createdAt)}</span>
                              <span className="inline-flex items-center gap-1"><CuteIcon name="refresh" size={14} />{session.iterations?.length || 0} 轮迭代</span>
                              <span className="inline-flex items-center gap-1"><CuteIcon name="clock" size={14} />{formatTime(session.duration || 0)}</span>
                              {session.nodeId && <span className="text-indigo-400 inline-flex items-center gap-1"><CuteIcon name="link" size={14} />来自图谱</span>}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}
                  />
                </>
              )}
        </div>
      )}

      {/* ==================== 新建学习视图 ==================== */}
      {viewMode === 'new' && (
        <>
          {/* 进度指示器 */}
          <div className="mb-8">
            <div className="flex items-center justify-between">
              {STEPS.map((s, idx) => (
                <div key={s.id} className="flex items-center">
                  <div className="flex flex-col items-center">
                    <div
                      className={`w-10 h-10 rounded-full flex items-center justify-center transition-all duration-300 ${
                        idx < currentStepIndex
                          ? 'bg-green-500 text-white shadow-md shadow-green-200'
                          : idx === currentStepIndex
                          ? 'bg-indigo-500 text-white shadow-md shadow-indigo-200 scale-110'
                          : 'bg-gray-200 text-gray-400'
                      }`}
                    >
                      {idx < currentStepIndex ? <CuteIcon name="check" size={20} /> : <CuteIcon name={s.icon} size={20} />}
                    </div>
                    <span className={`text-xs mt-1.5 font-medium transition-colors duration-300 ${idx <= currentStepIndex ? 'text-indigo-600' : 'text-gray-400'}`}>
                      {s.label}
                    </span>
                  </div>
                  {idx < STEPS.length - 1 && (
                    <div className={`w-12 sm:w-20 h-0.5 mx-1 transition-colors duration-500 ${idx < currentStepIndex ? 'bg-green-400' : 'bg-gray-200'}`} />
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* ==================== 首次使用引导 ==================== */}
          {showFirstGuide && step === 'pick' && (
            <div className="bg-gradient-to-br from-indigo-50 to-purple-50 rounded-2xl border border-indigo-100 p-8 mb-6">
              <div className="text-center mb-6">
                <div className="mb-2 flex justify-center text-indigo-600"><CuteIcon name="graduation" size={40} /></div>
                <h3 className="text-xl font-bold text-gray-800 mb-2">欢迎来到费曼学习法</h3>
                <p className="text-sm text-gray-600 max-w-md mx-auto">
                  这是最有效的深度学习方法——用"教别人"来验证"自己真懂了"。
                  诺贝尔物理学奖得主理查德·费曼用这个方法掌握了最复杂的知识。
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 mb-6">
                {FIRST_TIME_GUIDE.map((item, idx) => (
                  <div key={idx} className="bg-white rounded-xl p-4 text-center shadow-sm">
                    <div className="mb-2 flex justify-center text-indigo-500"><CuteIcon name={item.icon} size={24} /></div>
                    <p className="text-xs font-bold text-gray-700 mb-1">{item.title}</p>
                    <p className="text-[10px] text-gray-400 leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
              <div className="text-center">
                <button
                  onClick={() => setShowFirstGuide(false)}
                  className={BTN_PRIMARY}
                >
                  我明白了，开始学习 →
                </button>
              </div>
            </div>
          )}

          {/* ---- 步骤1：选择概念 ---- */}
          {step === 'pick' && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
              <h2 className="text-lg font-bold text-gray-800 mb-2 flex items-center gap-2"><CuteIcon name="target" size={20} className="text-indigo-600" />你想理解什么概念？</h2>
              <p className="text-sm text-gray-500 mb-6">
                选择一个知识图谱中的节点，或者输入一个你想深入学习的概念
              </p>

              {/* 知识图谱节点 */}
              <div className="mb-6">
                <div className="relative mb-3">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"><CuteIcon name="search" size={18} /></span>
                  <input
                    type="text"
                    placeholder="搜索知识图谱节点..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-gray-200 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 outline-none transition-all"
                  />
                </div>
                <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto">
                  {filteredNodes.map((node) => (
                    <button
                      key={node.id}
                      onClick={() => handleSelectConcept(node.label, node.id)}
                      className={`apple-touch px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                        selectedConcept === node.label
                          ? 'bg-indigo-500 text-white shadow-md shadow-indigo-200'
                          : 'bg-gray-100 text-gray-700 hover:bg-indigo-50 hover:text-indigo-600'
                      }`}
                    >
                      {node.label}
                    </button>
                  ))}
                  {filteredNodes.length === 0 && (
                    <p className="text-sm text-gray-400 py-2">没有找到匹配的节点</p>
                  )}
                </div>
              </div>

              {/* 自定义概念 */}
              <div className="border-t border-gray-100 pt-6">
                <p className="text-sm font-medium text-gray-600 mb-3">或者输入一个新概念：</p>
                <div className="flex gap-3">
                  <input
                    type="text"
                    placeholder='例如："光合作用"、"勾股定理"、"辛亥革命"...'
                    value={customConcept}
                    onChange={(e) => setCustomConcept(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleCustomConcept()}
                    className="flex-1 px-4 py-3 rounded-xl border border-gray-200 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 outline-none transition-all"
                  />
                  <button
                    onClick={handleCustomConcept}
                    disabled={!customConcept.trim()}
                    className="apple-touch px-5 py-2.5 bg-primary text-white rounded-xl font-medium hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    确定
                  </button>
                </div>
              </div>

              {/* ===== 选中概念后的关联信息 ===== */}
              {selectedConcept && (
                <div className="mt-6 space-y-4 border-t border-gray-100 pt-6">
                  {/* 图谱关联节点 */}
                  {relatedGraphNodes.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-gray-500 mb-2 flex items-center gap-1.5">
                        <CuteIcon name="network" size={14} />
                        知识图谱中与「{selectedConcept}」关联的节点：
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {relatedGraphNodes.map(n => (
                          <span key={n.id} className="px-2.5 py-1 bg-indigo-50 text-indigo-600 text-xs rounded-lg">
                            {n.label}
                          </span>
                        ))}
                      </div>
                      {selectedNodeId && (
                        <button
                          onClick={() => navigate('/adaptive-path')}
                          className="text-xs text-indigo-500 hover:text-indigo-700 underline mt-1 inline-block"
                        >
                          在知识图谱中查看 →
                        </button>
                      )}
                    </div>
                  )}

                  {/* 相关笔记 */}
                  {relatedNotes.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-gray-500 mb-2 flex items-center gap-1.5">
                        <CuteIcon name="note" size={14} />
                        与「{selectedConcept}」相关的笔记（{relatedNotes.length} 篇）：
                      </p>
                      <div className="space-y-1.5">
                        {relatedNotes.map(note => (
                          <div
                            key={note.id}
                            onClick={() => navigate(`/notes/${note.id}`)}
                            className="flex items-center gap-2 p-2.5 bg-amber-50 rounded-lg cursor-pointer hover:bg-amber-100 transition-colors"
                          >
                            <CuteIcon name="note" size={16} className="text-amber-500" />
                            <span className="text-sm text-gray-700 flex-1 truncate">{note.title}</span>
                            <span className="text-[10px] text-gray-400">{formatDate(note.updatedAt)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 开始按钮 */}
              {selectedConcept && (
                <div className="mt-8 text-center">
                  <button
                    onClick={() => setStep('explain')}
                    className={BTN_PRIMARY}
                  >
                    开始解释「{selectedConcept}」→
                  </button>
                </div>
              )}

              {/* 历史统计 */}
              {stats.totalSessions > 0 && (
                <div className="mt-8 border-t border-gray-100 pt-6">
                  <p className="text-sm font-medium text-gray-500 mb-3 flex items-center gap-1.5"><CuteIcon name="analytics" size={16} />费曼学习统计</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-amber-50 rounded-xl p-3 text-center">
                      <p className="text-2xl font-bold text-amber-600">{stats.totalSessions}</p>
                      <p className="text-xs text-amber-500">学习次数</p>
                    </div>
                    <div className="bg-green-50 rounded-xl p-3 text-center">
                      <p className="text-2xl font-bold text-green-600">{stats.totalConcepts}</p>
                      <p className="text-xs text-green-500">掌握概念</p>
                    </div>
                    <div className="bg-blue-50 rounded-xl p-3 text-center">
                      <p className="text-2xl font-bold text-blue-600">{stats.avgLevel}%</p>
                      <p className="text-xs text-blue-500">平均理解度</p>
                    </div>
                    <div className="bg-purple-50 rounded-xl p-3 text-center">
                      <p className="text-2xl font-bold text-purple-600">{stats.bestRating || '—'}</p>
                      <p className="text-xs text-purple-500">最佳评价</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---- 步骤2：像教小孩一样解释 ---- */}
          {step === 'explain' && (
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
              {/* T22: 费曼模板选择器 */}
              <FeynmanTemplateSelector
                concept={selectedConcept}
                onTemplateSelect={(template) => setSelectedTemplateId(template.id)}
                selectedTemplateId={selectedTemplateId}
              />
              {/* 模板引导问题（选中模板后显示） */}
              {selectedTemplateId && (() => {
                const template = getFeynmanTemplate(selectedConcept)
                if (!template || !template.guideQuestions) return null
                return (
                  <div className="mb-4 p-3 bg-indigo-50 rounded-xl border border-indigo-100">
                    <p className="text-xs font-medium text-indigo-600 mb-2 flex items-center gap-1.5"><CuteIcon name="insight" size={14} />模板引导问题：</p>
                    <ul className="space-y-1">
                      {template.guideQuestions.map((q, i) => (
                        <li key={i} className="text-sm text-indigo-500">• {q.replace('XX', selectedConcept)}</li>
                      ))}
                    </ul>
                  </div>
                )
              })()}
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2"><CuteIcon name="pen" size={20} className="text-indigo-600" />解释「{selectedConcept}」</h2>
                  <p className="text-sm text-gray-500 mt-1">
                    假设你在教一个12岁的孩子，用最简单的语言把你知道的都写下来
                  </p>
                </div>
                {startTime && (
                  <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-100 rounded-lg">
                    <span className="text-gray-500"><CuteIcon name="clock" size={16} /></span>
                    <span className="text-sm font-mono font-medium text-gray-600">{formatTime(elapsedTime)}</span>
                  </div>
                )}
              </div>

              {iteration > 0 && allIterations.length > 0 && (
                <div className="mb-4 p-4 bg-indigo-50 rounded-xl border border-indigo-100">
                  <p className="text-sm font-medium text-indigo-700 mb-2 flex items-center gap-1.5"><CuteIcon name="insight" size={16} />上次 AI 反馈的薄弱点：</p>
                  <ul className="space-y-1">
                    {allIterations[allIterations.length - 1]?.gaps?.map((gap, i) => (
                      <li key={i} className="text-sm text-indigo-600 flex items-start gap-2">
                        <span className="text-indigo-400 mt-0.5">•</span>
                        <span>{gap}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs text-indigo-400 mt-2">请在下方修改你的解释，尝试弥补这些漏洞～</p>
                </div>
              )}

              {/* 关联信息横条 */}
              {relatedNotes.length > 0 && iteration === 0 && (
                <div className="mb-4 p-3 bg-amber-50 rounded-xl border border-amber-100 flex items-center gap-2">
                  <CuteIcon name="note" size={16} className="text-amber-500" />
                  <span className="text-xs text-amber-700">
                    你有 <strong>{relatedNotes.length}</strong> 篇与「{selectedConcept}」相关的笔记，可以作为参考
                  </span>
                </div>
              )}

              <textarea
                ref={explainRef}
                value={explanation}
                onChange={(e) => setExplanation(e.target.value)}
                placeholder={`告诉我，什么是"${selectedConcept}"？\n\n试着这样想：\n• 用一个生活中的例子说明\n• 它和什么有关系？\n• 为什么它很重要？\n• 如果讲给一个小朋友听，怎么说？`}
                rows={10}
                className="w-full p-5 rounded-xl border border-gray-200 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 outline-none resize-none text-gray-800 leading-relaxed placeholder:text-gray-300 transition-all"
              />

              <div className="flex items-center justify-between mt-4">
                <button
                  onClick={() => { setStep('pick'); setStartTime(null); setElapsedTime(0) }}
                  className="apple-touch px-4 py-2 text-sm text-gray-500 hover:text-gray-700 transition-colors inline-flex items-center gap-1"
                >
                  ← 重新选择概念
                </button>
                <div className="flex items-center gap-3">
                  <span className={`text-xs inline-flex items-center gap-1 ${explanation.trim().length >= 10 ? 'text-green-500' : 'text-gray-400'}`}>
                    已写 {explanation.trim().length} 字 {explanation.trim().length < 10 && '(至少10字)'}
                    {explanation.trim().length >= 10 && <CuteIcon name="checkCircle" size={14} />}
                  </span>
                  <button
                    onClick={handleSubmitForReview}
                    disabled={explanation.trim().length < 10}
                    className={`${BTN_PRIMARY} disabled:opacity-40 disabled:cursor-not-allowed`}
                  >
                    {iteration === 0 ? '提交给 AI 评审 →' : '重新提交评审 →'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ---- 步骤3+4：AI 评审 + 精炼 ---- */}
          {step === 'review' && (
            <div className="space-y-6">
              {reviewLoading && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
                  <div className="flex flex-col items-center py-12">
                    <div className="w-16 h-16 rounded-full bg-indigo-100 flex items-center justify-center mb-4 animate-bounce text-indigo-600">
                      <CuteIcon name="robot" size={32} />
                    </div>
                    <h3 className="text-lg font-bold text-gray-800 mb-2">AI 正在评审你的解释...</h3>
                    <p className="text-sm text-gray-500 mb-6">别担心，AI 在认真读你写的每一个字</p>
                    <SkeletonBlock lines={4} className="w-full max-w-md" />
                  </div>
                </div>
              )}

              {reviewError && !reviewLoading && (
                <div className="bg-white rounded-2xl shadow-sm border border-red-100 p-8">
                  <div className="text-center py-8">
                    <div className="mb-4 flex justify-center text-red-300"><CuteIcon name="warning" size={40} /></div>
                    <h3 className="text-lg font-bold text-red-600 mb-2">评审失败</h3>
                    <p className="text-sm text-red-500 mb-4">{reviewError}</p>
                    <button onClick={handleSubmitForReview} className="apple-touch px-6 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors">重试</button>
                  </div>
                </div>
              )}

              {reviewResult && !reviewLoading && (
                <>
                  <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
                    <div className="flex items-start justify-between mb-6">
                      <div>
                        <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                          <CuteIcon name={RATING_ICON[reviewResult.rating] || 'book'} size={20} className="text-indigo-600" />
                          第 {iteration + 1} 次评审结果
                        </h3>
                        <p className="text-sm text-gray-500 mt-1">AI 对你解释的评估</p>
                      </div>
                      <span className={`px-4 py-2 rounded-xl text-sm font-bold ${RATING_COLORS[reviewResult.rating] || 'text-gray-600 bg-gray-100'}`}>
                        {reviewResult.rating}
                      </span>
                    </div>

                    <div className="mb-6">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-medium text-gray-600">理解度</span>
                        <span className="text-sm font-bold text-indigo-600">{reviewResult.understandingLevel}%</span>
                      </div>
                      <div className="w-full h-3 bg-gray-100 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-1000 ease-out"
                          style={{
                            width: `${reviewResult.understandingLevel}%`,
                            background: reviewResult.understandingLevel >= 80
                              ? 'linear-gradient(90deg, #22c55e, #4ade80)'
                              : reviewResult.understandingLevel >= 60
                              ? 'linear-gradient(90deg, #eab308, #facc15)'
                              : reviewResult.understandingLevel >= 40
                              ? 'linear-gradient(90deg, #f97316, #fb923c)'
                              : 'linear-gradient(90deg, #ef4444, #f87171)',
                          }}
                        />
                      </div>
                    </div>

                    {allIterations.length > 1 && (
                      <div className="flex items-center gap-2 mb-6 p-3 bg-indigo-50 rounded-xl">
                        <span className="text-sm text-indigo-600 font-medium inline-flex items-center gap-1.5"><CuteIcon name="analytics" size={16} />进步轨迹：</span>
                        <div className="flex items-center gap-1">
                          {allIterations.map((it, idx) => (
                            <div key={idx} className="flex items-center gap-1">
                              <span className={`text-xs font-mono font-bold ${it.understandingLevel >= 80 ? 'text-green-600' : 'text-indigo-500'}`}>{it.understandingLevel}%</span>
                              {idx < allIterations.length - 1 && <span className="text-gray-300">→</span>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {reviewResult.strengths?.length > 0 && (
                      <div className="mb-5">
                        <p className="text-sm font-bold text-green-600 mb-2 flex items-center gap-1.5"><CuteIcon name="checkCircle" size={16} />做得好的地方</p>
                        <ul className="space-y-1.5">
                          {reviewResult.strengths.map((s, i) => (
                            <li key={i} className="flex items-start gap-2 text-sm text-gray-700"><CuteIcon name="check" size={16} className="text-green-400 mt-0.5" /><span>{s}</span></li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {reviewResult.gaps?.length > 0 && (
                      <div className="mb-5">
                        <p className="text-sm font-bold text-orange-600 mb-2 flex items-center gap-1.5"><CuteIcon name="warning" size={16} />需要改进的地方</p>
                        <ul className="space-y-1.5">
                          {reviewResult.gaps.map((g, i) => (
                            <li key={i} className="flex items-start gap-2 text-sm text-gray-700 p-2 bg-orange-50 rounded-lg">
                              <button onClick={() => handleMarkGapResolved(i)} aria-label={`把第 ${i + 1} 个薄弱点标记为已解决`} title="点击标记为已解决" className="tap-target text-orange-400 hover:text-green-500 mt-0.5 transition-colors"><CuteIcon name="circle" size={16} /></button>
                              <span>{g}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {reviewResult.followUpQuestions?.length > 0 && (
                      <div className="mb-5">
                        <p className="text-sm font-bold text-blue-600 mb-2 flex items-center gap-1.5"><CuteIcon name="robot" size={16} />AI 这个好奇学生的追问</p>
                        <ul className="space-y-1.5">
                          {reviewResult.followUpQuestions.map((q, i) => (
                            <li key={i} className="flex items-start gap-2 text-sm text-gray-700 p-2 bg-blue-50 rounded-lg"><CuteIcon name="help" size={14} className="text-blue-400 mt-0.5" /><span>{q}</span></li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {reviewResult.simplifyHint && (
                      <div className="mb-5 p-4 bg-amber-50 rounded-xl border border-amber-100">
                        <p className="text-sm font-bold text-amber-700 mb-1 flex items-center gap-1.5"><CuteIcon name="insight" size={16} />如何讲得更简单</p>
                        <p className="text-sm text-amber-600">{reviewResult.simplifyHint}</p>
                      </div>
                    )}

                    {reviewResult.exampleSuggestion && (
                      <div className="mb-5 p-4 bg-green-50 rounded-xl border border-green-100">
                        <p className="text-sm font-bold text-green-700 mb-1 flex items-center gap-1.5"><CuteIcon name="sparkle" size={16} />更好的例子</p>
                        <p className="text-sm text-green-600">{reviewResult.exampleSuggestion}</p>
                      </div>
                    )}

                    {reviewResult.nextStep && (
                      <div className="p-4 bg-indigo-50 rounded-xl border border-indigo-100">
                        <p className="text-sm font-bold text-indigo-700 mb-1 flex items-center gap-1.5"><CuteIcon name="target" size={16} />建议下一步</p>
                        <p className="text-sm text-indigo-600">{reviewResult.nextStep}</p>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between">
                    <button onClick={handleReset} className="apple-touch px-4 py-2 text-sm text-gray-500 hover:text-gray-700 transition-colors">← 重新开始</button>
                    <div className="flex items-center gap-3">
                      <button onClick={handleRefineResubmit} className={BTN_SECONDARY}>
                        <CuteIcon name="wrench" size={18} />
                        精炼后再提交
                      </button>
                      <button onClick={handleFinish} className={BTN_PRIMARY}>
                        <CuteIcon name={reviewResult.understandingLevel >= 80 ? 'trophy' : 'checkCircle'} size={18} />
                        {reviewResult.understandingLevel >= 80 ? '完成！我学懂了' : '完成学习'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ---- 步骤5：完成 ---- */}
          {step === 'done' && (
            <div className="space-y-6">
              {/* 里程碑动画 */}
              <MasteryMilestoneAnimation />
              {/* 完成庆祝 */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 text-center">
                <div className="mb-4 flex justify-center text-indigo-600">
                  <CuteIcon
                    name={reviewResult?.understandingLevel >= 80 ? 'trophy' : reviewResult?.understandingLevel >= 60 ? 'checkCircle' : 'target'}
                    size={56}
                  />
                </div>
                <h2 className="text-2xl font-bold text-gray-800 mb-2">
                  {reviewResult?.understandingLevel >= 80 ? '太棒了！你对这个概念理解得很透彻' : reviewResult?.understandingLevel >= 60 ? '干得好！你已经基本掌握了' : '不错的开始！继续加油'}
                </h2>
                <p className="text-gray-500 mb-6">
                  你对「{selectedConcept}」的理解度为 <span className="font-bold text-indigo-600">{reviewResult?.understandingLevel}%</span>
                  ，评级：<span className={`font-bold ${RATING_COLORS[reviewResult?.rating] || ''} px-2 py-0.5 rounded-lg`}>{reviewResult?.rating}</span>
                </p>
                <div className="grid grid-cols-3 gap-4 max-w-md mx-auto mb-6">
                  <div className="bg-indigo-50 rounded-xl p-3"><p className="text-2xl font-bold text-indigo-600">{iteration + 1}</p><p className="text-xs text-indigo-500">迭代次数</p></div>
                  <div className="bg-amber-50 rounded-xl p-3"><p className="text-2xl font-bold text-amber-600">{formatTime(elapsedTime)}</p><p className="text-xs text-amber-500">学习用时</p></div>
                  <div className="bg-green-50 rounded-xl p-3"><p className="text-2xl font-bold text-green-600">{allIterations.length}</p><p className="text-xs text-green-500">评审次数</p></div>
                </div>
              </div>

              {/* T24: 费曼覆盖率评分面板 */}
              {(() => {
                const latestSession = feynmanSessions[feynmanSessions.length - 1]
                if (!latestSession) return null
                return (
                  <FeynmanCoveragePanel
                    sessionId={latestSession.id}
                    nodeId={selectedNodeId}
                  />
                )
              })()}

              {/* ===== 保存为笔记 ===== */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
                <div className="flex items-start justify-between gap-6">
                  <div>
                    <h3 className="text-lg font-bold text-gray-800 mb-2 flex items-center gap-2">
                      {savedNoteId
                        ? <><CuteIcon name="checkCircle" size={20} className="text-green-600" />笔记已保存</>
                        : <><CuteIcon name="note" size={20} className="text-indigo-600" />保存为笔记</>}
                    </h3>
                    <p className="text-sm text-gray-500">
                      {savedNoteId
                        ? '你的费曼学习成果已保存为一篇完整的学习笔记，包含解释内容、AI 评价和学习数据。'
                        : '把你的费曼学习成果保存为一篇笔记，方便以后查阅和复习。'}
                    </p>
                  </div>
                  {savedNoteId ? (
                    <button
                      onClick={() => navigate(`/notes/${savedNoteId}`)}
                      className={`${BTN_SECONDARY} shrink-0`}
                    >
                      <CuteIcon name="note" size={16} />
                      查看笔记
                    </button>
                  ) : (
                    <button
                      onClick={handleSaveAsNote}
                      disabled={savingNote}
                      className={`${BTN_PRIMARY} shrink-0 disabled:opacity-50`}
                    >
                      <CuteIcon name="note" size={16} />
                      {savingNote ? '保存中...' : '保存到笔记'}
                    </button>
                  )}
                </div>
              </div>

              {/* 生成闪卡 */}
              {generatedCards.length > 0 && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">
                  <h3 className="text-lg font-bold text-gray-800 mb-2 flex items-center gap-2"><CuteIcon name="layers" size={20} className="text-indigo-600" />从费曼学习生成的闪卡</h3>
                  <p className="text-sm text-gray-500 mb-6">基于你的解释，我们帮你生成了 {generatedCards.length} 张闪卡，添加到复习系统中巩固记忆</p>
                  <div className="space-y-3 mb-6">
                    {generatedCards.map((card, idx) => (
                      <div key={idx} className="p-4 bg-gray-50 rounded-xl border border-gray-100">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-indigo-500 mb-1">正面（问题）</p>
                            <p className="text-sm text-gray-800">{card.front}</p>
                            <p className="text-xs font-bold text-green-500 mt-2 mb-1">背面（答案）</p>
                            <p className="text-sm text-gray-600 line-clamp-2">{card.back}</p>
                          </div>
                          <button
                            onClick={() => handleAddCard(card)}
                            disabled={cardsAddedIds.includes(idx)}
                            className={`apple-touch shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition-all inline-flex items-center gap-1 ${
                              cardsAddedIds.includes(idx) ? 'bg-green-100 text-green-600' : 'bg-primary text-white hover:bg-primary/90'
                            }`}
                          >
                            {cardsAddedIds.includes(idx)
                              ? <><CuteIcon name="check" size={14} />已添加</>
                              : <><CuteIcon name="plus" size={14} />添加</>}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="flex items-center justify-between">
                    <button onClick={handleAddAllCards} disabled={cardsAddedIds.length === generatedCards.length}
                      className="apple-touch px-6 py-2.5 bg-green-500 text-white rounded-xl font-medium hover:bg-green-600 transition-all disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-2">
                      <CuteIcon name="layers" size={16} />
                      一键添加全部闪卡
                    </button>
                    <span className="text-xs text-gray-400">已添加 {cardsAddedIds.length}/{generatedCards.length}</span>
                  </div>
                </div>
              )}

              {/* 操作 */}
              <div className="flex items-center justify-center gap-4 flex-wrap">
                {savedNoteId && (
                  <button onClick={() => navigate(`/notes/${savedNoteId}`)}
                    className={BTN_SECONDARY}>
                    <CuteIcon name="note" size={16} />
                    查看笔记
                  </button>
                )}
                <button onClick={() => navigate('/flashcards')}
                  className={BTN_SECONDARY}>
                  <CuteIcon name="layers" size={16} />
                  去复习闪卡
                </button>
                {/* T22: 费曼→反思衔接按钮 */}
                <button onClick={() => navigate('/reflections')}
                  className={BTN_SECONDARY}>
                  <CuteIcon name="brain" size={16} />
                  记录反思
                </button>
                {/* T21: 费曼→闪卡衔接按钮（强化版） */}
                {generatedCards.length > 0 && cardsAddedIds.length < generatedCards.length && (
                  <button onClick={handleAddAllCards}
                    className={BTN_SECONDARY}>
                    <CuteIcon name="layers" size={16} />
                    一键添加全部闪卡
                  </button>
                )}
                <button onClick={handleReset} className={BTN_PRIMARY}>
                  <CuteIcon name="plus" size={18} />
                  学习下一个概念
                </button>
              </div>

              {/* 费曼名言 */}
              <div className="text-center">
                <blockquote className="text-sm text-gray-400 italic">
                  "If you can't explain it simply, you don't understand it well enough."
                  <br />— Richard Feynman
                </blockquote>
              </div>
            </div>
          )}
        </>
      )}

      {/* ==================== 历史记录详情弹窗 ==================== */}
      {historyDetail && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4" onClick={() => setHistoryDetail(null)} onKeyDown={historyModalA11y.onOverlayKeyDown}>
          <div ref={historyModalA11y.containerRef} role="dialog" aria-modal="true" aria-labelledby="history-detail-title" tabIndex={-1}
            className="bg-white rounded-2xl shadow-xl w-full max-w-lg max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="p-6 border-b border-gray-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <div>
                <h3 id="history-detail-title" className="text-lg font-bold text-gray-800 flex items-center gap-2"><CuteIcon name="clipboard" size={18} className="text-indigo-600" />学习记录详情</h3>
                <p className="text-xs text-gray-400 mt-1">{formatDate(historyDetail.createdAt)}</p>
              </div>
              <button onClick={() => setHistoryDetail(null)} aria-label="关闭学习记录详情" className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 hover:bg-gray-200 transition-colors">✕</button>
            </div>
            <div className="p-6 space-y-5">
              {/* 概念 + 评级 */}
              <div className="flex items-center gap-3">
                <CuteIcon name="target" size={28} className="text-indigo-600" />
                <div>
                  <p className="text-xl font-bold text-gray-800">{historyDetail.concept || '未命名概念'}</p>
                  <div className="flex items-center gap-2 mt-1">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${RATING_COLORS[historyDetail.finalRating] || 'text-gray-600 bg-gray-100'}`}>{historyDetail.finalRating || '—'}</span>
                    <span className="text-sm text-indigo-600 font-bold">{historyDetail.finalLevel || 0}%</span>
                  </div>
                </div>
              </div>

              {/* 学习数据 */}
              <div className="grid grid-cols-3 gap-3">
                <div className="bg-indigo-50 rounded-xl p-3 text-center">
                  <p className="text-lg font-bold text-indigo-600">{historyDetail.iterations?.length || 0}</p>
                  <p className="text-[10px] text-indigo-500">迭代次数</p>
                </div>
                <div className="bg-amber-50 rounded-xl p-3 text-center">
                  <p className="text-lg font-bold text-amber-600">{formatTime(historyDetail.duration || 0)}</p>
                  <p className="text-[10px] text-amber-500">学习用时</p>
                </div>
                <div className="bg-green-50 rounded-xl p-3 text-center">
                  <p className="text-lg font-bold text-green-600">{(historyDetail.gapsResolved || []).length}</p>
                  <p className="text-[10px] text-green-500">已解决漏洞</p>
                </div>
              </div>

              {/* 最终解释 */}
              {historyDetail.explanation && (
                <div>
                  <p className="text-sm font-bold text-gray-700 mb-2 flex items-center gap-1.5"><CuteIcon name="pen" size={16} />最终解释</p>
                  <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 text-sm text-gray-700 leading-relaxed whitespace-pre-wrap max-h-48 overflow-y-auto">
                    {historyDetail.explanation}
                  </div>
                </div>
              )}

              {/* 迭代记录 */}
              {historyDetail.iterations?.length > 0 && (
                <div>
                  <p className="text-sm font-bold text-gray-700 mb-2 flex items-center gap-1.5"><CuteIcon name="analytics" size={16} />迭代记录</p>
                  <div className="space-y-2">
                    {historyDetail.iterations.map((it, idx) => (
                      <div key={idx} className="p-3 bg-indigo-50/50 rounded-lg border border-indigo-100">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-xs font-bold text-indigo-600">第 {it.iteration + 1} 次</span>
                          <span className={`text-xs px-1.5 py-0.5 rounded-full ${RATING_COLORS[it.rating] || 'text-gray-600 bg-gray-100'}`}>{it.rating || '—'}</span>
                          <span className="text-xs text-indigo-500 font-mono">{it.understandingLevel}%</span>
                        </div>
                        {it.gaps?.length > 0 && (
                          <p className="text-xs text-orange-600 inline-flex items-center gap-1"><CuteIcon name="warning" size={14} />{it.gaps.length} 个薄弱点</p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="p-4 border-t border-gray-100 flex justify-end gap-3 sticky bottom-0 bg-white">
              <button onClick={() => { setHistoryDetail(null); setViewMode('new'); handleReset() }}
                className={BTN_PRIMARY}>
                <CuteIcon name="plus" size={16} />
                开始新学习
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
