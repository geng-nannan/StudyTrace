/**
 * ST-P1-05：axe 页面检查的公共测试桩。
 *
 * 抽出来的原因：每个页面单独一个测试文件，避免整文件里 vi.doMock / 动态 import
 * 相互作用把 index 卡住（曾实测整文件跑 5 页时后 4 页全部 30s 超时）。
 */
import React from 'react'
// 注意：vitest 会把 vi.mock 提升到所有 import 之前，因此本文件**不能**在顶层
// 依赖任何被 mock 的模块导出。runAxe 由调用方直接从 axeHelper.js 引入。
import { vi, expect } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { runAxe, seriousViolations } from './axeHelper.js'

/** 可变 store 桩：测试里改 mockData 即可 */
export const mockDataRef = { current: {} }

const noop = () => {}
const asyncNoop = () => Promise.resolve()

vi.mock('../../store/useStore.js', () => {
  const hook = (selector) => (selector ? selector(mockDataRef.current) : mockDataRef.current)
  hook.getState = () => mockDataRef.current
  return { default: hook, useStore: hook }
})

vi.mock('../../components/ToastProvider.jsx', () => ({
  useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), dismiss: vi.fn() }),
}))

vi.mock('../../utils/applePress.js', () => ({
  useApplePress: () => ({ handlers: {}, style: {} }),
}))

vi.mock('../../lib/supabase.js', () => ({ isSupabaseReady: () => false }))

/** 页面用到的 store 动作全部给空实现；缺一个页面就白屏，所以宁可多补 */
const STUB_ACTION_NAMES = [
  'getWrongAnswerTrend', 'getAllTags', 'getDueFlashcards', 'getUnmasteredNodes', 'getWrongAnswerReviewStats',
  'getSkillTreeData', 'getRecentPLDelta', 'getBKTForNode', 'getProbabilityLearned',
  'loadReviewLog', 'loadAnalyticsFromDB', 'loadDashboardSummaryFromDB', 'loadLearningFromDB',
  'loadGamificationFromDB', 'loadPathFromDB', 'loadTagsFromDB', 'ensureFolderExists',
  'moveNote', 'archiveNote', 'addFlashcard', 'updateFlashcard', 'deleteFlashcard',
  'startScan', 'completeScan', 'setFilter', 'setSort', 'setSearch', 'resetFilters',
  'loadMoreWrongAnswers', 'reloadWrongAnswers', 'openManualEntry', 'closeManualEntry',
  'loadDueWrongAnswersFromDB', 'loadWrongAnswerSummaryFromDB', 'loadNotesFromDB',
  'loadFlashcardsFromDB', 'loadWrongAnswersFromDB', 'loadGraphFromDB',
  'loadExamPapersFromDB', 'loadPlannerFromDB', 'loadBKTFromDB', 'processReview',
  'submitWrongAnswerReview', 'updateWrongAnswer', 'updateBKT', 'recordConfirmedAnswer',
  'addWrongAnswer', 'addManualWrongAnswer', 'deleteWrongAnswer', 'batchDeleteWrongAnswers',
  'saveScanBatch', 'ensureTagsExist', 'invalidateDashboardSummary', 'checkAchievements',
  'updateMasteryFromExam', 'writeBackWrongAnswers', 'setScanningStatus',
  'setSubject', 'updateNote', 'addNote', 'deleteNote', 'saveSettings', 'updateSetting',
  'loadSettings', 'setTheme', 'setForceParams', 'setEdgeWidthMode', 'setGraphParams',
  'shouldShowPageGuide', 'dismissPageGuide', 'completeMilestone', 'isMilestoneComplete',
]

export function baseStore(overrides = {}) {
  const actions = Object.fromEntries(STUB_ACTION_NAMES.map(k => [k, asyncNoop]))
  return {
    notes: [], flashcards: [], wrongAnswers: [], graphNodes: [], graphLinks: [], folders: [],
    exams: [], studyTasks: [], examPapers: [], bktParams: {}, bktHistory: [],
    reviewLog: [], reflections: [], feynmanSessions: [], tags: [], globalTags: [],
    achievements: [], streak: { current: 0, longest: 0 }, studyDays: [], studyTime: {},
    dashboardSummary: null,
    theme: 'light', settings: {}, goals: {},
    forceParams: { charge: -300, linkDistance: 120, collisionRadius: 40 },
    edgeWidthMode: 'byStrength', graphParams: {},
    isAuthenticated: false, user: null, isCloudMode: false, isLocalMode: true, loading: false,
    getDueFlashcards: () => [], getUnmasteredNodes: () => [],
    // —— 以下为 2026-12-04 axe 扩面（6 → 17 页）补的成员 ——
    // 数组字段必须给真数组：页面常直接 .includes / .filter / .map，空实现会崩。
    starredCards: [], flashcardReviewLog: [], wrongAnswerReviewLog: [],
    examPapersPagination: { hasMore: false, loading: false },
    examPaperGenerating: false, examPaperGrading: false,
    dailyGenerateCount: 0, _paperTypeLabels: {},
    // 函数返回值的形状必须与页面用法匹配，不能一律 asyncNoop（那会返回 undefined）。
    getTagsWithColors: () => [],
    getFeynmanStats: () => ({ total: 0, avgCoverage: 0, recent: [] }),
    getFeynmanTemplate: () => ({ sections: [] }),
    getExamPaperById: () => null,
    getExamPaperStats: () => ({ total: 0, graded: 0, avgScore: 0 }),
    getTodayGoalProgress: () => ({ done: 0, total: 0 }),
    checkDailyLimit: () => ({ allowed: true, remaining: 10 }),
    previewFlashcardsFromNote: () => [],
    // plannerSlice.getWeekStats 的返回形状（页面会解构 total/completed/completionRate 等）
    getWeekStats: () => ({ total: 0, completed: 0, inProgress: 0, pending: 0, skipped: 0, completionRate: 0 }),
    // plannerSlice.getTasksByDate / getWeekTasks 返回数组（页面会 .filter / .map）
    getTasksByDate: () => [],
    getWeekTasks: () => [],
    plannerWeekStart: null,
    // —— pathSlice / 图谱相关（AdaptivePath 用）——
    // pathNodeStatusMap 是 { [nodeId]: 'mastered'|'zpd'|'locked' }，页面会 Object.keys/entries
    pathRecommendations: [], pathRecommendationsLoading: false,
    pathNodeStatusMap: {}, dagZpdHighlight: false, dagSelectedNodeId: null,
    graphMigrationStatus: null,
    getCurrentEnergyLevel: () => 50,
    habitStrength: {},
    loadDemoKnowledge: () => {},
    // pathSlice 动作：generateZpdPath / refreshPathRecommendations 返回 Promise，
    // migrateToDAG 同步；页面在 useEffect 里直接调，缺了会 ReferenceError。
    generateZpdPath: () => Promise.resolve([]),
    refreshPathRecommendations: () => Promise.resolve([]),
    migrateToDAG: () => {},
    selectDagNode: () => {},
    toggleZpdHighlight: () => {},
    ...actions,
    ...overrides,
  }
}

export function renderPage(node, path = '/') {
  return render(<MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>)
}

/**
 * 验收断言：critical + serious 必须为 0。
 * moderate / minor 打印出来（不静默），但不在本任务阻塞范围内。
 */
export function expectNoSeriousAxe(result, label) {
  const serious = seriousViolations(result).map(v => ({ id: v.id, nodes: v.nodes }))
  if (result.moderate.length || result.minor.length) {
    console.warn(
      `[axe][${label}] moderate=${JSON.stringify(result.moderate.map(v => v.id))} ` +
      `minor=${JSON.stringify(result.minor.map(v => v.id))}`
    )
  }
  expect({ label, serious }).toEqual({ label, serious: [] })
}

export { noop, asyncNoop }
