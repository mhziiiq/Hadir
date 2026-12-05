
import { useRef, useState } from 'react'
import { useLocation, Navigate } from 'react-router-dom'
import { KeyRound, ChevronDown, LoaderCircle } from 'lucide-react'
import { useAuth } from '../lib/auth'

export default function Login() {
  const {
    activateAccount,
    signInWithEmail,
    isAuthed,
  } = useAuth()

  const [code, setCode] = useState('')
  const [email, setEmail] = useState('')
  const [showDemo, setShowDemo] = useState(false)
  const [error, setError] = useState('')
  const [demoError, setDemoError] = useState('')
  const [busy, setBusy] = useState(null)

  const submitting = useRef(false)
  const location = useLocation()
  const from = location.state?.from || '/'

  const validCode = /^[A-Z]{2}[0-9]{4}$/.test(code)

  if (isAuthed) {
    return <Navigate to={from} replace />
  }

  const handleActivation = async (e) => {
    e.preventDefault()

    if (submitting.current) return

    setError('')

    if (!validCode) {
      setError(
        'Enter a valid activation code, for example TE4821.'
      )
      return
    }

    submitting.current = true
    setBusy('activation')

    try {
      await activateAccount(code)
    } catch (err) {
      setError(
        err.message || 'Activation failed. Please try again.'
      )
    } finally {
      submitting.current = false
      setBusy(null)
    }
  }

  const handleDemoLogin = async (e) => {
    e.preventDefault()

    if (submitting.current) return

    submitting.current = true
    setDemoError('')
    setBusy('demo')

    try {
      await signInWithEmail(email)
    } catch (err) {
      setDemoError(
        err.message || 'Unable to sign in. Please try again.'
      )
    } finally {
      submitting.current = false
      setBusy(null)
    }
  }

  return (
    <div className="min-h-dvh flex flex-col justify-center bg-gradient-to-b from-teal-700 to-teal-900 px-5 py-10 text-white">
      <main className="w-full max-w-md mx-auto">

        {/* Branding */}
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

        {/* Activation card */}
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

          <form
            onSubmit={handleActivation}
            className="mt-6 space-y-4"
          >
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
                      .replace(/[^A-Z0-9]/g, '')
                      .slice(0, 6)
                  )
                  setError('')
                }}
                placeholder="TE4821"
                maxLength={6}
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                required
                disabled={busy !== null}
                aria-invalid={!!error}
                aria-describedby={
                  error
                    ? 'code-hint activation-error'
                    : 'code-hint'
                }
                className={`w-full rounded-xl border px-3 py-4 text-center font-mono text-2xl font-bold tracking-[0.2em] uppercase outline-none transition focus:ring-2 focus:ring-teal-500 ${
                  error
                    ? 'border-red-400 bg-red-50'
                    : 'border-slate-300 bg-slate-50'
                }`}
              />

              <p
                id="code-hint"
                className="mt-2 text-xs text-slate-500"
              >
                2 letters and 4 numbers · Valid for 24 hours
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
              disabled={busy !== null || !validCode}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-3 font-semibold text-white transition hover:bg-teal-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy === 'activation' ? (
                <>
                  <LoaderCircle
                    size={18}
                    className="animate-spin"
                    aria-hidden="true"
                  />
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

        {/* Demo login */}
        <section className="mt-4 overflow-hidden rounded-xl border border-white/20 bg-white/5">

          <button
            type="button"
            onClick={() => setShowDemo(!showDemo)}
            aria-expanded={showDemo}
            aria-controls="demo-login"
            disabled={busy !== null}
            className="flex min-h-12 w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-teal-100"
          >
            Demo account login

            <ChevronDown
              size={18}
              aria-hidden="true"
              className={`transition-transform ${
                showDemo ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showDemo && (
            <div
              id="demo-login"
              className="border-t border-white/10 p-4"
            >
              <p className="mb-3 text-xs leading-relaxed text-teal-200">
                For hackathon demonstrations only.
                Registered employees must use an activation code.
              </p>

              <form
                onSubmit={handleDemoLogin}
                className="space-y-3"
              >
                <label
                  htmlFor="demo-email"
                  className="block text-sm font-medium"
                >
                  Demo email
                </label>

                <input
                  id="demo-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    setDemoError('')
                  }}
                  placeholder="you@hadir.app"
                  autoComplete="email"
                  required
                  disabled={busy !== null}
                  className="w-full rounded-xl bg-white px-4 py-3 text-base text-slate-900 outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-teal-300"
                />

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      setEmail('aisyah@hadir.app')
                      setDemoError('')
                    }}
                    className="min-h-11 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium hover:bg-white/20"
                  >
                    Use admin account
                  </button>

                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      setEmail('aina@hadir.app')
                      setDemoError('')
                    }}
                    className="min-h-11 rounded-lg bg-white/10 px-3 py-2 text-xs font-medium hover:bg-white/20"
                  >
                    Use employee account
                  </button>
                </div>

                {demoError && (
                  <p
                    role="alert"
                    className="text-sm text-red-200"
                  >
                    {demoError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy !== null || !email.trim()}
                  className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 font-semibold text-teal-800 disabled:opacity-50"
                >
                  {busy === 'demo' ? (
                    <>
                      <LoaderCircle
                        size={18}
                        className="animate-spin"
                        aria-hidden="true"
                      />
                      Signing in...
                    </>
                  ) : (
                    'Sign in to demo'
                  )}
                </button>
              </form>
            </div>
          )}
        </section>

        {/* Footer */}
        <footer className="mt-7 text-center">
          <p className="text-xs text-teal-200">
            Simple attendance. Better visibility.
          </p>
        </footer>

      </main>
    </div>
  )
}
