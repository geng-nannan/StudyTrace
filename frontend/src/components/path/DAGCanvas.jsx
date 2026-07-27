/**
 * DAGCanvas — @xyflow/react DAG visualization wrapper
 * Safari compatible: uses pure SVG custom nodes
 */
import { useCallback, useMemo, useEffect, useState } from 'react'
import {
  ReactFlow,
  Controls,
  Background,
  MiniMap,
  useNodesState,
  useEdgesState,
  MarkerType,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { useStore } from '../../store/useStore.js'
import PathNode from './PathNode.jsx'

/** Edge style presets by link type */
const EDGE_STYLES = {
  prerequisite: {
    style: { stroke: '#6366f1', strokeWidth: 2 },
    markerEnd: { type: MarkerType.ArrowClosed, color: '#6366f1' },
  },
  hierarchy_parent: {
    style: { stroke: '#22c55e', strokeWidth: 2 },
    markerEnd: { type: MarkerType.ArrowClosed, color: '#22c55e' },
  },
  hierarchy_child: {
    style: { stroke: '#a855f7', strokeWidth: 1.5, strokeDasharray: '5,5' },
    markerEnd: { type: MarkerType.ArrowClosed, color: '#a855f7' },
  },
  parallel: {
    style: { stroke: '#f59e0b', strokeWidth: 1.5, strokeDasharray: '8,4' },
  },
  related: {
    style: { stroke: '#9ca3af', strokeWidth: 1 },
  },
}

const nodeTypes = { pathNode: PathNode }

export default function DAGCanvas() {
  const graphNodes = useStore(s => s.graphNodes)
  const graphLinks = useStore(s => s.graphLinks)
  const pathNodeStatusMap = useStore(s => s.pathNodeStatusMap)
  const dagViewMode = useStore(s => s.dagViewMode)
  const dagZpdHighlight = useStore(s => s.dagZpdHighlight)
  const dagMasteryFilter = useStore(s => s.dagMasteryFilter)
  const selectDagNode = useStore(s => s.selectDagNode)
  const dagSelectedNodeId = useStore(s => s.dagSelectedNodeId)

  // Convert graphNodes → xyflow nodes
  const initialNodes = useMemo(() => {
    return graphNodes.map((node, index) => {
      const status = pathNodeStatusMap[String(node.id)] || 'unlocked'
      const isZPD = status === 'zpd'
      const isMastered = status === 'mastered'
      const isLocked = status === 'locked'

      return {
        id: String(node.id),
        type: 'pathNode',
        position: {
          x: (index % 4) * 200 + 50,
          y: Math.floor(index / 4) * 120 + 50,
        },
        data: {
          label: node.label,
          status,
          difficultyLevel: node.difficultyLevel || 3,
          category: node.category || 'concept',
          isZPD,
          isMastered,
          isLocked,
          zpdHighlight: dagZpdHighlight,
        },
      }
    })
  }, [graphNodes, pathNodeStatusMap, dagZpdHighlight])

  // Convert graphLinks → xyflow edges
  const initialEdges = useMemo(() => {
    return graphLinks.map((link, index) => {
      const linkType = link.linkType || 'related'
      const edgeConfig = EDGE_STYLES[linkType] || EDGE_STYLES.related

      return {
        id: `e${index}-${link.source}-${link.target}`,
        source: String(link.source),
        target: String(link.target),
        label: link.label || '',
        style: edgeConfig.style,
        markerEnd: edgeConfig.markerEnd,
        animated: linkType === 'prerequisite',
      }
    })
  }, [graphLinks])

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)

  // Update nodes/edges when data changes
  useEffect(() => {
    setNodes(initialNodes)
    setEdges(initialEdges)
  }, [initialNodes, initialEdges, setNodes, setEdges])

  const onNodeClick = useCallback((_event, node) => {
    selectDagNode(node.id)
  }, [selectDagNode])

  // Auto-layout: hierarchical positioning
  useEffect(() => {
    if (dagViewMode === 'hierarchical') {
      // Simple grid layout by group
      const groupedNodes = {}
      graphNodes.forEach(n => {
        const g = n.group || 1
        if (!groupedNodes[g]) groupedNodes[g] = []
        groupedNodes[g].push(n)
      })

      const positionedNodes = []
      let xOffset = 0
      Object.keys(groupedNodes).sort().forEach(groupKey => {
        const group = groupedNodes[groupKey]
        group.forEach((node, i) => {
          positionedNodes.push({
            id: String(node.id),
            position: { x: xOffset, y: i * 140 + 30 },
          })
        })
        xOffset += 260
      })

      setNodes(nds => nds.map(n => {
        const pos = positionedNodes.find(p => p.id === n.id)
        return pos ? { ...n, position: pos.position } : n
      }))
    }
  }, [dagViewMode, graphNodes, setNodes])

  return (
    <div className="w-full h-full min-h-[500px] bg-white rounded-xl border border-gray-200">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        nodeTypes={nodeTypes}
        fitView
        attributionPosition="bottom-left"
        minZoom={0.3}
        maxZoom={2}
        defaultEdgeOptions={{
          type: 'smoothstep',
        }}
      >
        <Controls />
        <Background color="#f1f5f9" gap={20} />
        <MiniMap
          nodeColor={(node) => {
            const status = node.data?.status
            if (status === 'mastered') return '#22c55e'
            if (status === 'zpd') return '#f59e0b'
            if (status === 'locked') return '#9ca3af'
            return '#3b82f6'
          }}
          maskColor="rgba(0,0,0,0.08)"
        />
      </ReactFlow>
    </div>
  )
}
