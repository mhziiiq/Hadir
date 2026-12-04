import { useMemo, useState } from 'react'
import * as api from '../lib/api'
import AppHeader, { useToast } from '../components/AppHeader'
import { STATUS_LABELS } from '../lib/api'

const DOT_COLORS = {
  WIO: 'bg-teal-500',
  WOO: 'bg-blue-500',
  WFH: 'bg-indigo-500',
  Mix: 'bg-violet-500',
  'On Leave': 'bg-amber-500',
  MC: 'bg-rose-500',
  Pending: 'bg-slate-300',
}

export default function History() {
  const { user, isAdmin, department } = useAuth()
  const today = api.malaysiaToday()
  const [date, setDate] = useState(today)
  const [statusFilter, setStatusFilter] = useState('All')
  const { message, show } = useToast()

  // Admins see their department; employees see only their own records.
  const rows = useMemo(() => {
    if (!isAdmin) {
      return api.getAttendanceForUser(user.user_id, date, date)
    }
    const users = api.getUsers(department)
    return api
      .getAttendanceByDate(date, department)
      .map((r) => ({ ...r, ...users.find((u) => u.user_id === r.user_id) }))
      .filter((r) => statusFilter === 'All' || r.status === statusFilter)
  }, [date, statusFilter, isAdmin, department, user.user_id])

  const download = () => {
    const blob = new Blob([api.toCSV(rows)], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `hadir-${date}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
    show('CSV downloaded ✅')
  }

  const options = isAdmin ? ['All'].concat(api.ALL_STATUSES, 'Pending') : ['All']

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">
      <AppHeader
        title="Attendance history"
        subtitle={isAdmin ? 'Department records' : 'My records'}
      />
      <div className="max-w-md mx-auto px-4">
        <div className="mt-4 bg-white rounded-2xl p-4 shadow-sm space-y-3">
          <div>
            <label className="text-xs text-slate-500">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 mt-1"
            />
          </div>
          {isAdmin && (
            <div>
              <label className="text-xs text-slate-500">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 mt-1 bg-white"
              >
                {options.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        {isAdmin && (
          <button
            onClick={download}
            disabled={rows.length === 0}
            className="w-full mt-3 bg-white border border-slate-300 text-slate-700 font-semibold rounded-xl py-2.5 disabled:opacity-40 active:scale-95 transition"
          >
            Export CSV
          </button>
        )}

        <div className="mt-4 bg-white rounded-2xl shadow-sm overflow-hidden">
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => (
              <li key={r.attendance_id} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="text-sm font-medium">{isAdmin ? r.name : STATUS_LABELS[r.status]}</p>
                  {isAdmin && <p className="text-xs text-slate-400">{api.detailText(r) || ' '}</p>}
                  <p className="text-xs text-slate-400">
                    {r.submitted_at
                      ? new Date(r.submitted_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })
                      : 'Not submitted'}
                  </p>
                </div>
                <span
                  className={`text-xs font-semibold rounded-full px-3 py-1 text-white ${
                    DOT_COLORS[r.status] || 'bg-slate-400'
                  }`}
                >
                  {r.status}
                </span>
              </li>
            ))}
            {rows.length === 0 && (
              <li className="px-4 py-6 text-center text-sm text-slate-400">No records for this date.</li>
            )}
          </ul>
        </div>
      </div>
    </div>
  )
}
