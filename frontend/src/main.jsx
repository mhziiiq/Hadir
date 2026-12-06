
import React from 'react'
import ReactDOM from 'react-dom/client'
import {
    BrowserRouter,
    Routes,
    Route,
    Navigate,
} from 'react-router-dom'

import { AuthProvider, useAuth } from './lib/auth'
import { RequireAuth, RequireAdmin } from './components/Guards'

import Login from './pages/Login'
import IntegrationHome from './pages/IntegrationHome'
import Manage from './pages/Manage'
import Team from './pages/Team'
import EmployeeAttendance from './pages/EmployeeAttendance'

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

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        <BrowserRouter>
            <AuthProvider>
                <Routes>
                    <Route
                        path="/login"
                        element={<Login />}
                    />

                    <Route
                        path="/"
                        element={
                            <RequireAuth>
                                <IntegrationHome />
                            </RequireAuth>
                        }
                    />

                    <Route
                        path="/attendance"
                        element={
                            <RequireAuth>
                                <EmployeeAttendance />
                            </RequireAuth>
                        }
                    />

                    <Route
                        path="/manage"
                        element={
                            <RequireAuth>
                                <RequireAdmin>
                                    <Manage />
                                </RequireAdmin>
                            </RequireAuth>
                        }
                    />

                    <Route
                        path="/manage/members"
                        element={
                            <RequireAuth>
                                <RequireAdmin>
                                    <AccountTeam />
                                </RequireAdmin>
                            </RequireAuth>
                        }
                    />

                    <Route
                        path="*"
                        element={<Navigate to="/" replace />}
                    />
                </Routes>
            </AuthProvider>
        </BrowserRouter>
    </React.StrictMode>
)
