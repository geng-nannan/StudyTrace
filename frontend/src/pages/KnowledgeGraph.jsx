import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useStore } from '../store/useStore.js'
import { useNavigate } from 'react-router-dom'
import D3KnowledgeGraph, { findTransitivePaths } from '../components/D3KnowledgeGraph.jsx'
import ErrorBoundary from '../components/ErrorBoundary.jsx'
import FileUploader from '../components/FileUploader.jsx'
import { useApplePress } from '../utils/applePress.js'
import { useToast } from '../components/ToastProvider.jsx'
import { SkeletonBlock } from '../components/Skeleton.jsx'
import SplitPane from '../components/SplitPane.jsx'
import GlobalTagSelector from '../components/tags/GlobalTagSelector.jsx'
import RelatedContentCard from '../components/related/RelatedContentCard.jsx'
import { shallow } from 'zustand/shallow'

// 计算图谱统计（功能27）
function calcGraphStats(nodes, links) {
  const n = nodes.length; const m = links.length
  if (n === 0) return { density: 0, avgDegree: 0, diameter: 0, maxDegree: 0, isolates: 0, components: 0 }
  const density = n > 1 ? (2 * m) / (n * (n - 1)) : 0
  const degrees = nodes.map(nd => links.filter(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; return s === nd.id || t === nd.id }).length)
  const avgDegree = degrees.reduce((a, b) => a + b, 0) / n
  const maxDegree = Math.max(...degrees)
  const isolates = degrees.filter(d => d === 0).length
  // 连通分量估算
  const visited = new Set(); let components = 0
  const adj = {}; nodes.forEach(nd => { adj[nd.id] = [] })
  links.forEach(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; if (adj[s]) adj[s].push(t); if (adj[t]) adj[t].push(s) })
  nodes.forEach(nd => { if (!visited.has(nd.id)) { components++; const stack = [nd.id]; while (stack.length) { const cur = stack.pop(); if (!visited.has(cur)) { visited.add(cur); (adj[cur] || []).forEach(nb => { if (!visited.has(nb)) stack.push(nb) }) } } } })
  // 直径估算（BFS from random node）
  let diameter = 0
  if (n > 0) {
    const startId = nodes[0].id
    const bfsDist = (sid) => { const dist = {}; const q = [sid]; dist[sid] = 0; while (q.length) { const cur = q.shift(); for (const nb of (adj[cur] || [])) { if (dist[nb] === undefined) { dist[nb] = dist[cur] + 1; q.push(nb) } } }; return Math.max(...Object.values(dist), 0) }
    diameter = bfsDist(startId)
 }
  return { density: Math.round(density * 1000) / 1000, avgDegree: Math.round(avgDegree * 10) / 10, diameter, maxDegree, isolates, components }
}

// 计算节点相似度（功能46）
function calcSimilarity(node, allNodes, links) {
  const nodeLinks = new Set()
  links.forEach(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; if (s === node.id) nodeLinks.add(t); if (t === node.id) nodeLinks.add(s) })
  return allNodes.filter(n => n.id !== node.id).map(n => {
    const nLinks = new Set()
    links.forEach(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; if (s === n.id) nLinks.add(t); if (t === n.id) nLinks.add(s) })
    const intersect = new Set([...nodeLinks].filter(x => nLinks.has(x)))
    const union = new Set([...nodeLinks, ...nLinks])
    const jaccard = union.size > 0 ? intersect.size / union.size : 0
    return { node: n, score: jaccard }
  }).filter(r => r.score > 0).sort((a, b) => b.score - a.score).slice(0, 5)
}

export default function KnowledgeGraph() {
  const navigate = useNavigate()
  const toast = useToast()
  // 使用 shallow 选择性订阅，避免整个 store 变化导致重渲染
  const {
    graphNodes, graphLinks,
    updateGraphFromAnalysis, resetGraph, setGraphData,
    addGraphNode, updateGraphNode, deleteGraphNode,
    addGraphLink, deleteGraphLink,
    undo, redo, undoStack, redoStack,
    snapshots, saveSnapshot, loadSnapshot, deleteSnapshot,
    clusterMode, toggleClusterMode, collapsedGroups, toggleGroupCollapse,
    theme, toggleTheme,
    lockedNodes, toggleNodeLock, isNodeLocked,
    hiddenNodes, toggleNodeHidden, unhideAllNodes,
    nodeComments, addNodeComment, deleteNodeComment,
    connectionStyle, setConnectionStyle,
    cardMode, toggleCardMode,
    showGrid, toggleGrid,
    graphTabs, activeTabId, addGraphTab, switchGraphTab, deleteGraphTab,
    graphHistory, addGraphHistory,
    isRecording, startRecording, stopRecording, recordingActions, recordAction,
    annotations, addAnnotation, deleteAnnotation,
    comparisonData, comparisonMode, setComparisonData,
    nodeShape: storeNodeShape, labelPosition: storeLabelPosition,
    edgeColorMode: storeEdgeColorMode, edgeWidthMode: storeEdgeWidthMode,
    themeFollowSystem: storeThemeFollowSystem, forceParams: storeForceParams,
    // T19+T20: 学习闭环 + 关联内容数据
    learningCycleLogs, getLinkedContent, getLinkedContentSummary,
    flashcards, feynmanSessions, reflections, notes,
  } = useStore(state => ({
    graphNodes: state.graphNodes,
    graphLinks: state.graphLinks,
    updateGraphFromAnalysis: state.updateGraphFromAnalysis,
    resetGraph: state.resetGraph,
    setGraphData: state.setGraphData,
    addGraphNode: state.addGraphNode,
    updateGraphNode: state.updateGraphNode,
    deleteGraphNode: state.deleteGraphNode,
    addGraphLink: state.addGraphLink,
    deleteGraphLink: state.deleteGraphLink,
    undo: state.undo,
    redo: state.redo,
    undoStack: state.undoStack,
    redoStack: state.redoStack,
    snapshots: state.snapshots,
    saveSnapshot: state.saveSnapshot,
    loadSnapshot: state.loadSnapshot,
    deleteSnapshot: state.deleteSnapshot,
    clusterMode: state.clusterMode,
    toggleClusterMode: state.toggleClusterMode,
    collapsedGroups: state.collapsedGroups,
    toggleGroupCollapse: state.toggleGroupCollapse,
    theme: state.theme,
    toggleTheme: state.toggleTheme,
    lockedNodes: state.lockedNodes,
    toggleNodeLock: state.toggleNodeLock,
    isNodeLocked: state.isNodeLocked,
    hiddenNodes: state.hiddenNodes,
    toggleNodeHidden: state.toggleNodeHidden,
    unhideAllNodes: state.unhideAllNodes,
    nodeComments: state.nodeComments,
    addNodeComment: state.addNodeComment,
    deleteNodeComment: state.deleteNodeComment,
    connectionStyle: state.connectionStyle,
    setConnectionStyle: state.setConnectionStyle,
    cardMode: state.cardMode,
    toggleCardMode: state.toggleCardMode,
    showGrid: state.showGrid,
    toggleGrid: state.toggleGrid,
    graphTabs: state.graphTabs,
    activeTabId: state.activeTabId,
    addGraphTab: state.addGraphTab,
    switchGraphTab: state.switchGraphTab,
    deleteGraphTab: state.deleteGraphTab,
    graphHistory: state.graphHistory,
    addGraphHistory: state.addGraphHistory,
    isRecording: state.isRecording,
    startRecording: state.startRecording,
    stopRecording: state.stopRecording,
    recordingActions: state.recordingActions,
    recordAction: state.recordAction,
    annotations: state.annotations,
    addAnnotation: state.addAnnotation,
    deleteAnnotation: state.deleteAnnotation,
    comparisonData: state.comparisonData,
    comparisonMode: state.comparisonMode,
    setComparisonData: state.setComparisonData,
    nodeShape: state.nodeShape,
    labelPosition: state.labelPosition,
    edgeColorMode: state.edgeColorMode,
    edgeWidthMode: state.edgeWidthMode,
    themeFollowSystem: state.themeFollowSystem,
    forceParams: state.forceParams,
    learningCycleLogs: state.learningCycleLogs,
    getLinkedContent: state.getLinkedContent,
    getLinkedContentSummary: state.getLinkedContentSummary,
    flashcards: state.flashcards,
    feynmanSessions: state.feynmanSessions,
    reflections: state.reflections || [],
    notes: state.notes,
  }), shallow)

  // ==================== 功能67/69/70/71/75/77 状态 ====================
  const [nodeShape, setNodeShape] = useState('circle')
  const [labelPosition, setLabelPosition] = useState('bottom')
  const [edgeColorMode, setEdgeColorMode] = useState('default')
  const [edgeWidthMode, setEdgeWidthMode] = useState('default')
  const [showSettings, setShowSettings] = useState(false) // 设置面板
  const [forceCharge, setForceCharge] = useState(-400)
  const [forceDistance, setForceDistance] = useState(140)
  const [forceCollision, setForceCollision] = useState(55)
  const [themeFollowSystem, setThemeFollowSystem] = useState(false)

  // 缓存 forceParams 避免每次渲染创建新对象引用
  const forceParamsValue = useMemo(() =>
    ({ charge: forceCharge, linkDistance: forceDistance, collisionRadius: forceCollision }),
    [forceCharge, forceDistance, forceCollision]
  )

  // 同步 store（使用 shallow 订阅后，直接用解构出的变量）
  useEffect(() => { setNodeShape(storeNodeShape || 'circle') }, [storeNodeShape])
  useEffect(() => { setLabelPosition(storeLabelPosition || 'bottom') }, [storeLabelPosition])
  useEffect(() => { setEdgeColorMode(storeEdgeColorMode || 'default') }, [storeEdgeColorMode])
  useEffect(() => { setEdgeWidthMode(storeEdgeWidthMode || 'default') }, [storeEdgeWidthMode])
  useEffect(() => { setThemeFollowSystem(storeThemeFollowSystem || false) }, [storeThemeFollowSystem])
  useEffect(() => { setForceCharge(storeForceParams?.charge ?? -400) }, [storeForceParams?.charge])
  useEffect(() => { setForceDistance(storeForceParams?.linkDistance ?? 140) }, [storeForceParams?.linkDistance])
  useEffect(() => { setForceCollision(storeForceParams?.collisionRadius ?? 55) }, [storeForceParams?.collisionRadius])

  const [topicInput, setTopicInput] = useState('')
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState(null)
  const [generateSuccess, setGenerateSuccess] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchSuggestions, setSearchSuggestions] = useState([]) // 功能38
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [layoutMode, setLayoutMode] = useState('force')
  const [pathMode, setPathMode] = useState(false)
  const [pathStartId, setPathStartId] = useState(null)
  const [pathEndId, setPathEndId] = useState(null)
  const [contextMenu, setContextMenu] = useState(null)
  const [snapshotName, setSnapshotName] = useState('')
  const [showSnapshots, setShowSnapshots] = useState(false)
  const [showNodeModal, setShowNodeModal] = useState(false)
  const [editingNode, setEditingNode] = useState(null)
  const [nodeForm, setNodeForm] = useState({ label: '', group: 1, content: '', tags: [] })
  const [showSnapshotModal, setShowSnapshotModal] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false) // 功能40
  const [dragCreateMode, setDragCreateMode] = useState(false) // 功能32
  const [dragCreateSource, setDragCreateSource] = useState(null)
  const [showComments, setShowComments] = useState(null) // 功能26
  const [newComment, setNewComment] = useState('')
  const [showStats, setShowStats] = useState(false) // 功能27
  const [showSimilarity, setShowSimilarity] = useState(null) // 功能46
  const [showHistory, setShowHistory] = useState(false) // 功能48
  const [tabName, setTabName] = useState('')
  const [showTabModal, setShowTabModal] = useState(false)
  const [annotationInput, setAnnotationInput] = useState('')
  const [annotationColor, setAnnotationColor] = useState('#f59e0b')
  const [selectedAnnotation, setSelectedAnnotation] = useState(null)
  const [showAiQa, setShowAiQa] = useState(null) // 功能43
  const [aiQuestion, setAiQuestion] = useState('')
  const [aiAnswer, setAiAnswer] = useState('')
  const [aiLoading, setAiLoading] = useState(false)

  // ==================== 可拖拽分栏（左侧面板 + 右侧图谱）====================
  const SPLIT_KEY = 'studytrace-graph-split'
  const splitContainerRef = useRef(null)
  const getInitialSplit = () => {
    try {
      const saved = localStorage.getItem(SPLIT_KEY)
      if (saved) { const r = parseFloat(saved); if (r > 0.15 && r < 0.85) return r }
    } catch {}
    return 0.28 // 默认左侧占 28%
  }
  const [splitRatio, setSplitRatio] = useState(getInitialSplit)
  const splitDrag = useRef(false)
  const splitStartX = useRef(0)
  const splitStartRatio = useRef(0)

  const handleSplitDragStart = useCallback((e) => {
    e.preventDefault()
    splitDrag.current = true
    splitStartX.current = e.clientX
    splitStartRatio.current = splitRatio
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [splitRatio])

  const handleSplitDragMove = useCallback((e) => {
    if (!splitDrag.current) return
    const rect = splitContainerRef.current?.getBoundingClientRect()
    if (!rect) return
    const delta = e.clientX - splitStartX.current
    const deltaRatio = delta / rect.width
    const newRatio = Math.max(0.15, Math.min(0.85, splitStartRatio.current + deltaRatio))
    setSplitRatio(newRatio)
  }, [])

  const handleSplitDragEnd = useCallback(() => {
    if (!splitDrag.current) return
    splitDrag.current = false
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    try { localStorage.setItem(SPLIT_KEY, String(splitRatio)) } catch {}
  }, [splitRatio])

  useEffect(() => {
    window.addEventListener('mousemove', handleSplitDragMove)
    window.addEventListener('mouseup', handleSplitDragEnd)
    return () => {
      window.removeEventListener('mousemove', handleSplitDragMove)
      window.removeEventListener('mouseup', handleSplitDragEnd)
    }
  }, [handleSplitDragMove, handleSplitDragEnd])
  // =================================================================================

  // === 搜索联想（功能38）===
  const updateSearch = (value) => {
    setSearchQuery(value)
    if (value.trim().length > 0) {
      const suggestions = graphNodes.filter(n => n.label.toLowerCase().includes(value.toLowerCase())).slice(0, 8)
      setSearchSuggestions(suggestions); setShowSuggestions(suggestions.length > 0)
    } else {
      setSearchSuggestions([]); setShowSuggestions(false)
    }
  }

  // === 快捷键 ===
  useEffect(() => {
    const handler = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && e.key === 'z') { e.preventDefault(); undo() }
      else if (ctrl && e.key === 'y') { e.preventDefault(); redo() }
      else if (ctrl && e.key === 'f') { e.preventDefault(); document.getElementById('graph-search')?.focus() }
      else if (e.key === 'Delete' && contextMenu?.node) { deleteGraphNode(contextMenu.node.id); setContextMenu(null) }
      else if (e.key === 'Escape') { setContextMenu(null); setShowNodeModal(false); setShowSnapshots(false); setPathMode(false); setShowSuggestions(false); setIsFullscreen(false); setShowComments(null); setShowStats(false); setShowSimilarity(null) }
      else if (ctrl && e.key === 's') { e.preventDefault(); setShowSnapshotModal(true) }
      else if (e.key === 'F11' || (ctrl && e.key === 'Enter')) { e.preventDefault(); setIsFullscreen(!isFullscreen) }
      else if (e.key === 'l' && ctrl) { e.preventDefault(); if (contextMenu?.node?.id) toggleNodeLock(contextMenu.node.id) }
    }
    window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler)
  }, [undo, redo, deleteGraphNode, contextMenu, isFullscreen])

  useEffect(() => { const handler = () => setContextMenu(null); window.addEventListener('click', handler); return () => window.removeEventListener('click', handler) }, [])

  // === AI 生成图谱 ===
  const handleAnalysisComplete = (knowledgePoints) => {
    if (!knowledgePoints || !Array.isArray(knowledgePoints)) return
    updateGraphFromAnalysis(knowledgePoints, [])
  }

  const handleGenerateGraph = async () => {
    const topic = topicInput.trim(); if (!topic) { setGenerateError('请输入一个主题'); return }
    setGenerating(true); setGenerateError(null); setGenerateSuccess(false)
    try {
      const response = await fetch('/api/ai/generate-graph', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic, depth: 2 }) })
      const result = await response.json(); if (!result.success) throw new Error(result.error || '生成失败')
      setGraphData(result.data.nodes, result.data.links); setGenerateSuccess(true)
      addGraphHistory({ name: `AI生成: ${topic}`, nodes: result.data.nodes, links: result.data.links })
      setTimeout(() => setGenerateSuccess(false), 3000)
    } catch (err) { setGenerateError(err.message || '生成图谱失败') } finally { setGenerating(false) }
  }

  // === AI 问答节点（功能43）===
  const handleAiQa = async (node) => {
    setShowAiQa(node); setAiQuestion(''); setAiAnswer('')
  }
  const handleAiQaSubmit = async () => {
    if (!aiQuestion.trim() || !showAiQa) return
    setAiLoading(true)
    try {
      const response = await fetch('/api/ai/quiz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: aiQuestion, context: `知识点：${showAiQa.label}\n${showAiQa.content || ''}` }) })
      const result = await response.json()
      setAiAnswer(result.answer || 'AI 暂无回复，请检查接口配置')
    } catch (err) { setAiAnswer('AI 请求失败：' + err.message) } finally { setAiLoading(false) }
  }

  const handleKeyDown = (e) => { if (e.key === 'Enter' && !generating) handleGenerateGraph() }

  const handleContextMenu = (node, x, y) => { setContextMenu({ node, x, y }) }

  // === 路径查找 ===
  const handlePathSelect = (node) => {
    if (!pathMode) return
    if (!pathStartId) { setPathStartId(node.id) } else if (!pathEndId) { setPathEndId(node.id) } else { setPathStartId(node.id); setPathEndId(null) }
  }

  // === 拖拽创建连线（功能32）===
  const handleDragCreate = (node, isStart) => {
    if (isStart) { setDragCreateSource(node); return }
    if (dragCreateSource && dragCreateSource.id !== node.id) {
      const label = prompt('连线标签（可选）:') || ''
      const strength = parseInt(prompt('连接强度（1-3）:') || '1') || 1
      addGraphLink(dragCreateSource.id, node.id, label, Math.min(3, Math.max(1, strength)))
    }
    setDragCreateSource(null)
  }

  const openAddNode = () => { setEditingNode(null); setNodeForm({ label: '', group: 1, content: '', tags: [] }); setShowNodeModal(true) }
  const openEditNode = (node) => { setEditingNode(node); setNodeForm({ label: node.label || '', group: node.group || 1, content: node.content || '', tags: node.tags || [] }); setShowNodeModal(true); setContextMenu(null) }
  const handleSaveNode = () => {
    if (!nodeForm.label.trim()) return
    const data = { label: nodeForm.label.trim(), group: nodeForm.group, content: nodeForm.content.trim(), tags: nodeForm.tags }
    if (editingNode) { updateGraphNode(editingNode.id, data) } else { addGraphNode(data) }
    setShowNodeModal(false)
  }

  // === 导入导出 ===
  const handleImportJSON = () => {
    const input = document.createElement('input'); input.type = 'file'; input.accept = '.json'
    input.onchange = (e) => { const file = e.target.files[0]; if (!file) return; const reader = new FileReader(); reader.onload = (ev) => { try { const data = JSON.parse(ev.target.result); if (data.nodes && data.links) { setGraphData(data.nodes, data.links); addGraphHistory({ name: `导入: ${file.name}`, nodes: data.nodes, links: data.links }) } } catch (err) { toast.error('JSON 格式无效') } }; reader.readAsText(file) }
    input.click()
  }
  const handleExportJSON = () => {
    const data = { nodes: graphNodes, links: graphLinks, exportedAt: new Date().toISOString() }
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.download = `知识图谱数据_${new Date().toISOString().slice(0, 10)}.json`; a.href = url; a.click(); URL.revokeObjectURL(url)
  }

  const handleSaveSnapshot = () => { if (!snapshotName.trim()) return; saveSnapshot(snapshotName.trim()); setSnapshotName(''); setShowSnapshotModal(false) }

  // === 标注（功能50）===
  const handleAddAnnotation = () => {
    if (!annotationInput.trim()) return
    const node = graphNodes[0] // 默认第一个节点，后续可从选中节点获取
    addAnnotation({ nodeId: contextMenu?.node?.id || graphNodes[0]?.id, text: annotationInput.trim(), color: annotationColor, offsetX: 30, offsetY: -30 })
    setAnnotationInput(''); setContextMenu(null)
  }

  // === 全屏（功能40）===
  const toggleFullscreen = () => {
    if (!isFullscreen) {
      const el = document.documentElement; if (el.requestFullscreen) el.requestFullscreen()
    } else {
      if (document.exitFullscreen) document.exitFullscreen()
    }
    setIsFullscreen(!isFullscreen)
  }

  // === 相似度计算 ===
  const similarNodes = useMemo(() => {
    if (!showSimilarity) return []
    return calcSimilarity(showSimilarity, graphNodes, graphLinks)
  }, [showSimilarity, graphNodes, graphLinks])

  // === 图谱统计 ===
  const stats = useMemo(() => calcGraphStats(graphNodes, graphLinks), [graphNodes, graphLinks])

  // T19: 节点学习状态映射 — 根据闪卡复习次数和费曼学习判断
  const nodeStatusMap = useMemo(() => {
    const map = {}
    graphNodes.forEach(node => {
      const label = node.label.toLowerCase()
      // 检查是否有对应的闪卡且已复习过
      const relatedCards = flashcards.filter(c =>
        (c.tags || []).some(t => t.toLowerCase().includes(label)) ||
        c.front.toLowerCase().includes(label)
      )
      // 检查是否有对应的费曼学习
      const hasFeynman = feynmanSessions.some(s =>
        s.concept.toLowerCase().includes(label)
      )
      // 检查是否有学习闭环涉及此节点
      const hasCycle = learningCycleLogs.some(log =>
        log.concept?.toLowerCase().includes(label) ||
        log.sourceId === node.id
      )
      if (relatedCards.length > 0 && hasCycle && hasFeynman) {
        map[node.id] = 'mastered'
      } else if (relatedCards.length > 0 || hasFeynman || hasCycle) {
        map[node.id] = 'reviewing'
      } else {
        map[node.id] = 'new'
      }
    })
    return map
  }, [graphNodes, flashcards, feynmanSessions, learningCycleLogs])

  // T28: 掌握度颜色映射 — 使用 getMasteryColor + getNodeMastery
  const getNodeMastery = useStore((s) => s.getNodeMastery)
  const getMasteryColor = useStore((s) => s.getMasteryColor)
  const masteryColors = useMemo(() => {
    return graphNodes.map(n => ({
      id: n.id,
      color: getMasteryColor(getNodeMastery(n.id)),
      mastery: getNodeMastery(n.id),
    }))
  }, [graphNodes, getNodeMastery, getMasteryColor])

  // T20: 选中的图谱节点（用于侧边栏关联内容展示）
  const [selectedGraphNode, setSelectedGraphNode] = useState(null)

  // === 关系推理链（功能44）===
  const [showTransitive, setShowTransitive] = useState(null)
  const transitivePaths = useMemo(() => {
    if (!showTransitive) return []
    return findTransitivePaths(graphNodes, graphLinks, showTransitive)
  }, [showTransitive, graphNodes, graphLinks])

  // === Tab 管理 ===
  const handleAddTab = () => { if (!tabName.trim()) return; addGraphTab(tabName.trim()); setTabName(''); setShowTabModal(false) }

  // 保存当前状态到tab
  const saveCurrentToTab = () => {
    // Auto-saved when switching tabs via switchGraphTab
  }

  const darkMode = theme === 'dark'
  const bgClass = darkMode ? 'bg-gray-900 text-gray-100' : 'bg-gray-50 text-gray-800'
  const cardClass = darkMode ? 'bg-gray-800 border-gray-700' : 'bg-white border-gray-100'

  // 分组分布
  const groupDist = [1, 2, 3, 4].map(g => graphNodes.filter(n => n.group === g).length)

  // Apple press hooks
  const genGraphBtn  = useApplePress({ spring: true })
  const aiQaBtn      = useApplePress({ spring: true })
  const saveNodeBtn  = useApplePress({ spring: true })
  const saveSnapBtn  = useApplePress({ spring: true })
  const createTabBtn = useApplePress({ spring: true })

  return (
    <div className={`p-6 ${bgClass} transition-colors duration-300 ${isFullscreen ? 'fixed inset-0 z-50 overflow-auto' : ''}`}>
      {/* Tab栏（功能49）*/}
      <div className="flex items-center gap-1 mb-3">
        {graphTabs.map(tab => (
          <button key={tab.id} onClick={() => switchGraphTab(tab.id)}
            className={`px-3 py-1.5 text-xs rounded-t-lg font-medium transition-colors ${activeTabId === tab.id ? (darkMode ? 'bg-gray-800 text-white border-t border-l border-r border-gray-700' : 'bg-white text-indigo-600 border-t border-l border-r border-gray-200 shadow-sm') : (darkMode ? 'text-gray-500 hover:text-gray-300' : 'text-gray-400 hover:text-gray-600')}`}>
            {tab.name} {graphTabs.length > 1 && <span onClick={(e) => { e.stopPropagation(); deleteGraphTab(tab.id) }} className="ml-1.5 text-gray-400 hover:text-red-400">×</span>}
          </button>
        ))}
        <button onClick={() => setShowTabModal(true)} className={`px-2 py-1 text-xs rounded-lg ${darkMode ? 'text-gray-500 hover:text-gray-300 hover:bg-gray-700' : 'text-gray-400 hover:text-gray-600 hover:bg-gray-100'}`}>+</button>
      </div>

      {/* 顶部栏 */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div>
          <h2 className={`text-2xl font-bold ${darkMode ? 'text-white' : 'text-gray-800'}`}>知识图谱</h2>
          <p className={`text-sm ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>可视化知识点之间的关联 · {graphNodes.length} 节点 · {graphLinks.length} 连线</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* 搜索（功能1 + 功能38）*/}
          <div className="relative">
            <input id="graph-search" type="text" value={searchQuery} onChange={e => updateSearch(e.target.value)}
              onFocus={() => searchQuery.trim() && setShowSuggestions(true)}
              placeholder="搜索知识点... (Ctrl+F)"
              className={`pl-8 pr-3 py-1.5 text-sm rounded-lg border ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200 placeholder-gray-500' : 'border-gray-300 text-gray-700'} focus:outline-none focus:ring-2 focus:ring-indigo-500 w-48`} />
            <svg className={`absolute left-2.5 top-2 w-3.5 h-3.5 ${darkMode ? 'text-gray-500' : 'text-gray-400'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
            {/* 搜索联想（功能38）*/}
            {showSuggestions && (
              <div className={`absolute top-full mt-1 left-0 right-0 z-50 rounded-lg shadow-xl border ${darkMode ? 'bg-gray-700 border-gray-600' : 'bg-white border-gray-200'} max-h-48 overflow-y-auto`}>
                {searchSuggestions.length > 0 ? (
                  searchSuggestions.map(s => (
                    <button key={s.id} onClick={() => { setSearchQuery(s.label); setShowSuggestions(false) }} className={`w-full text-left px-3 py-1.5 text-sm hover:bg-indigo-50 ${darkMode ? 'text-gray-200 hover:bg-gray-600' : 'text-gray-700'}`}>
                      {['🔢', '📐', '📊', '📁'][(s.group || 1) - 1]} {s.label}
                    </button>
                  ))
                ) : (
                  <div className={`px-3 py-2 text-sm ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>
                    未找到匹配 "<span className="font-medium">{searchQuery}</span>" 的知识点
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 撤销/重做 */}
          <div className="flex items-center gap-0.5">
            <button onClick={undo} disabled={undoStack.length === 0} className={`p-1.5 rounded-md text-xs ${undoStack.length === 0 ? 'opacity-30 cursor-not-allowed' : darkMode ? 'hover:bg-gray-700' : 'hover:bg-gray-200'}`} title="撤销 (Ctrl+Z)">↩️</button>
            <button onClick={redo} disabled={redoStack.length === 0} className={`p-1.5 rounded-md text-xs ${redoStack.length === 0 ? 'opacity-30 cursor-not-allowed' : darkMode ? 'hover:bg-gray-700' : 'hover:bg-gray-200'}`} title="重做 (Ctrl+Y)">↪️</button>
          </div>

          {/* 布局（功能14 + 31）*/}
          <select value={layoutMode} onChange={e => setLayoutMode(e.target.value)} className={`px-2 py-1.5 text-xs rounded-lg border ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200' : 'border-gray-300 text-gray-700'}`}>
            <option value="force">力导向</option>
            <option value="radial">放射状</option>
            <option value="hierarchical">层次化</option>
            <option value="timeline">时间线</option>
            <option value="grid">网格</option>
            <option value="concentric">同心圆</option>
          </select>

          {/* 连线样式（功能35）*/}
          <button onClick={() => setConnectionStyle(connectionStyle === 'bezier' ? 'line' : 'bezier')} className={`px-2 py-1.5 text-xs rounded-lg transition-colors ${connectionStyle === 'bezier' ? (darkMode ? 'bg-indigo-600 text-white' : 'bg-indigo-100 text-indigo-600') : (darkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600')} ${darkMode ? 'hover:bg-gray-600' : 'hover:bg-gray-200'}`} title="切换曲线/直线">
            〰️ {connectionStyle === 'bezier' ? '曲线' : '直线'}
          </button>

          {/* 卡片模式（功能36）*/}
          <button onClick={toggleCardMode} className={`px-2 py-1.5 text-xs rounded-lg transition-colors ${cardMode ? (darkMode ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-600') : (darkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600')} ${darkMode ? 'hover:bg-gray-600' : 'hover:bg-gray-200'}`} title="卡片样式">
            🃏 {cardMode ? '卡片' : '圆圈'}
          </button>

          {/* 拖拽连线（功能32）*/}
          <button onClick={() => setDragCreateMode(!dragCreateMode)} className={`px-2 py-1.5 text-xs rounded-lg transition-colors ${dragCreateMode ? 'bg-amber-500 text-white' : darkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600'} ${darkMode ? 'hover:bg-gray-600' : 'hover:bg-gray-200'}`} title="拖拽创建连线">
            🔗
          </button>

          {/* 网格背景（功能34）*/}
          <button onClick={toggleGrid} className={`px-2 py-1.5 text-xs rounded-lg transition-colors ${showGrid ? (darkMode ? 'bg-sky-600 text-white' : 'bg-sky-100 text-sky-600') : (darkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600')} ${darkMode ? 'hover:bg-gray-600' : 'hover:bg-gray-200'}`} title="网格背景">
            📐
          </button>

          {/* 路径查找 */}
          <button onClick={() => { setPathMode(!pathMode); setPathStartId(null); setPathEndId(null) }} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${pathMode ? 'bg-amber-500 text-white' : darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>🛤️</button>

          {/* 聚类 */}
          <button onClick={toggleClusterMode} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${clusterMode ? 'bg-emerald-500 text-white' : darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>🎯</button>

          {/* 导入导出 */}
          <button onClick={handleImportJSON} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'} transition-colors`}>📥</button>
          <button onClick={handleExportJSON} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'} transition-colors`}>📤</button>

          {/* 快照 */}
          <button onClick={() => setShowSnapshots(!showSnapshots)} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${showSnapshots ? 'bg-violet-500 text-white' : darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'} transition-colors`}>💾 {snapshots.length}</button>

          {/* 录制（功能41）*/}
          <button onClick={isRecording ? stopRecording : startRecording} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${isRecording ? 'bg-red-500 text-white animate-pulse' : darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`} title="录制图谱变化">⏺️ {isRecording ? recordingActions.length : ''}</button>

          {/* 统计（功能27）*/}
          <button onClick={() => setShowStats(!showStats)} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${showStats ? 'bg-cyan-500 text-white' : darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`} title="图谱统计">📊</button>

          {/* 全屏（功能40）*/}
          <button onClick={toggleFullscreen} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>⛶</button>

          {/* 设置 */}
          <button onClick={() => setShowSettings(!showSettings)} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${showSettings ? 'bg-indigo-500 text-white' : darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`} title="视觉设置">
            ⚙️ 设置
          </button>
          <button onClick={toggleTheme} className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${darkMode ? 'bg-yellow-500/20 text-yellow-400' : 'bg-gray-800 text-white'} transition-colors`}>{darkMode ? '☀️' : '🌙'}</button>
        </div>
      </div>

      {/* 路径查找提示 */}
      {pathMode && (
        <div className={`mb-3 px-3 py-2 rounded-lg text-sm flex items-center gap-2 ${darkMode ? 'bg-amber-900/30 border border-amber-700 text-amber-200' : 'bg-amber-50 border border-amber-200 text-amber-700'}`}>
          <span>🛤️ 路径查找：</span>
          {!pathStartId && <span>请点击起始节点</span>}
          {pathStartId && !pathEndId && <span>已选起点：<b>{graphNodes.find(n => n.id === pathStartId)?.label}</b>，请点击目标节点</span>}
          {pathStartId && pathEndId && (
            <>
              {(() => {
                const startNode = graphNodes.find(n => n.id === pathStartId);
                const endNode = graphNodes.find(n => n.id === pathEndId);
                const path = findShortestPath ? findShortestPath(graphNodes, graphLinks, pathStartId, pathEndId) : null;
                return path ? (
                  <span>路径：<b>{startNode?.label}</b> → <b>{endNode?.label}</b> （{path.length - 1} 步）</span>
                ) : (
                  <span>未找到从 <b>{startNode?.label}</b> 到 <b>{endNode?.label}</b> 的路径</span>
                );
              })()}
            </>
          )}
          <button onClick={() => { setPathMode(false); setPathStartId(null); setPathEndId(null) }} className="ml-auto text-xs underline">取消</button>
        </div>
      )}

      {/* 快照面板 */}
      {showSnapshots && (
        <div className={`mb-3 p-4 rounded-xl shadow-sm border ${cardClass}`}>
          <div className="flex items-center justify-between mb-3">
            <h3 className={`font-semibold ${darkMode ? 'text-white' : 'text-gray-800'}`}>💾 图谱快照 ({snapshots.length})</h3>
            <button onClick={() => setShowSnapshotModal(true)} className={`px-3 py-1 text-xs rounded-lg ${darkMode ? 'bg-violet-600 text-white hover:bg-violet-700' : 'bg-violet-500 text-white hover:bg-violet-600'}`}>+ 保存当前</button>
          </div>
          {snapshots.length === 0 ? (
            <p className={`text-xs ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>暂无快照</p>
          ) : (
            <div className="flex gap-2 flex-wrap">
              {snapshots.slice().reverse().map(s => (
                <div key={s.id} className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs ${darkMode ? 'bg-gray-700' : 'bg-gray-100'}`}>
                  <button onClick={() => loadSnapshot(s.id)} className={`font-medium hover:underline ${darkMode ? 'text-gray-200' : 'text-gray-700'}`}>{s.name}</button>
                  <span className={darkMode ? 'text-gray-500' : 'text-gray-400'}>{new Date(s.createdAt).toLocaleString('zh-CN', { month: 'short', day: 'numeric' })}</span>
                  <button onClick={() => deleteSnapshot(s.id)} className="text-red-400 hover:text-red-600">×</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 历史记录面板（功能48）*/}
      {showHistory && (
        <div className={`mb-3 p-4 rounded-xl shadow-sm border ${cardClass}`}>
          <h3 className={`font-semibold mb-2 ${darkMode ? 'text-white' : 'text-gray-800'}`}>📋 历史记录 ({graphHistory.length})</h3>
          {graphHistory.length === 0 ? (
            <p className={`text-xs ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>暂无历史记录</p>
          ) : (
            <div className="space-y-1 max-h-48 overflow-y-auto">
              {graphHistory.map(h => (
                <div key={h.id} className={`flex items-center justify-between px-3 py-1.5 rounded-lg text-xs ${darkMode ? 'bg-gray-700 hover:bg-gray-600' : 'bg-gray-50 hover:bg-gray-100'} cursor-pointer`} onClick={() => setGraphData(h.nodes, h.links)}>
                  <span className={darkMode ? 'text-gray-200' : 'text-gray-700'}>{h.name}</span>
                  <span className={darkMode ? 'text-gray-500' : 'text-gray-400'}>{new Date(h.timestamp).toLocaleString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 统计面板（功能27）*/}
      {showStats && (
        <div className={`mb-3 p-4 rounded-xl shadow-sm border ${cardClass}`}>
          <h3 className={`font-semibold mb-3 ${darkMode ? 'text-white' : 'text-gray-800'}`}>📊 图谱统计</h3>
          <div className="grid grid-cols-3 gap-3 text-sm">
            <div className={`p-3 rounded-lg text-center ${darkMode ? 'bg-gray-700/50' : 'bg-gray-50'}`}>
              <div className={`text-xl font-bold ${darkMode ? 'text-indigo-400' : 'text-indigo-600'}`}>{stats.density}</div>
              <div className={`text-xs ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>图密度</div>
            </div>
            <div className={`p-3 rounded-lg text-center ${darkMode ? 'bg-gray-700/50' : 'bg-gray-50'}`}>
              <div className={`text-xl font-bold ${darkMode ? 'text-sky-400' : 'text-sky-500'}`}>{stats.avgDegree}</div>
              <div className={`text-xs ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>平均度</div>
            </div>
            <div className={`p-3 rounded-lg text-center ${darkMode ? 'bg-gray-700/50' : 'bg-gray-50'}`}>
              <div className={`text-xl font-bold ${darkMode ? 'text-amber-400' : 'text-amber-500'}`}>{stats.diameter}</div>
              <div className={`text-xs ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>图直径</div>
            </div>
            <div className={`p-3 rounded-lg text-center ${darkMode ? 'bg-gray-700/50' : 'bg-gray-50'}`}>
              <div className={`text-xl font-bold ${darkMode ? 'text-emerald-400' : 'text-emerald-500'}`}>{stats.maxDegree}</div>
              <div className={`text-xs ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>最大度</div>
            </div>
            <div className={`p-3 rounded-lg text-center ${darkMode ? 'bg-gray-700/50' : 'bg-gray-50'}`}>
              <div className={`text-xl font-bold ${darkMode ? 'text-red-400' : 'text-red-500'}`}>{stats.isolates}</div>
              <div className={`text-xs ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>孤立节点</div>
            </div>
            <div className={`p-3 rounded-lg text-center ${darkMode ? 'bg-gray-700/50' : 'bg-gray-50'}`}>
              <div className={`text-xl font-bold ${darkMode ? 'text-violet-400' : 'text-violet-500'}`}>{stats.components}</div>
              <div className={`text-xs ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>连通分量</div>
            </div>
          </div>
        </div>
      )}

      <div ref={splitContainerRef} className="flex h-full">
        {/* 左侧面板 */}
        <div style={{ width: `${splitRatio * 100}%` }} className="flex-shrink-0 space-y-4 overflow-y-auto pr-2">
          {/* AI 生成图谱 */}
          <div className={`p-4 rounded-xl shadow-sm border ${cardClass}`}>
            <h3 className={`font-semibold mb-2 ${darkMode ? 'text-white' : 'text-gray-800'}`}>🤖 AI 自动生成</h3>
            <p className={`text-xs mb-3 ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>输入主题，AI 自动生成完整知识图谱</p>
            <div className="flex gap-2 mb-2">
              <input type="text" value={topicInput} onChange={e => { setTopicInput(e.target.value); setGenerateError(null) }} onKeyDown={handleKeyDown}
                placeholder="如：初中数学、力学..."
                className={`flex-1 px-3 py-1.5 text-sm rounded-lg border ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200 placeholder-gray-500' : 'border-gray-300'} focus:outline-none focus:ring-2 focus:ring-indigo-500`} disabled={generating} />
              <button onClick={handleGenerateGraph} disabled={generating || !topicInput.trim()}
                {...genGraphBtn.handlers} style={genGraphBtn.style}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium text-white ${generating ? 'bg-indigo-400' : 'bg-indigo-600 hover:bg-indigo-700'} disabled:opacity-50 transition-colors whitespace-nowrap`}>
                {generating ? '⏳' : '生成'}
              </button>
            </div>
            {generateSuccess && <div className="mt-2 p-2 bg-green-50 border border-green-200 rounded-lg text-green-600 text-xs">✅ 生成成功！{graphNodes.length} 个知识点</div>}
            {generateError && <div className="mt-2 p-2 bg-red-50 border border-red-200 rounded-lg text-red-600 text-xs">❌ {generateError}</div>}
            {generating && <div className="mt-2 space-y-1 animate-pulse"><div className="h-2 bg-gray-200 rounded w-3/4" /><div className="h-2 bg-gray-200 rounded w-1/2" /></div>}
          </div>

          {/* 文件上传 */}
          <div className={`p-4 rounded-xl shadow-sm border ${cardClass}`}>
            <h3 className={`font-semibold mb-2 ${darkMode ? 'text-white' : 'text-gray-800'}`}>📤 上传材料</h3>
            <FileUploader onAnalysisComplete={handleAnalysisComplete} />
          </div>

          {/* AI 问答节点（功能43）*/}
          {showAiQa && (
            <div className={`p-4 rounded-xl shadow-sm border ${cardClass}`}>
              <h3 className={`font-semibold mb-2 ${darkMode ? 'text-white' : 'text-gray-800'}`}>🤖 AI 问答: {showAiQa.label}</h3>
              <textarea value={aiQuestion} onChange={e => setAiQuestion(e.target.value)} rows={2}
                placeholder={`关于 ${showAiQa.label} 你想知道什么？`}
                className={`w-full px-3 py-1.5 text-sm rounded-lg border mb-2 resize-none ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200' : 'border-gray-300'} focus:outline-none focus:ring-2 focus:ring-indigo-500`} />
              <div className="flex gap-2">
                <button onClick={handleAiQaSubmit} disabled={aiLoading || !aiQuestion.trim()}
                  {...aiQaBtn.handlers} style={aiQaBtn.style}
                  className="px-3 py-1.5 rounded-lg text-xs bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50">
                  {aiLoading ? '思考中...' : '提问'}
                </button>
                <button onClick={() => setShowAiQa(null)} className={`px-3 py-1.5 rounded-lg text-xs ${darkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600'}`}>关闭</button>
              </div>
              {aiLoading && <div className="mt-2 p-3 rounded-lg"><SkeletonBlock lines={3} darkMode={darkMode} /><p className="text-xs text-indigo-500 mt-1 animate-pulse">🤖 AI 正在思考...</p></div>}
              {!aiLoading && aiAnswer && <div className={`mt-2 p-3 rounded-lg text-sm ${darkMode ? 'bg-gray-700/50 text-gray-300' : 'bg-gray-50 text-gray-600'}`}>{aiAnswer}</div>}
            </div>
          )}

          {/* 节点相似度推荐（功能46）*/}
          {showSimilarity && (
            <div className={`p-4 rounded-xl shadow-sm border ${cardClass}`}>
              <h3 className={`font-semibold mb-2 ${darkMode ? 'text-white' : 'text-gray-800'}`}>🔗 相似节点: {showSimilarity.label}</h3>
              {similarNodes.length === 0 ? (
                <p className={`text-xs ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>暂无相似节点</p>
              ) : (
                <div className="space-y-1">
                  {similarNodes.map(r => (
                    <div key={r.node.id} className={`flex items-center justify-between px-3 py-1.5 rounded-lg text-xs ${darkMode ? 'bg-gray-700' : 'bg-gray-50'}`}>
                      <span className={darkMode ? 'text-gray-200' : 'text-gray-700'}>{['🔢', '📐', '📊', '📁'][(r.node.group || 1) - 1]} {r.node.label}</span>
                      <span className={darkMode ? 'text-gray-500' : 'text-gray-400'}>{Math.round(r.score * 100)}%</span>
                    </div>
                  ))}
                </div>
              )}
              <button onClick={() => setShowSimilarity(null)} className={`mt-2 px-3 py-1 rounded-lg text-xs w-full ${darkMode ? 'bg-gray-700 text-gray-300' : 'bg-gray-100 text-gray-600'}`}>关闭</button>
            </div>
          )}

          {/* 节点操作 */}
          <div className={`p-4 rounded-xl shadow-sm border ${cardClass}`}>
            <h3 className={`font-semibold mb-3 ${darkMode ? 'text-white' : 'text-gray-800'}`}>🔧 节点操作</h3>
            <div className="space-y-2">
              <button onClick={openAddNode} className={`w-full px-3 py-2 rounded-lg text-sm font-medium ${darkMode ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-indigo-500 text-white hover:bg-indigo-600'} transition-colors`}>+ 添加知识点</button>
              <button onClick={resetGraph} className={`w-full px-3 py-2 rounded-lg text-sm ${darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'} transition-colors`}>重置为默认数据</button>
              {hiddenNodes.length > 0 && (
                <button onClick={unhideAllNodes} className={`w-full px-3 py-2 rounded-lg text-sm text-orange-600 ${darkMode ? 'bg-orange-900/20 hover:bg-orange-900/40' : 'bg-orange-50 hover:bg-orange-100'} transition-colors`}>👁️ 显示全部隐藏节点 ({hiddenNodes.length})</button>
              )}
            </div>
          </div>

          {/* 颜色图例（功能33）*/}
          <div className={`p-4 rounded-xl shadow-sm border ${cardClass}`}>
            <h3 className={`font-semibold mb-2 ${darkMode ? 'text-white' : 'text-gray-800'}`}>🎨 颜色图例</h3>
            <div className="space-y-1.5">
              {[
                { icon: '🔢', name: '代数', color: '#4F46E5', count: groupDist[0] },
                { icon: '📐', name: '几何', color: '#0EA5E9', count: groupDist[1] },
                { icon: '📊', name: '统计', color: '#F59E0B', count: groupDist[2] },
                { icon: '📁', name: '其他', color: '#10B981', count: groupDist[3] },
              ].map(g => (
                <div key={g.name} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: g.color }} />
                    <span className={darkMode ? 'text-gray-300' : 'text-gray-600'}>{g.icon} {g.name}</span>
                  </div>
                  <span className={darkMode ? 'text-gray-400' : 'text-gray-500'}>{g.count}</span>
                </div>
              ))}
            </div>
          </div>

          {/* T19: 学习状态图例 */}
          <div className={`p-4 rounded-xl shadow-sm border ${cardClass}`}>
            <h3 className={`font-semibold mb-2 ${darkMode ? 'text-white' : 'text-gray-800'}`}>📊 学习状态</h3>
            <div className="space-y-1.5">
              {[
                { icon: '✅', name: '已掌握', color: '#22c55e', count: Object.values(nodeStatusMap).filter(v => v === 'mastered').length },
                { icon: '🔄', name: '复习中', color: '#3b82f6', count: Object.values(nodeStatusMap).filter(v => v === 'reviewing').length },
                { icon: '○', name: '未学习', color: '#9ca3af', count: Object.values(nodeStatusMap).filter(v => v === 'new').length },
              ].map(g => (
                <div key={g.name} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: g.color }} />
                    <span className={darkMode ? 'text-gray-300' : 'text-gray-600'}>{g.icon} {g.name}</span>
                  </div>
                  <span className={darkMode ? 'text-gray-400' : 'text-gray-500'}>{g.count}</span>
                </div>
              ))}
            </div>
          </div>

          {/* T20: 选中节点的关联内容侧边栏 */}
          {selectedGraphNode && (
            <div className={`p-4 rounded-xl shadow-sm border ${cardClass}`}>
              <div className="flex items-center justify-between mb-3">
                <h3 className={`font-semibold ${darkMode ? 'text-white' : 'text-gray-800'}`}>
                  🔗 {selectedGraphNode.label} 的关联内容
                </h3>
                <button onClick={() => setSelectedGraphNode(null)} className={`text-xs ${darkMode ? 'text-gray-400 hover:text-gray-200' : 'text-gray-400 hover:text-gray-600'}`}>✕</button>
              </div>
              <RelatedContentCard
                sourceType="graphNode"
                sourceId={selectedGraphNode.id}
                onNavigate={(type, id) => {
                  if (type === 'note') navigate(`/notes/${id}`)
                  else if (type === 'flashcard') navigate('/flashcards')
                  else if (type === 'feynman') navigate('/feynman')
                  else if (type === 'reflection') navigate('/reflections')
                  else if (type === 'graphNode') navigate('/graph')
                }}
                compact={true}
              />
              {/* 快捷跳转 */}
              <div className="mt-3 grid grid-cols-2 gap-1.5">
                <button onClick={() => navigate('/notes')} className={`px-2 py-1 rounded text-xs text-left ${darkMode ? 'bg-gray-700 text-gray-200 hover:bg-gray-600' : 'bg-amber-50 text-amber-600 hover:bg-amber-100'} transition-colors`}>📝 笔记</button>
                <button onClick={() => navigate('/flashcards')} className={`px-2 py-1 rounded text-xs text-left ${darkMode ? 'bg-gray-700 text-gray-200 hover:bg-gray-600' : 'bg-green-50 text-green-600 hover:bg-green-100'} transition-colors`}>🃏 闪卡</button>
                <button onClick={() => navigate('/feynman')} className={`px-2 py-1 rounded text-xs text-left ${darkMode ? 'bg-gray-700 text-gray-200 hover:bg-gray-600' : 'bg-violet-50 text-violet-600 hover:bg-violet-100'} transition-colors`}>🎓 费曼</button>
                <button onClick={() => navigate('/reflections')} className={`px-2 py-1 rounded text-xs text-left ${darkMode ? 'bg-gray-700 text-gray-200 hover:bg-gray-600' : 'bg-purple-50 text-purple-600 hover:bg-purple-100'} transition-colors`}>💭 反思</button>
              </div>
            </div>
          )}

          {/* 快捷键 */}
          <div className={`p-4 rounded-xl shadow-sm border ${cardClass}`}>
            <p className={`text-xs mb-1.5 ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>⌨️ 快捷键</p>
            <div className="grid grid-cols-2 gap-1 text-xs">
              {[
                ['Ctrl+Z', '撤销'], ['Ctrl+Y', '重做'], ['Ctrl+F', '搜索'], ['Delete', '删除'],
                ['Ctrl+S', '快照'], ['Esc', '关闭'], ['Shift+拖拽', '框选'], ['双击节点', '聚焦'],
                ['滚轮', '缩放'], ['拖拽', '平移'], ['Ctrl+L', '锁定'], ['F11', '全屏'],
              ].map(([key, desc]) => (
                <div key={key} className="flex gap-1.5">
                  <kbd className={`px-1 py-0.5 rounded text-[10px] font-mono ${darkMode ? 'bg-gray-700 text-gray-400' : 'bg-gray-200 text-gray-600'}`}>{key}</kbd>
                  <span className={darkMode ? 'text-gray-500' : 'text-gray-400'}>{desc}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
        {/* 拖拽手柄 */}
        <div
          onMouseDown={handleSplitDragStart}
          className="w-[3px] flex-shrink-0 cursor-col-resize hover:bg-blue-400 hover:w-[4px] active:bg-blue-500 transition-all z-10"
          title="拖拽调整大小"
        />

        {/* 右侧图谱 */}
        <div className="flex-1 h-full">
          <ErrorBoundary darkMode={darkMode}>
            {graphNodes.length === 0 ? (
              <div className={`flex items-center justify-center rounded-xl border-2 border-dashed min-h-[500px] ${darkMode ? 'border-gray-700 text-gray-500' : 'border-gray-300 text-gray-400'}`}>
                <div className="text-center">
                  <div className="text-6xl mb-4">📐</div>
                  <div className="text-lg font-medium mb-2">暂无知识点</div>
                  <p className="text-sm mb-4">点击左侧"AI 自动生成"或"上传材料"<br />来创建你的知识图谱</p>
                  <div className="flex gap-2 justify-center">
                    <button onClick={() => document.getElementById('graph-search')?.focus()} className={`px-3 py-1.5 text-xs rounded-lg border ${darkMode ? 'border-gray-600 text-gray-300 hover:bg-gray-700' : 'border-gray-300 text-gray-600 hover:bg-gray-100'}`}>🔍 搜索知识点</button>
                    <button onClick={openAddNode} className={`px-3 py-1.5 text-xs rounded-lg text-white ${darkMode ? 'bg-indigo-600 hover:bg-indigo-700' : 'bg-indigo-500 hover:bg-indigo-600'}`}>+ 手动添加</button>
                  </div>
                </div>
              </div>
            ) : (
              <D3KnowledgeGraph
                nodes={graphNodes} links={graphLinks}
                width={800} height={600}
                darkMode={darkMode} searchQuery={searchQuery}
                layoutMode={layoutMode}
                pathStartId={pathStartId} pathEndId={pathEndId}
                onNodeClick={handlePathSelect}
                onNodeDoubleClick={(node) => { setFocusNode(focusNode?.id === node.id ? null : node); setSelectedGraphNode(node) }}
                onContextMenu={handleContextMenu}
                onNodeDragCreate={handleDragCreate}
                connectionStyle={connectionStyle} showArrows={true}
                lockedNodes={lockedNodes} hiddenNodes={hiddenNodes}
                cardMode={cardMode} showGrid={showGrid}
                annotations={annotations} selectedAnnotation={selectedAnnotation}
                onAnnotationSelect={setSelectedAnnotation}
                dragCreateMode={dragCreateMode}
                nodeShape={nodeShape}
                labelPosition={labelPosition}
                edgeColorMode={edgeColorMode}
                edgeWidthMode={edgeWidthMode}
                forceParams={forceParamsValue}
                nodeStatusMap={nodeStatusMap}
                masteryColors={masteryColors}
              />
            )}
          </ErrorBoundary>
        </div>
      </div>

      {/* ==================== 右键菜单（功能3） ==================== */}
      {contextMenu && (
        <div className="fixed z-50 py-2 w-52 rounded-xl shadow-xl border bg-white border-gray-200"
          style={{ left: Math.min(contextMenu.x, window.innerWidth - 220), top: Math.min(contextMenu.y, window.innerHeight - 420) }}
          onClick={e => e.stopPropagation()}>
          {contextMenu.node ? (
            <>
              <div className="px-3 py-1.5 text-xs font-semibold text-gray-500 border-b mb-1">{contextMenu.node.label}</div>
              <button onClick={() => { openEditNode(contextMenu.node) }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">✏️ 编辑节点</button>
              <button onClick={() => { toggleNodeLock(contextMenu.node.id); setContextMenu(null) }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">
                {lockedNodes.includes(contextMenu.node.id) ? '🔓 解锁节点' : '🔒 锁定节点'}
              </button>
              <button onClick={() => { toggleNodeHidden(contextMenu.node.id); setContextMenu(null) }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">
                {hiddenNodes.includes(contextMenu.node.id) ? '👁️ 显示节点' : '🙈 隐藏节点'}
              </button>
              <button onClick={() => { handleAiQa(contextMenu.node); setContextMenu(null) }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">🤖 AI 问答</button>
              <button onClick={() => { setShowSimilarity(contextMenu.node); setContextMenu(null) }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">🔗 相似节点</button>
              <button onClick={() => { const id = contextMenu.node.id; setContextMenu(null); const targetId = prompt('输入目标节点ID:'); if (targetId && graphNodes.find(n => n.id === targetId)) { const label = prompt('连线标签（可选）:') || ''; addGraphLink(id, targetId, label) } }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">🔗 添加连线</button>
              <button onClick={() => { setContextMenu(null); const linkData = graphLinks.filter(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; return s === contextMenu.node.id || t === contextMenu.node.id }); if (linkData.length === 0) { toast.info('该节点没有连线'); return } const linkList = linkData.map(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; const otherId = s === contextMenu.node.id ? t : s; const otherNode = graphNodes.find(n => n.id === otherId); return `${otherNode?.label || otherId}${l.label ? ` (${l.label})` : ''}` }).join('\n'); const toDelete = prompt(`与该节点相连的连线:\n${linkList}\n\n输入对方节点ID来删除连线:`); if (toDelete) { deleteGraphLink(contextMenu.node.id, toDelete.trim()) } }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">🔓 删除连线</button>
              <hr className="my-1" />
              <button onClick={() => { deleteGraphNode(contextMenu.node.id); setContextMenu(null) }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-red-50 text-red-600 flex items-center gap-2">🗑️ 删除节点</button>
            </>
          ) : (
            <>
              <button onClick={() => { openAddNode(); setContextMenu(null) }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">➕ 添加节点</button>
              <button onClick={() => { setShowSnapshotModal(true); setContextMenu(null) }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">💾 保存快照</button>
              <button onClick={() => { handleAddAnnotation(); setContextMenu(null) }} className="w-full text-left px-3 py-1.5 text-sm hover:bg-gray-100 flex items-center gap-2">🏷️ 添加标注</button>
            </>
          )}
        </div>
      )}

      {/* 节点编辑弹窗 */}
      {showNodeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowNodeModal(false)}>
          <div className={`p-6 rounded-xl shadow-2xl w-96 ${darkMode ? 'bg-gray-800 border border-gray-700' : 'bg-white'}`} onClick={e => e.stopPropagation()}>
            <h3 className={`text-lg font-semibold mb-4 ${darkMode ? 'text-white' : 'text-gray-800'}`}>{editingNode ? '✏️ 编辑知识点' : '➕ 添加知识点'}</h3>
            <div className="space-y-3">
              <div><label className={`text-xs mb-1 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>名称 *</label>
                <input type="text" value={nodeForm.label} onChange={e => setNodeForm({ ...nodeForm, label: e.target.value })}
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200' : 'border-gray-300'} focus:outline-none focus:ring-2 focus:ring-indigo-500`} autoFocus /></div>
              <div><label className={`text-xs mb-1 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>分组</label>
                <select value={nodeForm.group} onChange={e => setNodeForm({ ...nodeForm, group: parseInt(e.target.value) })}
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200' : 'border-gray-300'}`}>
                  <option value={1}>🔢 代数</option><option value={2}>📐 几何</option><option value={3}>📊 统计</option><option value={4}>📁 其他</option>
                </select></div>
              <div><label className={`text-xs mb-1 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>内容描述</label>
                <textarea value={nodeForm.content} onChange={e => setNodeForm({ ...nodeForm, content: e.target.value })} rows={3}
                  className={`w-full px-3 py-2 rounded-lg border text-sm resize-none ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200' : 'border-gray-300'} focus:outline-none focus:ring-2 focus:ring-indigo-500`} /></div>
              <div><label className={`text-xs mb-1 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>标签</label>
                <GlobalTagSelector
                  mode="multi"
                  selected={nodeForm.tags}
                  onChange={(tags) => setNodeForm({ ...nodeForm, tags })}
                  allowCreate={true}
                /></div>
              <div className="flex gap-2 pt-2">
                <button onClick={handleSaveNode} {...saveNodeBtn.handlers} style={saveNodeBtn.style}
                  className="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700">{editingNode ? '保存' : '添加'}</button>
                <button onClick={() => setShowNodeModal(false)} className={`px-4 py-2 rounded-lg text-sm ${darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>取消</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 快照保存弹窗 */}
      {showSnapshotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowSnapshotModal(false)}>
          <div className={`p-6 rounded-xl shadow-2xl w-80 ${darkMode ? 'bg-gray-800 border border-gray-700' : 'bg-white'}`} onClick={e => e.stopPropagation()}>
            <h3 className={`text-lg font-semibold mb-4 ${darkMode ? 'text-white' : 'text-gray-800'}`}>💾 保存图谱快照</h3>
            <input type="text" value={snapshotName} onChange={e => setSnapshotName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleSaveSnapshot() }}
              className={`w-full px-3 py-2 rounded-lg border text-sm mb-3 ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200' : 'border-gray-300'} focus:outline-none focus:ring-2 focus:ring-violet-500`} autoFocus />
            <div className="flex gap-2">
              <button onClick={handleSaveSnapshot} disabled={!snapshotName.trim()}
                {...saveSnapBtn.handlers} style={saveSnapBtn.style}
                className="flex-1 px-4 py-2 bg-violet-600 text-white rounded-lg text-sm font-medium hover:bg-violet-700 disabled:opacity-50">保存</button>
              <button onClick={() => setShowSnapshotModal(false)} className={`px-4 py-2 rounded-lg text-sm ${darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>取消</button>
            </div>
          </div>
        </div>
      )}

      {/* Tab创建弹窗 */}
      {showTabModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowTabModal(false)}>
          <div className={`p-6 rounded-xl shadow-2xl w-80 ${darkMode ? 'bg-gray-800 border border-gray-700' : 'bg-white'}`} onClick={e => e.stopPropagation()}>
            <h3 className={`text-lg font-semibold mb-4 ${darkMode ? 'text-white' : 'text-gray-800'}`}>📑 新建图谱Tab</h3>
            <input type="text" value={tabName} onChange={e => setTabName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') handleAddTab() }}
              placeholder="Tab名称"
              className={`w-full px-3 py-2 rounded-lg border text-sm mb-3 ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200' : 'border-gray-300'} focus:outline-none focus:ring-2 focus:ring-indigo-500`} autoFocus />
            <div className="flex gap-2">
              <button onClick={handleAddTab} disabled={!tabName.trim()}
                {...createTabBtn.handlers} style={createTabBtn.style}
                className="flex-1 px-4 py-2 bg-indigo-600 text-white rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">创建</button>
              <button onClick={() => setShowTabModal(false)} className={`px-4 py-2 rounded-lg text-sm ${darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>取消</button>
            </div>
          </div>
        </div>
      )}
      {/* =================== 设置面板（功能67/69/70/71/75/77）==================== */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setShowSettings(false)}>
          <div className={`p-6 rounded-xl shadow-2xl w-[420px] max-h-[85vh] overflow-y-auto ${darkMode ? 'bg-gray-800 border border-gray-700' : 'bg-white'}`} onClick={e => e.stopPropagation()}>
            <h3 className={`text-lg font-bold mb-4 ${darkMode ? 'text-white' : 'text-gray-800'}`}>⚙️ 视觉设置</h3>

            {/* 功能67：节点形状 */}
            <div className="mb-4">
              <label className={`text-xs mb-1.5 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>🔷 节点形状</label>
              <div className="flex gap-2">
                {['circle', 'square', 'diamond', 'star'].map(s => (
                  <button key={s} onClick={() => { setNodeShape(s); useStore.getState().setNodeShape(s) }}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors ${nodeShape === s ? (darkMode ? 'bg-indigo-600 text-white' : 'bg-indigo-100 text-indigo-600') : (darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}`}>
                    {s === 'circle' ? '● 圆' : s === 'square' ? '■ 方' : s === 'diamond' ? '◆ 菱' : '★ 星'}
                  </button>
                ))}
              </div>
            </div>

            {/* 功能69：标签位置 */}
            <div className="mb-4">
              <label className={`text-xs mb-1.5 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>🏷️ 标签位置</label>
              <div className="flex gap-2">
                {['top', 'center', 'bottom'].map(p => (
                  <button key={p} onClick={() => { setLabelPosition(p); useStore.getState().setLabelPosition(p) }}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-colors ${labelPosition === p ? (darkMode ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-600') : (darkMode ? 'bg-gray-700 text-gray-300 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200')}`}>
                    {p === 'top' ? '上方' : p === 'center' ? '居中' : '下方'}
                  </button>
                ))}
              </div>
            </div>

            {/* 功能70：边颜色模式 */}
            <div className="mb-4">
              <label className={`text-xs mb-1.5 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>🎨 边颜色</label>
              <select value={edgeColorMode} onChange={e => { setEdgeColorMode(e.target.value); useStore.getState().setEdgeColorMode(e.target.value) }}                className={`w-full px-3 py-1.5 rounded-lg border text-xs ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200' : 'border-gray-300 text-gray-700'}`}>
                <option value="default">默认</option>
                <option value="byType">按类型</option>
                <option value="byStrength">按强度</option>
              </select>
            </div>

            {/* 功能71：边粗细模式 */}
            <div className="mb-4">
              <label className={`text-xs mb-1.5 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>📏 边粗细</label>
              <select value={edgeWidthMode} onChange={e => { setEdgeWidthMode(e.target.value); useStore.getState().setEdgeWidthMode(e.target.value) }}
                className={`w-full px-3 py-1.5 rounded-lg border text-xs ${darkMode ? 'bg-gray-700 border-gray-600 text-gray-200' : 'border-gray-300 text-gray-700'}`}>
                <option value="default">默认</option>
                <option value="byStrength">按强度</option>
              </select>
            </div>

            {/* 功能75：力布局参数 */}
            <div className="mb-4">
              <label className={`text-xs mb-1.5 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>⚡ 力布局参数</label>
              <div className="space-y-2">
                <div>
                  <div className="flex justify-between text-[10px] mb-1"><span>斥力 {forceCharge}</span></div>
                  <input type="range" min="-800" max="-50" value={forceCharge} onChange={e => { setForceCharge(parseInt(e.target.value)); useStore.getState().setForceParams({ charge: parseInt(e.target.value) }) }}
                    className="w-full accent-indigo-500" />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] mb-1"><span>弹簧长度 {forceDistance}</span></div>
                  <input type="range" min="50" max="300" value={forceDistance} onChange={e => { setForceDistance(parseInt(e.target.value)); useStore.getState().setForceParams({ linkDistance: parseInt(e.target.value) }) }}
                    className="w-full accent-indigo-500" />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] mb-1"><span>碰撞半径 {forceCollision}</span></div>
                  <input type="range" min="20" max="100" value={forceCollision} onChange={e => { setForceCollision(parseInt(e.target.value)); useStore.getState().setForceParams({ collisionRadius: parseInt(e.target.value) }) }}
                    className="w-full accent-indigo-500" />
                </div>
              </div>
            </div>

            {/* 功能77：主题跟随系统 */}
            <div className="mb-4">
              <label className={`text-xs mb-1.5 block ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>🌓 主题</label>
              <div className="flex items-center justify-between">
                <span className={`text-sm ${darkMode ? 'text-gray-200' : 'text-gray-700'}`}>跟随系统</span>
                <button onClick={() => {
                  const val = !themeFollowSystem
                  setThemeFollowSystem(val)
                  useStore.getState().setThemeFollowSystem(val)
                  if (val) {
                    const m = window.matchMedia('(prefers-color-scheme: dark)')
                    useStore.getState().setTheme(m.matches ? 'dark' : 'light')
                  }
                }} className={`relative w-11 h-6 rounded-full transition-colors ${themeFollowSystem ? 'bg-indigo-500' : 'bg-gray-300'}`}>
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${themeFollowSystem ? 'translate-x-5' : ''}`} />
                </button>
              </div>
            </div>

            <button onClick={() => setShowSettings(false)} className={`w-full py-2 rounded-lg text-sm font-medium ${darkMode ? 'bg-gray-700 text-gray-200 hover:bg-gray-600' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'} transition-colors`}>关闭</button>
          </div>
        </div>
      )}

    </div>
  )
}

