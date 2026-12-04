import { useState } from 'react'
import { useLocation, useNavigate, Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'

export default function Login() {
  const { signInWithEmail, isAuthed } = useAuth()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()
  const from = location.state?.from || '/'

  if (isAuthed) return <Navigate to={from} replace />

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      await signInWithEmail(email)
      setSent(true)
      // Simulated magic-link click: the "email" signs us straight in.
      setTimeout(() => navigate(from, { replace: true }), 1200)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-dvh flex flex-col justify-center px-6 bg-gradient-to-b from-teal-700 to-teal-900 text-white">
      <div className="max-w-md w-full mx-auto">
        <p className="text-xs uppercase tracking-[0.3em] text-teal-300">Hadir</p>
        <h1 className="text-3xl font-bold mt-2">Automated Daily Attendance</h1>
        <p className="text-teal-100 mt-3">
          Sign in once with your work email — no password needed. We send you a magic link.
        </p>

        {sent ? (
          <div className="mt-8 bg-white/10 rounded-2xl p-6 text-center">
            <p className="text-3xl">📧</p>
            <p className="mt-3 font-semibold">Magic link sent to {email}</p>
            <p className="text-sm text-teal-200 mt-1">Signing you in…</p>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-8 space-y-4">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="w-full rounded-xl px-4 py-3 text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-300"
            />
            {error && <p className="text-sm text-red-200">{error}</p>}
            <button
              type="submit"
              disabled={busy}
              className="w-full bg-white text-teal-800 font-bold rounded-xl py-3 disabled:opacity-60 active:scale-95 transition"
            >
              {busy ? 'Sending…' : 'Send magic link'}
            </button>
          </form>
        )}

        <div className="mt-10 text-sm text-teal-200 rounded-xl bg-white/5 p-4">
          <p className="font-semibold text-white">Demo accounts</p>
          <ul className="mt-2 space-y-1">
            <li>Admin (DQS): aisyah@hadir.app</li>
            <li>Employee: aina@hadir.app</li>
          </ul>
          <p className="mt-2 text-xs text-teal-300">
            Six statuses: WIO · WOO · WFH · Mix · On Leave · MC. Pending is system-derived.
          </p>
        </div>
      </div>
    </div>
  )
}
