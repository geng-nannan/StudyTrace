/**
 * ST-P2 TDZ 回归：六页首屏必须能真实渲染。
 *
 * 复现的缺陷：ExamPapers / ExamTake / Feynman / Notes / Planner / Reflections
 * 首屏渲染抛 ReferenceError: Cannot access 'X' before initialization。
 *
 * 本文件是真的渲染组件、断言首屏关键文案出现，并捕获 console.error 与未捕获异常，
 * 不做任何 try/catch 掩盖，也不 mock 掉出问题的那一层。
 */
import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

// ─── 可变 store 桩 ───────────────────────────────────────────
let mockData = {}
/** 当前用例的试卷（getExamPaperById 的返回值）。声明必须在 mock 工厂之前，避免作用域错位。 */
let currentExamPaper = null
const noop = () => {}
const asyncNoop = () => Promise.resolve()

vi.mock('../../store/useStore.js', () => {
  const hook = (selector) => (selector ? selector(mockData) : mockData)
  hook.getState = () => mockData
  return { default: hook, useStore: hook }
})

vi.mock('../../components/ToastProvider.jsx', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), dismiss: vi.fn() }),
}))

vi.mock('../../utils/applePress.js', () => ({
  useApplePress: () => ({ handlers: {}, style: {} }),
}))

vi.mock('../../lib/supabase.js', () => ({ isSupabaseReady: () => false }))

vi.mock('../../services/aiClient.js', () => ({
  default: { quiz: vi.fn(), gradeExam: vi.fn(), generateExam: vi.fn(), wrongAnswer: vi.fn() },
  aiClient: { quiz: vi.fn() },
}))

const ACTION_NAMES = [
  'loadNotesFromDB', 'loadFlashcardsFromDB', 'loadWrongAnswersFromDB', 'loadGraphFromDB',
  'loadExamPapersFromDB', 'loadPlannerFromDB', 'loadBKTFromDB', 'loadDashboardSummaryFromDB',
  'loadDueWrongAnswersFromDB', 'loadWrongAnswerSummaryFromDB', 'loadReflectionsFromDB',
  'loadFeynmanFromDB', 'loadLearningFromDB', 'loadAnalyticsFromDB', 'loadGamificationFromDB',
  'getWrongAnswerTrend', 'getWrongAnswerReviewStats', 'getAllTags', 'getDueFlashcards',
  'submitWrongAnswerReview', 'updateWrongAnswer', 'updateBKT', 'recordConfirmedAnswer',
  'addWrongAnswer', 'addManualWrongAnswer', 'deleteWrongAnswer', 'saveScanBatch',
  'ensureTagsExist', 'invalidateDashboardSummary', 'checkAchievements',
  'updateMasteryFromExam', 'writeBackWrongAnswers', 'setScanningStatus',
  'submitExamPaper', 'gradeExamPaper', 'startExamPaper', 'generateExamPaper',
  'updateExamPaper', 'deleteExamPaper',
  'saveNote', 'updateNote', 'addNote', 'deleteNote', 'createNote',
  'saveFeynman', 'updateFeynman', 'deleteFeynman', 'completeFeynman',
  'addStudyTask', 'updateStudyTask', 'deleteStudyTask', 'toggleTaskComplete',
  'addReflection', 'updateReflection', 'deleteReflection', 'saveReflection',
  'shouldShowPageGuide', 'dismissPageGuide', 'completeMilestone', 'isMilestoneComplete',
  'setTheme', 'updateSetting', 'loadSettings', 'setForceParams', 'setEdgeWidthMode',
  // 注意：不要把纯计算型读取方法写进这里 —— asyncNoop 会覆盖 syncReaders() 的实现，
  // 页面拿到的就是 Promise 而不是值。纯读取方法一律放 syncReaders()。
]

/** 纯计算型读取方法：返回真实形状的空结果，而不是 asyncNoop 的 Promise */
function syncReaders() {
  return {
    // 页面首屏直接用它取当前试卷。用模块级变量而不是 mockData 闭包，
    // 避免 vi.mock 工厂与测试作用域拿到不同实例。
    getExamPaperById: () => currentExamPaper,
    getExamPaperStats: () => ({ total: 0, graded: 0, pending: 0, avgScoreRate: 0, thisWeekCompleted: 0 }),
    checkDailyLimit: () => true,
    getTasksByDate: () => [],

    getFeynmanStats: () => ({ total: 0, avgCoverage: 0, streak: 0 }),
    getWeekStats: () => ({ total: 0, completed: 0, rate: 0 }),
    getDueFlashcards: () => [],
    getUnmasteredNodes: () => [],
    getWrongAnswerTrend: () => [],
    getWrongAnswerReviewStats: () => ({ graduated: 0, graduationRate: 0, dueCount: 0 }),
    getAllTags: () => [],
    getTagsWithColors: () => [],
    getCardTags: () => [],
  }
}

function baseStore(overrides = {}) {
  const actions = Object.fromEntries(ACTION_NAMES.map(k => [k, asyncNoop]))
  return {
    notes: [], flashcards: [], wrongAnswers: [], graphNodes: [], graphLinks: [], folders: [],
    exams: [], studyTasks: [], examPapers: [], feynmanSessions: [], reflections: [],
    bktParams: {}, bktHistory: [], reviewLog: [], tags: [], globalTags: [], achievements: [],
    starredCards: [], cardTags: [], hiddenNodes: [], lockedNodes: [], nodeComments: {},
    theme: 'light', settings: {}, goals: {},
    forceParams: { charge: -300, linkDistance: 120, collisionRadius: 40 },
    edgeWidthMode: 'byStrength', graphParams: {},
    scanningStatus: { isScanning: false, progress: '', lastResult: null, error: null },
    examPaperGenerating: false, examPaperGrading: false,
    streak: { current: 0, longest: 0 }, studyDays: [], studyTime: {},
    dashboardSummary: null,
    // 顺序要紧：actions 在前，syncReaders 在后 —— 否则 asyncNoop 会盖掉
    // getExamPaperById / checkDailyLimit 这类同步读取方法的真实返回值。
    ...actions,
    ...syncReaders(),
    ...overrides,
  }
}

/**
 * 用真实路由形状渲染：页面依赖 useParams / useSearchParams，
 * 直接塞一个 MemoryRouter 而不给 Route 会让 useParams 拿到空对象。
 */
function renderPage(node, path, routePath) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={routePath || '*'} element={node} />
      </Routes>
    </MemoryRouter>
  )
}

/** 收集渲染期间的所有错误：console.error + window error */
function captureErrors() {
  const errors = []
  const origError = console.error
  const onWindowError = (e) => errors.push(e.error || e.message)
  console.error = (...args) => {
    errors.push(args.map(a => (a instanceof Error ? a.stack || a.message : String(a))).join(' '))
  }
  window.addEventListener('error', onWindowError)
  return {
    errors,
    restore() {
      console.error = origError
      window.removeEventListener('error', onWindowError)
    },
  }
}

let captured
beforeEach(() => {
  mockData = baseStore()
  currentExamPaper = null
  captured = captureErrors()
})
afterEach(() => {
  captured.restore()
  cleanup()
  mockData = {}
})

/** 断言没有 TDZ / 未捕获异常 */
function expectNoCrash() {
  const tdz = captured.errors.filter(e => /Cannot access '.*' before initialization|is not defined|undefined is not a function/.test(String(e)))
  expect({ tdz: tdz.map(e => String(e).split('\n')[0]) }).toEqual({ tdz: [] })
}

// ===================== 六页 smoke =====================

describe('首屏渲染 TDZ 回归', () => {
  it('ExamPapers 首屏渲染：标题出现，无 TDZ', { timeout: 20000 }, async () => {
    mockData = baseStore({
      examPapers: [{
        id: 'p1', name: '基础卷 - 数学', paperType: 'basic', subject: '数学',
        status: 'graded', score: 80, totalScore: 100, generatedAt: '2026-11-01T02:00:00.000Z',
        questions: [], gradedResults: [], answers: {},
      }],
    })
    const { default: Page } = await import('../../pages/ExamPapers.jsx')
    renderPage(<Page />, '/exam-papers')
    expect(screen.getByRole('heading', { name: /试卷|考试/ })).toBeInTheDocument()
    expectNoCrash()
  })

  it('ExamTake 首屏渲染：作答界面出现，无 TDZ', { timeout: 20000 }, async () => {
    const paper = {
      id: 'p1', name: '基础卷 - 数学', paperType: 'basic', subject: '数学',
      status: 'in_progress', score: null, totalScore: 10,
      generatedAt: '2026-11-01T02:00:00.000Z', startedAt: '2026-11-01T02:00:00.000Z',
      questions: [{ index: 1, questionType: 'choice', questionText: '1+1=?', options: ['A. 1', 'B. 2'], correctAnswer: 'B', points: 10, difficulty: 'easy', sourceType: 'original', explanation: '', tags: [] }],
      gradedResults: [], answers: {},
    }
    currentExamPaper = paper
    mockData = baseStore({ examPapers: [paper] })
    const { default: Page } = await import('../../pages/ExamTake.jsx')
    // 真实路由：App.jsx:166 → exam-papers/:id/take
    renderPage(<Page />, '/exam-papers/p1/take', '/exam-papers/:id/take')

    // 作答界面稳定文案：试卷标题 h1 + 导航按钮
    // 用 screen.findBy 等首屏 effect 落定（paper 由 getExamPaperById 同步给到）
    expect(await screen.findByRole('heading', { level: 1, name: /基础卷/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /下一题|提交试卷/ })).toBeInTheDocument()
    expectNoCrash()
  })

  it('Feynman 首屏渲染：标题出现，无 TDZ', { timeout: 20000 }, async () => {
    const { default: Page } = await import('../../pages/Feynman.jsx')
    renderPage(<Page />, '/feynman')
    expect(screen.getByRole('heading', { level: 1, name: /费曼学习法/ })).toBeInTheDocument()
    expectNoCrash()
  })

  it('Flashcards 首屏渲染：闪卡列表出现，无 TDZ', { timeout: 20000 }, async () => {
    mockData = baseStore({
      flashcards: [{ id: 'fc-1', front: '二次函数顶点式是什么？', back: 'y=a(x-h)²+k', state: 1, tags: [], nextReviewDate: '2026-11-04T02:00:00.000Z', createdAt: '2026-11-01T02:00:00.000Z' }],
    })
    const { default: Page } = await import('../../pages/Flashcards.jsx')
    renderPage(<Page />, '/flashcards')
    expect(screen.getByText('二次函数顶点式是什么？')).toBeInTheDocument()
    expectNoCrash()
  })

  it('Notes 首屏渲染：笔记列表出现，无 TDZ', { timeout: 20000 }, async () => {
    mockData = baseStore({
      notes: [{ id: 'n1', title: '算术基础', content: '内容', folderId: null, tags: [], createdAt: '2026-11-01T02:00:00.000Z', updatedAt: '2026-11-02T02:00:00.000Z' }],
      noteLoadStatus: 'loaded',
    })
    const { default: Page } = await import('../../pages/Notes.jsx')
    renderPage(<Page />, '/notes')
    expect(screen.getByText('算术基础')).toBeInTheDocument()
    expectNoCrash()
  })

  it('Planner 首屏渲染：计划界面出现，无 TDZ', { timeout: 20000 }, async () => {
    mockData = baseStore({
      studyTasks: [{ id: 't1', title: '复习二次函数', date: '2026-11-08', status: 'pending', priority: 'high', estimatedMinutes: 30 }],
    })
    const { default: Page } = await import('../../pages/Planner.jsx')
    renderPage(<Page />, '/planner')
    expect(screen.getByRole('heading', { name: /计划/ })).toBeInTheDocument()
    expectNoCrash()
  })

  it('Reflections 首屏渲染：反思界面出现，无 TDZ', { timeout: 20000 }, async () => {
    const { default: Page } = await import('../../pages/Reflections.jsx')
    renderPage(<Page />, '/reflections')
    expect(screen.getByRole('heading', { name: /反思/ })).toBeInTheDocument()
    expectNoCrash()
  })
})
