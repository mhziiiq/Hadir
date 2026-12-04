import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import * as api from '../lib/api'
import AppHeader, { Toast, useToast } from '../components/AppHeader'
import InstallPrompt from '../components/InstallPrompt'

const BAR_COLORS = {
  WIO: 'bg-teal-500',
  WOO: 'bg-blue-500',
  WFH: 'bg-indigo-500',
  Mix: 'bg-violet-500',
  'On Leave': 'bg-amber-500',
  MC: 'bg-rose-500',
  Pending: 'bg-slate-300',
}

export default function AdminDashboard() {
  const { department } = useAuth()
  const [summary, setSummary] = useState(null)
  const { message, show } = useToast()

  useEffect(() => {
    const t = setInterval(() => setSummary(api.getDaySummary(api.malaysiaToday(), department)), 5000)
    setSummary(api.getDaySummary(api.malaysiaToday(), department))
    return () => clearInterval(t)
  }, [department])

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      show('Summary copied ✅')
    } catch {
      show('Copy failed — long-press to copy manually.')
    }
  }

  if (!summary) return null
  const max = Math.max(1, ...summary.totals.map((t) => t.count))

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">
      <AppHeader
        title="Team overview"
        subtitle={`${department} · live`}
        right={
          <span className="text-xs bg-white/15 rounded-full px-2 py-1">● auto-refresh</span>
        }
      />
      <div className="max-w-md mx-auto px-4">
        <InstallPrompt />

        <div className="mt-4 grid grid-cols-4 gap-2">
          {[
            ['Members', summary.members.length],
            ['Responded', summary.responded.length],
            ['Pending', summary.pending.length],
            ['Rate', summary.responseRate + '%'],
          ].map(([label, value]) => (
            <div key={label} className="bg-white rounded-xl p-3 text-center shadow-sm">
              <p className="text-xl font-bold text-teal-700">{value}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{label}</p>
            </div>
          ))}
        </div>

        <div className="mt-3 bg-white rounded-2xl shadow-sm p-4">
          {summary.totals.map((t) => (
            <div key={t.status} className="flex items-center gap-3 py-1.5">
              <span className="text-xs font-semibold text-slate-600 w-16">{t.status}</span>
              <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${BAR_COLORS[t.status]}`}
                  style={{ width: `${(t.count / max) * 100}%` }}
                />
              </div>
              <span className="text-sm font-semibold w-6 text-right">{t.count}</span>
            </div>
          ))}
        </div>

        <div className="mt-3 bg-white rounded-2xl shadow-sm p-4">
          <p className="text-sm font-semibold text-slate-600">
            Pending responses{' '}
            <span className="ml-1 bg-amber-100 text-amber-700 rounded-full px-2 py-0.5 text-xs">
              {summary.pending.length}
            </span>
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            {summary.pending.length === 0 && (
              <p className="text-sm text-slate-400">Everyone has responded 🎉</p>
            )}
            {summary.pending.map((m) => (
              <span
                key={m.user_id}
                className="bg-amber-50 border border-amber-200 text-amber-800 rounded-full px-3 py-1 text-sm"
              >
                {m.name}
              </span>
            ))}
          </div>
        </div>

        <button
          onClick={() => copy(api.whatsappSummary(summary.date, department))}
          className="w-full mt-4 bg-teal-600 text-white font-semibold rounded-xl py-3 active:scale-95 transition"
        >
          Copy attendance summary
        </button>
        <Toast message={message} />
      </div>
    </div>
  )
}
