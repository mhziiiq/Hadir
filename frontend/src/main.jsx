
import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom'
import { LoaderCircle } from 'lucide-react'

import { AuthProvider, useAuth } from './lib/auth'
import {
  RequireAuth,
  RequireAdmin,
} from './components/Guards'

import NavBar from './components/NavBar'
import PageErrorBoundary from './components/PageErrorBoundary'

// Login remains immediately available
import Login from './pages/Login'

// Load application pages only when required
const Home = lazy(() => import('./pages/Home'))
const TeamAvailability = lazy(() => import('./pages/TeamAvailability'))
const History = lazy(() => import('./pages/History'))
const Profile = lazy(() => import('./pages/Profile'))
const EmployeeAttendance = lazy(() => import('./pages/EmployeeAttendance'))
const Manage = lazy(() => import('./pages/Manage'))
const Team = lazy(() => import('./pages/Team'))
const Settings = lazy(() => import('./pages/Settings'))

import './index.css'
import './lib/pwa'

// Register production service worker
if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        console.info(
          'Hadir service worker registered:',
          registration.scope
        )
      })
      .catch((error) => {
        console.error(
          'Service worker registration failed:',
          error
        )
      })
  })
}

// Shared page loading indicator
function PageLoading() {
  return (
    <div
      className="flex min-h-[50vh] flex-col items-center justify-center gap-3 px-4"
      role="status"
      aria-live="polite"
    >
      <LoaderCircle
        className="h-7 w-7 animate-spin text-teal-600"
        aria-hidden="true"
      />

      <p className="text-sm font-medium text-slate-500">
        Loading page...
      </p>
    </div>
  )
}

// Reset employee management state when account changes
function AccountTeam() {
  const { user } = useAuth()

  return <Team key={user.user_id} />
}

ReactDOM.createRoot(
  document.getElementById('root')
).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <PageErrorBoundary>
          <Suspense fallback={<PageLoading />}>
            <Routes>

              {/* Public route */}

              <Route
                path="/login"
                element={<Login />}
              />

              {/* Protected application */}

              <Route
                path="/"
                element={
                  <RequireAuth>
                    <NavBar />
                  </RequireAuth>
                }
              >

                {/* Shared employee and admin routes */}

                <Route
                  index
                  element={
                    <Suspense fallback={<PageLoading />}>
                      <Home />
                    </Suspense>
                  }
                />

                <Route
                  path="attendance"
                  element={
                    <Suspense fallback={<PageLoading />}>
                      <EmployeeAttendance />
                    </Suspense>
                  }
                />

                <Route
                  path="team"
                  element={
                    <Suspense fallback={<PageLoading />}>
                      <TeamAvailability />
                    </Suspense>
                  }
                />

                <Route
                  path="history"
                  element={
                    <Suspense fallback={<PageLoading />}>
                      <History />
                    </Suspense>
                  }
                />

                <Route
                  path="profile"
                  element={
                    <Suspense fallback={<PageLoading />}>
                      <Profile />
                    </Suspense>
                  }
                />

                {/* Administrator-only routes */}

                <Route
                  path="admin-summary"
                  element={
                    <RequireAdmin>
                      <Suspense fallback={<PageLoading />}>
                        <Home />
                      </Suspense>
                    </RequireAdmin>
                  }
                />

                <Route
                  path="manage"
                  element={
                    <RequireAdmin>
                      <Suspense fallback={<PageLoading />}>
                        <Manage />
                      </Suspense>
                    </RequireAdmin>
                  }
                />

                <Route
                  path="manage/members"
                  element={
                    <RequireAdmin>
                      <Suspense fallback={<PageLoading />}>
                        <AccountTeam />
                      </Suspense>
                    </RequireAdmin>
                  }
                />

                <Route
                  path="manage/settings"
                  element={
                    <RequireAdmin>
                      <Suspense fallback={<PageLoading />}>
                        <Settings />
                      </Suspense>
                    </RequireAdmin>
                  }
                />

              </Route>

              {/* Unknown routes */}

              <Route
                path="*"
                element={<Navigate to="/" replace />}
              />

            </Routes>
          </Suspense>
        </PageErrorBoundary>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)
