/**
 * Learning Slice 单元测试 — 使用真实 Zustand create()
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { create } from 'zustand'
import { createLearningSlice } from '../../store/slices/learningSlice.js'

vi.mock('../../utils/storage.js', () => ({
  loadDataSync: vi.fn(() => null),
  saveDataSync: vi.fn(() => true),
  STORAGE_KEYS: {
    NOTES: 'smartstudy_notes_v2', FLASHCARDS: 'smartstudy_flashcards_v3', CYCLE_LOGS: 'smartstudy_cycle_logs_v2',
    CONTENT_LINKS: 'smartstudy_content_links_v2', GLOBAL_TAGS: 'smartstudy_global_tags_v2',
    EXAMS: 'smartstudy_exams', MASTERY_MILESTONES: 'smartstudy_mastery_milestones_v2',
    MIGRATION_V2: 'smartstudy_migration_v2',
  },
}))

vi.mock('../../db/db.js', () => ({
  db: {
    reflections: { put: vi.fn(() => Promise.resolve()) },
    feynmanSessions: { put: vi.fn(() => Promise.resolve()) },
    cycleLogs: { put: vi.fn(() => Promise.resolve()) },
    contentLinks: { put: vi.fn(() => Promise.resolve()) },
    tags: { put: vi.fn(() => Promise.resolve()) },
    exams: { put: vi.fn(() => Promise.resolve()) },
    masteryMilestones: { put: vi.fn(() => Promise.resolve()) },
  },
}))

vi.mock('../../data/reflectionPrompts.js', () => ({
  getDailyPrompts: vi.fn(() => ['今天学了什么？', '有什么困惑？']),
}))

vi.mock('../../data/feynmanTemplates.js', () => ({
  default: [
    { name: '通用模板', steps: ['描述概念', '举例说明', '类比联系'] },
    { name: '对比模板', steps: ['A的特点', 'B的特点', '异同点'] },
  ],
}))

function createTestStore() {
  return create((set, get) => ({
    ...createLearningSlice(set, get),
    checkAchievements: vi.fn(),
    _recordStudyActivity: vi.fn(),
    notes: [],
    flashcards: [],
    graphNodes: [],
    pomodoroSessions: [],
    reviewLog: [],
  }))
}

describe('createLearningSlice', () => {
  let useStore

  beforeEach(() => {
    useStore = createTestStore()
    vi.clearAllMocks()
  })

  // Reflections
  it('should add a reflection', () => {
    const ref = useStore.getState().addReflection({ title: 'Daily', content: 'I learned something', type: 'daily' })
    expect(ref.id).toBeTruthy()
    expect(ref.title).toBe('Daily')
    expect(useStore.getState().reflections.length).toBe(1)
  })

  it('should update a reflection', () => {
    const ref = useStore.getState().addReflection({ title: 'Original' })
    useStore.getState().updateReflection(ref.id, { title: 'Updated' })
    expect(useStore.getState().reflections.find(r => r.id === ref.id).title).toBe('Updated')
  })

  it('should delete a reflection', () => {
    const ref = useStore.getState().addReflection({ title: 'To Delete' })
    useStore.getState().deleteReflection(ref.id)
    expect(useStore.getState().reflections.length).toBe(0)
  })

  it('should reorder reflections', () => {
    const r1 = useStore.getState().addReflection({ title: 'R1' })
    const r2 = useStore.getState().addReflection({ title: 'R2' })
    useStore.getState().reorderReflections(r2.id, r1.id)
    expect(useStore.getState().reflections[0].id).toBe(r2.id)
  })

  it('should get today prompts', () => {
    const prompts = useStore.getState().getTodayPrompts()
    expect(prompts.length).toBe(2)
  })

  // Feynman
  it('should add a feynman session', () => {
    const session = useStore.getState().addFeynmanSession({ concept: 'Gravity', explanation: 'F = ma' })
    expect(session.id).toBeTruthy()
    expect(session.concept).toBe('Gravity')
    expect(useStore.getState().feynmanSessions.length).toBe(1)
  })

  it('should get feynman stats', () => {
    useStore.getState().addFeynmanSession({ concept: 'Test', finalLevel: 3, finalRating: '良好' })
    const stats = useStore.getState().getFeynmanStats()
    expect(stats.totalSessions).toBe(1)
    expect(stats.avgLevel).toBe(3)
  })

  // Learning Cycle
  it('should start a learning cycle for a note', () => {
    useStore.setState({ notes: [{ id: 'note1', title: 'Test Note', content: 'content' }] })
    const cycle = useStore.getState().startLearningCycle('note1')
    expect(cycle).toBeTruthy()
    expect(cycle.noteId).toBe('note1')
    expect(cycle.status).toBe('in_progress')
    expect(useStore.getState().learningCycleLogs.length).toBe(1)
  })

  it('should return null for invalid note', () => {
    const result = useStore.getState().startLearningCycle('nonexistent')
    expect(result).toBeNull()
  })

  it('should get active cycles', () => {
    useStore.setState({ notes: [{ id: 'n1', title: 'T1' }] })
    useStore.getState().startLearningCycle('n1')
    expect(useStore.getState().getActiveCycles().length).toBe(1)
  })

  // NCL-23：学习闭环必须能收口。五步（note / flashcard / review / feynman / reflection）
  // 在应用里各有一条完成路径，这里把它们一次走完，断言闭环状态与「完整闭环」标记。
  it('五步全部完成时闭环收口为 completed，并置 fullCycleCompleted', () => {
    useStore.setState({ notes: [{ id: 'n1', title: 'T1' }] })
    const cycle = useStore.getState().startLearningCycle('n1')
    const { updateCycleStep } = useStore.getState()

    expect(cycle.completedSteps).toBe(1) // note 步在建档时即完成

    updateCycleStep(cycle.id, 'flashcard', { completed: true, generatedCount: 3 })
    updateCycleStep(cycle.id, 'review', { completed: true, reviewedCount: 3, totalCount: 3 })
    updateCycleStep(cycle.id, 'feynman', { completed: true, sessionId: 's1', level: 4 })
    updateCycleStep(cycle.id, 'reflection', { completed: true, reflectionId: 'r1' })

    const done = useStore.getState().learningCycleLogs.find(c => c.id === cycle.id)
    expect(done.completedSteps).toBe(5)
    expect(done.status).toBe('completed')
    expect(done.completedAt).toBeTruthy()
    expect(done.fullCycleCompleted).toBe(true)
    expect(useStore.getState().getActiveCycles()).toHaveLength(0)
  })

  // Content Links
  it('should add a content link', () => {
    const link = useStore.getState().addContentLink('note', 'n1', 'flashcard', 'f1', 'derived')
    expect(link).toBeTruthy()
    expect(link.sourceType).toBe('note')
    expect(useStore.getState().contentLinks.length).toBe(1)
  })

  it('should not add duplicate content links', () => {
    useStore.getState().addContentLink('note', 'n1', 'flashcard', 'f1', 'derived')
    const result = useStore.getState().addContentLink('note', 'n1', 'flashcard', 'f1', 'derived')
    expect(result).toBeNull()
    expect(useStore.getState().contentLinks.length).toBe(1)
  })

  it('should remove a content link by id', () => {
    const link = useStore.getState().addContentLink('note', 'n1', 'flashcard', 'f1', 'derived')
    useStore.getState().removeContentLink(link.id)
    expect(useStore.getState().contentLinks.length).toBe(0)
  })

  // Global Tags
  it('should add a global tag', () => {
    const tag = useStore.getState().addGlobalTag('Mathematics')
    expect(tag).toBeTruthy()
    expect(tag.name).toBe('Mathematics')
    expect(useStore.getState().globalTags.length).toBe(1)
  })

  it('should not add duplicate global tag', () => {
    useStore.getState().addGlobalTag('Math')
    const result = useStore.getState().addGlobalTag('Math')
    expect(result.name).toBe('Math')
    expect(useStore.getState().globalTags.length).toBe(1)
  })

  it('should remove a global tag and clean references', () => {
    useStore.getState().addGlobalTag('Physics')
    useStore.setState({
      notes: [{ id: 'n1', tags: ['Physics'] }],
      flashcards: [{ id: 'f1', tags: ['Physics'] }],
      graphNodes: [{ id: 'g1', tags: ['Physics'] }],
    })
    useStore.getState().removeGlobalTag(useStore.getState().globalTags[0].id)
    expect(useStore.getState().globalTags.length).toBe(0)
    expect(useStore.getState().notes[0].tags).not.toContain('Physics')
  })

  it('should get all tags as names', () => {
    useStore.getState().addGlobalTag('A')
    useStore.getState().addGlobalTag('B')
    const names = useStore.getState().getAllTags()
    expect(names).toContain('A')
    expect(names).toContain('B')
  })

  // Exams
  it('should add an exam', () => {
    const exam = useStore.getState().addExam({ name: 'Midterm', subject: 'Math', examDate: new Date(Date.now() + 7 * 86400000).toISOString() })
    expect(exam.id).toBeTruthy()
    expect(exam.name).toBe('Midterm')
    expect(useStore.getState().exams.length).toBe(1)
  })

  it('should get upcoming exams', () => {
    useStore.getState().addExam({ name: 'Future Exam', examDate: new Date(Date.now() + 10 * 86400000).toISOString() })
    expect(useStore.getState().getUpcomingExams().length).toBe(1)
  })

  it('should get urgent exams', () => {
    useStore.getState().addExam({ name: 'Soon', examDate: new Date(Date.now() + 3 * 86400000).toISOString() })
    expect(useStore.getState().getUrgentExams(7).length).toBe(1)
  })

  it('should calculate exam days left', () => {
    const exam = useStore.getState().addExam({ name: 'Test', examDate: new Date(Date.now() + 5 * 86400000).toISOString() })
    const days = useStore.getState().getExamDaysLeft(exam.id)
    expect(days).toBeGreaterThanOrEqual(4)
    expect(days).toBeLessThanOrEqual(6)
  })

  // Search
  it('globalSearch should find matching items', () => {
    useStore.setState({
      notes: [{ id: 'n1', title: 'Algebra Basics', content: 'algebra equations', tags: ['math'] }],
      flashcards: [{ id: 'f1', front: 'What is algebra?', back: 'Math branch' }],
      graphNodes: [{ id: 'g1', label: 'Algebra', content: '' }],
    })
    const results = useStore.getState().globalSearch('algebra')
    expect(results.notes.length).toBe(1)
    expect(results.flashcards.length).toBe(1)
    expect(results.nodes.length).toBe(1)
  })

  // Mastery
  it('should get mastery color based on percentage', () => {
    expect(useStore.getState().getMasteryColor(85)).toBe('#22c55e')
    expect(useStore.getState().getMasteryColor(65)).toBe('#eab308')
    expect(useStore.getState().getMasteryColor(0)).toBe('#94a3b8')
  })
})
