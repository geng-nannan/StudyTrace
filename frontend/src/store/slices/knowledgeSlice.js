/**
 * Knowledge Slice — 知识图谱管理（最复杂的 slice）
 * 从原 useStore.js 行 240-460 区域提取
 * 包含：graphNodes, graphLinks, undo/redo, snapshots, tabs, locked/hidden, UI params
 */
import { saveDataSync, loadDataSync } from '../../utils/storage.js'
import { db } from '../../db/db.js'

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2)
}

const defaultGraphNodes = [
  { id: '1', label: '代数', group: 1, content: '代数是数学的重要分支，研究数、数量、关系与结构。', tags: ['数学', '基础'], category: 'concept', difficultyLevel: 1 },
  { id: '2', label: '函数', group: 1, content: '函数描述变量之间的依赖关系，是代数的核心概念。', tags: ['数学', '核心'], category: 'concept', difficultyLevel: 2 },
  { id: '3', label: '方程', group: 1, content: '方程是含有未知数的等式，是代数解题的基本工具。', tags: ['数学', '工具'], category: 'skill', difficultyLevel: 2 },
  { id: '4', label: '几何', group: 2, content: '几何研究空间形状、大小和位置关系。', tags: ['数学', '基础'], category: 'concept', difficultyLevel: 1 },
  { id: '5', label: '三角形', group: 2, content: '三角形是最基本的几何图形，有三条边和三个角。', tags: ['几何', '基础'], category: 'concept', difficultyLevel: 2 },
  { id: '6', label: '圆', group: 2, content: '圆是平面上到定点距离等于定长的点的集合。', tags: ['几何', '基础'], category: 'concept', difficultyLevel: 2 },
  { id: '7', label: '概率', group: 3, content: '概率研究随机事件发生的可能性大小。', tags: ['数学', '统计'], category: 'concept', difficultyLevel: 3 },
  { id: '8', label: '统计', group: 3, content: '统计是收集、分析、解释数据的科学方法。', tags: ['数学', '数据'], category: 'method', difficultyLevel: 3 },
  { id: '9', label: '一次函数', group: 1, content: '形如 y=kx+b 的函数，图像为一条直线。', tags: ['函数', '基础'], category: 'skill', difficultyLevel: 2 },
  { id: '10', label: '二次函数', group: 1, content: '形如 y=ax²+bx+c 的函数，图像为抛物线。', tags: ['函数', '进阶'], category: 'skill', difficultyLevel: 3 },
  { id: '11', label: '勾股定理', group: 2, content: '直角三角形中，两直角边平方和等于斜边平方。a²+b²=c²', tags: ['几何', '定理'], category: 'fact', difficultyLevel: 2 },
  { id: '12', label: '相似三角形', group: 2, content: '对应角相等、对应边成比例的两个三角形。', tags: ['几何', '进阶'], category: 'concept', difficultyLevel: 3 },
]

const defaultGraphLinks = [
  { source: '1', target: '2', label: '包含', strength: 3, linkType: 'hierarchy_parent', direction: 'forward' },
  { source: '1', target: '3', label: '包含', strength: 3, linkType: 'hierarchy_parent', direction: 'forward' },
  { source: '2', target: '9', label: '子类', strength: 2, linkType: 'hierarchy_child', direction: 'forward' },
  { source: '2', target: '10', label: '子类', strength: 2, linkType: 'hierarchy_child', direction: 'forward' },
  { source: '4', target: '5', label: '包含', strength: 3, linkType: 'hierarchy_parent', direction: 'forward' },
  { source: '4', target: '6', label: '包含', strength: 3, linkType: 'hierarchy_parent', direction: 'forward' },
  { source: '5', target: '11', label: '定理', strength: 2, linkType: 'prerequisite', direction: 'forward' },
  { source: '5', target: '12', label: '相关', strength: 2, linkType: 'related', direction: 'bidirectional' },
  { source: '7', target: '8', label: '相关', strength: 3, linkType: 'related', direction: 'bidirectional' },
  { source: '3', target: '9', label: '应用', strength: 2, linkType: 'related', direction: 'forward' },
  { source: '6', target: '5', label: '关联', strength: 1, linkType: 'parallel', direction: 'bidirectional' },
  { source: '9', target: '10', label: '进阶', strength: 2, linkType: 'prerequisite', direction: 'forward' },
]

export const createKnowledgeSlice = (set, get) => ({
  // ==================== State ====================
  graphNodes: loadDataSync('smartstudy_graph_nodes_v3') || defaultGraphNodes,
  graphLinks: loadDataSync('smartstudy_graph_links_v3') || defaultGraphLinks,
  graphNodeIdCounter: loadDataSync('smartstudy_graph_counter_v3') || 13,

  lockedNodes: loadDataSync('smartstudy_locked_nodes') || [],
  hiddenNodes: loadDataSync('smartstudy_hidden_nodes') || [],
  nodeComments: loadDataSync('smartstudy_node_comments') || {},
  connectionStyle: loadDataSync('smartstudy_connection_style') || 'bezier',
  cardMode: loadDataSync('smartstudy_card_mode') || false,
  showGrid: loadDataSync('smartstudy_show_grid') || false,
  graphTabs: loadDataSync('smartstudy_graph_tabs') || [{ id: 'main', name: '主图谱', nodes: null, links: null }],
  activeTabId: loadDataSync('smartstudy_active_tab') || 'main',
  graphHistory: loadDataSync('smartstudy_graph_history') || [],
  isRecording: false,
  recordingActions: [],
  annotations: loadDataSync('smartstudy_annotations') || [],
  undoStack: loadDataSync('smartstudy_undo_stack') || [],
  redoStack: loadDataSync('smartstudy_redo_stack') || [],
  snapshots: loadDataSync('smartstudy_snapshots') || [],
  clusterMode: false,
  collapsedGroups: loadDataSync('smartstudy_collapsed_groups') || {},
  nodeShape: loadDataSync('smartstudy_node_shape') || 'circle',
  labelPosition: loadDataSync('smartstudy_label_pos') || 'bottom',
  edgeColorMode: loadDataSync('smartstudy_edge_color') || 'default',
  edgeWidthMode: loadDataSync('smartstudy_edge_width') || 'default',
  forceParams: loadDataSync('smartstudy_force_params') || { charge: -400, linkDistance: 140, collisionRadius: 55 },
  comparisonData: null,
  comparisonMode: false,

  // ==================== Actions ====================
  addGraphNode: (nodeData) => {
    const id = String(get().graphNodeIdCounter)
    const newNode = { id, label: nodeData.label, group: nodeData.group || 4, content: nodeData.content || '', tags: nodeData.tags || [], comment: nodeData.comment || '', createdAt: new Date().toISOString() }
    const prevNodes = get().graphNodes; const updatedNodes = [...prevNodes, newNode]; const updatedCounter = get().graphNodeIdCounter + 1
    set({ graphNodes: updatedNodes, graphNodeIdCounter: updatedCounter })
    saveDataSync('smartstudy_graph_nodes_v3', updatedNodes); saveDataSync('smartstudy_graph_counter_v3', updatedCounter)
    db.graphNodes.put(newNode).catch(err => console.warn('[DB] graphNodes.put 失败:', err))
    get()._pushUndo({ type: 'addNode', node: newNode, prevNodes, prevLinks: get().graphLinks })
    return newNode
  },
  updateGraphNode: (id, updates) => {
    const prevNodes = get().graphNodes; const updatedNodes = prevNodes.map(n => n.id === id ? { ...n, ...updates } : n)
    set({ graphNodes: updatedNodes }); saveDataSync('smartstudy_graph_nodes_v3', updatedNodes)
    db.graphNodes.update(id, updates).catch(err => console.warn('[DB] graphNodes.update 失败:', err))
    get()._pushUndo({ type: 'updateNode', nodeId: id, updates, prevNodes })
  },
  deleteGraphNode: (id) => {
    const prevNodes = get().graphNodes; const prevLinks = get().graphLinks; const deletedNode = prevNodes.find(n => n.id === id)
    const updatedNodes = prevNodes.filter(n => n.id !== id); const updatedLinks = prevLinks.filter(l => l.source !== id && l.target !== id)
    set({ graphNodes: updatedNodes, graphLinks: updatedLinks })
    saveDataSync('smartstudy_graph_nodes_v3', updatedNodes); saveDataSync('smartstudy_graph_links_v3', updatedLinks)
    db.graphNodes.delete(id).catch(err => console.warn('[DB] graphNodes.delete 失败:', err))
    get()._pushUndo({ type: 'deleteNode', node: deletedNode, prevNodes, prevLinks })
  },
  addGraphLink: (sourceId, targetId, label = '', strength = 1, linkType = 'related', direction = 'bidirectional') => {
    const exists = get().graphLinks.some(l => (l.source === sourceId && l.target === targetId) || (l.source === targetId && l.target === sourceId))
    if (exists) return false
    const prevLinks = get().graphLinks; const newLink = { source: sourceId, target: targetId, label, strength, linkType, direction }
    const updatedLinks = [...prevLinks, newLink]; set({ graphLinks: updatedLinks }); saveDataSync('smartstudy_graph_links_v3', updatedLinks)
    db.graphLinks.put({ id: generateId(), source: sourceId, target: targetId, label, strength, linkType, direction }).catch(err => console.warn('[DB] graphLinks.put 失败:', err))
    get()._pushUndo({ type: 'addLink', link: newLink, prevLinks })
    return true
  },
  updateGraphLink: (sourceId, targetId, updates) => {
    const prevLinks = get().graphLinks; const updatedLinks = prevLinks.map(l => {
      if ((l.source === sourceId && l.target === targetId) || (l.source === targetId && l.target === sourceId)) return { ...l, ...updates }
      return l
    })
    set({ graphLinks: updatedLinks }); saveDataSync('smartstudy_graph_links_v3', updatedLinks)
  },
  /** Add a directed DAG edge (prerequisite relationship) */
  addDAGLink: (sourceId, targetId, label = '前置依赖', strength = 2) => {
    return get().addGraphLink(sourceId, targetId, label, strength, 'prerequisite', 'forward')
  },
  deleteGraphLink: (sourceId, targetId) => {
    const prevLinks = get().graphLinks; const updatedLinks = prevLinks.filter(l => !((l.source === sourceId && l.target === targetId) || (l.source === targetId && l.target === sourceId)))
    set({ graphLinks: updatedLinks }); saveDataSync('smartstudy_graph_links_v3', updatedLinks)
    get()._pushUndo({ type: 'deleteLink', link: { source: sourceId, target: targetId }, prevLinks })
  },
  updateGraphFromAnalysis: (knowledgePoints, suggestedLinks) => {
    const currentNodes = get().graphNodes; const currentLinks = get().graphLinks; let nodeIdCounter = get().graphNodeIdCounter
    const nodeNameToId = {}; currentNodes.forEach(n => (nodeNameToId[n.label] = n.id))
    const newNodes = [...currentNodes]
    knowledgePoints.forEach(kp => { if (!nodeNameToId[kp.name]) { const id = String(nodeIdCounter++); const newNode = { id, label: kp.name, group: kp.group || 4, content: '', tags: [], comment: '', createdAt: new Date().toISOString() }; newNodes.push(newNode); nodeNameToId[kp.name] = id } })
    const newLinks = [...currentLinks]
    if (suggestedLinks && Array.isArray(suggestedLinks)) {
      suggestedLinks.forEach(linkStr => { const match = linkStr.match(/(.+?)\s*→\s*(.+)/); if (match) { const sId = nodeNameToId[match[1].trim()]; const tId = nodeNameToId[match[2].trim()]; if (sId && tId) { const exists = newLinks.some(l => (l.source === sId && l.target === tId) || (l.source === tId && l.target === sId)); if (!exists) newLinks.push({ source: sId, target: tId, label: '', strength: 1 }) } } })
    }
    set({ graphNodes: newNodes, graphLinks: newLinks, graphNodeIdCounter: nodeIdCounter })
    saveDataSync('smartstudy_graph_nodes_v3', newNodes); saveDataSync('smartstudy_graph_links_v3', newLinks); saveDataSync('smartstudy_graph_counter_v3', nodeIdCounter)
    get()._pushUndo({ type: 'batch', prevNodes: currentNodes, prevLinks: currentLinks })
    return { nodes: newNodes, links: newLinks }
  },
  setGraphData: (nodes, links) => {
    const prevNodes = get().graphNodes; const prevLinks = get().graphLinks
    const maxId = Math.max(...nodes.map(n => parseInt(n.id) || 0), 0); const counter = maxId + 1
    set({ graphNodes: nodes, graphLinks: links, graphNodeIdCounter: counter })
    saveDataSync('smartstudy_graph_nodes_v3', nodes); saveDataSync('smartstudy_graph_links_v3', links); saveDataSync('smartstudy_graph_counter_v3', counter)
    get()._pushUndo({ type: 'batch', prevNodes, prevLinks })
  },
  resetGraph: () => {
    const prevNodes = get().graphNodes; const prevLinks = get().graphLinks
    set({ graphNodes: defaultGraphNodes, graphLinks: defaultGraphLinks, graphNodeIdCounter: 13 })
    saveDataSync('smartstudy_graph_nodes_v3', defaultGraphNodes); saveDataSync('smartstudy_graph_links_v3', defaultGraphLinks); saveDataSync('smartstudy_graph_counter_v3', 13)
    get()._pushUndo({ type: 'batch', prevNodes, prevLinks })
  },

  toggleNodeLock: (nodeId) => {
    if (!nodeId) return
    const locked = get().lockedNodes.includes(nodeId) ? get().lockedNodes.filter(id => id !== nodeId) : [...get().lockedNodes, nodeId]
    set({ lockedNodes: locked }); saveDataSync('smartstudy_locked_nodes', locked)
  },
  isNodeLocked: (nodeId) => get().lockedNodes.includes(nodeId),

  toggleNodeHidden: (nodeId) => {
    if (!nodeId) return
    const hidden = get().hiddenNodes.includes(nodeId) ? get().hiddenNodes.filter(id => id !== nodeId) : [...get().hiddenNodes, nodeId]
    set({ hiddenNodes: hidden }); saveDataSync('smartstudy_hidden_nodes', hidden)
  },
  unhideAllNodes: () => { set({ hiddenNodes: [] }); saveDataSync('smartstudy_hidden_nodes', []) },

  addNodeComment: (nodeId, comment) => {
    const comments = { ...get().nodeComments }; if (!comments[nodeId]) comments[nodeId] = []
    comments[nodeId] = [...comments[nodeId], { id: generateId(), text: comment, createdAt: new Date().toISOString() }].slice(-100)
    set({ nodeComments: comments }); saveDataSync('smartstudy_node_comments', comments)
  },
  deleteNodeComment: (nodeId, commentId) => {
    const comments = { ...get().nodeComments }; if (comments[nodeId]) comments[nodeId] = comments[nodeId].filter(c => c.id !== commentId)
    set({ nodeComments: comments }); saveDataSync('smartstudy_node_comments', comments)
  },

  setConnectionStyle: (style) => { set({ connectionStyle: style }); saveDataSync('smartstudy_connection_style', style) },
  toggleCardMode: () => { const v = !get().cardMode; set({ cardMode: v }); saveDataSync('smartstudy_card_mode', v) },
  toggleGrid: () => { const v = !get().showGrid; set({ showGrid: v }); saveDataSync('smartstudy_show_grid', v) },

  addGraphTab: (name) => {
    const tabs = [...get().graphTabs, { id: generateId(), name, nodes: null, links: null }]
    set({ graphTabs: tabs }); saveDataSync('smartstudy_graph_tabs', tabs)
  },
  switchGraphTab: (tabId) => {
    const state = get()
    const updatedTabs = state.graphTabs.map(t => t.id === state.activeTabId ? { ...t, nodes: state.graphNodes, links: state.graphLinks } : t)
    const target = updatedTabs.find(t => t.id === tabId)
    if (target && target.nodes && target.links) {
      set({ graphNodes: target.nodes, graphLinks: target.links })
      saveDataSync('smartstudy_graph_nodes_v3', target.nodes); saveDataSync('smartstudy_graph_links_v3', target.links)
    }
    set({ graphTabs: updatedTabs, activeTabId: tabId })
    saveDataSync('smartstudy_graph_tabs', updatedTabs); saveDataSync('smartstudy_active_tab', tabId)
  },
  deleteGraphTab: (tabId) => {
    const tabs = get().graphTabs.filter(t => t.id !== tabId)
    if (tabs.length === 0) tabs.push({ id: 'main', name: '主图谱', nodes: null, links: null })
    const activeTabId = get().activeTabId === tabId ? tabs[0].id : get().activeTabId
    set({ graphTabs: tabs, activeTabId })
    saveDataSync('smartstudy_graph_tabs', tabs); saveDataSync('smartstudy_active_tab', activeTabId)
  },

  addGraphHistory: (entry) => {
    const history = [{ ...entry, id: generateId(), timestamp: new Date().toISOString() }, ...get().graphHistory.filter(h => h.name !== entry.name)].slice(0, 30)
    set({ graphHistory: history }); saveDataSync('smartstudy_graph_history', history)
  },

  startRecording: () => { set({ isRecording: true, recordingActions: [] }) },
  stopRecording: () => { set({ isRecording: false }) },
  recordAction: (action) => {
    if (!get().isRecording) return
    const actions = [...get().recordingActions, { ...action, timestamp: Date.now() }]
    set({ recordingActions: actions })
  },

  addAnnotation: (ann) => {
    const annotations = [...get().annotations, { ...ann, id: generateId(), createdAt: new Date().toISOString() }]
    set({ annotations }); saveDataSync('smartstudy_annotations', annotations)
  },
  deleteAnnotation: (id) => {
    const annotations = get().annotations.filter(a => a.id !== id)
    set({ annotations }); saveDataSync('smartstudy_annotations', annotations)
  },

  _pushUndo: (action) => {
    const stack = [...get().undoStack, action].slice(-50)
    set({ undoStack: stack, redoStack: [] })
    saveDataSync('smartstudy_undo_stack', stack); saveDataSync('smartstudy_redo_stack', [])
  },
  undo: () => {
    const stack = get().undoStack; if (stack.length === 0) return false
    const action = stack[stack.length - 1]; const newStack = stack.slice(0, -1)
    const redoStack = [...get().redoStack, { action, currentNodes: get().graphNodes, currentLinks: get().graphLinks }]
    if (action.type === 'batch' || action.type === 'addNode' || action.type === 'deleteNode') {
      set({ graphNodes: action.prevNodes, graphLinks: action.prevLinks || get().graphLinks, undoStack: newStack, redoStack })
      saveDataSync('smartstudy_graph_nodes_v3', action.prevNodes); saveDataSync('smartstudy_graph_links_v3', action.prevLinks || get().graphLinks)
    } else if (action.type === 'updateNode') {
      set({ graphNodes: action.prevNodes, undoStack: newStack, redoStack }); saveDataSync('smartstudy_graph_nodes_v3', action.prevNodes)
    } else if (action.type === 'addLink' || action.type === 'deleteLink') {
      set({ graphLinks: action.prevLinks, undoStack: newStack, redoStack }); saveDataSync('smartstudy_graph_links_v3', action.prevLinks)
    }
    saveDataSync('smartstudy_undo_stack', newStack); saveDataSync('smartstudy_redo_stack', redoStack)
    return true
  },
  redo: () => {
    const rStack = get().redoStack; if (rStack.length === 0) return false
    const entry = rStack[rStack.length - 1]; const newRStack = rStack.slice(0, -1)
    const undoStack = [...get().undoStack, { type: 'batch', prevNodes: get().graphNodes, prevLinks: get().graphLinks }]
    set({ graphNodes: entry.currentNodes, graphLinks: entry.currentLinks, undoStack, redoStack: newRStack })
    saveDataSync('smartstudy_graph_nodes_v3', entry.currentNodes); saveDataSync('smartstudy_graph_links_v3', entry.currentLinks)
    saveDataSync('smartstudy_undo_stack', undoStack); saveDataSync('smartstudy_redo_stack', newRStack)
    return true
  },

  saveSnapshot: (name) => {
    const snapshot = { id: generateId(), name: name || `快照 ${new Date().toLocaleString('zh-CN')}`, nodes: JSON.parse(JSON.stringify(get().graphNodes)), links: JSON.parse(JSON.stringify(get().graphLinks)), createdAt: new Date().toISOString() }
    const snapshots = [...get().snapshots, snapshot].slice(-20)
    set({ snapshots }); saveDataSync('smartstudy_snapshots', snapshots)
    db.graphSnapshots.put(snapshot).catch(err => console.warn('[DB] graphSnapshots.put 失败:', err))
    return snapshot
  },
  loadSnapshot: (snapshotId) => {
    const snapshot = get().snapshots.find(s => s.id === snapshotId); if (!snapshot) return false
    const prevNodes = get().graphNodes; const prevLinks = get().graphLinks
    set({ graphNodes: snapshot.nodes, graphLinks: snapshot.links })
    saveDataSync('smartstudy_graph_nodes_v3', snapshot.nodes); saveDataSync('smartstudy_graph_links_v3', snapshot.links)
    get()._pushUndo({ type: 'batch', prevNodes, prevLinks })
    return true
  },
  deleteSnapshot: (snapshotId) => {
    const snapshots = get().snapshots.filter(s => s.id !== snapshotId)
    set({ snapshots }); saveDataSync('smartstudy_snapshots', snapshots)
  },

  toggleClusterMode: () => set({ clusterMode: !get().clusterMode }),
  toggleGroupCollapse: (groupId) => {
    const collapsed = { ...get().collapsedGroups }; collapsed[groupId] = !collapsed[groupId]
    set({ collapsedGroups: collapsed }); saveDataSync('smartstudy_collapsed_groups', collapsed)
  },

  setNodeShape: (shape) => { set({ nodeShape: shape }); saveDataSync('smartstudy_node_shape', shape) },
  setLabelPosition: (pos) => { set({ labelPosition: pos }); saveDataSync('smartstudy_label_pos', pos) },
  setEdgeColorMode: (mode) => { set({ edgeColorMode: mode }); saveDataSync('smartstudy_edge_color', mode) },
  setEdgeWidthMode: (mode) => { set({ edgeWidthMode: mode }); saveDataSync('smartstudy_edge_width', mode) },
  setForceParams: (params) => { const merged = { ...get().forceParams, ...params }; set({ forceParams: merged }); saveDataSync('smartstudy_force_params', merged) },
  setComparisonData: (data) => set({ comparisonData: data, comparisonMode: !!data }),

  /** 从 IndexedDB 加载 */
  loadGraphFromDB: async () => {
    try {
      const nodes = await db.graphNodes.toArray()
      const links = await db.graphLinks.toArray()
      const snapshots = await db.graphSnapshots.toArray()
      const tabs = await db.graphTabs.toArray()
      const comments = await db.nodeComments.toArray()
      // 将 comments 数组转换为 { nodeId: comment[] } 格式
      const nodeCommentsMap = {}
      comments.forEach(c => {
        if (!nodeCommentsMap[c.nodeId]) nodeCommentsMap[c.nodeId] = []
        nodeCommentsMap[c.nodeId].push(c)
      })
      set({
        graphNodes: nodes.length > 0 ? nodes : (loadDataSync('smartstudy_graph_nodes_v3') || defaultGraphNodes),
        graphLinks: links.length > 0 ? links : (loadDataSync('smartstudy_graph_links_v3') || defaultGraphLinks),
        snapshots: snapshots.length > 0 ? snapshots : (loadDataSync('smartstudy_snapshots') || []),
        graphTabs: tabs.length > 0 ? tabs : (loadDataSync('smartstudy_graph_tabs') || [{ id: 'main', name: '主图谱', nodes: null, links: null }]),
        nodeComments: Object.keys(nodeCommentsMap).length > 0 ? nodeCommentsMap : (loadDataSync('smartstudy_node_comments') || {}),
      })
    } catch (err) {
      console.warn('[DB] loadGraphFromDB 失败:', err)
    }
  },
})
