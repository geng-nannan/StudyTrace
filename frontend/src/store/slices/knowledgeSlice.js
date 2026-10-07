/**
 * Knowledge Slice — 知识图谱管理（最复杂的 slice）
 * 从原 useStore.js 行 240-460 区域提取
 * 包含：graphNodes, graphLinks, undo/redo, snapshots, tabs, locked/hidden, UI params
 */
import { saveDataSync, loadDataSync } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { generateId } from '../../utils/id.js'
import { DEMO_GRAPH_NODES, DEMO_GRAPH_LINKS } from '../../data/demoKnowledge.js'

const endpointId = endpoint => String(typeof endpoint === 'object' ? endpoint?.id : endpoint)

export const createKnowledgeSlice = (set, get) => {
  let graphWritePromise = null
  let snapshotWritePromise = null
  let tabWritePromise = null
  let commentWritePromise = null

  const enqueueWrite = (previous, readCurrent, saveCurrent, operation, label) => {
    const next = previous ? previous.catch(() => {}).then(operation) : operation()
    saveCurrent(next)
    next.then(
      () => { if (readCurrent() === next) saveCurrent(null) },
      () => { if (readCurrent() === next) saveCurrent(null) },
    )
    next.catch(error => console.warn(label, error))
    return next
  }

  const persistGraphState = () => {
    const nodes = [...get().graphNodes]
    const links = get().graphLinks.map(link => {
      const source = endpointId(link.source)
      const target = endpointId(link.target)
      return { ...link, id: JSON.stringify([source, target, link.linkType || 'related']), source, target }
    })
    return enqueueWrite(graphWritePromise, () => graphWritePromise, value => { graphWritePromise = value }, () => db.transaction('rw', [db.graphNodes, db.graphLinks], async () => {
      await db.graphNodes.clear()
      await db.graphLinks.clear()
      if (nodes.length) await db.graphNodes.bulkPut(nodes)
      if (links.length) await db.graphLinks.bulkPut(links)
    }), '[DB] 图谱事务保存失败:')
  }

  const persistSnapshots = () => {
    const snapshots = [...get().snapshots]
    return enqueueWrite(snapshotWritePromise, () => snapshotWritePromise, value => { snapshotWritePromise = value }, () => db.transaction('rw', db.graphSnapshots, async () => {
      await db.graphSnapshots.clear()
      if (snapshots.length) await db.graphSnapshots.bulkPut(snapshots)
    }), '[DB] 图谱快照保存失败:')
  }

  const persistTabs = () => {
    const tabs = [...get().graphTabs]
    return enqueueWrite(tabWritePromise, () => tabWritePromise, value => { tabWritePromise = value }, () => db.transaction('rw', db.graphTabs, async () => {
      await db.graphTabs.clear()
      if (tabs.length) await db.graphTabs.bulkPut(tabs)
    }), '[DB] 图谱标签页保存失败:')
  }

  const persistComments = () => {
    const comments = Object.entries(get().nodeComments).flatMap(([nodeId, values]) =>
      (Array.isArray(values) ? values : []).map(comment => ({
        id: comment.id || generateId(),
        nodeId,
        text: comment.text || '',
        createdAt: comment.createdAt || new Date().toISOString(),
      }))
    )
    return enqueueWrite(commentWritePromise, () => commentWritePromise, value => { commentWritePromise = value }, () => db.transaction('rw', db.nodeComments, async () => {
      await db.nodeComments.clear()
      if (comments.length) await db.nodeComments.bulkPut(comments)
    }), '[DB] 图谱批注保存失败:')
  }

  return ({
  // ==================== State ====================
  graphNodes: [],
  graphLinks: [],
  graphNodeIdCounter: 1,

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
    const id = nodeData.id == null ? String(get().graphNodeIdCounter) : String(nodeData.id)
    if (get().graphNodes.some(node => String(node.id) === id)) return get().graphNodes.find(node => String(node.id) === id)
    const newNode = { id, label: nodeData.label, group: nodeData.group || 4, content: nodeData.content || '', tags: nodeData.tags || [], comment: nodeData.comment || '', createdAt: new Date().toISOString() }
    const prevNodes = get().graphNodes; const updatedNodes = [...prevNodes, newNode]; const updatedCounter = get().graphNodeIdCounter + 1
    set({ graphNodes: updatedNodes, graphNodeIdCounter: updatedCounter })
    saveDataSync('smartstudy_graph_nodes_v3', updatedNodes); saveDataSync('smartstudy_graph_counter_v3', updatedCounter)
    persistGraphState()
    get()._pushUndo({ type: 'addNode', node: newNode, prevNodes, prevLinks: get().graphLinks })
    return newNode
  },
  updateGraphNode: (id, updates) => {
    const prevNodes = get().graphNodes; const updatedNodes = prevNodes.map(n => n.id === id ? { ...n, ...updates } : n)
    set({ graphNodes: updatedNodes }); saveDataSync('smartstudy_graph_nodes_v3', updatedNodes)
    persistGraphState()
    get()._pushUndo({ type: 'updateNode', nodeId: id, updates, prevNodes })
  },
  deleteGraphNode: (id) => {
    const prevNodes = get().graphNodes; const prevLinks = get().graphLinks; const deletedNode = prevNodes.find(n => String(n.id) === String(id))
    const updatedNodes = prevNodes.filter(n => String(n.id) !== String(id)); const updatedLinks = prevLinks.filter(l => endpointId(l.source) !== String(id) && endpointId(l.target) !== String(id))
    set({ graphNodes: updatedNodes, graphLinks: updatedLinks })
    saveDataSync('smartstudy_graph_nodes_v3', updatedNodes); saveDataSync('smartstudy_graph_links_v3', updatedLinks)
    persistGraphState()
    get()._pushUndo({ type: 'deleteNode', node: deletedNode, prevNodes, prevLinks })
  },
  addGraphLink: (sourceId, targetId, label = '', strength = 1, linkType = 'related', direction = 'bidirectional') => {
    const exists = get().graphLinks.some(l => (endpointId(l.source) === String(sourceId) && endpointId(l.target) === String(targetId)) || (endpointId(l.source) === String(targetId) && endpointId(l.target) === String(sourceId)))
    if (exists) return false
    const prevLinks = get().graphLinks; const newLink = { source: sourceId, target: targetId, label, strength, linkType, direction }
    const updatedLinks = [...prevLinks, newLink]; set({ graphLinks: updatedLinks }); saveDataSync('smartstudy_graph_links_v3', updatedLinks)
    persistGraphState()
    get()._pushUndo({ type: 'addLink', link: newLink, prevLinks })
    return true
  },
  updateGraphLink: (sourceId, targetId, updates) => {
    const prevLinks = get().graphLinks; const updatedLinks = prevLinks.map(l => {
      if ((endpointId(l.source) === String(sourceId) && endpointId(l.target) === String(targetId)) || (endpointId(l.source) === String(targetId) && endpointId(l.target) === String(sourceId))) return { ...l, ...updates }
      return l
    })
    set({ graphLinks: updatedLinks }); saveDataSync('smartstudy_graph_links_v3', updatedLinks)
    persistGraphState()
  },
  /** Add a directed DAG edge (prerequisite relationship) */
  addDAGLink: (sourceId, targetId, label = '前置依赖', strength = 2) => {
    return get().addGraphLink(sourceId, targetId, label, strength, 'prerequisite', 'forward')
  },
  deleteGraphLink: (sourceId, targetId) => {
    const prevLinks = get().graphLinks; const updatedLinks = prevLinks.filter(l => !((endpointId(l.source) === String(sourceId) && endpointId(l.target) === String(targetId)) || (endpointId(l.source) === String(targetId) && endpointId(l.target) === String(sourceId))))
    set({ graphLinks: updatedLinks }); saveDataSync('smartstudy_graph_links_v3', updatedLinks)
    persistGraphState()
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
    persistGraphState()
    get()._pushUndo({ type: 'batch', prevNodes: currentNodes, prevLinks: currentLinks })
    return { nodes: newNodes, links: newLinks }
  },
  setGraphData: (nodes, links) => {
    const prevNodes = get().graphNodes; const prevLinks = get().graphLinks
    const maxId = Math.max(...nodes.map(n => parseInt(n.id) || 0), 0); const counter = maxId + 1
    set({ graphNodes: nodes, graphLinks: links, graphNodeIdCounter: counter })
    saveDataSync('smartstudy_graph_nodes_v3', nodes); saveDataSync('smartstudy_graph_links_v3', links); saveDataSync('smartstudy_graph_counter_v3', counter)
    persistGraphState()
    get()._pushUndo({ type: 'batch', prevNodes, prevLinks })
  },
  resetGraph: () => {
    const prevNodes = get().graphNodes; const prevLinks = get().graphLinks
    set({ graphNodes: [], graphLinks: [], graphNodeIdCounter: 1 })
    saveDataSync('smartstudy_graph_nodes_v3', []); saveDataSync('smartstudy_graph_links_v3', []); saveDataSync('smartstudy_graph_counter_v3', 1)
    persistGraphState()
    get()._pushUndo({ type: 'batch', prevNodes, prevLinks })
  },

  /** 用户主动加载 12 个示例知识点 */
  loadDemoKnowledge: () => {
    const current = get().graphNodes
    if (current.length > 0) return false // 已有数据不覆盖
    set({ graphNodes: DEMO_GRAPH_NODES, graphLinks: DEMO_GRAPH_LINKS, graphNodeIdCounter: 13 })
    saveDataSync('smartstudy_graph_nodes_v3', DEMO_GRAPH_NODES); saveDataSync('smartstudy_graph_links_v3', DEMO_GRAPH_LINKS); saveDataSync('smartstudy_graph_counter_v3', 13)
    persistGraphState()
    return true
  },

  toggleNodeLock: (nodeId) => {
    if (!nodeId) return
    const locked = get().lockedNodes.includes(nodeId) ? get().lockedNodes.filter(id => id !== nodeId) : [...get().lockedNodes, nodeId]
    const graphNodes = get().graphNodes.map(node => String(node.id) === String(nodeId) ? { ...node, locked: locked.some(id => String(id) === String(nodeId)) } : node)
    set({ lockedNodes: locked, graphNodes }); saveDataSync('smartstudy_locked_nodes', locked); saveDataSync('smartstudy_graph_nodes_v3', graphNodes)
    persistGraphState()
  },
  isNodeLocked: (nodeId) => get().lockedNodes.includes(nodeId),

  toggleNodeHidden: (nodeId) => {
    if (!nodeId) return
    const hidden = get().hiddenNodes.includes(nodeId) ? get().hiddenNodes.filter(id => id !== nodeId) : [...get().hiddenNodes, nodeId]
    const graphNodes = get().graphNodes.map(node => String(node.id) === String(nodeId) ? { ...node, hidden: hidden.some(id => String(id) === String(nodeId)) } : node)
    set({ hiddenNodes: hidden, graphNodes }); saveDataSync('smartstudy_hidden_nodes', hidden); saveDataSync('smartstudy_graph_nodes_v3', graphNodes)
    persistGraphState()
  },
  unhideAllNodes: () => {
    const graphNodes = get().graphNodes.map(node => ({ ...node, hidden: false }))
    set({ hiddenNodes: [], graphNodes }); saveDataSync('smartstudy_hidden_nodes', []); saveDataSync('smartstudy_graph_nodes_v3', graphNodes)
    persistGraphState()
  },

  addNodeComment: (nodeId, comment) => {
    const comments = { ...get().nodeComments }; if (!comments[nodeId]) comments[nodeId] = []
    comments[nodeId] = [...comments[nodeId], { id: generateId(), text: comment, createdAt: new Date().toISOString() }].slice(-100)
    set({ nodeComments: comments }); saveDataSync('smartstudy_node_comments', comments)
    persistComments()
  },
  deleteNodeComment: (nodeId, commentId) => {
    const comments = { ...get().nodeComments }; if (comments[nodeId]) comments[nodeId] = comments[nodeId].filter(c => c.id !== commentId)
    set({ nodeComments: comments }); saveDataSync('smartstudy_node_comments', comments)
    persistComments()
  },

  setConnectionStyle: (style) => { set({ connectionStyle: style }); saveDataSync('smartstudy_connection_style', style) },
  toggleCardMode: () => { const v = !get().cardMode; set({ cardMode: v }); saveDataSync('smartstudy_card_mode', v) },
  toggleGrid: () => { const v = !get().showGrid; set({ showGrid: v }); saveDataSync('smartstudy_show_grid', v) },

  addGraphTab: (name) => {
    const tabs = [...get().graphTabs, { id: generateId(), name, nodes: null, links: null }]
    set({ graphTabs: tabs }); saveDataSync('smartstudy_graph_tabs', tabs)
    persistTabs()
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
    persistTabs()
    persistGraphState()
  },
  deleteGraphTab: (tabId) => {
    const tabs = get().graphTabs.filter(t => t.id !== tabId)
    if (tabs.length === 0) tabs.push({ id: 'main', name: '主图谱', nodes: null, links: null })
    const activeTabId = get().activeTabId === tabId ? tabs[0].id : get().activeTabId
    set({ graphTabs: tabs, activeTabId })
    saveDataSync('smartstudy_graph_tabs', tabs); saveDataSync('smartstudy_active_tab', activeTabId)
    persistTabs()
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
      persistGraphState()
    } else if (action.type === 'updateNode') {
      set({ graphNodes: action.prevNodes, undoStack: newStack, redoStack }); saveDataSync('smartstudy_graph_nodes_v3', action.prevNodes); persistGraphState()
    } else if (action.type === 'addLink' || action.type === 'deleteLink') {
      set({ graphLinks: action.prevLinks, undoStack: newStack, redoStack }); saveDataSync('smartstudy_graph_links_v3', action.prevLinks); persistGraphState()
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
    persistGraphState()
    saveDataSync('smartstudy_undo_stack', undoStack); saveDataSync('smartstudy_redo_stack', newRStack)
    return true
  },

  saveSnapshot: (name) => {
    const snapshot = { id: generateId(), name: name || `快照 ${new Date().toLocaleString('zh-CN')}`, nodes: JSON.parse(JSON.stringify(get().graphNodes)), links: JSON.parse(JSON.stringify(get().graphLinks)), createdAt: new Date().toISOString() }
    const snapshots = [...get().snapshots, snapshot].slice(-20)
    set({ snapshots }); saveDataSync('smartstudy_snapshots', snapshots)
    persistSnapshots()
    return snapshot
  },
  loadSnapshot: (snapshotId) => {
    const snapshot = get().snapshots.find(s => s.id === snapshotId); if (!snapshot) return false
    const prevNodes = get().graphNodes; const prevLinks = get().graphLinks
    set({ graphNodes: snapshot.nodes, graphLinks: snapshot.links })
    saveDataSync('smartstudy_graph_nodes_v3', snapshot.nodes); saveDataSync('smartstudy_graph_links_v3', snapshot.links)
    persistGraphState()
    get()._pushUndo({ type: 'batch', prevNodes, prevLinks })
    return true
  },
  deleteSnapshot: (snapshotId) => {
    const snapshots = get().snapshots.filter(s => s.id !== snapshotId)
    set({ snapshots }); saveDataSync('smartstudy_snapshots', snapshots)
    persistSnapshots()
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
      const fallbackNodes = loadDataSync('smartstudy_graph_nodes_v3') || []
      const fallbackLinks = loadDataSync('smartstudy_graph_links_v3') || []
      const fallbackSnapshots = loadDataSync('smartstudy_snapshots') || []
      const fallbackTabs = loadDataSync('smartstudy_graph_tabs') || [{ id: 'main', name: '主图谱', nodes: null, links: null }]
      const nodeCommentsMap = {}
      await db.nodeComments.each(record => {
        if (!nodeCommentsMap[record.nodeId]) nodeCommentsMap[record.nodeId] = []
        nodeCommentsMap[record.nodeId].push({ id: record.id, text: record.text || record.comment || '', createdAt: record.createdAt })
      })
      const fallbackComments = loadDataSync('smartstudy_node_comments') || {}
      const hasFallbackData = (!nodes.length && fallbackNodes.length > 0) || (!links.length && fallbackLinks.length > 0) ||
        (!snapshots.length && fallbackSnapshots.length > 0) || (!tabs.length && fallbackTabs.some(tab => tab.id !== 'main' || tab.nodes?.length || tab.links?.length)) ||
        (!Object.keys(nodeCommentsMap).length && Object.keys(fallbackComments).length > 0)
      const loadedNodes = nodes.length > 0 ? nodes : fallbackNodes
      const nextCounter = Math.max(
        Number(loadDataSync('smartstudy_graph_counter_v3')) || 1,
        Math.max(0, ...loadedNodes.map(node => /^\d+$/.test(String(node.id)) && Number(node.id) <= 1_000_000 ? Number(node.id) : 0)) + 1,
      )
      set({
        graphNodes: loadedNodes,
        graphLinks: links.length > 0 ? links : fallbackLinks,
        snapshots: snapshots.length > 0 ? snapshots : fallbackSnapshots,
        graphTabs: tabs.length > 0 ? tabs : fallbackTabs,
        nodeComments: Object.keys(nodeCommentsMap).length > 0 ? nodeCommentsMap : fallbackComments,
        lockedNodes: loadedNodes.filter(node => node.locked).map(node => node.id),
        hiddenNodes: loadedNodes.filter(node => node.hidden).map(node => node.id),
        graphNodeIdCounter: nextCounter,
      })
      return { success: true, source: hasFallbackData ? 'fallback' : 'indexedDB' }
    } catch (err) {
      console.warn('[DB] loadGraphFromDB 失败:', err)
      const graphNodes = loadDataSync('smartstudy_graph_nodes_v3') || []
      const graphLinks = loadDataSync('smartstudy_graph_links_v3') || []
      const snapshots = loadDataSync('smartstudy_snapshots') || []
      const graphTabs = loadDataSync('smartstudy_graph_tabs') || [{ id: 'main', name: '主图谱', nodes: null, links: null }]
      const nodeComments = loadDataSync('smartstudy_node_comments') || {}
      const nextCounter = Math.max(
        Number(loadDataSync('smartstudy_graph_counter_v3')) || 1,
        Math.max(0, ...graphNodes.map(node => /^\d+$/.test(String(node.id)) && Number(node.id) <= 1_000_000 ? Number(node.id) : 0)) + 1,
      )
      set({
        graphNodes,
        graphLinks,
        snapshots,
        graphTabs,
        nodeComments,
        lockedNodes: graphNodes.filter(node => node.locked).map(node => node.id),
        hiddenNodes: graphNodes.filter(node => node.hidden).map(node => node.id),
        graphNodeIdCounter: nextCounter,
      })
      return { success: true, source: 'fallback', warning: 'IndexedDB 读取失败，当前使用本地缓存；请重试读取以确认数据状态。' }
    }
  },
  })
}
