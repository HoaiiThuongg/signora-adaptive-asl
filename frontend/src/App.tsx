import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import StudyPage, { StudyEntry } from './pages/StudyPage'
import LandingPage from './pages/LandingPage'
import LessonsPage, { LearningLayout } from './pages/LessonsPage'
import { PUBLIC_PREVIEW } from './api/config'

const StudyAdminPage = lazy(() => import('./pages/StudyAdminPage'))
const ReviewPage = lazy(() => import('./pages/ReviewPage'))
const GamePage = lazy(() => import('./pages/GamePage'))

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<StudyEntry />} />
      <Route path="/trai-nghiem" element={<LandingPage />} />
      <Route path="/thu-nghiem" element={<StudyPage />} />
      {!PUBLIC_PREVIEW && <Route path="/admin" element={<Suspense fallback={<p role="status">Đang mở trang điều phối…</p>}><StudyAdminPage /></Suspense>} />}
      <Route path="/hoc" element={<LearningLayout />}>
        <Route index element={<Navigate to="/trai-nghiem?view=explore" replace />} />
        <Route path=":mode/:signId?" element={<LessonsPage />} />
      </Route>
      <Route path="/on-tap" element={<Suspense fallback={<p role="status">Đang mở ôn tập…</p>}><ReviewPage /></Suspense>} />
      <Route path="/game" element={<Suspense fallback={<p role="status">Đang mở trò chơi…</p>}><GamePage /></Suspense>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
