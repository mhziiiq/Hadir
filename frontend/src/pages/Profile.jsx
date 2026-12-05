
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  UserRound,
  Building2,
  ShieldCheck,
  Bell,
  Info,
  Smartphone,
  LogOut,
  X,
} from 'lucide-react'

import { useAuth } from '../lib/auth'
import AppHeader from '../components/AppHeader'

const DEPARTMENT_NAMES = {
  DQS: 'Data Quality & Standards',
}

function InfoRow({ icon: Icon, label, value }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <div className="w-10 h-10 shrink-0 rounded-xl
        bg-teal-50 flex items-center justify-center">
        <Icon size={20} className="text-teal-600" />
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-xs text-slate-500">
          {label}
        </p>
        <p className="text-sm font-medium
          text-slate-800 mt-0.5 break-words">
          {value}
        </p>
      </div>
    </div>
  )
}

export default function Profile() {
  const { user, department, isAdmin, signOut } = useAuth()
  const navigate = useNavigate()

  const [showSignOut, setShowSignOut] = useState(false)

  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()

  const departmentName =
    DEPARTMENT_NAMES[department] || department

  function handleSignOut() {
    signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title="Profile"
        subtitle="Your account and preferences"
      />

      <div className="max-w-md mx-auto px-4
        pt-4 space-y-5">

        {/* Profile card */}
        <div className="bg-white rounded-2xl
          p-6 shadow-sm text-center">

          <div className="w-20 h-20 mx-auto
            rounded-full bg-teal-600 text-white
            flex items-center justify-center
            text-2xl font-bold">
            {initials}
          </div>

          <h2 className="text-xl font-bold
            text-slate-800 mt-4">
            {user.name}
          </h2>

          <div className="flex justify-center
            flex-wrap gap-2 mt-3">

            <span className="bg-teal-50 text-teal-700
              rounded-full px-3 py-1
              text-xs font-semibold">
              {isAdmin ? 'Admin' : 'Employee'}
            </span>

            <span className="bg-slate-100
              text-slate-600 rounded-full
              px-3 py-1 text-xs font-medium">
              {department}
            </span>
          </div>
        </div>

        {/* Account information */}
        <section className="space-y-2">

          <h2 className="font-semibold text-slate-800">
            Account information
          </h2>

          <div className="bg-white rounded-2xl
            px-4 py-1 shadow-sm
            divide-y divide-slate-100">

            <InfoRow
              icon={UserRound}
              label="Full name"
              value={user.name}
            />

            <InfoRow
              icon={Building2}
              label="Department"
              value={departmentName}
            />

            <InfoRow
              icon={ShieldCheck}
              label="Account role"
              value={isAdmin
                ? 'Administrator'
                : 'Employee'}
            />
          </div>

          <p className="text-xs text-slate-400 px-1">
            Account information is managed by your
            department administrator.
          </p>
        </section>

        {/* Notification preferences */}
        <section className="space-y-2">

          <h2 className="font-semibold text-slate-800">
            Preferences
          </h2>

          <div className="bg-white rounded-2xl
            p-4 shadow-sm">

            <div className="flex items-center gap-3">

              <div className="w-10 h-10 shrink-0
                rounded-xl bg-teal-50
                flex items-center justify-center">
                <Bell
                  size={20}
                  className="text-teal-600"
                />
              </div>

              <div className="flex-1">

                <p className="text-sm font-semibold
                  text-slate-800">
                  Attendance reminders
                </p>

                <p className="text-xs text-slate-500 mt-1">
                  Notification setup coming soon
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* About Hadir */}
        <section className="space-y-2">

          <h2 className="font-semibold text-slate-800">
            About Hadir
          </h2>

          <div className="bg-white rounded-2xl
            p-4 shadow-sm space-y-4">

            <div className="flex items-start gap-3">

              <Info
                size={21}
                className="text-teal-600 shrink-0"
              />

              <div>
                <p className="text-sm font-semibold
                  text-slate-800">
                  Daily attendance
                </p>

                <p className="text-xs text-slate-500
                  leading-relaxed mt-1">
                  Submit or update your attendance
                  throughout the current day.
                  Previous attendance records
                  are read-only.
                </p>
              </div>
            </div>

            <div className="border-t border-slate-100" />

            <div className="flex items-start gap-3">

              <Smartphone
                size={21}
                className="text-teal-600 shrink-0"
              />

              <div>
                <p className="text-sm font-semibold
                  text-slate-800">
                  Add to Home Screen
                </p>

                <p className="text-xs text-slate-500
                  leading-relaxed mt-1">
                  On supported mobile browsers,
                  add Hadir to your home screen
                  for convenient access.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Sign out button */}
        <button
          type="button"
          onClick={() => setShowSignOut(true)}
          className="w-full flex items-center
            justify-center gap-2 bg-white
            border border-red-200 rounded-xl
            py-3.5 text-sm font-semibold
            text-red-600 active:scale-[0.98]
            transition"
        >
          <LogOut size={18} />
          Sign out
        </button>

        {/* Application version */}
        <div className="text-center pb-2">

          <p className="text-sm font-bold
            tracking-widest text-teal-700">
            hadir.
          </p>

          <p className="text-xs text-slate-400 mt-1">
            Version 1.0.0
          </p>
        </div>
      </div>

      {/* Sign out confirmation */}
      {showSignOut && (
        <div className="fixed inset-0 z-50
          bg-slate-900/40 flex items-center
          justify-center p-5">

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="signout-title"
            className="w-full max-w-sm bg-white
              rounded-2xl p-5 shadow-xl"
          >

            <div className="flex items-center
              justify-between">

              <h2
                id="signout-title"
                className="text-lg font-bold
                  text-slate-800"
              >
                Sign out?
              </h2>

              <button
                type="button"
                aria-label="Close confirmation"
                onClick={() => setShowSignOut(false)}
                className="text-slate-400 p-1"
              >
                <X size={21} />
              </button>
            </div>

            <p className="text-sm text-slate-500
              mt-3 leading-relaxed">
              Are you sure you want to sign out
              of Hadir? Your submitted attendance
              records will be retained.
            </p>

            <div className="grid grid-cols-2
              gap-3 mt-6">

              <button
                type="button"
                onClick={() => setShowSignOut(false)}
                className="rounded-xl border
                  border-slate-200 py-3
                  text-sm font-semibold
                  text-slate-600"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-xl bg-red-600
                  py-3 text-sm font-semibold
                  text-white"
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
