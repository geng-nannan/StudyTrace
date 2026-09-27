/**
 * AdaptivePath — 知识图谱统一页面（双 Tab）
 * Tab 1: 路径规划 — ZPD 学习路径 + DAG 依赖图 + 推荐节点
 * Tab 2: 浏览全图 — D3 力导向知识图谱，自由探索
 */
import { useState, useEffect, useMemo, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { shallow } from 'zustand/shallow'
import DAGCanvas from '../components/path/DAGCanvas.jsx'
import PathRecommendation from '../components/path/PathRecommendation.jsx'
import PathGuide, { resetGuide } from '../components/path/PathGuide.jsx'
import D3KnowledgeGraph from '../components/D3KnowledgeGraph.jsx'
import ErrorBoundary from '../components/ErrorBoundary.jsx'
import GuidedEmptyState from '../components/guidance/GuidedEmptyState.jsx'
import CuteIcon from '../components/CuteIcon.jsx'
import AiGraphGenerator from '../components/ai/AiGraphGenerator.jsx'

const TABS = [
  { key: 'path', label: '路径规划', icon: 'map', desc: '告诉我该学什么' },
  { key: 'browse', label: '浏览全图', icon: 'network', desc: '看看所有知识的关系' },
]

export default function AdaptivePath() {
  const navigate = useNavigate()
  // ==================== Tab 状态 ====================
  const [activeTab, setActiveTab] = useState('path')
  const [guideKey, setGuideKey] = useState(0)

  // ==================== 路径规划 Tab 状态 ====================
  const [searchParams] = useSearchParams()
  const graphNodes = useStore(s => s.graphNodes)
  const graphLinks = useStore(s => s.graphLinks)
  const loadDemoKnowledge = useStore(s => s.loadDemoKnowledge)
  const pathRecommendations = useStore(s => s.pathRecommendations)
  const pathRecommendationsLoading = useStore(s => s.pathRecommendationsLoading)
  const pathNodeStatusMap = useStore(s => s.pathNodeStatusMap)
  const dagZpdHighlight = useStore(s => s.dagZpdHighlight)
  const toggleZpdHighlight = useStore(s => s.toggleZpdHighlight)
  const generateZpdPath = useStore(s => s.generateZpdPath)
  const refreshPathRecommendations = useStore(s => s.refreshPathRecommendations)
  const migrateToDAG = useStore(s => s.migrateToDAG)
  const graphMigrationStatus = useStore(s => s.graphMigrationStatus)
  const getCurrentEnergyLevel = useStore(s => s.getCurrentEnergyLevel)
  const habitStrength = useStore(s => s.habitStrength)
  const bktParams = useStore(s => s.bktParams)

  // ==================== 浏览全图 Tab 状态 ====================
  const {
    theme, lockedNodes, hiddenNodes,
    cardMode, showGrid,
    annotations,
  } = useStore(state => ({
    theme: state.theme,
    lockedNodes: state.lockedNodes,
    hiddenNodes: state.hiddenNodes,
    cardMode: state.cardMode,
    showGrid: state.showGrid,
    annotations: state.annotations,
  }), shallow)

  const [graphSearch, setGraphSearch] = useState('')
  const [layoutMode, setLayoutMode] = useState('force')
  const [connectionStyle, setConnectionStyle] = useState('bezier')

  // ==================== 初始化 ====================
  useEffect(() => {
    const hasDAGLinks = graphLinks.some(l => l.linkType)
    if (!hasDAGLinks && graphMigrationStatus === 'idle') {
      migrateToDAG()
    }
  }, [])

  useEffect(() => {
    if (graphNodes.length > 0) {
      const masteredIds = []
      const masteryMap = {}
      graphNodes.forEach(n => {
        const params = bktParams[String(n.id)]
        const pL = params ? (params.pL ?? params.pL0 ?? 0.5) : 0.5
        masteryMap[String(n.id)] = pL
        if (pL >= 0.85) masteredIds.push(String(n.id))
      })

      const energyLevel = getCurrentEnergyLevel ? getCurrentEnergyLevel() : 3
      const habitScore = habitStrength?.habitScore || 0.5

      generateZpdPath(masteredIds, masteryMap, {
        energyLevel,
        habitStrength: habitScore,
        limit: 5,
      })
    }
  }, [graphNodes, bktParams])

  // ==================== 路径规划 — 节点详情 ====================
  const dagSelectedNodeId = useStore(s => s.dagSelectedNodeId)
  const selectDagNode = useStore(s => s.selectDagNode)

  // 响应 Dashboard 跳转过来的 ?node=<id> 参数：进入时自动选中对应知识点
  useEffect(() => {
    const nodeParam = searchParams.get('node')
    if (nodeParam && graphNodes.length > 0) {
      const exists = graphNodes.find(n => String(n.id) === String(nodeParam))
      if (exists && !dagSelectedNodeId) {
        selectDagNode(String(nodeParam))
        setActiveTab('path')
      }
    }
  }, [searchParams, graphNodes, dagSelectedNodeId, selectDagNode])

  const selectedNode = useMemo(() => {
    if (!dagSelectedNodeId) return null
    return graphNodes.find(n => String(n.id) === String(dagSelectedNodeId))
  }, [dagSelectedNodeId, graphNodes])

  const handleStartLearning = useCallback(() => {
    // Flow 模块已下线；沿用当前产品主流程，进入笔记采集开始学习。
    navigate('/notes?action=new')
  }, [navigate])

  const handleRefresh = () => {
    refreshPathRecommendations()
  }

  const statusSummary = useMemo(() => {
    const counts = { mastered: 0, zpd: 0, unlocked: 0, locked: 0 }
    Object.values(pathNodeStatusMap).forEach(s => {
      if (counts[s] !== undefined) counts[s]++
    })
    return counts
  }, [pathNodeStatusMap])

  // ==================== 浏览全图 — 学习状态映射 ====================
  const darkMode = theme === 'dark'

  // 掌握度颜色映射：P(L) 低→红、中→黄、高→绿；无 BKT 记录则未着色（保留 group 色）
  const masteryColors = useMemo(() => {
    return graphNodes.map(n => {
      const params = bktParams[String(n.id)]
      const pL = params ? (params.pL ?? params.pL0 ?? 0.5) : 0
      let color
      if (pL >= 0.85) color = '#22c55e'      // 已掌握
      else if (pL >= 0.6) color = '#f59e0b'  // 学习中
      else if (pL > 0) color = '#ef4444'     // 薄弱
      else color = '#94a3b8'                 // 未开始（灰色占位，getNodeColor 会回退 group 色）
      return { id: String(n.id), color, mastery: pL }
    })
  }, [graphNodes, bktParams])

  // 学习状态映射：与路径规划 Tab 一致（mastered/reviewing/new），供节点状态角标使用
  const browseNodeStatusMap = useMemo(() => {
    const map = {}
    graphNodes.forEach(n => {
      const params = bktParams[String(n.id)]
      const pL = params ? (params.pL ?? params.pL0 ?? 0.5) : 0
      if (pL >= 0.85) map[String(n.id)] = 'mastered'
      else if (pL > 0) map[String(n.id)] = 'reviewing'
      else map[String(n.id)] = 'new'
    })
    return map
  }, [graphNodes, bktParams])

  const handleGraphNodeClick = useCallback((node) => {
    // Browse mode node click: 组件内部详情面板已展示节点信息；
    // 保持浏览模式上下文，不强制切 Tab（深链 ?node= 才会跳详情侧栏）
  }, [])

  const handleGraphNodeDoubleClick = useCallback((node) => {
    // Double-click: 跳到路径规划 Tab 查看完整节点详情（含前置依赖）
    if (node?.id != null) {
      selectDagNode(String(node.id))
      setActiveTab('path')
    }
  }, [selectDagNode])

  // 图谱统计概览
  const graphStats = useMemo(() => {
    const n = graphNodes.length
    const m = graphLinks.length
    if (n === 0) return null
    const density = n > 1 ? Math.round((2 * m) / (n * (n - 1)) * 1000) / 1000 : 0
    const degrees = graphNodes.map(nd =>
      graphLinks.filter(l => {
        const s = typeof l.source === 'object' ? l.source.id : l.source
        const t = typeof l.target === 'object' ? l.target.id : l.target
        return s === nd.id || t === nd.id
      }).length
    )
    const avgDegree = Math.round((degrees.reduce((a, b) => a + b, 0) / n) * 10) / 10
    const isolates = degrees.filter(d => d === 0).length
    return { n, m, density, avgDegree, isolates }
  }, [graphNodes, graphLinks])

  return (
    <div className="p-6 max-w-[1600px] mx-auto">
      {/* ==================== Header ==================== */}
      <div className="mb-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-gray-800 flex items-center gap-2"><CuteIcon name="map" size={28} className="text-primary" />知识图谱</h1>
            <p className="text-gray-400 text-sm mt-1">
              {activeTab === 'path'
                ? '金色节点 = 你当前最适合学的内容。每学完一个，系统自动推荐下一个。'
                : `${graphNodes.length} 个知识点 · ${graphLinks.length} 条关联`}
            </p>
          </div>
          <button
            onClick={() => { resetGuide(); setGuideKey(k => k + 1) }}
            className="px-3 py-1.5 text-sm text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors font-medium"
          >
            <CuteIcon name="help" size={16} />使用帮助
          </button>
        </div>

        {/* Tab switcher */}
        <div className="flex bg-gray-100 rounded-xl p-1 mt-4 w-fit">
          {TABS.map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-1.5 px-5 py-2 rounded-lg text-sm font-medium transition-all ${
                activeTab === tab.key
                  ? 'bg-white text-gray-800 shadow-sm'
                  : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              <CuteIcon name={tab.icon} size={17} />
              <span>{tab.label}</span>
              <span className="text-xs text-gray-400 font-normal hidden sm:inline">— {tab.desc}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ==================== Tab 1: 路径规划 ==================== */}
      {activeTab === 'path' && (
        <>
          {/* Toolbar */}
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <button
              onClick={toggleZpdHighlight}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                dagZpdHighlight
                  ? 'bg-amber-100 text-amber-700 border border-amber-200'
                  : 'bg-gray-100 text-gray-500 border border-gray-200'
              }`}
            >
              {dagZpdHighlight ? <span className="inline-flex items-center gap-1.5"><CuteIcon name="sparkle" size={14} />推荐高亮</span> : '推荐高亮'}
            </button>

            <button
              onClick={handleRefresh}
              disabled={pathRecommendationsLoading}
              className="px-3 py-1.5 bg-primary/10 text-primary rounded-lg text-sm font-medium hover:bg-primary/20 transition-colors disabled:opacity-50"
            >
              <CuteIcon name="refresh" size={16} />刷新推荐
            </button>

            {/* Status summary */}
            <div className="flex items-center gap-3 ml-auto text-xs">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-green-500" />
                掌握 {statusSummary.mastered}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                推荐 {statusSummary.zpd}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                可解锁 {statusSummary.unlocked}
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-gray-400" />
                锁定 {statusSummary.locked}
              </span>
            </div>
          </div>

          {/* Main content: DAG + Side panel */}
          <div className="dag-panel flex gap-6">
            {/* DAG Canvas */}
            <div className="flex-1 min-w-0" style={{ height: 'calc(100vh - 260px)' }}>
              <DAGCanvas />
            </div>

            {/* Side Panel */}
            <div className="w-80 flex-shrink-0 space-y-4 overflow-y-auto" style={{ maxHeight: 'calc(100vh - 260px)' }}>
              {/* Selected node detail */}
              {selectedNode && (
                <div className="bg-white rounded-xl border border-gray-200 p-4">
                  <h3 className="font-semibold text-gray-800 mb-3 flex items-center gap-2"><CuteIcon name="clipboard" size={17} className="text-primary" />节点详情</h3>
                  <div className="space-y-2">
                    <p className="text-sm"><span className="text-gray-400">名称:</span> <span className="font-medium">{selectedNode.label}</span></p>
                    <p className="text-sm"><span className="text-gray-400">分类:</span> {selectedNode.category || '未分类'}</p>
                    <p className="text-sm"><span className="text-gray-400">难度:</span> {'⭐'.repeat(selectedNode.difficultyLevel || 3)}</p>
                    <p className="text-sm"><span className="text-gray-400">状态:</span> {
                      pathNodeStatusMap[String(selectedNode.id)] === 'mastered' ? '✅ 已掌握' :
                      pathNodeStatusMap[String(selectedNode.id)] === 'zpd' ? '🎯 推荐学习' :
                      pathNodeStatusMap[String(selectedNode.id)] === 'unlocked' ? '🔓 可解锁' :
                      '🔒 锁定'
                    }</p>
                    <p className="text-sm"><span className="text-gray-400">掌握度:</span> <span className="font-medium">{
                      (() => {
                        const pL = bktParams[String(selectedNode.id)]?.pL ?? bktParams[String(selectedNode.id)]?.pL0 ?? 0
                        return pL > 0 ? `${Math.round(pL * 100)}%` : '未学习'
                      })()
                    }</span></p>
                  </div>

                  {/* 学习动作 */}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      onClick={() => navigate(`/review?type=weakKnowledge&id=${encodeURIComponent(selectedNode.id)}`)}
                      disabled={pathNodeStatusMap[String(selectedNode.id)] === 'mastered'}
                      className="flex-1 min-w-[7rem] px-3 py-2 bg-green-600 text-white rounded-lg text-xs font-medium hover:bg-green-700 transition-colors disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed">
                      <span className="inline-flex items-center justify-center gap-1"><CuteIcon name="check" size={14} />{pathNodeStatusMap[String(selectedNode.id)] === 'mastered' ? '已掌握' : '去复习'}</span>
                    </button>
                    <button onClick={() => navigate('/notes?action=new')}
                      className="flex-1 min-w-[7rem] px-3 py-2 bg-indigo-50 text-indigo-700 rounded-lg text-xs font-medium hover:bg-indigo-100 transition-colors">
                      <span className="inline-flex items-center justify-center gap-1"><CuteIcon name="pen" size={14} />新建笔记</span>
                    </button>
                  </div>

                  <div className="mt-3">
                    <p className="text-xs text-gray-400 mb-1">前置依赖:</p>
                    {graphLinks
                      .filter(l => String(l.target) === String(selectedNode.id))
                      .map(l => {
                        const srcNode = graphNodes.find(n => String(n.id) === String(l.source))
                        return (
                          <span key={l.source} className="inline-block px-2 py-0.5 text-xs bg-indigo-50 text-indigo-600 rounded-full mr-1 mb-1">
                            {srcNode ? srcNode.label : l.source}
                          </span>
                        )
                      })}
                    {graphLinks.filter(l => String(l.target) === String(selectedNode.id)).length === 0 && (
                      <span className="text-xs text-gray-400">无前置依赖</span>
                    )}
                  </div>
                </div>
              )}

              {/* Path Recommendations */}
              <div>
                <h3 className="font-semibold text-gray-800 mb-3 flex items-center gap-2">
                  <CuteIcon name="target" size={17} className="text-amber-500" />推荐学习路径
                  {pathRecommendationsLoading && <span className="text-xs text-gray-400">加载中...</span>}
                </h3>
                {pathRecommendations.length === 0 && !pathRecommendationsLoading ? (
                  <div className="bg-gray-50 rounded-xl p-6 text-center">
                    <p className="text-gray-400 text-sm">暂无推荐</p>
                    <p className="text-gray-400 text-xs mt-1">掌握更多节点后自动生成</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {pathRecommendations.map(rec => (
                      <PathRecommendation
                        key={rec.nodeId}
                        recommendation={rec}
                        onStartLearning={handleStartLearning}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ==================== Tab 2: 浏览全图 ==================== */}
      {activeTab === 'browse' && (
        <>
          {/* Simplified toolbar for browse mode */}
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <AiGraphGenerator />

            {/* Search */}
            <input
              type="text"
              value={graphSearch}
              onChange={e => setGraphSearch(e.target.value)}
              placeholder="搜索知识点..."
              className="px-3 py-1.5 text-sm rounded-lg border border-gray-300 text-gray-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-48"
            />

            {/* Layout */}
            <select
              value={layoutMode}
              onChange={e => setLayoutMode(e.target.value)}
              className="px-2 py-1.5 text-xs rounded-lg border border-gray-300 text-gray-700"
            >
              <option value="force">力导向</option>
              <option value="radial">放射状</option>
              <option value="hierarchical">层次化</option>
              <option value="grid">网格</option>
              <option value="concentric">同心圆</option>
            </select>

            {/* Connection style */}
            <button
              onClick={() => setConnectionStyle(s => s === 'bezier' ? 'line' : 'bezier')}
              className={`px-2 py-1.5 text-xs rounded-lg transition-colors ${
                connectionStyle === 'bezier'
                  ? 'bg-indigo-100 text-indigo-600'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              〰️ {connectionStyle === 'bezier' ? '曲线' : '直线'}
            </button>

            {/* Quick stats */}
            {graphStats && (
              <div className="ml-auto flex items-center gap-3 text-xs text-gray-500">
                <span>{graphStats.n} 节点</span>
                <span>{graphStats.m} 连线</span>
                <span>密度 {graphStats.density}</span>
                {graphStats.isolates > 0 && (
                  <span className="text-amber-500">{graphStats.isolates} 孤立</span>
                )}
              </div>
            )}

            {/* 掌握度图例 */}
            <div className="flex items-center gap-3 text-xs text-gray-500 ml-auto md:ml-0">
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-red-500" />薄弱</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" />学习中</span>
              <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-green-500" />已掌握</span>
              <span className="text-gray-400">· 未学习节点显示分组色，节点越大掌握度越高</span>
            </div>
          </div>

          {/* D3 Force Graph */}
          <div style={{ height: 'calc(100vh - 260px)' }} className="rounded-xl overflow-hidden border border-gray-200">
            <ErrorBoundary darkMode={darkMode}>
              {graphNodes.length === 0 ? (
                <GuidedEmptyState
                  title="知识图谱"
                  description="在这里查看所有知识点及其关联。还没有知识点，录入笔记或错题后会自动生成。"
                  primaryAction={{ label: '去录入错题', onClick: () => window.location.href = '/wrong-answers?capture=scan' }}
                  secondaryAction={{ label: '加载示例知识', onClick: () => loadDemoKnowledge() }}
                />
              ) : (
                <D3KnowledgeGraph
                  nodes={graphNodes}
                  links={graphLinks}
                  width={800}
                  height={600}
                  darkMode={darkMode}
                  searchQuery={graphSearch}
                  layoutMode={layoutMode}
                  onNodeClick={handleGraphNodeClick}
                  onNodeDoubleClick={handleGraphNodeDoubleClick}
                  onStartReview={(node) => navigate(`/review?type=weakKnowledge&id=${encodeURIComponent(node.id)}`)}
                  connectionStyle={connectionStyle}
                  showArrows={true}
                  lockedNodes={lockedNodes}
                  hiddenNodes={hiddenNodes}
                  cardMode={cardMode}
                  showGrid={showGrid}
                  annotations={annotations}
                  nodeStatusMap={browseNodeStatusMap}
                  masteryColors={masteryColors}
                />
              )}
            </ErrorBoundary>
          </div>
        </>
      )}

      {/* ==================== 新手引导（首次自动弹出 / 手动重新打开） ==================== */}
      <PathGuide key={guideKey} />
    </div>
  )
}
