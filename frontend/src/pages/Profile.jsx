import { useAuth } from '../lib/auth'
import * as api from '../lib/api'
import AppHeader, { Toast, useToast } from '../components/AppHeader'

export default function Profile() {
  const { user, signOut } = useAuth()
  const history = api.getAttendanceForUser(user.user_id, api.shiftDate(api.malaysiaToday(), -13), api.malaysiaToday())
  const { message } = useToast()

  const installHint = () => {
    // Toast lives inside this component's render only; use alert-free inline hint instead.
  }

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">
      <AppHeader title="Profile" />
      <div className="max-w-md mx-auto px-4 space-y-4">
        <div className="mt-4 bg-white rounded-2xl p-5 shadow-sm flex items-center gap-4">
          <div className="w-14 h-14 rounded-full bg-teal-600 text-white flex items-center justify-center text-xl font-bold">
            {user.name
              .split(' ')
              .map((n) => n[0])
              .slice(0, 2)
              .join('')}
          </div>
          <div>
            <p className="font-bold">{user.name}</p>
            <p className="text-sm text-slate-500">{user.email}</p>
            <div className="flex gap-2 mt-1">
              <span className="text-xs bg-teal-100 text-teal-700 rounded-full px-2 py-0.5 capitalize">
                {user.role}
              </span>
              <span className="text-xs bg-slate-100 text-slate-600 rounded-full px-2 py-0.5">
                {user.department}
              </span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 shadow-sm">
          <p className="text-sm font-semibold text-slate-600">Last 14 days</p>
          <div className="flex flex-wrap gap-1.5 mt-3">
            {history.length === 0 && (
              <p className="text-sm text-slate-400">No records in the last two weeks.</p>
            )}
            {history.map((r) => (
              <span
                key={r.attendance_id}
                title={`${r.date}: ${r.status}`}
                className="w-9 rounded-lg bg-slate-50 py-1.5 text-center"
              >
                <span className="block text-[10px] text-slate-400">{r.date.slice(8)}</span>
                <span className="block text-[10px] font-bold text-slate-700">{r.status}</span>
              </span>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl p-4 shadow-sm text-sm text-slate-600 space-y-2">
          <p className="font-semibold text-slate-700">About Hadir</p>
          <p>One attendance response per day. You can update it until the end of today; earlier dates need your admin.</p>
          <p>Department is assigned automatically — no self-registration.</p>
          <p className="text-teal-700 font-medium">
            📱 Add Hadir to your home screen from your browser menu for one-tap access.
          </p>
        </div>

        <button
          onClick={() => {
            signOut()
            window.location.hash = ''
          }}
          className="w-full bg-white border border-red-200 text-red-600 font-semibold rounded-xl py-3 active:scale-95 transition"
        >
          Sign out
        </button>
        <Toast message={message} />
      </div>
    </div>
  )
}
