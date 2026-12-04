import { useState } from 'react'
import * as api from '../lib/api'
import AppHeader, { Toast, useToast } from '../components/AppHeader'

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function Settings() {
  const [settings, setSettings] = useState(api.getSettings())
  const { message, show } = useToast()

  const save = () => {
    api.saveSettings(settings)
    show('Settings saved ✅')
  }

  const timeField = (key, label, hint) => (
    <div className="flex items-center justify-between py-2">
      <div>
        <p className="text-sm text-slate-700">{label}</p>
        {hint && <p className="text-xs text-slate-400">{hint}</p>}
      </div>
      <input
        type="time"
        value={settings[key]}
        onChange={(e) => setSettings({ ...settings, [key]: e.target.value })}
        className="rounded-xl border border-slate-200 px-3 py-1.5"
      />
    </div>
  )

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">
      <AppHeader title="Settings" subtitle="Reminders & working days" />
      <div className="max-w-md mx-auto px-4 space-y-4">
        <section className="mt-4 bg-white rounded-2xl p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-700 mb-1">Reminder schedule</h2>
          {timeField('reminder_time', 'Initial reminder', 'Sent to all members')}
          {timeField('followup_time', 'Follow-up', 'Sent to pending members only')}
          {timeField('summary_time', 'Admin summary', 'Daily email to admins')}
          {timeField('deadline', 'Attendance deadline', 'Expected submission time')}

          <h2 className="text-sm font-semibold text-slate-700 mt-4 mb-2">Working days</h2>
          <div className="flex gap-1.5">
            {DAYS.map((d, i) => (
              <button
                key={d}
                onClick={() =>
                  setSettings((s) => ({
                    ...s,
                    working_days: s.working_days.includes(i)
                      ? s.working_days.filter((x) => x !== i)
                      : [...s.working_days, i].sort(),
                  }))
                }
                className={`flex-1 rounded-xl py-2 text-xs font-semibold transition ${
                  settings.working_days.includes(i)
                    ? 'bg-teal-600 text-white'
                    : 'bg-slate-100 text-slate-500'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </section>

        <section className="bg-white rounded-2xl p-4 shadow-sm text-sm text-slate-600">
          <h2 className="text-sm font-semibold text-slate-700 mb-2">Statuses (fixed)</h2>
          <p className="text-xs leading-relaxed">
            Six statuses: WIO, WOO, WFH, Mix, On Leave and MC. <b>Pending</b> is system-derived and
            never selectable. Multi-department setup and admin assignment are maintained in Supabase
            by the maintainer — not in this screen.
          </p>
        </section>

        <button
          onClick={save}
          className="w-full bg-teal-600 text-white font-bold rounded-xl py-3 active:scale-95 transition"
        >
          Save settings
        </button>
        <Toast message={message} />
      </div>
    </div>
  )
}
