
import { useState, useRef } from 'react'
import {
  UserRound,
  Building2,
  ShieldCheck,
  LogOut,
} from 'lucide-react'

import { useAuth } from '../lib/auth'
import AppHeader from '../components/AppHeader'
import NotificationPreferences from '../components/NotificationPreferences'
import InstallationPreferences from '../components/InstallationPreferences'

export default function IntegrationProfile() {
  const { user } = useAuth()

  if (!user) return null

  return (
    <ProfileContent key={user.user_id} />
  )
}

function ProfileContent() {
  const { user, isAdmin, signOut } = useAuth()

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmSignOut, setConfirmSignOut] =
    useState(false)

  const lock = useRef(false)

  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()

  async function handleSignOut() {
    if (lock.current) return

    lock.current = true

    setBusy(true)
    setError('')

    try {
      await signOut()
    } catch (err) {
      setError(
        err.message ||
        'Unable to sign out. Please try again.'
      )
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title="Profile"
        subtitle="Manage your Hadir account"
      />

      <div className="max-w-md mx-auto px-4
        pt-4 space-y-4">

        {/* Profile card */}

        <div className="bg-white rounded-2xl
          p-6 shadow-sm text-center">

          <div className="w-20 h-20 mx-auto
            rounded-full bg-teal-50 text-teal-700
            flex items-center justify-center
            text-2xl font-bold">

            {initials}

          </div>

          <h2 className="mt-4 text-xl font-bold
            text-slate-800 break-words">

            {user.name}

          </h2>

          <span className="inline-flex items-center
            gap-1.5 mt-2 px-3 py-1.5 rounded-full
            bg-teal-50 text-teal-700 text-xs
            font-medium">

            {isAdmin ? (
              <ShieldCheck size={14} />
            ) : (
              <UserRound size={14} />
            )}

            {isAdmin
              ? 'Administrator'
              : 'Employee'}

          </span>

        </div>

        {/* Account information */}

        <div className="bg-white rounded-2xl
          p-4 shadow-sm">

          <h2 className="font-semibold
            text-slate-800 mb-4">

            Account information

          </h2>

          <div className="space-y-4">

            {/* Full name */}

            <div className="flex items-center gap-3">

              <div className="w-10 h-10 shrink-0
                rounded-xl bg-slate-100 flex
                items-center justify-center">

                <UserRound
                  size={19}
                  className="text-slate-600"
                />

              </div>

              <div className="min-w-0">

                <p className="text-xs text-slate-500">
                  Full name
                </p>

                <p className="text-sm font-medium
                  text-slate-800 break-words">

                  {user.name}

                </p>

              </div>

            </div>

            {/* Department */}

            <div className="flex items-center gap-3">

              <div className="w-10 h-10 shrink-0
                rounded-xl bg-slate-100 flex
                items-center justify-center">

                <Building2
                  size={19}
                  className="text-slate-600"
                />

              </div>

              <div className="min-w-0">

                <p className="text-xs text-slate-500">
                  Department
                </p>

                <p className="text-sm font-medium
                  text-slate-800 break-words">

                  {user.department}

                </p>

                {user.department_code && (

                  <p className="text-xs
                    text-slate-400 mt-1">

                    {user.department_code}

                  </p>

                )}

              </div>

            </div>

            {/* Account role */}

            <div className="flex items-center gap-3">

              <div className="w-10 h-10 shrink-0
                rounded-xl bg-slate-100 flex
                items-center justify-center">

                <ShieldCheck
                  size={19}
                  className="text-slate-600"
                />

              </div>

              <div>

                <p className="text-xs text-slate-500">
                  Account role
                </p>

                <p className="text-sm font-medium
                  text-slate-800">

                  {isAdmin
                    ? 'Administrator'
                    : 'Employee'}

                </p>

              </div>

            </div>

          </div>

        </div>

        {/* Device preferences */}

        <section className="space-y-3">

          <h2 className="font-semibold
            text-slate-800 px-1">

            Device preferences

          </h2>

          <fieldset
            disabled={busy || confirmSignOut}
            className="min-w-0 space-y-3
              disabled:opacity-60"
          >

            <NotificationPreferences />

            <InstallationPreferences />

          </fieldset>

        </section>

        {/* Sign out */}

        <div className="bg-white rounded-2xl
          p-4 shadow-sm">

          {!confirmSignOut ? (

            <button
              type="button"
              onClick={() => {
                setError('')
                setConfirmSignOut(true)
              }}
              className="w-full flex items-center
                justify-center gap-2 rounded-xl
                border border-red-200 bg-red-50
                text-red-600 py-3 font-semibold
                text-sm"
            >

              <LogOut size={18} />

              Sign out

            </button>

          ) : (

            <div className="space-y-3">

              <h2 className="font-semibold
                text-slate-800">

                Sign out of Hadir?

              </h2>

              <p className="text-sm text-slate-500
                leading-relaxed">

                {isAdmin
                  ? 'You will need your administrator credentials to sign in again.'
                  : 'You will need a new activation code from your department administrator to sign in again.'}

              </p>

              <p className="text-xs text-slate-500
                leading-relaxed">

                Your submitted attendance records
                will be retained.

              </p>

              {error && (

                <p
                  role="alert"
                  className="text-sm text-red-600"
                >

                  {error}

                </p>

              )}

              <div className="grid grid-cols-2 gap-3">

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setConfirmSignOut(false)
                    setError('')
                  }}
                  className="rounded-xl border
                    border-slate-200 py-3 text-sm
                    font-semibold text-slate-600
                    disabled:opacity-50"
                >

                  Cancel

                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSignOut}
                  className="rounded-xl bg-red-600
                    text-white py-3 text-sm
                    font-semibold
                    disabled:opacity-50"
                >

                  {busy
                    ? 'Signing out...'
                    : 'Sign out'}

                </button>

              </div>

            </div>

          )}

        </div>

        {/* Application version */}

        <div className="text-center py-2">

          <p className="text-sm font-semibold
            text-teal-700">

            Hadir

          </p>

          <p className="text-xs text-slate-400 mt-1">

            Version 1.0.0

          </p>

        </div>

      </div>

    </div>
  )
}
