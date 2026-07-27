import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Suspense, lazy } from 'react'
import Layout from './components/Layout.jsx'
import PageTransition from './components/PageTransition.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import LoadingSpinner from './components/LoadingSpinner.jsx'

// 懒加载所有页面（性能优化：按需加载）
const Dashboard = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><LazyDashboard /></PageTransition></Suspense>
const Notes = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><LazyNotes /></PageTransition></Suspense>
const Flashcards = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyFlashcards /></ErrorBoundary></PageTransition></Suspense>
const Review = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyReview /></ErrorBoundary></PageTransition></Suspense>
const KnowledgeGraph = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyKnowledgeGraph /></ErrorBoundary></PageTransition></Suspense>
const Settings = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazySettings /></ErrorBoundary></PageTransition></Suspense>
const Achievements = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyAchievements /></ErrorBoundary></PageTransition></Suspense>
const Reflections = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyReflections /></ErrorBoundary></PageTransition></Suspense>
const FocusMode = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyFocusMode /></ErrorBoundary></PageTransition></Suspense>
const Feynman = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyFeynman /></ErrorBoundary></PageTransition></Suspense>
const Exams = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyExams /></ErrorBoundary></PageTransition></Suspense>
const WrongAnswersPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyWrongAnswers /></ErrorBoundary></PageTransition></Suspense>
const WrongAnswerDetailPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyWrongAnswerDetail /></ErrorBoundary></PageTransition></Suspense>
const Analytics = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyAnalytics /></ErrorBoundary></PageTransition></Suspense>
const AIChat = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyAIChat /></ErrorBoundary></PageTransition></Suspense>
const WeeklyReport = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyWeeklyReport /></ErrorBoundary></PageTransition></Suspense>
const CapacityMonitorPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyCapacityMonitor /></ErrorBoundary></PageTransition></Suspense>
const ExamPapersPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyExamPapers /></ErrorBoundary></PageTransition></Suspense>
const ExamTakePage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyExamTake /></ErrorBoundary></PageTransition></Suspense>
const ExamResultPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyExamResult /></ErrorBoundary></PageTransition></Suspense>

const PlannerPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyPlanner /></ErrorBoundary></PageTransition></Suspense>

// PathFlow: 自适应路径 + 专注中心
const AdaptivePathPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyAdaptivePath /></ErrorBoundary></PageTransition></Suspense>
const FocusCenterPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyFocusCenter /></ErrorBoundary></PageTransition></Suspense>

// 懒加载组件
const LazyDashboard = lazy(() => import('./pages/Dashboard.jsx'))
const LazyAuth = lazy(() => import('./pages/Auth.jsx'))
const LazyNotes = lazy(() => import('./pages/Notes.jsx'))
const LazyFlashcards = lazy(() => import('./pages/Flashcards.jsx'))
const LazyReview = lazy(() => import('./pages/Review.jsx'))
const LazyKnowledgeGraph = lazy(() => import('./pages/KnowledgeGraph.jsx'))
const LazySettings = lazy(() => import('./pages/Settings.jsx'))
const LazyAchievements = lazy(() => import('./pages/Achievements.jsx'))
const LazyReflections = lazy(() => import('./pages/Reflections.jsx'))
const LazyFocusMode = lazy(() => import('./pages/FocusMode.jsx'))
const LazyFeynman = lazy(() => import('./pages/Feynman.jsx'))
const LazyExams = lazy(() => import('./pages/Exams.jsx'))
const LazyWrongAnswers = lazy(() => import('./pages/WrongAnswers.jsx'))
const LazyWrongAnswerDetail = lazy(() => import('./pages/WrongAnswerDetail.jsx'))
const LazyAnalytics = lazy(() => import('./pages/Analytics.jsx'))
const LazyAIChat = lazy(() => import('./pages/AIChat.jsx'))
const LazyWeeklyReport = lazy(() => import('./pages/WeeklyReport.jsx'))
const LazyCapacityMonitor = lazy(() => import('./pages/CapacityMonitor.jsx'))
const LazyExamPapers = lazy(() => import('./pages/ExamPapers.jsx'))
const LazyExamTake = lazy(() => import('./pages/ExamTake.jsx'))
const LazyExamResult = lazy(() => import('./pages/ExamResult.jsx'))

// PathFlow 懒加载页面
const LazyAdaptivePath = lazy(() => import('./pages/AdaptivePath.jsx'))
const LazyFocusCenter = lazy(() => import('./pages/Focus.jsx'))
const LazyPlanner = lazy(() => import('./pages/Planner.jsx'))

function App() {
  return (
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
          <Route path="knowledge-graph" element={<Navigate to="/adaptive-path" replace />} />
          <Route path="settings" element={<Settings />} />
          <Route path="achievements" element={<Achievements />} />
          <Route path="reflections" element={<Reflections />} />
          <Route path="focus" element={<FocusMode />} />
          <Route path="feynman" element={<Feynman />} />
          <Route path="exams" element={<Exams />} />
          <Route path="wrong-answers" element={<WrongAnswersPage />} />
          <Route path="wrong-answers/:id" element={<WrongAnswerDetailPage />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="ai-chat" element={<AIChat />} />
          <Route path="weekly-report" element={<WeeklyReport />} />
          <Route path="capacity-monitor" element={<CapacityMonitorPage />} />
          <Route path="exam-papers" element={<ExamPapersPage />} />
          <Route path="exam-papers/:id/take" element={<ExamTakePage />} />
          <Route path="exam-papers/:id/result" element={<ExamResultPage />} />
          {/* PathFlow 双引擎路由 */}
          <Route path="adaptive-path" element={<AdaptivePathPage />} />
          <Route path="focus-center" element={<FocusCenterPage />} />
          {/* 功能1: 智能学习计划 */}
          <Route path="planner" element={<PlannerPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
