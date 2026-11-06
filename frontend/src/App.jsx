import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Suspense, lazy, useEffect } from 'react'
import Layout from './components/Layout.jsx'
import PageTransition from './components/PageTransition.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import LoadingSpinner from './components/LoadingSpinner.jsx'
import useEnsureSliceLoaded from './hooks/useEnsureSliceLoaded.js'
import { useStore } from './store/useStore.js'
import { ClickEffectsProvider, ClickEffectsOverlay } from './components/ClickEffects.jsx'

const EMPTY_LOADERS = Object.freeze([])
const PAGE_LOADERS = Object.freeze({
  dashboard: Object.freeze([
    'loadDashboardSummaryFromDB',
    'migrateToV2',
  ]),
  notes: Object.freeze([
    'loadNotesFromDB',
    'loadGraphFromDB',
    'loadLearningFromDB',
    'loadFlashcardsFromDB',
    'migrateToV2',
  ]),
  flashcards: Object.freeze(['loadFlashcardsFromDB', 'loadNotesFromDB']),
  review: Object.freeze([
    'loadFlashcardsFromDB',
    'loadWrongAnswersFromDB',
    'loadGraphFromDB',
    'loadBKTFromDB',
    'loadPlannerFromDB',
    'loadLearningFromDB',
  ]),
  wrongAnswers: Object.freeze([
    'loadWrongAnswersFromDB',
    'loadGraphFromDB',
    'loadLearningFromDB',
  ]),
  wrongAnswerDetail: Object.freeze([
    'loadWrongAnswersFromDB',
    'loadGraphFromDB',
  ]),
  analytics: Object.freeze([
    'loadAnalyticsFromDB',
    'loadNotesFromDB',
    'loadFlashcardsFromDB',
    'loadWrongAnswersFromDB',
    'loadGraphFromDB',
  ]),
  examPapers: Object.freeze([
    'loadExamPapersFromDB',
    'loadWrongAnswersFromDB',
    'loadLearningFromDB',
  ]),
  exam: Object.freeze(['loadExamPapersFromDB']),
  planner: Object.freeze([
    'loadPlannerFromDB',
    'loadWrongAnswersFromDB',
    'loadBKTFromDB',
    'loadLearningFromDB',
  ]),
  adaptivePath: Object.freeze([
    'loadGraphFromDB',
    'loadPathFromDB',
    'loadBKTFromDB',
  ]),
  feynman: Object.freeze([
    'loadNotesFromDB',
    'loadGraphFromDB',
    'loadLearningFromDB',
    'loadFlashcardsFromDB',
  ]),
  reflections: Object.freeze(['loadLearningFromDB']),
})

// 懒加载所有页面（性能优化：按需加载）
function RoutedPage({ loaders = EMPTY_LOADERS, children, withoutErrorBoundary = false }) {
  const loadState = useEnsureSliceLoaded(loaders)
  if (loadState.status === 'loading') return <LoadingSpinner />
  if (loadState.status === 'error') {
    return (
      <div role="alert" className="mx-auto mt-12 max-w-lg rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center">
        <p className="text-sm text-amber-900">页面数据加载失败：{loadState.error}</p>
        <button onClick={loadState.retry} className="mt-4 rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700">
          重试加载
        </button>
      </div>
    )
  }
  const content = withoutErrorBoundary ? children : <ErrorBoundary>{children}</ErrorBoundary>
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <PageTransition>{content}</PageTransition>
    </Suspense>
  )
}

const Dashboard = () => <RoutedPage loaders={PAGE_LOADERS.dashboard} withoutErrorBoundary><LazyDashboard /></RoutedPage>
const Notes = () => <RoutedPage loaders={PAGE_LOADERS.notes} withoutErrorBoundary><LazyNotes /></RoutedPage>
const Flashcards = () => <RoutedPage loaders={PAGE_LOADERS.flashcards}><LazyFlashcards /></RoutedPage>
const Review = () => <RoutedPage loaders={PAGE_LOADERS.review}><LazyReview /></RoutedPage>
const Settings = () => <RoutedPage><LazySettings /></RoutedPage>
const WrongAnswersPage = () => <RoutedPage loaders={PAGE_LOADERS.wrongAnswers}><LazyWrongAnswers /></RoutedPage>
const WrongAnswerDetailPage = () => <RoutedPage loaders={PAGE_LOADERS.wrongAnswerDetail}><LazyWrongAnswerDetail /></RoutedPage>
const Analytics = () => <RoutedPage loaders={PAGE_LOADERS.analytics}><LazyAnalytics /></RoutedPage>
const ExamPapersPage = () => <RoutedPage loaders={PAGE_LOADERS.examPapers}><LazyExamPapers /></RoutedPage>
const ExamTakePage = () => <RoutedPage loaders={PAGE_LOADERS.exam}><LazyExamTake /></RoutedPage>
const ExamResultPage = () => <RoutedPage loaders={PAGE_LOADERS.exam}><LazyExamResult /></RoutedPage>
const PlannerPage = () => <RoutedPage loaders={PAGE_LOADERS.planner}><LazyPlanner /></RoutedPage>
const AdaptivePathPage = () => <RoutedPage loaders={PAGE_LOADERS.adaptivePath}><LazyAdaptivePath /></RoutedPage>
const FeynmanPage = () => <RoutedPage loaders={PAGE_LOADERS.feynman}><LazyFeynman /></RoutedPage>
const ReflectionsPage = () => <RoutedPage loaders={PAGE_LOADERS.reflections}><LazyReflections /></RoutedPage>

// 懒加载组件
const LazyDashboard = lazy(() => import('./pages/Dashboard.jsx'))
const LazyAuth = lazy(() => import('./pages/Auth.jsx'))
const LazyNotes = lazy(() => import('./pages/Notes.jsx'))
const LazyFlashcards = lazy(() => import('./pages/Flashcards.jsx'))
const LazyReview = lazy(() => import('./pages/Review.jsx'))
const LazySettings = lazy(() => import('./pages/Settings.jsx'))
const LazyWrongAnswers = lazy(() => import('./pages/WrongAnswers.jsx'))
const LazyWrongAnswerDetail = lazy(() => import('./pages/WrongAnswerDetail.jsx'))
const LazyAnalytics = lazy(() => import('./pages/Analytics.jsx'))
const LazyExamPapers = lazy(() => import('./pages/ExamPapers.jsx'))
const LazyExamTake = lazy(() => import('./pages/ExamTake.jsx'))
const LazyExamResult = lazy(() => import('./pages/ExamResult.jsx'))

// PathFlow 懒加载页面
const LazyAdaptivePath = lazy(() => import('./pages/AdaptivePath.jsx'))
const LazyPlanner = lazy(() => import('./pages/Planner.jsx'))
const LazyFeynman = lazy(() => import('./pages/Feynman.jsx'))
const LazyReflections = lazy(() => import('./pages/Reflections.jsx'))
// ClickEffects 演示页面：仅开发环境保留，生产构建里连 chunk 都不产出
const LazyClickEffectsDemo = import.meta.env.DEV
  ? lazy(() => import('./pages/ClickEffectsDemo.jsx'))
  : null

function App() {
  const initAuth = useStore((state) => state.initAuth)

  useEffect(() => {
    initAuth?.()
  }, [initAuth])

  return (
    <ClickEffectsProvider>
      <BrowserRouter>
        <Routes>
          {/* 认证页面 — 独立布局，无侧边栏 */}
          <Route path="/auth" element={<Suspense fallback={<LoadingSpinner />}><LazyAuth /></Suspense>} />
          <Route path="/" element={<Layout />}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="notes" element={<Notes />} />
            <Route path="notes/:noteId" element={<Notes />} />
            <Route path="flashcards" element={<Flashcards />} />
            <Route path="review" element={<Review />} />
            <Route path="graph" element={<Navigate to="/adaptive-path" replace />} />
            <Route path="settings" element={<Settings />} />
            <Route path="wrong-answers" element={<WrongAnswersPage />} />
            <Route path="wrong-answers/:id" element={<WrongAnswerDetailPage />} />
            <Route path="analytics" element={<Analytics />} />
            <Route path="exam-papers" element={<ExamPapersPage />} />
            <Route path="exam-papers/:id/take" element={<ExamTakePage />} />
            <Route path="exam-papers/:id/result" element={<ExamResultPage />} />
            <Route path="reflections" element={<ReflectionsPage />} />
            <Route path="feynman" element={<FeynmanPage />} />
            {/* 旧路由保持 redirect */}
            <Route path="achievements" element={<Navigate to="/analytics" replace />} />
            <Route path="exams" element={<Navigate to="/planner?tab=exams" replace />} />
            <Route path="ai-chat" element={<Navigate to="/notes" replace />} />
            <Route path="weekly-report" element={<Navigate to="/analytics?tab=weekly" replace />} />
            <Route path="capacity-monitor" element={<Navigate to="/settings" replace />} />
            <Route path="focus" element={<Navigate to="/dashboard" replace />} />
            <Route path="focus-center" element={<Navigate to="/dashboard" replace />} />
            <Route path="adaptive-path" element={<AdaptivePathPage />} />
            <Route path="planner" element={<PlannerPage />} />
            {/* 点击效果演示页：仅开发环境挂载；生产构建访问直接回首页，且不产出演示页 chunk */}
            <Route
              path="click-effects-demo"
              element={import.meta.env.DEV
                ? <Suspense fallback={<LoadingSpinner />}><LazyClickEffectsDemo /></Suspense>
                : <Navigate to="/dashboard" replace />}
            />
            {/* 未知路径兜底：没有这条时访问拼错的 URL 会渲染空 Layout，无提示也不跳转 */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Route>
        </Routes>
        <ClickEffectsOverlay />
      </BrowserRouter>
    </ClickEffectsProvider>
  )
}

export default App
