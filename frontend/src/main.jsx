
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AuthProvider } from './lib/auth'
import NavBar from './components/NavBar'
import { RequireAuth, RequireAdmin } from './components/Guards'

import Login from './pages/Login'
import EmployeeAttendance from './pages/EmployeeAttendance'
import TeamAvailability from './pages/TeamAvailability'
import Team from './pages/Team'
import History from './pages/History'
import Profile from './pages/Profile'
import Settings from './pages/Settings'
import Manage from './pages/Manage'

import './index.css'
import Home from './pages/Home'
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


ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route
            element={
              <RequireAuth>
                <NavBar />
              </RequireAuth>
            }
          >
            <Route index element={<Home />} />

<Route
  path="/attendance"
  element={<EmployeeAttendance />}
/>

            <Route
              path="/team"
              element={<TeamAvailability />}
            />

            <Route path="/history" element={<History />} />
            <Route path="/profile" element={<Profile />} />

            <Route
              path="/manage"
              element={
                <RequireAdmin>
                  <Manage />
                </RequireAdmin>
              }
            />

            <Route
              path="/manage/members"
              element={
                <RequireAdmin>
                  <Team />
                </RequireAdmin>
              }
            />

            <Route
              path="/manage/settings"
              element={
                <RequireAdmin>
                  <Settings />
                </RequireAdmin>
              }
            />
          </Route>

          <Route path="*" element={<Login />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)
