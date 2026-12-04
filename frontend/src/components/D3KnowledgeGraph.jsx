import { useRef, useEffect, useState, useCallback, useMemo } from 'react'
import { select, pointer } from 'd3-selection'
import { zoom as d3Zoom, zoomIdentity } from 'd3-zoom'
import { forceSimulation, forceLink, forceManyBody, forceCenter, forceCollide } from 'd3-force'
import { drag as d3Drag } from 'd3-drag'
import { scaleLinear } from 'd3-scale'
import CuteIcon from './CuteIcon.jsx'

const groupColors = ['#4F46E5', '#0EA5E9', '#F59E0B', '#10B981', '#EF4444']
// 模块级稳定默认值：避免默认参数每次渲染创建新引用，
// 导致主渲染 useEffect 依赖被误判为"已变化"而重建整张图（悬停时图内容外弹的根因）
const EMPTY_ARRAY = []
const EMPTY_OBJECT = {}
const DEFAULT_FORCE_PARAMS = { charge: -400, linkDistance: 140, collisionRadius: 55 }
// T28: 掌握度优先颜色辅助函数 — mastery>0时使用掌握度颜色，mastery=0保留group颜色
const getNodeColor = (nodeId, group, masteryColorsMap) => {
  const mc = masteryColorsMap?.[nodeId]
  if (mc && mc.mastery > 0) return mc.color
  return groupColors[(group || 1) - 1]
}
// 将 hex 颜色转为半透明 rgba（用于节点填充）
const hexToRgba = (hex, alpha = 0.55) => {
  const h = hex.replace('#', '')
  const r = parseInt(h.length === 3 ? h[0]+h[0] : h.slice(0,2), 16)
  const g = parseInt(h.length === 3 ? h[1]+h[1] : h.slice(2,4), 16)
  const b = parseInt(h.length === 3 ? h[2]+h[2] : h.slice(4,6), 16)
  return `rgba(${r},${g},${b},${alpha})`
}
// SVG 画布内的分组标记：只能用纯文本字符（D3 的 .text() 塞不了 React 组件）。
// 改用 Unicode 几何符号替代 emoji —— emoji 在部分 SVG 渲染路径下宽度不稳定，
// 会把节点卡片标题挤歪。
const groupIcons = { 1: '#', 2: '△', 3: '◈', 4: '▣' }
// JSX 侧（选中节点面板 / 关联节点标签）用 CuteIcon，与全站图标规范一致。
const GROUP_CUTE_ICONS = { 1: 'subjectMath', 2: 'compass', 3: 'analytics', 4: 'folder' }
const groupNames = { 1: '代数', 2: '几何', 3: '统计', 4: '其他' }
const MAX_NODES = 150 // 性能保护：最大节点数

function bezierPath(source, target) {
  const dx = target.x - source.x
  const dy = target.y - source.y
  const dr = Math.sqrt(dx * dx + dy * dy) * 1.5
  return `M${source.x},${source.y}A${dr},${dr} 0 0,1 ${target.x},${target.y}`
}

function straightPath(source, target) {
  return `M${source.x},${source.y}L${target.x},${target.y}`
}

function getNodeDegree(nodeId, links) {
  return links.filter(l => {
    const s = typeof l.source === 'object' ? l.source.id : l.source
    const t = typeof l.target === 'object' ? l.target.id : l.target
    return s === nodeId || t === nodeId
  }).length
}

function findShortestPath(nodes, links, startId, endId) {
  const adj = {}; nodes.forEach(n => { adj[n.id] = [] })
  links.forEach(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; if (!adj[s]) adj[s] = []; adj[s].push(t); if (!adj[t]) adj[t] = []; adj[t].push(s) })
  if (!adj[startId] || !adj[endId]) return null
  const queue = [[startId]]; const visited = new Set([startId])
  while (queue.length) { const path = queue.shift(); const node = path[path.length - 1]; if (node === endId) return path; for (const neighbor of (adj[node] || [])) { if (!visited.has(neighbor)) { visited.add(neighbor); queue.push([...path, neighbor]) } } }
  return null
}

// 查找传递关系链（功能44）
export function findTransitivePaths(nodes, links, startId, maxDepth = 4) {
  const adj = {}; nodes.forEach(n => { adj[n.id] = [] })
  links.forEach(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; adj[s].push(t); adj[t].push(s) })
  const paths = []; const stack = [[startId]]; const visited = new Set([startId])
  while (stack.length) {
    const path = stack.pop(); const node = path[path.length - 1]
    if (path.length > maxDepth) continue
    if (path.length >= 2) paths.push([...path])
    for (const neighbor of (adj[node] || [])) {
      if (!visited.has(neighbor)) { visited.add(neighbor); stack.push([...path, neighbor]) }
    }
  }
  return paths
}

export default function D3KnowledgeGraph({
  nodes, links, width = 800, height = 600,
  darkMode = false, searchQuery = '', layoutMode = 'force',
  onNodeClick, onNodeDoubleClick, onContextMenu, onNodeDragCreate,
  pathStartId, pathEndId, animating = true,
  connectionStyle = 'bezier', showArrows = true,
  lockedNodes = EMPTY_ARRAY, hiddenNodes = EMPTY_ARRAY, cardMode = false, showGrid = false,
  annotations = EMPTY_ARRAY, onAnnotationSelect,
  dragCreateMode = false,
  // ==================== 新增 props（功能67/69/70/71/75）====================
  nodeShape = 'circle',          // 功能67：节点形状
  labelPosition = 'bottom',     // 功能69：标签位置
  edgeColorMode = 'default',   // 功能70：边颜色模式
  edgeWidthMode = 'default',   // 功能71：边粗细模式
  forceParams = DEFAULT_FORCE_PARAMS, // 功能75
  nodeStatusMap = EMPTY_OBJECT,           // T19: 节点学习状态映射 { nodeId: 'mastered'|'reviewing'|'new' }
  masteryColors = EMPTY_ARRAY,          // T28: 掌握度颜色映射 [{ id, color, mastery }]
  onStartReview,                        // 浏览全图：从节点详情发起知识点复习
}) {
  const svgRef = useRef(null); const minimapRef = useRef(null); const containerRef = useRef(null)
  const simRef = useRef(null); const transformRef = useRef(zoomIdentity)
  const [selectedNode, setSelectedNode] = useState(null)
  // 悬停/聚焦只是临时交互标记，渲染层从不读取 → 用 ref 而非 state，
  // 避免每次 mouseenter/mouseleave 都触发 React 重渲染（配合上方稳定默认引用，杜绝悬停重建）
  const hoveredNodeRef = useRef(null)
  const focusNodeRef = useRef(null)
  const [showMinimap, setShowMinimap] = useState(true)
  const [lassoActive, setLassoActive] = useState(false)
  const lassoRef = useRef([])

  const [renderError, setRenderError] = useState(null)
  // 只保留 setter：当前没有消费方读取该标记，但超限告警仍需写入状态
  const [, setNodeLimitWarning] = useState(false)
  // 性能保护：检查节点数量（在 useMemo 调用 setState 违背 React 规则，改用 useEffect）
  useEffect(() => {
    setNodeLimitWarning(nodes.length > MAX_NODES)
  }, [nodes])

  const safeNodes = useMemo(() => {
    if (nodes.length > MAX_NODES) {
      return nodes.slice(0, MAX_NODES)
    }
    return nodes
  }, [nodes])
  const safeLinks = useMemo(() => {
    if (nodes.length > MAX_NODES) {
      const visibleIds = new Set(nodes.slice(0, MAX_NODES).map(n => n.id))
      return links.filter(l => {
        const s = typeof l.source === 'object' ? l.source.id : l.source
        const t = typeof l.target === 'object' ? l.target.id : l.target
        return visibleIds.has(s) && visibleIds.has(t)
      })
    }
    return links
  }, [nodes, links])

  const [dimensions, setDimensions] = useState({ w: width, h: height })
  useEffect(() => {
    const updateDimensions = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect()
        const next = { w: Math.max(rect.width - 4, 400), h: Math.max(height, 400) }
        // 尺寸未实际变化时返回原对象，避免新对象引用触发主渲染 effect 重建
        setDimensions(prev => (prev.w === next.w && prev.h === next.h) ? prev : next)
      }
    }
    updateDimensions()
    const ro = new ResizeObserver(updateDimensions)
    if (containerRef.current) ro.observe(containerRef.current)
    return () => ro.disconnect()
  }, [width, height])

  // ==================== 主渲染 ====================
  useEffect(() => {
    try {
    // 增加 dimensions 有效保护：w/h 必须 > 0 才渲染
    if (!svgRef.current || !dimensions.w || !dimensions.h) return
    // 无节点时显示引导提示（允许只有节点没有连线）
    if (!safeNodes?.length) {
      const svg = select(svgRef.current)
      svg.selectAll('*').remove()
      const { w, h } = dimensions
      svg.attr('width', w).attr('height', h)
      svg.append('rect').attr('width', w).attr('height', h)
        .attr('fill', darkMode ? '#1e1e2e' : '#f8fafc').attr('rx', 8)
      svg.append('text').text('暂无知识点，请点击上方「✨ AI 生成」或「＋ 添加」')
        .attr('x', w / 2).attr('y', h / 2)
        .attr('text-anchor', 'middle').attr('fill', darkMode ? '#9ca3af' : '#6b7280')
        .attr('font-size', '14px')
      return
    }
    const { w, h } = dimensions
    const svg = select(svgRef.current)
    svg.selectAll('*').remove()

    svg.attr('width', w).attr('height', h)

    // === 网格背景（功能34）===
    if (showGrid) {
      const pattern = svg.append('defs').append('pattern')
        .attr('id', 'grid').attr('width', 40).attr('height', 40).attr('patternUnits', 'userSpaceOnUse')
      pattern.append('path').attr('d', 'M 40 0 L 0 0 0 40').attr('fill', 'none')
        .attr('stroke', darkMode ? '#374151' : '#e5e7eb').attr('stroke-width', 0.5)
      svg.append('rect').attr('width', w).attr('height', h).attr('fill', 'url(#grid)')
    } else {
      svg.append('rect').attr('width', w).attr('height', h)
        .attr('fill', darkMode ? '#1e1e2e' : '#f8fafc').attr('rx', 8)
    }

    const g = svg.append('g')

    // === 连线分组 ===
    const linkG = g.append('g').attr('class', 'links')
    // === 节点分组 ===
    const nodeG = g.append('g').attr('class', 'nodes')

    // === 缩放 ===
    const zoom = d3Zoom().scaleExtent([0.05, 8])
      .on('zoom', (event) => { 
        g.attr('transform', event.transform); 
        transformRef.current = event.transform; 
        updateMinimapViewport() 
      })
    
    svg.call(zoom)
    console.log('[D3] zoom 已绑定到 SVG, zoom行为:', !!zoom)
    if (animating) {
      svg.call(zoom.transform, zoomIdentity.translate(w / 2, h / 2).scale(0.6).translate(-w / 2, -h / 2))
      transformRef.current = zoomIdentity.translate(w / 2, h / 2).scale(0.6).translate(-w / 2, -h / 2)
    }

    // === 过滤隐藏节点 ===
    const visibleNodes = safeNodes.filter(n => !hiddenNodes.includes(n.id))
    const nodeIdSet = new Set(visibleNodes.map(n => n.id))
    const visibleLinks = safeLinks.filter(l => {
      const s = typeof l.source === 'object' ? l.source.id : l.source
      const t = typeof l.target === 'object' ? l.target.id : l.target
      return nodeIdSet.has(s) && nodeIdSet.has(t)
    })

    // === 预计算节点度数（性能优化）===
    const degreeMap = new Map();
    visibleLinks.forEach(l => {
      const s = typeof l.source === 'object' ? l.source.id : l.source;
      const t = typeof l.target === 'object' ? l.target.id : l.target;
      degreeMap.set(s, (degreeMap.get(s) || 0) + 1);
      degreeMap.set(t, (degreeMap.get(t) || 0) + 1);
    });

    // === 深拷贝 + 圆形预布局初始化（防止重叠根因）===
    const cx = w / 2, cy = h / 2, initRadius = Math.min(w, h) * 0.35
    const graphNodes = visibleNodes.map((n, i) => { 
      const angle = (2 * Math.PI * i) / visibleNodes.length
      return { 
        ...n, 
        degree: (degreeMap.get(n.id) || 0),
        x: n.fx || cx + initRadius * Math.cos(angle), // 强制圆形分布初始化
        y: n.fy || cy + initRadius * Math.sin(angle),
      }
    })
    const graphLinks = visibleLinks.map(l => ({
      source: typeof l.source === 'object' ? l.source.id : l.source,
      target: typeof l.target === 'object' ? l.target.id : l.target,
      label: l.label || '', strength: l.strength || 1,
    }))

    // === 搜索匹配 ===
    const query = searchQuery.toLowerCase().trim()
    const matchingIds = query ? new Set(graphNodes.filter(n => n.label.toLowerCase().includes(query)).map(n => n.id)) : null

    // === 路径高亮 ===
    let pathNodeIds = null; let pathEdgeKeys = null
    if (pathStartId && pathEndId && nodeIdSet.has(pathStartId) && nodeIdSet.has(pathEndId)) {
      const path = findShortestPath(graphNodes, graphLinks, pathStartId, pathEndId)
      if (path) { pathNodeIds = new Set(path); pathEdgeKeys = new Set(); for (let i = 0; i < path.length - 1; i++) { pathEdgeKeys.add(`${path[i]}->${path[i + 1]}`); pathEdgeKeys.add(`${path[i + 1]}->${path[i]}`) } }
    }

    // === 力仿真（彻底修复重叠）===
    // 原理：节点已在圆形上初始化（见上方），力仿真只做微调
    const isLargeGraph = graphNodes.length > 50
    const isHugeGraph = graphNodes.length > 100
    const sim = forceSimulation(graphNodes)
      .alpha(0.8)           // 适中初始能量
      .alphaDecay(isHugeGraph ? 0.08 : isLargeGraph ? 0.05 : 0.03)     // 根据图形大小调整衰减
      .alphaMin(0.005)      // 统一停止阈值
      .velocityDecay(0.2)   // 适度阻尼
      .force('link', forceLink(graphLinks).id(d => d.id)
        .distance(forceParams.linkDistance || 100))
      .force('charge', forceManyBody()
        .strength(forceParams.charge || -1000))
      .force('center', forceCenter(cx, cy)
        .strength(0.03))    // 非常弱的中心力
      .force('collision', forceCollide()
        .radius(d => Math.max(forceParams.collisionRadius || (isLargeGraph ? 20 : 25), 12 + (d.label || '').length * 1.2))
        .iterations(isLargeGraph ? 1 : 3))
    simRef.current = sim

    console.log('[D3] 力仿真启动:', graphNodes.length, '节点,', graphLinks.length, '连线, 容器:', w, 'x', h)

    sim.on('end', () => {
      console.log('[D3] 力仿真自然结束')
      // 不把 simRef.current 置空，允许拖拽时通过 sim.alpha().restart() 重启
    })

    // === 应用锁定（功能23）===
    const lockedSet = new Set(lockedNodes)
    graphNodes.forEach(n => { if (lockedSet.has(n.id)) { n.fx = n.x || w / 2; n.fy = n.y || h / 2 } })

    // === 布局模式 ===
    let useForceSim = true
    if (layoutMode === 'radial') {
      const cx = w / 2, cy = h / 2, radius = Math.min(w, h) / 2.5
      graphNodes.forEach((n, i) => { const angle = (2 * Math.PI * i) / graphNodes.length; n.fx = n.x = cx + radius * Math.cos(angle); n.fy = n.y = cy + radius * Math.sin(angle) })
      sim.stop(); useForceSim = false
    } else if (layoutMode === 'hierarchical') {
      const levels = {}; graphNodes.forEach(n => { levels[n.group] = (levels[n.group] || 0) + 1 })
      const sortedGroups = Object.keys(levels).sort()
      sortedGroups.forEach((g, gi) => {
        const groupNodes = graphNodes.filter(n => String(n.group) === g); const y = 80 + (h - 160) * (gi / (sortedGroups.length - 1 || 1))
        groupNodes.forEach((n, ni) => { n.fx = n.x = 100 + (w - 200) * ((ni + 1) / (groupNodes.length + 1)); n.fy = n.y = y })
      })
      sim.stop(); useForceSim = false
    } else if (layoutMode === 'timeline') {
      // 功能31：时间线视图
      graphNodes.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
      graphNodes.forEach((n, i) => { n.fx = n.x = 80 + (w - 160) * (i / Math.max(1, graphNodes.length - 1)); n.fy = n.y = h / 2 })
      sim.stop(); useForceSim = false
    } else if (layoutMode === 'grid') {
      const cols = Math.ceil(Math.sqrt(graphNodes.length))
      graphNodes.forEach((n, i) => { n.fx = n.x = 80 + (w - 160) * ((i % cols) / Math.max(1, cols - 1)); n.fy = n.y = 80 + (h - 160) * (Math.floor(i / cols) / Math.max(1, Math.ceil(graphNodes.length / cols) - 1)) })
      sim.stop(); useForceSim = false
    } else if (layoutMode === 'concentric') {
      const groups = {}; graphNodes.forEach(n => { if (!groups[n.group]) groups[n.group] = []; groups[n.group].push(n) })
      const gKeys = Object.keys(groups); const maxR = Math.min(w, h) / 2.5
      gKeys.forEach((gKey, gi) => {
        const radius = 40 + (maxR - 40) * (gi / Math.max(1, gKeys.length - 1))
        const gNodes = groups[parseInt(gKey)]; gNodes.forEach((n, ni) => { const angle = (2 * Math.PI * ni) / gNodes.length; n.fx = n.x = w / 2 + radius * Math.cos(angle); n.fy = n.y = h / 2 + radius * Math.sin(angle) })
      })
      sim.stop(); useForceSim = false
    }

    // === 节点半径 ===
    const maxDegree = Math.max(...graphNodes.map(n => n.degree), 1)
    // T28: 构建掌握度颜色 Map（用于 getNodeColor 和动态半径）
    const masteryColorsMap = {}
    masteryColors.forEach(mc => { masteryColorsMap[mc.id] = mc })

    // Phase 1: 节点半径跟随 P(L) 动态缩放 + 基础尺寸
    const nodeRadius = d => {
      const mc = masteryColorsMap?.[d.id]
      const mastery = mc?.mastery ?? 0
      // 有掌握度数据 → P(L) 动态缩放 8~28px
      if (mastery > 0) {
        const base = 8 + mastery * 20
        return Math.min(base, cardMode ? 30 : 28)
      }
      // 无掌握度数据 → 回退原公式
      const base = cardMode ? 22 : (d.label?.length > 3 ? 15 : 13)
      const scale = 1 + (d.degree / maxDegree) * 0.8
      return Math.min(base * scale, cardMode ? 30 : 22)
    }

    // === Phase 1: 掌握度光晕滤镜 ===
    const defs = svg.select('defs').empty()
      ? svg.append('defs')
      : svg.select('defs')
    defs.html('')  // 清空旧定义
    const glowFilter = defs.append('filter')
      .attr('id', 'mastery-glow')
      .attr('x', '-50%').attr('y', '-50%')
      .attr('width', '200%').attr('height', '200%')
    glowFilter.append('feGaussianBlur')
      .attr('stdDeviation', '3')
      .attr('result', 'blur')
    glowFilter.append('feMerge')
      .selectAll('feMergeNode')
      .data(['blur', 'SourceGraphic'])
      .enter().append('feMergeNode')
      .attr('in', d => d)

    // === 箭头定义（功能22）===
    if (showArrows) {
      svg.append('defs').append('marker')
        .attr('id', 'arrowhead').attr('viewBox', '0 -5 10 10').attr('refX', 28).attr('refY', 0)
        .attr('markerWidth', 8).attr('markerHeight', 8).attr('orient', 'auto')
        .append('path').attr('d', 'M0,-5L10,0L0,5').attr('fill', darkMode ? '#6b7280' : '#94a3b8')
    }

    // === 连线（功能70：边颜色映射 + 功能71：边粗细映射）===
    const getEdgeColor = (d) => {
      const s = typeof d.source === 'object' ? d.source.id : d.source
      const t = typeof d.target === 'object' ? d.target.id : d.target
      if (pathEdgeKeys && pathEdgeKeys.has(`${s}->${t}`)) return '#f59e0b'
      
      if (edgeColorMode === 'byType' && d.label) {
        const typeColors = { '包含': '#4F46E5', '子类': '#0EA5E9', '定理': '#F59E0B', '相关': '#10B981', '应用': '#EF4444', '进阶': '#8B5CF6' }
        return typeColors[d.label] || (darkMode ? '#6b7280' : '#94a3b8')
      }
      if (edgeColorMode === 'byStrength') {
        const strength = d.strength || 1
        if (strength >= 3) return '#EF4444'  // 红色 = 强
        if (strength >= 2) return '#F59E0B'  // 黄色 = 中
        return '#10B981'  // 绿色 = 弱
      }
      return darkMode ? '#4b5563' : '#cbd5e1'
    }

    const getEdgeWidth = (d) => {
      if (edgeWidthMode === 'byStrength') {
        return 1 + (d.strength || 1) * 2.5
      }
      return 1 + (d.strength || 1) * 1.5
    }

    // === 连线数据绑定 ===
    const linkSelection = linkG.selectAll('.link-path')
      .data(graphLinks)
      .enter()
      .append('g')
      .attr('class', 'link-path')

    const linkLines = linkSelection.append('path')
      .attr('d', () => `M0,0L0,0`)
      .attr('fill', 'none')
      .attr('stroke', d => getEdgeColor(d))
      .attr('stroke-width', d => getEdgeWidth(d))
      .attr('stroke-opacity', 0.5)
      .attr('marker-end', showArrows ? 'url(#arrowhead)' : null)
      .attr('stroke-dasharray', d => (pathEdgeKeys && d.label) ? '6,3' : 'none')

    // 连线标签
    const edgeLabels = linkSelection.filter(l => l.label).append('text')
      .text(d => d.label)
      .attr('font-size', '10px').attr('fill', darkMode ? '#9ca3af' : '#94a3b8')
      .attr('text-anchor', 'middle').attr('dy', -5).attr('pointer-events', 'none')

    // === 节点数据绑定（功能67：形状自定义 + 功能69：标签位置）===
    const nodeSelection = nodeG.selectAll('.node-group')
      .data(graphNodes)
      .enter()
      .append('g')
      .attr('class', 'node-group')

    // 形状路径生成器
    const shapePath = (d, shape) => {
      const r = nodeRadius(d)
      if (shape === 'square') return `-${r},-${r} ${r},-${r} ${r},${r} -${r},${r} Z`
      if (shape === 'diamond') { const rx = r * 1.2, ry = r * 0.8; return `0,-${ry} ${rx},0 0,${ry} -${rx},0 Z` }
      if (shape === 'star') {
        const innerR = r * 0.5, points = 5, path = []
        for (let i = 0; i < points * 2; i++) { const angle = (i * Math.PI) / points - Math.PI / 2; const rr = i % 2 === 0 ? r : innerR; path.push(`${rr * Math.cos(angle)},${rr * Math.sin(angle)}`) }
        return path.join(' ') + ' Z'
      }
      return null // circle 用 <circle>
    }

    // 节点形状
    if (cardMode) {
      // 卡片模式保持不变
      nodeSelection.append('rect')
        .attr('class', 'node-shape')
        .attr('x', d => -nodeRadius(d)).attr('y', d => -nodeRadius(d) * 0.8)
        .attr('width', d => nodeRadius(d) * 2).attr('height', d => nodeRadius(d) * 1.6)
        .attr('rx', 10)
        .attr('fill', d => getNodeColor(d.id, d.group, masteryColorsMap)).attr('stroke', darkMode ? '#374151' : '#fff')
        .attr('stroke-width', 2).attr('filter', 'drop-shadow(0 3px 6px rgba(0,0,0,0.2))')
      nodeSelection.append('text').attr('class', 'card-title').text(d => groupIcons[d.group] || groupIcons[4]).attr('text-anchor', 'middle').attr('dy', -8).attr('font-size', '14px').attr('fill', '#fff').attr('opacity', 0.65).attr('pointer-events', 'none')
      nodeSelection.append('text').attr('class', 'card-label').text(d => d.label?.length > 6 ? d.label.slice(0, 6) + '..' : (d.label || '')).attr('text-anchor', 'middle').attr('dy', 14).attr('font-size', '11px').attr('fill', '#fff').attr('font-weight', '600').attr('pointer-events', 'none')
    } else if (nodeShape === 'circle') {
      // 圆圈
      nodeSelection.append('circle').attr('class', 'node-shape').attr('r', nodeRadius)
        .attr('fill', d => hexToRgba(getNodeColor(d.id, d.group, masteryColorsMap)))
        .attr('stroke', darkMode ? '#374151' : '#fff').attr('stroke-width', 2.5)
        .attr('filter', d => {
          const mc = masteryColorsMap?.[d.id]
          return mc?.mastery >= 0.85 ? 'url(#mastery-glow)' : 'drop-shadow(0 2px 4px rgba(0,0,0,0.15))'
        })
    } else {
      // 方形/菱形/星形：用 SVG path
      nodeSelection.append('path').attr('class', 'node-shape')
        .attr('d', d => shapePath(d, nodeShape))
        .attr('fill', d => hexToRgba(getNodeColor(d.id, d.group, masteryColorsMap)))
        .attr('stroke', darkMode ? '#374151' : '#fff').attr('stroke-width', 2.5)
        .attr('filter', d => {
          const mc = masteryColorsMap?.[d.id]
          return mc?.mastery >= 0.85 ? 'url(#mastery-glow)' : 'drop-shadow(0 2px 4px rgba(0,0,0,0.15))'
        })
    }

    // 光晕（用于悬停高亮和路径脉冲动画）
    nodeSelection.append("circle").attr("class", "node-halo")
      .attr("r", d => nodeRadius(d) + 6)
      .attr("fill", "none")
      .attr("stroke", d => getNodeColor(d.id, d.group, masteryColorsMap))
      .attr("stroke-width", 2)
      .attr("stroke-opacity", 0)

    // 图标（非卡片模式）
    if (!cardMode) {
      nodeSelection.append('text').attr('class', 'node-icon').text(d => groupIcons[d.group] || groupIcons[4])
        .attr('text-anchor', 'middle').attr('dy', d => nodeShape === 'star' ? 4 : (nodeShape === 'diamond' ? 4 : -(nodeRadius(d) + 2)))
        .attr('font-size', '9px').attr('opacity', 0.6).attr('pointer-events', 'none')
    }

    // 标签（功能69：位置调整）
    const labelY = (d) => {
      if (labelPosition === 'top') return -(nodeRadius(d) + 16)
      if (labelPosition === 'center') return cardMode ? 0 : 0
      return cardMode ? (nodeRadius(d) * 1.6 + 16) : (nodeRadius(d) + 14)
    }
    const labelAnchor = labelPosition === 'center' ? 'middle' : 'middle'
    nodeSelection.append('text').attr('class', 'node-label').text(d => d.label?.length > 6 ? d.label.slice(0, 6) + '..' : (d.label || ''))
      .attr('text-anchor', labelAnchor).attr('dy', d => typeof labelY(d) === 'number' ? labelY(d) : labelY(d))
      .attr('fill', cardMode ? '#fff' : (labelPosition === 'center' ? '#fff' : (darkMode ? '#e5e7eb' : '#374151')))
      .attr('font-size', d => d.label?.length > 3 ? '10px' : '12px').attr('font-weight', '600').attr('pointer-events', 'none')
      .attr('y', () => labelPosition === 'center' ? 0 : undefined)

    // 度数徽章
    nodeSelection.append('circle').attr('class', 'degree-badge')
      .attr('r', 6).attr('cx', d => nodeRadius(d) - 2).attr('cy', d => -nodeRadius(d) + 2)
      .attr('fill', darkMode ? '#374151' : '#fff').attr('stroke', d => getNodeColor(d.id, d.group, masteryColorsMap))
      .attr('stroke-width', 1.5).attr('opacity', d => d.degree > 0 ? 1 : 0)
    nodeSelection.append('text').attr('class', 'degree-text').text(d => d.degree)
      .attr('x', d => nodeRadius(d) - 2).attr('y', d => -nodeRadius(d) + 2)
      .attr('text-anchor', 'middle').attr('dy', '0.35em').attr('font-size', '7px')
      .attr('font-weight', '700').attr('fill', d => getNodeColor(d.id, d.group, masteryColorsMap))
      .attr('opacity', d => d.degree > 0 ? 1 : 0).attr('pointer-events', 'none')

    // T19: 节点学习状态标记
    const statusConfig = {
      mastered: { fill: '#22c55e', label: '已掌握' },
      reviewing: { fill: '#3b82f6', label: '复习中' },
      new: { fill: '#9ca3af', label: '未学习' },
    }
    nodeSelection.filter(d => nodeStatusMap[d.id])
      .append('circle').attr('class', 'status-badge')
      .attr('r', 5).attr('cx', d => -(nodeRadius(d) - 2)).attr('cy', d => -(nodeRadius(d) - 2))
      .attr('fill', d => (statusConfig[nodeStatusMap[d.id]] || statusConfig.new).fill)
      .attr('stroke', darkMode ? '#374151' : '#fff').attr('stroke-width', 1.5)
    nodeSelection.filter(d => nodeStatusMap[d.id] === 'mastered')
      .append('text').attr('class', 'status-icon').text('✓')
      .attr('x', d => -(nodeRadius(d) - 2)).attr('y', d => -(nodeRadius(d) - 2))
      .attr('text-anchor', 'middle').attr('dy', '0.35em').attr('font-size', '7px')
      .attr('font-weight', '700').attr('fill', '#fff').attr('pointer-events', 'none')
    nodeSelection.filter(d => nodeStatusMap[d.id] === 'reviewing')
      .append('text').attr('class', 'status-icon').text('↻')
      .attr('x', d => -(nodeRadius(d) - 2)).attr('y', d => -(nodeRadius(d) - 2))
      .attr('text-anchor', 'middle').attr('dy', '0.35em').attr('font-size', '7px')
      .attr('font-weight', '700').attr('fill', '#fff').attr('pointer-events', 'none')

    // === 拖拽（简化版：最标准D3 drag API）===
    console.log('[D3] 绑定拖拽行为到', nodeSelection.size(), '个节点')
    
    const drag = d3Drag()
      .on('start', function(event, d) {
        console.log('[D3] 拖拽开始:', d.id)
        
        if (dragCreateMode) {
          if (onNodeDragCreate) onNodeDragCreate(d, true)
          return
        }
        
        // 重启力仿真
        if (layoutMode === 'force') {
          try { 
            sim.alphaTarget(0.1).alpha(0.3).restart()
          } catch(e) {
            console.warn('[D3] 重启仿真失败:', e)
          }
        }
        
        // 固定当前位置
        d.fx = d.x
        d.fy = d.y
        
        // 改变光标（用 this 或 event.target）
        select(this).style('cursor', 'grabbing')
      })
      .on('drag', function(event, d) {
        if (dragCreateMode) return
        if (lockedSet.has(d.id)) return
        
        // 更新位置
        d.fx = event.x
        d.fy = event.y
      })
      .on('end', function(event, d) {
        console.log('[D3] 拖拽结束:', d.id)
        
        if (dragCreateMode) {
          if (onNodeDragCreate) onNodeDragCreate(d, false)
          return
        }
        
        // 让仿真自然停止
        if (layoutMode === 'force') {
          try { 
            sim.alphaTarget(0)  // 释放节点后，让仿真自然冷却
            sim.alpha(0.2).restart()  // 重启仿真，让它自然冷却到停止
          } catch { /* 拖拽/缩放绑定失败不应打断已渲染的图形 */ }
        }
        
        // 释放节点（力导向模式）
        if (layoutMode === 'force' && !lockedSet.has(d.id)) {
          d.fx = null
          d.fy = null
        }
        
        // 恢复光标
        select(this).style('cursor', 'grab')
      })
    
    nodeSelection.call(drag)
    
    // 确保节点可以接收鼠标事件
    nodeSelection.style('pointer-events', 'all').style('cursor', 'grab')
    console.log('[D3] 拖拽绑定完成')

    // === 立即设置初始位置（关键修复：不等待仿真Tick）===
    const initPathGen = connectionStyle === 'bezier' ? bezierPath : straightPath
    nodeSelection.attr('transform', d => `translate(${d.x}, ${d.y})`)
    linkLines.attr('d', d => initPathGen(d.source, d.target))
    
    console.log('[D3] 初始位置已设置, 首节点:', graphNodes[0]?.id, 
      'pos(', graphNodes[0]?.x?.toFixed(0), ',', graphNodes[0]?.y?.toFixed(0), ')',
      '容器(', w, ',', h, ')')

    // === 悬停高亮 ===
    nodeSelection.on('mouseenter', (event, d) => {
      if (lassoActive) return
      hoveredNodeRef.current = d; const connectedIds = new Set([d.id])
      graphLinks.forEach(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; if (s === d.id) connectedIds.add(t); if (t === d.id) connectedIds.add(s) })
      nodeSelection.selectAll('.node-shape,.card-title,.card-label,.node-icon,.node-label,.degree-badge,.degree-text').transition().duration(200).attr('opacity', nd => connectedIds.has(nd.id) ? 1 : 0.15)
      linkLines.transition().duration(200).attr('stroke-opacity', ld => { const s = typeof ld.source === 'object' ? ld.source.id : ld.source; const t = typeof ld.target === 'object' ? ld.target.id : ld.target; return (s === d.id || t === d.id) ? 0.9 : 0.05 }).attr('stroke-width', ld => { const s = typeof ld.source === 'object' ? ld.source.id : ld.source; const t = typeof ld.target === 'object' ? ld.target.id : ld.target; return (s === d.id || t === d.id) ? (2 + (ld.strength || 1) * 2) : 0.5 })
      nodeSelection.selectAll('.node-halo').transition().duration(200).attr('stroke-opacity', nd => nd.id === d.id ? 0.6 : 0)
      nodeSelection.filter(nd => nd.id === d.id).raise()
    })
    nodeSelection.on('mouseleave', () => {
      if (lassoActive) return
      hoveredNodeRef.current = null
      nodeSelection.selectAll('.node-shape,.card-title,.card-label,.node-icon,.node-label,.degree-badge,.degree-text').transition().duration(300).attr('opacity', 1)
      linkLines.transition().duration(300).attr('stroke-opacity', 0.5).attr('stroke-width', d => getEdgeWidth(d))
      nodeSelection.selectAll('.node-halo').transition().duration(300).attr('stroke-opacity', 0)
    })

    // === 点击 ===
    nodeSelection.on('click', (event, d) => {
      event.stopPropagation()
      setSelectedNode(d); if (onNodeClick) onNodeClick(d)
    })

    // === 双击聚焦 ===
    nodeSelection.on('dblclick.zoom', (event, d) => {
      event.stopPropagation()
      svg.transition().duration(300).call(zoom.transform, zoomIdentity.translate(w / 2 - d.x * 1.5, h / 2 - d.y * 1.5).scale(1.5))
      const isSame = focusNodeRef.current?.id === d.id;
      focusNodeRef.current = isSame ? null : d;
      if (onNodeDoubleClick) onNodeDoubleClick(d);
      
      // 高亮相连节点和边
      if (!isSame) {
        const connectedIds = new Set();
        graphLinks.forEach(l => {
          const s = typeof l.source === 'object' ? l.source.id : l.source;
          const t = typeof l.target === 'object' ? l.target.id : l.target;
          if (s === d.id) connectedIds.add(t);
          if (t === d.id) connectedIds.add(s);
        });
        nodeSelection.selectAll('.node-shape,.node-icon,.node-label,.degree-badge,.degree-text')
          .transition().duration(300)
          .attr('opacity', (nd) => (nd.id === d.id || connectedIds.has(nd.id)) ? 1 : 0.15);
        linkLines.transition().duration(300)
          .attr('stroke-opacity', ld => {
            const s = typeof ld.source === 'object' ? ld.source.id : ld.source;
            const t = typeof ld.target === 'object' ? ld.target.id : ld.target;
            return (s === d.id || t === d.id) ? 0.9 : 0.05;
          });
      }
    })

    // === 右键菜单 ===
    nodeSelection.on('contextmenu', (event, d) => { event.preventDefault(); setSelectedNode(d); if (onContextMenu) onContextMenu(d, event.clientX, event.clientY) })

    // === 搜索过滤 ===
    if (matchingIds) {
      nodeSelection.selectAll('.node-shape').attr('opacity', nd => matchingIds.has(nd.id) ? 1 : 0.12)
      nodeSelection.selectAll('.node-icon,.node-label,.card-title,.card-label,.degree-badge,.degree-text').attr('opacity', nd => matchingIds.has(nd.id) ? 1 : 0.08)
      linkLines.attr('stroke-opacity', ld => { const s = typeof ld.source === 'object' ? ld.source.id : ld.source; const t = typeof ld.target === 'object' ? ld.target.id : ld.target; return (matchingIds.has(s) || matchingIds.has(t)) ? 0.5 : 0.03 })
    }

    // === 入场动画 ===
    if (animating) {
      nodeSelection.attr('opacity', 0).transition().duration(800).delay((d, i) => i * 50).attr('opacity', 1)
      linkLines.attr('stroke-opacity', 0).transition().duration(800).delay(400).attr('stroke-opacity', 0.5)
    }

    // === 脉冲动画（功能29：路径高亮闪烁）===
    let pulseRef = null
    if (pathEdgeKeys && pathEdgeKeys.size > 0) {
      const pulseNodes = nodeSelection.filter(nd => pathNodeIds && pathNodeIds.has(nd.id))
      pulseRef = { current: true } // 跟踪动画状态
      const pulse = () => {
        if (!pulseRef.current) return // 组件卸载时停止
        pulseNodes.selectAll('.node-halo')
          .transition().duration(600).attr('stroke-opacity', 0.8).attr('r', d => nodeRadius(d) + 8)
          .transition().duration(600).attr('stroke-opacity', 0.2).attr('r', d => nodeRadius(d) + 6)
          .on('end', () => { if (pulseRef.current) pulse() })
      }
      pulse()
    }

    // === Tick：每次模拟步进重绘连线与节点 ===
    const pathGen = connectionStyle === 'bezier' ? bezierPath : straightPath
    
    const tickHandler = () => {
      linkLines.attr('d', d => pathGen(d.source, d.target))
      edgeLabels.attr('x', d => (d.source.x + d.target.x) / 2).attr('y', d => (d.source.y + d.target.y) / 2)
      nodeSelection.attr('transform', d => `translate(${d.x}, ${d.y})`)
    }
    sim.on('tick', tickHandler)

    // 对于非力导向布局，手动触发一次渲染（sim 已停止）
    if (!useForceSim) {
      tickHandler()
    }

    // === 标注渲染（功能50）===
    if (annotations.length > 0) {
      const annG = g.append('g').attr('class', 'annotations')
      annotations.forEach(ann => {
        const node = graphNodes.find(n => n.id === ann.nodeId)
        if (!node) return
        annG.append('circle').attr('cx', (node.x || 0) + (ann.offsetX || 30)).attr('cy', (node.y || 0) + (ann.offsetY || -30))
          .attr('r', 6).attr('fill', ann.color || '#f59e0b').attr('stroke', '#fff').attr('stroke-width', 2)
          .attr('cursor', 'pointer').on('click', () => { if (onAnnotationSelect) onAnnotationSelect(ann) })
        annG.append('text').attr('x', (node.x || 0) + (ann.offsetX || 30) + 10).attr('y', (node.y || 0) + (ann.offsetY || -30) + 4)
          .text(ann.text?.length > 12 ? ann.text.slice(0, 12) + '..' : (ann.text || ''))
          .attr('font-size', '10px').attr('fill', darkMode ? '#fbbf24' : '#d97706').attr('font-weight', '500')
          .attr('cursor', 'pointer').on('click', () => { if (onAnnotationSelect) onAnnotationSelect(ann) })
      })
    }

    // === 框选（功能24）===
    let lassoStart = null
    const lassoLayer = g.append('g').attr('class', 'lasso-layer')
    const lassoRect = lassoLayer.append('rect').attr('fill', 'rgba(99,102,241,0.1)').attr('stroke', '#6366f1').attr('stroke-width', 1).attr('stroke-dasharray', '4,4').attr('opacity', 0)

    svg.on('mousedown.lasso', (event) => {
      if (event.shiftKey) {
        setLassoActive(true)
        const [x, y] = pointer(event, g.node())
        lassoStart = [x, y]
        lassoRect.attr('x', x).attr('y', y).attr('width', 0).attr('height', 0).attr('opacity', 1)
      }
    })
    svg.on('mousemove.lasso', (event) => {
      if (!lassoActive || !lassoStart) return
      const [x, y] = pointer(event, g.node())
      lassoRect.attr('x', Math.min(lassoStart[0], x)).attr('y', Math.min(lassoStart[1], y))
        .attr('width', Math.abs(x - lassoStart[0])).attr('height', Math.abs(y - lassoStart[1]))
    })
    svg.on('mouseup.lasso', () => {
      if (!lassoActive) return
      setLassoActive(false); lassoRect.attr('opacity', 0)
      const x0 = parseFloat(lassoRect.attr('x')); const y0 = parseFloat(lassoRect.attr('y'))
      const x1 = x0 + parseFloat(lassoRect.attr('width')); const y1 = y0 + parseFloat(lassoRect.attr('height'))
      const selected = graphNodes.filter(nd => nd.x >= x0 && nd.x <= x1 && nd.y >= y0 && nd.y <= y1)
      lassoRef.current = selected
      if (selected.length > 0) {
        nodeSelection.selectAll('.node-shape').attr('stroke', nd => selected.some(s => s.id === nd.id) ? '#6366f1' : (darkMode ? '#374151' : '#fff')).attr('stroke-width', nd => selected.some(s => s.id === nd.id) ? 3 : 2.5)
        if (selected.length === 1) setSelectedNode(selected[0])
      }
    })

    // 点击空白
    svg.on('click', (event) => { if (event.target === svg.node() || event.target.tagName === 'RECT' || event.target.tagName === 'rect') { setSelectedNode(null); focusNodeRef.current = null } })
    svg.on('contextmenu', (event) => {
      if (event.target === svg.node() || event.target.tagName === 'RECT') { event.preventDefault(); if (onContextMenu) onContextMenu(null, event.clientX, event.clientY) }
    })

    return () => { 
      if (pulseRef) pulseRef.current = false
      if (simRef.current) simRef.current.stop() 
    }
    } catch (err) {
      console.error('[D3KnowledgeGraph] 渲染崩溃:', err)
      setRenderError(err)
    }
  }, [nodes, links, dimensions, darkMode, searchQuery, layoutMode, pathStartId, pathEndId, animating, connectionStyle, showArrows, lockedNodes, hiddenNodes, cardMode, showGrid, annotations, dragCreateMode, nodeShape, labelPosition, edgeColorMode, edgeWidthMode, forceParams?.charge, forceParams?.linkDistance, forceParams?.collisionRadius, masteryColors])

  // === 迷你地图 ===
  const updateMinimapViewport = useCallback(() => {
    if (!minimapRef.current || !nodes) return
    const minimap = select(minimapRef.current); minimap.selectAll('*').remove()
    const mw = 150; const mh = 120; const pad = 10
    const visibleNodes = nodes.filter(n => !hiddenNodes.includes(n.id))
    const xs = visibleNodes.map(n => n.x || 0).filter(x => !isNaN(x))
    const ys = visibleNodes.map(n => n.y || 0).filter(y => !isNaN(y))
    if (!xs.length) return
    const xMin = Math.min(...xs); const xMax = Math.max(...xs); const yMin = Math.min(...ys); const yMax = Math.max(...ys)
    const xScale = scaleLinear().domain([xMin - 50, xMax + 50]).range([pad, mw - pad])
    const yScale = scaleLinear().domain([yMin - 50, yMax + 50]).range([pad, mh - pad])
    minimap.append('rect').attr('width', mw).attr('height', mh).attr('fill', darkMode ? '#111827' : '#fff').attr('rx', 6).attr('stroke', darkMode ? '#374151' : '#e5e7eb')
    const vLinks = links.filter(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; return !hiddenNodes.includes(s) && !hiddenNodes.includes(t) })
    minimap.selectAll('line').data(vLinks).enter().append('line').attr('stroke', darkMode ? '#4b5563' : '#e5e7eb').attr('stroke-width', 0.5)
      .attr('x1', d => xScale(typeof d.source === 'object' ? d.source.x : 0)).attr('y1', d => yScale(typeof d.source === 'object' ? d.source.y : 0))
      .attr('x2', d => xScale(typeof d.target === 'object' ? d.target.x : 0)).attr('y2', d => yScale(typeof d.target === 'object' ? d.target.y : 0))
    minimap.selectAll('circle').data(visibleNodes).enter().append('circle').attr('cx', d => xScale(d.x || 0)).attr('cy', d => yScale(d.y || 0)).attr('r', 2.5).attr('fill', d => getNodeColor(d.id, d.group, masteryColors.reduce((m, mc) => { m[mc.id] = mc; return m }, {})))
    const t = transformRef.current; const vx = -t.x / t.k; const vy = -t.y / t.k; const vw = dimensions.w / t.k; const vh = dimensions.h / t.k
    minimap.append('rect').attr('x', xScale(vx)).attr('y', yScale(vy)).attr('width', xScale(vx + vw) - xScale(vx)).attr('height', yScale(vy + vh) - yScale(vy)).attr('fill', 'none').attr('stroke', '#6366f1').attr('stroke-width', 1.5).attr('rx', 2)
  }, [nodes, links, dimensions, darkMode, hiddenNodes])
  useEffect(() => { updateMinimapViewport() }, [updateMinimapViewport])

  // === 导出 ===
  const handleExportPNG = useCallback(() => {
    const svgEl = svgRef.current; if (!svgEl) return
    const serializer = new XMLSerializer(); const svgStr = serializer.serializeToString(svgEl)
    const canvas = document.createElement('canvas'); canvas.width = dimensions.w * 2; canvas.height = dimensions.h * 2
    const ctx = canvas.getContext('2d'); const img = new Image()
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }); const url = URL.createObjectURL(blob)
    img.onload = () => { ctx.fillStyle = darkMode ? '#1e1e2e' : '#f8fafc'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height); URL.revokeObjectURL(url); const a = document.createElement('a'); a.download = `知识图谱_${new Date().toISOString().slice(0, 10)}.png`; a.href = canvas.toDataURL('image/png'); a.click() }
    img.src = url
  }, [dimensions, darkMode])
  const handleExportSVG = useCallback(() => {
    const svgEl = svgRef.current; if (!svgEl) return
    const serializer = new XMLSerializer(); const svgStr = serializer.serializeToString(svgEl)
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }); const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.download = `知识图谱_${new Date().toISOString().slice(0, 10)}.svg`; a.href = url; a.click(); URL.revokeObjectURL(url)
  }, [])

  // === 自动适应画布（功能25）===
  const handleFitToView = useCallback(() => {
    if (!svgRef.current || !nodes.length) return
    const svg = select(svgRef.current); const { w, h } = dimensions
    const visibleNodes = nodes.filter(n => !hiddenNodes.includes(n.id))
    if (!visibleNodes.length) return
    const xs = visibleNodes.map(n => n.x || 0); const ys = visibleNodes.map(n => n.y || 0)
    const xMin = Math.min(...xs); const xMax = Math.max(...xs); const yMin = Math.min(...ys); const yMax = Math.max(...ys)
    const dx = xMax - xMin || 1; const dy = yMax - yMin || 1
    const scale = Math.min((w - 100) / dx, (h - 100) / dy, 2)
    const centerX = (xMin + xMax) / 2; const centerY = (yMin + yMax) / 2
    const zoom = d3Zoom().scaleExtent([0.05, 8])
    svg.transition().duration(500).call(zoom.transform, zoomIdentity.translate(w / 2 - centerX * scale, h / 2 - centerY * scale).scale(scale))
  }, [nodes, dimensions, hiddenNodes])

  // 选中节点信息
  const nodeDegree = selectedNode ? getNodeDegree(selectedNode.id, links) : 0
  const connectedNodes = selectedNode ? [...new Set(links.filter(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; return s === selectedNode.id || t === selectedNode.id }).map(l => { const s = typeof l.source === 'object' ? l.source.id : l.source; const t = typeof l.target === 'object' ? l.target.id : l.target; return s === selectedNode.id ? t : s }))] : []

  // === 渲染错误显示 ===
  if (renderError) {
    return (
      <div className={`p-6 m-4 rounded-xl border ${darkMode ? 'bg-red-900/20 border-red-800 text-red-300' : 'bg-red-50 border-red-200 text-red-700'}`}>
        <div className="text-lg font-bold mb-2">⚠️ 知识图谱渲染失败</div>
        <div className="font-mono text-sm mb-3">{renderError.message || String(renderError)}</div>
        <div className="text-xs opacity-70">请检查浏览器控制台 (F12) 获取完整堆栈</div>
        <button onClick={() => setRenderError(null)} className={`mt-3 px-3 py-1 text-xs rounded ${darkMode ? 'bg-red-800 hover:bg-red-700' : 'bg-red-100 hover:bg-red-200'}`}>
          重试
        </button>
      </div>
    )
  }

  return (
    <div ref={containerRef} className="w-full relative" style={{ minHeight: dimensions.h }}>
      <div className={`flex items-center gap-2 mb-3 px-2 py-2 rounded-lg ${darkMode ? 'bg-gray-800/50' : 'bg-white/80'} backdrop-blur border ${darkMode ? 'border-gray-700' : 'border-gray-200'}`}>
        <div className="flex items-center gap-1.5">
          <svg className="w-4 h-4 text-indigo-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" /></svg>
          <span className={`text-sm font-medium ${darkMode ? 'text-gray-200' : 'text-gray-700'}`}>
            {safeNodes.filter(n => !hiddenNodes.includes(n.id)).length}/{safeNodes.length} 节点 · {safeLinks.length} 连线
            {safeNodes.length >= MAX_NODES && <span className="text-amber-400 ml-1">（已截断）</span>}
            {hiddenNodes.length > 0 && <span className="text-orange-400 ml-1">（{hiddenNodes.length} 隐藏）</span>}
          </span>
        </div>
        <div className="flex-1" />
        <button onClick={handleFitToView} className={`px-2 py-1 text-xs rounded-md border ${darkMode ? 'border-gray-600 text-gray-300 hover:bg-gray-700' : 'border-gray-300 text-gray-600 hover:bg-gray-100'} transition-colors inline-flex items-center gap-1`} title="适应画布"><CuteIcon name="target" size={13} />适应</button>
        <button onClick={handleExportPNG} className={`px-2.5 py-1 text-xs rounded-md border ${darkMode ? 'border-gray-600 text-gray-300 hover:bg-gray-700' : 'border-gray-300 text-gray-600 hover:bg-gray-100'} transition-colors inline-flex items-center gap-1`} title="导出PNG"><CuteIcon name="camera" size={13} />PNG</button>
        <button onClick={handleExportSVG} className={`px-2.5 py-1 text-xs rounded-md border ${darkMode ? 'border-gray-600 text-gray-300 hover:bg-gray-700' : 'border-gray-300 text-gray-600 hover:bg-gray-100'} transition-colors inline-flex items-center gap-1`} title="导出SVG"><CuteIcon name="image" size={13} />SVG</button>
        <button onClick={() => setShowMinimap(!showMinimap)} aria-label="迷你地图" className={`px-2 py-1 text-xs rounded-md ${showMinimap ? 'bg-indigo-100 text-indigo-600' : darkMode ? 'text-gray-400' : 'text-gray-500'} ${darkMode ? 'hover:bg-gray-700' : 'hover:bg-gray-100'} transition-colors`} title="迷你地图"><CuteIcon name="map" size={13} /></button>
        {lassoActive && <span className={`text-xs px-2 py-0.5 rounded-full ${darkMode ? 'bg-indigo-900/60 text-indigo-200' : 'bg-indigo-100 text-indigo-600'}`}>框选中 (Shift)</span>}
        {dragCreateMode && <span className={`text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-600`}>拖拽连线中</span>}
      </div>

      <div className={`relative border rounded-xl overflow-hidden ${darkMode ? 'border-gray-700' : 'border-gray-200'} shadow-sm`}>
        <svg ref={svgRef} className="w-full" style={{ cursor: dragCreateMode ? 'crosshair' : 'grab', minHeight: dimensions.h, touchAction: 'none' }} />
        {showMinimap && (
          <div className="absolute bottom-3 right-3 opacity-80 hover:opacity-100 transition-opacity rounded-lg overflow-hidden shadow-lg border border-gray-300">
            <svg ref={minimapRef} width={150} height={120} />
          </div>
        )}
        {searchQuery && (
          <div className={`absolute top-3 right-3 px-3 py-1.5 rounded-full text-xs font-medium ${darkMode ? 'bg-indigo-900/80 text-indigo-200' : 'bg-indigo-100 text-indigo-700'}`}>
            匹配 {nodes.filter(n => n.label.toLowerCase().includes(searchQuery.toLowerCase())).length} 个节点
          </div>
        )}
        {/* 框选提示 */}
        <div className={`absolute bottom-3 left-3 px-2 py-1 rounded-lg text-[10px] ${darkMode ? 'bg-gray-800/80 text-gray-500' : 'bg-white/80 text-gray-400'}`}>
          Shift+拖拽框选 | 滚轮缩放 | 拖拽平移 | 双击聚焦
        </div>
      </div>

      {/* 节点详情面板 */}
      {selectedNode && (
        <div className={`mt-3 p-4 rounded-xl shadow-sm border ${darkMode ? 'bg-gray-800 border-gray-700 text-gray-200' : 'bg-white border-gray-200'}`}>
          <div className="flex items-center justify-between mb-3">
            <h4 className={`font-semibold text-lg ${darkMode ? 'text-white' : 'text-gray-800'}`}>
              <CuteIcon name={GROUP_CUTE_ICONS[selectedNode.group] || GROUP_CUTE_ICONS[4]} size={18} className="mr-2" />
              {selectedNode.label}
              {lockedNodes.includes(selectedNode.id) && <CuteIcon name="lock" size={13} className="ml-2" decorative={false} aria-label="已锁定" />}
            </h4>
            <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${darkMode ? 'bg-gray-700' : 'bg-gray-100'} ${darkMode ? 'text-gray-300' : 'text-gray-600'}`}>
              {groupNames[selectedNode.group] || '其他'}
            </span>
          </div>
          {selectedNode.content && (
            <div className={`mb-3 p-3 rounded-lg text-sm ${darkMode ? 'bg-gray-700/50 text-gray-300' : 'bg-gray-50 text-gray-600'}`}>{selectedNode.content}</div>
          )}
          {selectedNode.tags && selectedNode.tags.length > 0 && (
            <div className="flex gap-1.5 mb-3 flex-wrap">
              {selectedNode.tags.map((tag, i) => (
                <span key={i} className={`px-2 py-0.5 rounded-full text-xs ${darkMode ? 'bg-indigo-900/40 text-indigo-300' : 'bg-indigo-50 text-indigo-600'}`}>#{tag}</span>
              ))}
            </div>
          )}
          <div className={`grid grid-cols-3 gap-3 text-center text-xs ${darkMode ? 'text-gray-400' : 'text-gray-500'}`}>
            <div className={`p-2 rounded-lg ${darkMode ? 'bg-gray-700/50' : 'bg-gray-50'}`}>
              <div className={`font-bold text-base ${darkMode ? 'text-indigo-400' : 'text-indigo-600'}`}>{nodeDegree}</div><div>连接数</div>
            </div>
            <div className={`p-2 rounded-lg ${darkMode ? 'bg-gray-700/50' : 'bg-gray-50'}`}>
              <div className={`font-bold text-base ${darkMode ? 'text-sky-400' : 'text-sky-500'}`}>{connectedNodes.length}</div><div>相邻节点</div>
            </div>
            <div className={`p-2 rounded-lg ${darkMode ? 'bg-gray-700/50' : 'bg-gray-50'}`}>
              <div className={`font-bold text-base ${darkMode ? 'text-emerald-400' : 'text-emerald-500'}`}>{selectedNode.id.length > 6 ? selectedNode.id.slice(0, 6) : selectedNode.id}</div><div>ID</div>
            </div>
          </div>
          {connectedNodes.length > 0 && (
            <div className={`mt-3 pt-3 border-t ${darkMode ? 'border-gray-700' : 'border-gray-100'}`}>
              <span className={`text-xs ${darkMode ? 'text-gray-500' : 'text-gray-400'}`}>关联知识点：</span>
              <div className="flex gap-1.5 mt-1.5 flex-wrap">
                {connectedNodes.map(cid => {
                  const cn = nodes.find(n => n.id === cid)
                  return cn ? (<span key={cid} className={`px-2 py-0.5 rounded-full text-xs cursor-pointer transition-colors inline-flex items-center gap-1 ${darkMode ? 'bg-gray-700 hover:bg-gray-600 text-gray-300' : 'bg-gray-100 hover:bg-gray-200 text-gray-600'}`}><CuteIcon name={GROUP_CUTE_ICONS[cn.group] || GROUP_CUTE_ICONS[4]} size={12} />{cn.label}</span>) : null
                })}
              </div>
            </div>
          )}
          {onStartReview && (
            <div className="mt-3">
              <button
                onClick={() => onStartReview(selectedNode)}
                className={`w-full py-2 rounded-lg text-xs font-medium transition-colors ${
                  darkMode
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                    : 'bg-green-600 hover:bg-green-700 text-white'
                }`}
              >
                去复习这个知识点
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
