
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
    ShieldCheck,
    Building2,
    UserRound,
    LogOut,
    UsersRound,
    ChevronRight,
    ClipboardCheck,
} from 'lucide-react'

import { useAuth } from '../lib/auth'
import AppHeader from '../components/AppHeader'

export default function IntegrationHome() {
    const { user, isAdmin, signOut } = useAuth()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    async function handleSignOut() {
        setBusy(true)
        setError('')

        try {
            await signOut()
        } catch (err) {
            setError(err.message)
        } finally {
            setBusy(false)
        }
    }

    return (
        <div className="min-h-dvh bg-slate-100">
            <AppHeader
                title="Hadir"
                subtitle="Backend integration"
            />

            <main className="max-w-md mx-auto p-4 space-y-4">

                <section className="rounded-2xl bg-white p-6 shadow-sm text-center">
                    <ShieldCheck
                        size={48}
                        className="mx-auto text-teal-600"
                    />

                    <h1 className="mt-4 text-xl font-bold text-slate-800">
                        Welcome, {user.name}
                    </h1>

                    <p className="mt-2 text-sm text-teal-700">
                        Account successfully verified
                    </p>
                </section>

                <section className="rounded-2xl bg-white p-5 shadow-sm space-y-4">
                    <div className="flex items-center gap-3">
                        <UserRound className="text-teal-600" />

                        <div>
                            <p className="text-xs text-slate-500">
                                Account role
                            </p>

                            <p className="font-semibold">
                                {isAdmin ? 'Administrator' : 'Employee'}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        <Building2 className="text-teal-600" />

                        <div>
                            <p className="text-xs text-slate-500">
                                Department
                            </p>

                            <p className="font-semibold">
                                {user.department}
                            </p>

                            <p className="text-xs text-slate-500">
                                {user.department_code}
                            </p>
                        </div>
                    </div>
                </section>

                <section className="rounded-xl border border-teal-200 bg-teal-50 p-4">
                    <p className="text-sm font-semibold text-teal-800">
                        Integration in progress
                    </p>

                    <p className="mt-1 text-xs leading-relaxed text-teal-700">
                        Authentication, employee management and
                        attendance are connected to Supabase.
                        Dashboard, team availability, history,
                        settings and notifications will be enabled
                        as backend integration progresses.
                    </p>
                </section>

                <Link
                    to="/attendance"
                    className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm text-teal-700"
                >
                    <ClipboardCheck size={24} />

                    <div className="flex-1">
                        <p className="font-semibold">
                            My Attendance
                        </p>

                        <p className="text-xs text-slate-500">
                            Submit or update today's work status
                        </p>
                    </div>

                    <ChevronRight size={18} />
                </Link>

                {isAdmin && (
                    <Link
                        to="/manage"
                        className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm text-teal-700"
                    >
                        <UsersRound size={24} />

                        <div className="flex-1">
                            <p className="font-semibold">
                                Manage
                            </p>

                            <p className="text-xs text-slate-500">
                                Department administration
                            </p>
                        </div>

                        <ChevronRight size={18} />
                    </Link>
                )}

                {error && (
                    <p role="alert" className="text-sm text-red-600">
                        {error}
                    </p>
                )}

                <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={busy}
                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-white font-semibold text-red-600 disabled:opacity-50"
                >
                    <LogOut size={18} />

                    {busy ? 'Signing out...' : 'Sign out'}
                </button>
            </main>
        </div>
    )
}
