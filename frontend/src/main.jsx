
import React from 'react'
import ReactDOM from 'react-dom/client'
import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
} from 'react-router-dom'

import { AuthProvider, useAuth } from './lib/auth'
import {
  RequireAuth,
  RequireAdmin,
} from './components/Guards'

import NavBar from './components/NavBar'

import Login from './pages/Login'
import Home from './pages/Home'
import TeamAvailability from './pages/TeamAvailability'
import History from './pages/History'
import IntegrationProfile from './pages/IntegrationProfile'
import EmployeeAttendance from './pages/EmployeeAttendance'
import Manage from './pages/Manage'
import Team from './pages/Team'
import Settings from './pages/Settings'

import './index.css'
import './lib/pwa'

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
              element={<Home />}
            />

            <Route
              path="attendance"
              element={<EmployeeAttendance />}
            />

            <Route
              path="team"
              element={<TeamAvailability />}
            />

            <Route
              path="history"
              element={<History />}
            />

            <Route
              path="profile"
              element={<IntegrationProfile />}
            />

            {/* Administrator-only routes */}
            <Route
              path="admin-summary"
              element={
                <RequireAdmin>
                  <Home />
                </RequireAdmin>
              }
            />

            <Route
              path="manage"
              element={
                <RequireAdmin>
                  <Manage />
                </RequireAdmin>
              }
            />

            <Route
              path="manage/members"
              element={
                <RequireAdmin>
                  <AccountTeam />
                </RequireAdmin>
              }
            />

            <Route
              path="manage/settings"
              element={
                <RequireAdmin>
                  <Settings />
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
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)
