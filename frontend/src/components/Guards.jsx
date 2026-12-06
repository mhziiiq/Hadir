
import { Navigate, useLocation } from 'react-router-dom'
import { LoaderCircle } from 'lucide-react'
import { useAuth } from '../lib/auth'

export function AuthLoading() {
    return (
        <div className="min-h-dvh flex flex-col items-center justify-center bg-slate-100 gap-3">
            <LoaderCircle
                size={32}
                className="animate-spin text-teal-600"
                aria-hidden="true"
            />

            <p role="status" className="text-sm text-slate-500">
                Verifying your session...
            </p>
        </div>
    )
}

export function RequireAuth({ children }) {
    const { isAuthed, loading } = useAuth()
    const location = useLocation()

    if (loading) return <AuthLoading />

    if (!isAuthed) {
        return (
            <Navigate
                to="/login"
                state={{ from: location.pathname }}
                replace
            />
        )
    }

    return children
}

export function RequireAdmin({ children }) {
    const { isAdmin, loading } = useAuth()

    if (loading) return <AuthLoading />

    if (!isAdmin) {
        return <Navigate to="/" replace />
    }

    return children
}
