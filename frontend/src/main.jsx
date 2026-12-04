import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AuthProvider } from './lib/auth'
import NavBar from './components/NavBar'
import { RequireAuth, RequireAdmin } from './components/Guards'
import Login from './pages/Login'
import EmployeeAttendance from './pages/EmployeeAttendance'
import AdminDashboard from './pages/AdminDashboard'
import Team from './pages/Team'
import History from './pages/History'
import Profile from './pages/Profile'
import Settings from './pages/Settings'
import './index.css'

// Registers the service worker for offline/standalone PWA behaviour.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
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
            <Route index element={<EmployeeAttendance />} />
            <Route
              path="/team"
              element={
                <RequireAdmin>
                  <Team />
                </RequireAdmin>
              }
            />
            <Route
              path="/settings"
              element={
                <RequireAdmin>
                  <Settings />
                </RequireAdmin>
              }
            />
            <Route path="/history" element={<History />} />
            <Route path="/profile" element={<Profile />} />
          </Route>
          <Route path="*" element={<Login />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
)
