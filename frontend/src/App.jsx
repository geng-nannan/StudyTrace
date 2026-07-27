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
const Settings = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazySettings /></ErrorBoundary></PageTransition></Suspense>
const WrongAnswersPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyWrongAnswers /></ErrorBoundary></PageTransition></Suspense>
const WrongAnswerDetailPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyWrongAnswerDetail /></ErrorBoundary></PageTransition></Suspense>
const Analytics = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyAnalytics /></ErrorBoundary></PageTransition></Suspense>
const ExamPapersPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyExamPapers /></ErrorBoundary></PageTransition></Suspense>
const ExamTakePage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyExamTake /></ErrorBoundary></PageTransition></Suspense>
const ExamResultPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyExamResult /></ErrorBoundary></PageTransition></Suspense>

const PlannerPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyPlanner /></ErrorBoundary></PageTransition></Suspense>

// PathFlow: 自适应路径
const AdaptivePathPage = () => <Suspense fallback={<LoadingSpinner />}><PageTransition><ErrorBoundary><LazyAdaptivePath /></ErrorBoundary></PageTransition></Suspense>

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
          <Route path="settings" element={<Settings />} />
          <Route path="wrong-answers" element={<WrongAnswersPage />} />
          <Route path="wrong-answers/:id" element={<WrongAnswerDetailPage />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="exam-papers" element={<ExamPapersPage />} />
          <Route path="exam-papers/:id/take" element={<ExamTakePage />} />
          <Route path="exam-papers/:id/result" element={<ExamResultPage />} />
          {/* 旧路由保持 redirect */}
          <Route path="achievements" element={<Navigate to="/analytics" replace />} />
          <Route path="reflections" element={<Navigate to="/analytics" replace />} />
          <Route path="feynman" element={<Navigate to="/notes" replace />} />
          <Route path="exams" element={<Navigate to="/planner?tab=exams" replace />} />
          <Route path="ai-chat" element={<Navigate to="/notes" replace />} />
          <Route path="weekly-report" element={<Navigate to="/analytics?tab=weekly" replace />} />
          <Route path="capacity-monitor" element={<Navigate to="/settings" replace />} />
          <Route path="focus" element={<Navigate to="/dashboard" replace />} />
          <Route path="focus-center" element={<Navigate to="/dashboard" replace />} />
          <Route path="adaptive-path" element={<AdaptivePathPage />} />
          <Route path="planner" element={<PlannerPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
