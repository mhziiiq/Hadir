
import { useRef, useState } from 'react'
import { useLocation, Navigate } from 'react-router-dom'
import { KeyRound, ChevronDown, LoaderCircle } from 'lucide-react'
import { useAuth } from '../lib/auth'

export default function Login() {
    const {
        activateAccount,
        signInWithEmail,
        isAuthed,
        loading,
        authError,
    } = useAuth()

    const [code, setCode] = useState('')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [showAdmin, setShowAdmin] = useState(false)
    const [error, setError] = useState('')
    const [adminError, setAdminError] = useState('')
    const [busy, setBusy] = useState(null)

    const submitting = useRef(false)
    const location = useLocation()
    const from = location.state?.from || '/'

    const validCode = /^[0-9A-HJKMNP-TV-Z]{8}$/.test(code)

    if (isAuthed && !loading) {
        return <Navigate to={from} replace />
    }

    const handleActivation = async (e) => {
        e.preventDefault()

        if (submitting.current || !validCode) return

        submitting.current = true
        setError('')
        setAdminError('')
        setBusy('activation')

        try {
            await activateAccount(code)
            setCode('')
        } catch (err) {
            setError(err.message || 'Activation failed.')
        } finally {
            submitting.current = false
            setBusy(null)
        }
    }

    const handleAdminLogin = async (e) => {
        e.preventDefault()

        if (submitting.current) return

        submitting.current = true
        setAdminError('')
        setError('')
        setBusy('admin')

        try {
            await signInWithEmail(email, password)
        } catch (err) {
            setAdminError(err.message || 'Unable to sign in.')
        } finally {
            setPassword('')
            submitting.current = false
            setBusy(null)
        }
    }

    const disabled = busy !== null || loading

    return (
        <div className="min-h-dvh flex flex-col justify-center bg-gradient-to-b from-teal-700 to-teal-900 px-5 py-10 text-white">
            <main className="w-full max-w-md mx-auto">

                <header className="mb-7">
                    <p className="text-xs font-semibold uppercase tracking-[0.3em] text-teal-200">
                        Hadir
                    </p>

                    <h1 className="mt-3 text-3xl font-bold tracking-tight">
                        Welcome to Hadir
                    </h1>

                    <p className="mt-2 text-sm text-teal-100">
                        Automated Daily Attendance
                    </p>
                </header>

                {loading && !busy && (
                    <p role="status" className="mb-4 text-sm text-teal-100">
                        Verifying your session...
                    </p>
                )}

                {authError && !error && !adminError && !busy && (
                    <p role="alert" className="mb-4 rounded-xl bg-white/10 p-3 text-sm text-red-100">
                        {authError}
                    </p>
                )}

                <section className="rounded-2xl bg-white p-5 text-slate-900 shadow-xl sm:p-6">

                    <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                        <KeyRound size={24} aria-hidden="true" />
                    </div>

                    <h2 className="text-xl font-bold">
                        Activate your account
                    </h2>

                    <p className="mt-2 text-sm leading-relaxed text-slate-500">
                        Enter the activation code provided by your
                        administrator to get started.
                    </p>

                    <form onSubmit={handleActivation} className="mt-6 space-y-4">
                        <div>
                            <label
                                htmlFor="activation-code"
                                className="mb-2 block text-sm font-semibold text-slate-700"
                            >
                                Activation code
                            </label>

                            <input
                                id="activation-code"
                                type="text"
                                value={code}
                                onChange={(e) => {
                                    setCode(
                                        e.target.value
                                            .toUpperCase()
                                            .replace(/[\s-]/g, '')
                                            .replace(/O/g, '0')
                                            .replace(/[IL]/g, '1')
                                            .replace(/[^0-9A-HJKMNP-TV-Z]/g, '')
                                            .slice(0, 8)
                                    )
                                    setError('')
                                }}
                                placeholder="7K9M2X4P"
                                autoCapitalize="characters"
                                autoComplete="off"
                                spellCheck={false}
                                required
                                disabled={disabled}
                                aria-invalid={!!error}
                                aria-describedby={
                                    error
                                        ? 'code-hint activation-error'
                                        : 'code-hint'
                                }
                                className={`w-full rounded-xl border px-3 py-4 text-center font-mono text-2xl font-bold tracking-[0.15em] uppercase outline-none transition focus:ring-2 focus:ring-teal-500 ${
                                    error
                                        ? 'border-red-400 bg-red-50'
                                        : 'border-slate-300 bg-slate-50'
                                }`}
                            />

                            <p id="code-hint" className="mt-2 text-xs text-slate-500">
                                8 characters · Valid for 24 hours
                            </p>
                        </div>

                        {error && (
                            <div
                                id="activation-error"
                                role="alert"
                                className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700"
                            >
                                {error}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={disabled || !validCode}
                            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-3 font-semibold text-white transition hover:bg-teal-700 disabled:opacity-50"
                        >
                            {busy === 'activation' ? (
                                <>
                                    <LoaderCircle size={18} className="animate-spin" />
                                    Activating...
                                </>
                            ) : (
                                'Activate account'
                            )}
                        </button>
                    </form>

                    <div className="mt-6 border-t border-slate-100 pt-4 text-center">
                        <p className="text-sm text-slate-500">
                            Don't have an activation code?
                        </p>

                        <p className="mt-1 text-sm font-semibold text-teal-700">
                            Contact your administrator.
                        </p>
                    </div>
                </section>

                <section className="mt-4 overflow-hidden rounded-xl border border-white/20 bg-white/5">
                    <button
                        type="button"
                        onClick={() => setShowAdmin(!showAdmin)}
                        aria-expanded={showAdmin}
                        aria-controls="admin-login"
                        disabled={disabled}
                        className="flex min-h-12 w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-teal-100"
                    >
                        Administrator login

                        <ChevronDown
                            size={18}
                            aria-hidden="true"
                            className={`transition-transform ${
                                showAdmin ? 'rotate-180' : ''
                            }`}
                        />
                    </button>

                    {showAdmin && (
                        <div id="admin-login" className="border-t border-white/10 p-4">
                            <form onSubmit={handleAdminLogin} className="space-y-3">

                                <label htmlFor="admin-email" className="block text-sm font-medium">
                                    Email address
                                </label>

                                <input
                                    id="admin-email"
                                    type="email"
                                    value={email}
                                    onChange={(e) => {
                                        setEmail(e.target.value)
                                        setAdminError('')
                                    }}
                                    placeholder="admin@example.com"
                                    autoComplete="username"
                                    required
                                    disabled={disabled}
                                    className="w-full rounded-xl bg-white px-4 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-teal-300"
                                />

                                <label htmlFor="admin-password" className="block text-sm font-medium">
                                    Password
                                </label>

                                <input
                                    id="admin-password"
                                    type="password"
                                    value={password}
                                    onChange={(e) => {
                                        setPassword(e.target.value)
                                        setAdminError('')
                                    }}
                                    placeholder="Enter your password"
                                    autoComplete="current-password"
                                    required
                                    disabled={disabled}
                                    className="w-full rounded-xl bg-white px-4 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-teal-300"
                                />

                                {adminError && (
                                    <p role="alert" className="text-sm text-red-200">
                                        {adminError}
                                    </p>
                                )}

                                <button
                                    type="submit"
                                    disabled={disabled || !email.trim() || !password}
                                    className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 font-semibold text-teal-800 disabled:opacity-50"
                                >
                                    {busy === 'admin' ? (
                                        <>
                                            <LoaderCircle size={18} className="animate-spin" />
                                            Signing in...
                                        </>
                                    ) : (
                                        'Sign in'
                                    )}
                                </button>
                            </form>
                        </div>
                    )}
                </section>

                <footer className="mt-7 text-center">
                    <p className="text-xs text-teal-200">
                        Simple attendance. Better visibility.
                    </p>
                </footer>
            </main>
        </div>
    )
}
