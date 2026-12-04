/**
 * Learning Slice — 学习循环管理
 * 从原 useStore.js 行 1014-1850 区域提取
 * 包含：cycleLogs, reflections, feynmanSessions, contentLinks, globalTags, exams
 */
import { saveDataSync, loadDataSync, STORAGE_KEYS } from '../../utils/storage.js'
import { db } from '../../db/db.js'
import { getDailyPrompts } from '../../data/reflectionPrompts.js'
import feynmanTemplatesData from '../../data/feynmanTemplates.js'
import { generateId } from '../../utils/id.js'
import { toLocalDateKey, parseLocalDate } from '../../utils/date.js'

const TAG_COLORS = ['#6366f1', '#8b5cf6', '#ec4899', '#f43f5e', '#f97316', '#eab308', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6']

export const createLearningSlice = (set, get) => ({
  // ==================== State ====================
  reflections: [],
  reflectionPrompts: loadDataSync('smartstudy_reflection_prompts') || null,
  feynmanSessions: [],
  feynmanTemplates: feynmanTemplatesData,
  learningCycleLogs: [],
  contentLinks: [],
  globalTags: [],
  exams: [],
  masteryMilestones: [],
  _migrationV2Done: loadDataSync(STORAGE_KEYS.MIGRATION_V2) || false,

  // ==================== Reflections ====================
  addReflection: (reflectionData) => {
    const newRef = {
      id: generateId(),
      title: reflectionData.title || `反思 ${new Date().toLocaleDateString('zh-CN')}`,
      content: reflectionData.content || '',
      prompts: reflectionData.prompts || [],
      answers: reflectionData.answers || [],
      relatedNoteIds: reflectionData.relatedNoteIds || [],
      relatedNodeIds: reflectionData.relatedNodeIds || [],
      type: reflectionData.type || 'daily',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    const updated = [...get().reflections, newRef].slice(-100)
    set({ reflections: updated })
    saveDataSync('smartstudy_reflections', updated)
    db.reflections.put(newRef).catch(err => console.warn('[DB] reflections.put 失败:', err))
    setTimeout(() => get().checkAchievements(), 200)
    setTimeout(() => {
      const currentState = get()
      if (reflectionData.relatedNoteIds && reflectionData.relatedNoteIds.length > 0) {
        reflectionData.relatedNoteIds.forEach(noteId => { currentState.addContentLink('reflection', newRef.id, 'note', noteId, 'reflected') })
      }
      if (reflectionData.pomodoroId) { currentState.addContentLink('reflection', newRef.id, 'pomodoro', reflectionData.pomodoroId, 'reflected') }
      const activeCycle = currentState.learningCycleLogs.find(c => c.noteId === reflectionData.noteId && c.status === 'in_progress')
      if (activeCycle) { currentState.updateCycleStep(activeCycle.id, 'reflection', { completed: true, reflectionId: newRef.id }) }
    }, 200)
    return newRef
  },
  updateReflection: (id, updates) => {
    const updated = get().reflections.map(r => r.id === id ? { ...r, ...updates, updatedAt: new Date().toISOString() } : r)
    set({ reflections: updated }); saveDataSync('smartstudy_reflections', updated)
  },
  deleteReflection: (id) => {
    const updated = get().reflections.filter(r => r.id !== id)
    set({ reflections: updated }); saveDataSync('smartstudy_reflections', updated)
  },
  reorderReflections: (fromId, toId) => {
    const reflections = [...get().reflections]
    const fromIdx = reflections.findIndex(r => r.id === fromId)
    const toIdx = reflections.findIndex(r => r.id === toId)
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return
    const [moved] = reflections.splice(fromIdx, 1)
    reflections.splice(toIdx, 0, moved)
    set({ reflections }); saveDataSync('smartstudy_reflections', reflections)
  },
  getTodayPrompts: () => {
    const today = toLocalDateKey()
    const cached = get().reflectionPrompts
    if (cached && cached.date === today) return cached.prompts
    const prompts = getDailyPrompts()
    const toSave = { date: today, prompts }
    set({ reflectionPrompts: toSave }); saveDataSync('smartstudy_reflection_prompts', toSave)
    return prompts
  },
  getRecentReflections: (limit = 5) => {
    return [...get().reflections].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, limit)
  },
  getWeeklySummary: () => {
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString()
    const weekRefs = get().reflections.filter(r => r.createdAt >= weekAgo)
    if (weekRefs.length === 0) return null
    return {
      count: weekRefs.length,
      types: { daily: weekRefs.filter(r => r.type === 'daily').length, weekly: weekRefs.filter(r => r.type === 'weekly').length, monthly: weekRefs.filter(r => r.type === 'monthly').length },
      latest: weekRefs.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0],
    }
  },

  // ==================== Feynman ====================
  addFeynmanSession: (sessionData) => {
    const masteryBefore = sessionData.nodeId ? get().getNodeMastery(sessionData.nodeId) : 0
    const newSession = {
      id: generateId(),
      concept: sessionData.concept || '',
      nodeId: sessionData.nodeId || null,
      explanation: sessionData.explanation || '',
      iterations: sessionData.iterations || [],
      finalLevel: sessionData.finalLevel || 0,
      finalRating: sessionData.finalRating || '',
      gapsResolved: sessionData.gapsResolved || [],
      cardsGenerated: sessionData.cardsGenerated || [],
      duration: sessionData.duration || 0,
      createdAt: new Date().toISOString(),
      coverageScore: 0,
      missedConcepts: [],
      masteryChange: { before: masteryBefore, after: 0, delta: 0 },
      templateUsed: sessionData.templateUsed || null,
    }
    const sessions = [...get().feynmanSessions, newSession].slice(-100)
    set({ feynmanSessions: sessions })
    saveDataSync('smartstudy_feynman_sessions', sessions)
    db.feynmanSessions.put(newSession).catch(err => console.warn('[DB] feynmanSessions.put 失败:', err))
    get()._recordStudyActivity()
    setTimeout(() => get().checkAchievements(), 200)
    setTimeout(() => {
      const currentState = get()
      const coverage = currentState.calculateCoverageScore(newSession.id)
      const masteryAfter = sessionData.nodeId ? currentState.getNodeMastery(sessionData.nodeId) : masteryBefore
      const updatedSessions = currentState.feynmanSessions.map(s => {
        if (s.id !== newSession.id) return s
        return { ...s, coverageScore: coverage.score, missedConcepts: coverage.missedConcepts, masteryChange: { before: masteryBefore, after: masteryAfter, delta: masteryAfter - masteryBefore } }
      })
      set({ feynmanSessions: updatedSessions })
      saveDataSync('smartstudy_feynman_sessions', updatedSessions)
      if (sessionData.nodeId) { currentState.checkMasteryMilestone(sessionData.nodeId) }
      if (sessionData.nodeId) { currentState.addContentLink('feynman', newSession.id, 'graphNode', sessionData.nodeId, 'studied') }
      const activeCycle = currentState.learningCycleLogs.find(c => c.noteId === sessionData.noteId && c.status === 'in_progress')
      if (activeCycle) { currentState.updateCycleStep(activeCycle.id, 'feynman', { completed: true, sessionId: newSession.id, level: sessionData.finalLevel }) }
    }, 200)
    return newSession
  },
  reorderFeynmanSessions: (fromId, toId) => {
    const sessions = [...get().feynmanSessions]
    const fromIdx = sessions.findIndex(s => s.id === fromId)
    const toIdx = sessions.findIndex(s => s.id === toId)
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return
    const [moved] = sessions.splice(fromIdx, 1)
    sessions.splice(toIdx, 0, moved)
    set({ feynmanSessions: sessions }); saveDataSync('smartstudy_feynman_sessions', sessions)
  },
  getFeynmanStats: () => {
    const sessions = get().feynmanSessions
    if (sessions.length === 0) return { totalSessions: 0, avgLevel: 0, totalConcepts: 0, bestRating: '', recentConcepts: [] }
    const levels = sessions.map(s => s.finalLevel || 0)
    const avgLevel = Math.round(levels.reduce((a, b) => a + b, 0) / levels.length)
    const concepts = [...new Set(sessions.map(s => s.concept).filter(Boolean))]
    const ratings = ['还需努力', '一般', '良好', '优秀']
    const bestRating = ratings[Math.max(...sessions.map(s => ratings.indexOf(s.finalRating || '还需努力')))] || ''
    return { totalSessions: sessions.length, avgLevel, totalConcepts: concepts.length, bestRating, recentConcepts: concepts.slice(-5) }
  },

  // ==================== Learning Cycle ====================
  startLearningCycle: (noteId) => {
    const note = get().notes.find(n => n.id === noteId); if (!note) return null
    const cycle = {
      id: generateId(), noteId,
      steps: {
        note: { completed: true, skipped: false, timestamp: new Date().toISOString() },
        flashcard: { completed: false, skipped: false, generatedCount: 0, timestamp: null },
        review: { completed: false, skipped: false, reviewedCount: 0, totalCount: 0, timestamp: null },
        feynman: { completed: false, skipped: false, sessionId: null, level: null, timestamp: null },
        reflection: { completed: false, skipped: false, reflectionId: null, timestamp: null },
      },
      status: 'in_progress', completedSteps: 1,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), completedAt: null,
    }
    const cycles = [...get().learningCycleLogs, cycle].slice(-200)
    set({ learningCycleLogs: cycles })
    saveDataSync(STORAGE_KEYS.CYCLE_LOGS, cycles)
    db.cycleLogs.put(cycle).catch(err => console.warn('[DB] cycleLogs.put 失败:', err))
    get()._recordStudyActivity()
    return cycle
  },
  updateCycleStep: (cycleId, stepName, data) => {
    const cycles = get().learningCycleLogs.map(c => {
      if (c.id !== cycleId) return c
      const updated = { ...c, steps: { ...c.steps, [stepName]: { ...c.steps[stepName], ...data } }, updatedAt: new Date().toISOString() }
      const stepKeys = ['note', 'flashcard', 'review', 'feynman', 'reflection']
      const completedSteps = stepKeys.filter(k => updated.steps[k].completed).length
      const anySkipped = stepKeys.some(k => updated.steps[k].skipped)
      updated.completedSteps = completedSteps
      if (completedSteps === 5) { updated.status = anySkipped ? 'partial' : 'completed'; updated.completedAt = new Date().toISOString() }
      return updated
    })
    set({ learningCycleLogs: cycles })
    saveDataSync(STORAGE_KEYS.CYCLE_LOGS, cycles)
    const updatedCycle = cycles.find(c => c.id === cycleId)
    if (updatedCycle) {
      const microResult = get().checkMicroCycle(cycleId)
      if (microResult.valid && !updatedCycle.microCycleCompleted) {
        const patchedCycles = get().learningCycleLogs.map(c => {
          if (c.id !== cycleId) return c
          return { ...c, microCycleCompleted: true, microCycleCompletedAt: new Date().toISOString(), microCycleSteps: microResult.steps }
        })
        set({ learningCycleLogs: patchedCycles })
        saveDataSync(STORAGE_KEYS.CYCLE_LOGS, patchedCycles)
      }
      const stepKeys = ['note', 'flashcard', 'review', 'feynman', 'reflection']
      const allCompleted = stepKeys.every(k => updatedCycle.steps[k].completed)
      const noneSkipped = stepKeys.every(k => !updatedCycle.steps[k].skipped)
      if (allCompleted && noneSkipped && !updatedCycle.fullCycleCompleted) {
        const patchedCycles = get().learningCycleLogs.map(c => {
          if (c.id !== cycleId) return c
          return { ...c, fullCycleCompleted: true, fullCycleCompletedAt: new Date().toISOString() }
        })
        set({ learningCycleLogs: patchedCycles })
        saveDataSync(STORAGE_KEYS.CYCLE_LOGS, patchedCycles)
      }
      if (updatedCycle.status === 'completed' || updatedCycle.status === 'partial' || updatedCycle.microCycleCompleted) {
        setTimeout(() => get().checkAchievements(), 200)
      }
    }
  },
  skipCycleStep: (cycleId, stepName) => { get().updateCycleStep(cycleId, stepName, { skipped: true, timestamp: new Date().toISOString() }) },
  getActiveCycles: () => {
    return get().learningCycleLogs.filter(c => c.status === 'in_progress').sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
  },
  getDailyCycleStats: () => {
    const today = toLocalDateKey()
    const todayCycles = get().learningCycleLogs.filter(c => toLocalDateKey(new Date(c.createdAt)) === today)
    return { total: todayCycles.length, completed: todayCycles.filter(c => c.status === 'completed').length, partial: todayCycles.filter(c => c.status === 'partial').length, inProgress: todayCycles.filter(c => c.status === 'in_progress').length }
  },
  getNoteCycleProgress: (noteId) => {
    return get().learningCycleLogs.find(c => c.noteId === noteId && c.status === 'in_progress') || null
  },
  checkMicroCycle: (cycleId) => {
    const cycle = get().learningCycleLogs.find(c => c.id === cycleId); if (!cycle) return { valid: false }
    const INPUT_TYPES = ['note', 'review']; const OUTPUT_TYPES = ['flashcard', 'feynman', 'reflection']
    const effectivelyCompleted = Object.entries(cycle.steps || {}).filter(([, val]) => val.completed).map(([key]) => key)
    if (effectivelyCompleted.length < 3) return { valid: false }
    const hasInput = effectivelyCompleted.some(s => INPUT_TYPES.includes(s))
    const hasOutput = effectivelyCompleted.some(s => OUTPUT_TYPES.includes(s))
    if (!hasInput || !hasOutput) return { valid: false, reason: 'lack_input_or_output' }
    return { valid: true, steps: effectivelyCompleted.slice(0, 3) }
  },
  getMicroCycleStatus: () => {
    const logs = get().learningCycleLogs || []
    return { totalMicroCycles: logs.filter(l => l.microCycleCompleted).length, totalFullCycles: logs.filter(l => l.fullCycleCompleted).length, lastMicroCycle: logs.find(l => l.microCycleCompleted) || null }
  },
  getRecommendedNextStep: (cycleId) => {
    const cycle = get().learningCycleLogs.find(c => c.id === cycleId); if (!cycle || cycle.status !== 'in_progress') return null
    const stepOrder = ['note', 'flashcard', 'review', 'feynman', 'reflection']
    // icon 存 CuteIcon 名而非 emoji——与 components/review/ReviewQueueItem.jsx 的既有惯例一致。
    // 注：这条链路目前没有 UI 消费方（台账 R4-N03「学习闭环没有启动入口」）：
    // analyticsSlice.getNextStepRecommendation 会调它，但返回值里的 icon 没有渲染点。
    const navMap = {
      note: { path: '/notes', label: '查看笔记', icon: 'note' },
      flashcard: { path: '/flashcards', label: '生成闪卡', icon: 'layers' },
      review: { path: '/review', label: '复习闪卡', icon: 'book' },
      feynman: { path: '/notes', label: '费曼讲解', icon: 'graduation' },
      reflection: { path: '/analytics', label: '写反思', icon: 'insight' },
    }
    for (const step of stepOrder) {
      const stepData = cycle.steps[step]
      if (stepData && !stepData.completed && !stepData.skipped) return navMap[step] || null
    }
    return null
  },
  calculateCoverageScore: (sessionId) => {
    const session = get().feynmanSessions.find(s => s.id === sessionId)
    if (!session) return { score: 0, missedConcepts: [], coveredConcepts: [] }
    const concept = session.concept || ''; const explanation = session.explanation || ''
    const node = session.nodeId ? get().graphNodes.find(n => n.id === session.nodeId) : null
    const coreConcepts = []
    if (concept) coreConcepts.push(concept)
    if (node && node.content) { const fragments = node.content.split(/[，。、；]/).filter(f => f.trim().length > 2).slice(0, 5); fragments.forEach(f => coreConcepts.push(f.trim())) }
    if (node && node.tags) { node.tags.forEach(t => coreConcepts.push(t)) }
    if (coreConcepts.length === 0) return { score: 100, missedConcepts: [], coveredConcepts: [concept] }
    const coveredConcepts = coreConcepts.filter(c => explanation.toLowerCase().includes(c.toLowerCase()))
    const missedConcepts = coreConcepts.filter(c => !explanation.toLowerCase().includes(c.toLowerCase()))
    const score = Math.round((coveredConcepts.length / coreConcepts.length) * 100)
    return { score, missedConcepts, coveredConcepts }
  },
  getFeynmanTemplate: (concept) => {
    const templates = get().feynmanTemplates || feynmanTemplatesData
    if (!concept) return templates[0]
    if (concept.includes('对比') || concept.includes('异同') || concept.includes('区别')) return templates[1]
    if (concept.includes('原因') || concept.includes('结果') || concept.includes('因果')) return templates[2]
    return templates[0]
  },

  // ==================== Content Links ====================
  addContentLink: (sourceType, sourceId, targetType, targetId, linkType) => {
    const exists = get().contentLinks.some(l => l.sourceType === sourceType && l.sourceId === sourceId && l.targetType === targetType && l.targetId === targetId && l.linkType === linkType)
    if (exists) return null
    const link = { id: generateId(), sourceType, sourceId, targetType, targetId, linkType, createdAt: new Date().toISOString() }
    const links = [...get().contentLinks, link].slice(-1000)
    set({ contentLinks: links })
    saveDataSync(STORAGE_KEYS.CONTENT_LINKS, links)
    db.contentLinks.put(link).catch(err => console.warn('[DB] contentLinks.put 失败:', err))
    return link
  },
  removeContentLink: (linkId) => {
    const links = get().contentLinks.filter(l => l.id !== linkId)
    set({ contentLinks: links }); saveDataSync(STORAGE_KEYS.CONTENT_LINKS, links)
  },
  removeLinksBySource: (sourceType, sourceId) => {
    const links = get().contentLinks.filter(l => !(l.sourceType === sourceType && l.sourceId === sourceId) && !(l.targetType === sourceType && l.targetId === sourceId))
    set({ contentLinks: links }); saveDataSync(STORAGE_KEYS.CONTENT_LINKS, links)
  },
  getLinkedContent: (type, id) => {
    const links = get().contentLinks.filter(l => (l.sourceType === type && l.sourceId === id) || (l.targetType === type && l.targetId === id))
    const result = { notes: [], flashcards: [], nodes: [], feynman: [], reflections: [], pomodoro: [] }
    links.forEach(l => {
      const isSource = l.sourceType === type && l.sourceId === id
      const peerType = isSource ? l.targetType : l.sourceType
      const peerId = isSource ? l.targetId : l.sourceId
      let item = null
      if (peerType === 'note') item = get().notes.find(n => n.id === peerId)
      else if (peerType === 'flashcard') item = get().flashcards.find(c => c.id === peerId)
      else if (peerType === 'graphNode') item = get().graphNodes.find(n => n.id === peerId)
      else if (peerType === 'feynman') item = get().feynmanSessions.find(s => s.id === peerId)
      else if (peerType === 'reflection') item = get().reflections.find(r => r.id === peerId)
      else if (peerType === 'pomodoro') item = get().pomodoroSessions.find(p => p.id === peerId)
      if (item) {
        const keyMap = { note: 'notes', flashcard: 'flashcards', graphNode: 'nodes', feynman: 'feynman', reflection: 'reflections', pomodoro: 'pomodoro' }
        const key = keyMap[peerType]
        if (key) result[key].push({ ...item, linkType: l.linkType, linkId: l.id })
      }
    })
    return result
  },
  getLinkedContentSummary: (type, id) => {
    const linked = get().getLinkedContent(type, id)
    return { notes: linked.notes.length, flashcards: linked.flashcards.length, nodes: linked.nodes.length, feynman: linked.feynman.length, reflections: linked.reflections.length }
  },

  // ==================== Global Tags ====================
  addGlobalTag: (name, color) => {
    const trimmed = name.trim(); if (!trimmed) return null
    const exists = get().globalTags.find(t => t.name === trimmed); if (exists) return exists
    const tag = { id: generateId(), name: trimmed, color: color || TAG_COLORS[get().globalTags.length % TAG_COLORS.length], counts: { notes: 0, flashcards: 0, nodes: 0, feynman: 0, reflections: 0 }, createdAt: new Date().toISOString() }
    const tags = [...get().globalTags, tag]
    set({ globalTags: tags }); saveDataSync(STORAGE_KEYS.GLOBAL_TAGS, tags)
    db.tags.put(tag).catch(err => console.warn('[DB] tags.put 失败:', err))
    get().updateTagCounts()
    return tag
  },
  updateGlobalTag: (tagId, updates) => {
    const tags = get().globalTags.map(t => t.id === tagId ? { ...t, ...updates } : t)
    set({ globalTags: tags }); saveDataSync(STORAGE_KEYS.GLOBAL_TAGS, tags)
  },
  removeGlobalTag: (tagId) => {
    const tag = get().globalTags.find(t => t.id === tagId); if (!tag) return
    const notes = get().notes.map(n => ({ ...n, tags: (n.tags || []).filter(t => t !== tag.name) }))
    set({ notes }); saveDataSync(STORAGE_KEYS.NOTES, notes)
    const cards = get().flashcards.map(c => ({ ...c, tags: (c.tags || []).filter(t => t !== tag.name) }))
    set({ flashcards: cards }); saveDataSync(STORAGE_KEYS.FLASHCARDS, cards)
    const nodes = get().graphNodes.map(n => ({ ...n, tags: (n.tags || []).filter(t => t !== tag.name) }))
    set({ graphNodes: nodes }); saveDataSync('smartstudy_graph_nodes_v3', nodes)
    const tags = get().globalTags.filter(t => t.id !== tagId)
    set({ globalTags: tags }); saveDataSync(STORAGE_KEYS.GLOBAL_TAGS, tags)
  },
  updateTagCounts: () => {
    const state = get()
    const tags = state.globalTags.map(tag => {
      const counts = {
        notes: state.notes.filter(n => (n.tags || []).includes(tag.name)).length,
        flashcards: state.flashcards.filter(c => (c.tags || []).includes(tag.name)).length,
        nodes: state.graphNodes.filter(n => (n.tags || []).includes(tag.name)).length,
        feynman: (state.feynmanSessions || []).filter(s => (s.tags || []).includes(tag.name)).length,
        reflections: (state.reflections || []).filter(r => (r.tags || []).includes(tag.name)).length,
      }
      return { ...tag, counts }
    })
    set({ globalTags: tags }); saveDataSync(STORAGE_KEYS.GLOBAL_TAGS, tags)
  },
  getAllTags: () => get().globalTags.map(t => t.name).sort(),
  getTagsWithColors: (tagNames) => {
    return tagNames.map(name => {
      const tag = get().globalTags.find(t => t.name === name)
      return tag ? { name: tag.name, color: tag.color, id: tag.id } : { name, color: '#94a3b8', id: null }
    })
  },

  // ==================== Mastery ====================
  getNodeMastery: (nodeId) => {
    const node = get().graphNodes.find(n => n.id === nodeId); if (!node) return 0
    const relatedCards = get().flashcards.filter(c =>
      (c.tags || []).some(t => (node.tags || []).includes(t) || t.toLowerCase().includes(node.label.toLowerCase())) || c.front.toLowerCase().includes(node.label.toLowerCase())
    )
    if (relatedCards.length === 0) return 0
    const masteryScores = relatedCards.map(c => {
      const correctRatio = Math.min(1, (c.correctCount || 0) / 5)
      const levelRatio = Math.min(1, (c.intervalLevel || 0) / 5)
      return correctRatio * 0.4 + levelRatio * 0.6
    })
    return Math.round(masteryScores.reduce((a, b) => a + b, 0) / masteryScores.length * 100)
  },
  getMasteryColor: (masteryPercent) => {
    if (masteryPercent >= 80) return '#22c55e'
    if (masteryPercent >= 60) return '#eab308'
    if (masteryPercent >= 40) return '#f97316'
    if (masteryPercent > 0) return '#ef4444'
    return '#94a3b8'
  },
  checkMasteryMilestone: (nodeId) => {
    const mastery = get().getNodeMastery(nodeId)
    const milestones = [...get().masteryMilestones]
    const nodeEntry = milestones.find(m => m.nodeId === nodeId) || { nodeId, milestones: [], currentMastery: 0 }
    const LEVELS = [40, 60, 80]
    const newMilestones = []
    LEVELS.forEach(level => {
      if (mastery >= level && !nodeEntry.milestones.some(m => m.level === level)) {
        newMilestones.push({ level, achievedAt: new Date().toISOString() })
      }
    })
    if (newMilestones.length > 0) {
      nodeEntry.milestones = [...nodeEntry.milestones, ...newMilestones]
      nodeEntry.currentMastery = mastery
      const updated = milestones.filter(m => m.nodeId !== nodeId).concat(nodeEntry)
      set({ masteryMilestones: updated })
      saveDataSync(STORAGE_KEYS.MASTERY_MILESTONES, updated)
      db.masteryMilestones.put(nodeEntry).catch(err => console.warn('[DB] masteryMilestones.put 失败:', err))
      newMilestones.forEach(ms => {
        if (typeof window !== 'undefined') { window.dispatchEvent(new CustomEvent('mastery-milestone', { detail: { nodeId, level: ms.level } })) }
      })
      setTimeout(() => get().checkAchievements(), 200)
      return newMilestones
    }
    return []
  },

  // ==================== Exams ====================
  addExam: (examData) => {
    const newExam = {
      id: generateId(), name: examData.name || '未命名考试', subject: examData.subject || '',
      examDate: examData.examDate || new Date().toISOString(), location: examData.location || '',
      totalScore: examData.totalScore || null, notes: examData.notes || '',
      color: examData.color || '#6366f1', priority: examData.priority || 'medium',
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    }
    const updated = [...get().exams, newExam]
    set({ exams: updated }); saveDataSync(STORAGE_KEYS.EXAMS, updated)
    db.exams.put(newExam).catch(err => console.warn('[DB] exams.put 失败:', err))
    setTimeout(() => get().checkAchievements(), 200)
    return newExam
  },
  updateExam: (id, updates) => {
    const current = get().exams.find(e => e.id === id)
    if (!current) return Promise.resolve(false)
    const updatedExam = { ...current, ...updates, updatedAt: new Date().toISOString() }
    return db.exams.put(updatedExam).then(() => {
      const updated = get().exams.map(e => e.id === id ? updatedExam : e)
      set({ exams: updated })
      saveDataSync(STORAGE_KEYS.EXAMS, updated)
      get().invalidateDashboardSummary?.()
      return true
    }).catch((error) => {
      console.warn('[DB] exams.update 失败:', error)
      return false
    })
  },
  deleteExam: (id) => {
    return db.exams.delete(id).then(() => {
      const updated = get().exams.filter(e => e.id !== id)
      set({ exams: updated })
      saveDataSync(STORAGE_KEYS.EXAMS, updated)
      get().invalidateDashboardSummary?.()
      return true
    }).catch((error) => {
      console.warn('[DB] exams.delete 失败:', error)
      return false
    })
  },
  getExamDaysLeft: (examId) => {
    const exam = get().exams.find(e => e.id === examId); if (!exam) return null
    const now = new Date(); now.setHours(0, 0, 0, 0)
    const target = parseLocalDate(exam.examDate); target.setHours(0, 0, 0, 0)
    return Math.round((target - now) / 86400000)
  },
  getUpcomingExams: (limit = 10) => {
    const now = new Date(); now.setHours(0, 0, 0, 0)
    return [...get().exams].filter(e => parseLocalDate(e.examDate) >= now).sort((a, b) => parseLocalDate(a.examDate) - parseLocalDate(b.examDate)).slice(0, limit)
  },
  getUrgentExams: (days = 7) => {
    const now = new Date(); now.setHours(0, 0, 0, 0)
    const threshold = new Date(now); threshold.setDate(threshold.getDate() + days)
    return [...get().exams].filter(e => { const d = parseLocalDate(e.examDate); d.setHours(0, 0, 0, 0); return d >= now && d <= threshold }).sort((a, b) => parseLocalDate(a.examDate) - parseLocalDate(b.examDate))
  },

  // ==================== Search ====================
  parseNoteLinks: (content) => {
    const matches = content.match(/\[\[([^\]]+)\]\]/g) || []
    return matches.map(m => m.replace(/\[\[|\]\]/g, '').trim())
  },
  getRelatedNotes: (noteId) => {
    const note = get().notes.find(n => n.id === noteId); if (!note) return []
    const noteLinks = get().parseNoteLinks(note.content || '')
    const related = get().notes.filter(n => {
      if (n.id === noteId) return false
      if (noteLinks.includes(n.title)) return true
      const sharedTags = (n.tags || []).filter(t => (note.tags || []).includes(t))
      if (sharedTags.length > 0) return true
      const theirLinks = get().parseNoteLinks(n.content || '')
      if (theirLinks.includes(note.title)) return true
      return false
    })
    return related.slice(0, 6)
  },
  globalSearch: (query) => {
    const q = query.toLowerCase().trim()
    const empty = { notes: [], flashcards: [], nodes: [], wrongAnswers: [], reflections: [], feynmanSessions: [] }
    if (!q) return empty
    const matches = (...values) => values.some(value => typeof value === 'string' && value.toLowerCase().includes(q))
    const notes = (get().notes || []).filter(n => matches(n.title, n.content) || (Array.isArray(n.tags) && n.tags.some(tag => matches(tag)))).slice(0, 8)
    const flashcards = (get().flashcards || []).filter(c => matches(c.front, c.back)).slice(0, 8)
    const nodes = (get().graphNodes || []).filter(n => matches(n.label, n.content)).slice(0, 8)
    const wrongAnswers = (get().wrongAnswers || []).filter(w => matches(w.questionText, w.correctAnswer, w.subject, w.errorType) ||
      (Array.isArray(w.tags) && w.tags.some(tag => matches(tag)))).slice(0, 8)
    const reflections = (get().reflections || []).filter(r => matches(r.title, r.content)).slice(0, 5)
    const feynmanSessions = (get().feynmanSessions || []).filter(s => matches(s.concept, s.explanation)).slice(0, 5)
    return { notes, flashcards, nodes, wrongAnswers, reflections, feynmanSessions }
  },

  // ==================== Migration V2（async，直接从 Dexie 读取）====================
  migrateToV2: async () => {
    const done = get()._migrationV2Done
    try {
      // 即使标记为 true，也检查数据库是否有标签（修复旧错误标记）
      const existingTags = await db.tags.toArray()
      if (done && existingTags.length > 0) {
        return { success: true, alreadyMigrated: true }
      }
      // 从 Dexie 读取所有标签来源
      const [notes, flashcards, graphNodes] = await Promise.all([
        db.notes.toArray(),
        db.flashcards.toArray(),
        db.graphNodes.toArray(),
      ])
      const allTagNames = new Set()
      notes.forEach(n => (n.tags || []).forEach(t => allTagNames.add(t)))
      flashcards.forEach(c => (c.tags || []).forEach(t => allTagNames.add(t)))
      graphNodes.forEach(n => (n.tags || []).forEach(t => allTagNames.add(t)))
      // 空数据迁移也正确写入 localStorage 完成标志
      if (allTagNames.size === 0 && existingTags.length === 0) {
        set({ _migrationV2Done: true })
        saveDataSync(STORAGE_KEYS.MIGRATION_V2, true)
        return { success: true, count: 0 }
      }

      // 一个 Dexie 读写事务，禁止 clear，只新增缺失标签
      await db.transaction('rw', db.tags, async () => {
        const currentTags = await db.tags.toArray()
        const existingNames = new Set(currentTags.map(t => t.name))

        const toAdd = []
        let idx = currentTags.length // 颜色索引从已有标签之后开始
        for (const name of allTagNames) {
          if (!existingNames.has(name)) {
            toAdd.push({
              id: generateId(), name,
              color: TAG_COLORS[idx++ % TAG_COLORS.length],
              counts: { notes: 0, flashcards: 0, nodes: 0, feynman: 0, reflections: 0 },
              createdAt: new Date().toISOString(),
            })
          }
        }

        if (toAdd.length > 0) {
          await db.tags.bulkPut(toAdd)
        }
      })

      // 事务成功后才更新 Store 和 localStorage
      const finalTags = await db.tags.toArray()
      set({ globalTags: finalTags, _migrationV2Done: true })
      saveDataSync(STORAGE_KEYS.GLOBAL_TAGS, finalTags)
      saveDataSync(STORAGE_KEYS.MIGRATION_V2, true)
      console.log('[Migration] V2 数据迁移完成，标签总数 ' + finalTags.length + '，新增 ' + (finalTags.length - existingTags.length) + ' 个')
      return { success: true, count: finalTags.length }
    } catch (err) {
      console.error('[Migration] V2 迁移失败:', err)
      // 不设置完成标志，允许重试
      return { success: false, error: err.message }
    }
  },

  /** 从 IndexedDB 加载 */
  loadLearningFromDB: async () => {
    try {
      const cycleLogs = await db.cycleLogs.toArray()
      const contentLinks = await db.contentLinks.toArray()
      const reflections = await db.reflections.toArray()
      const feynmanSessions = await db.feynmanSessions.toArray()
      const exams = await db.exams.toArray()
      const tags = await db.tags.toArray()
      const masteryMilestones = await db.masteryMilestones.toArray()
      set({
        learningCycleLogs: cycleLogs.length > 0 ? cycleLogs.map(c => ({ ...c, microCycleCompleted: c.microCycleCompleted ?? false, microCycleCompletedAt: c.microCycleCompletedAt ?? null, microCycleSteps: c.microCycleSteps ?? [], fullCycleCompleted: c.fullCycleCompleted ?? false, fullCycleCompletedAt: c.fullCycleCompletedAt ?? null })) : (loadDataSync(STORAGE_KEYS.CYCLE_LOGS) || []),
        contentLinks: contentLinks.length > 0 ? contentLinks : (loadDataSync(STORAGE_KEYS.CONTENT_LINKS) || []),
        reflections: reflections.length > 0 ? reflections : (loadDataSync('smartstudy_reflections') || []),
        feynmanSessions: feynmanSessions.length > 0 ? feynmanSessions : (loadDataSync('smartstudy_feynman_sessions') || []),
        exams: exams.length > 0 ? exams : (loadDataSync(STORAGE_KEYS.EXAMS) || []),
        globalTags: tags.length > 0 ? tags : (loadDataSync(STORAGE_KEYS.GLOBAL_TAGS) || []),
        masteryMilestones: masteryMilestones.length > 0 ? masteryMilestones : (loadDataSync(STORAGE_KEYS.MASTERY_MILESTONES) || []),
      })
      return { success: true, source: 'indexedDB' }
    } catch (err) {
      console.warn('[DB] loadLearningFromDB 失败:', err)
      return { success: false, error: err instanceof Error ? err.message : String(err) }
    }
  },
})
