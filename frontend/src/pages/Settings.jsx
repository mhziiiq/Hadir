
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  Bell,
  Sun,
  Clock,
  ChartNoAxesColumn,
  CalendarDays,
  Info,
  Save,
  Globe,
} from 'lucide-react'

import { useAuth } from '../lib/auth'
import * as api from '../lib/api'
import AppHeader, {
  Toast,
  useToast,
} from '../components/AppHeader'

const DAYS = [
  { label: 'Mon', value: 1 },
  { label: 'Tue', value: 2 },
  { label: 'Wed', value: 3 },
  { label: 'Thu', value: 4 },
  { label: 'Fri', value: 5 },
  { label: 'Sat', value: 6 },
  { label: 'Sun', value: 0 },
]

function TimeField({
  icon: Icon,
  label,
  hint,
  value,
  onChange,
  disabled,
}) {
  return (
    <div className="flex items-center gap-3 py-4">

      <div className="w-10 h-10 shrink-0
        rounded-xl bg-teal-50 flex
        items-center justify-center">

        <Icon size={19} className="text-teal-600" />
      </div>

      <div className="flex-1 min-w-0">

        <p className="text-sm font-semibold
          text-slate-800">
          {label}
        </p>

        <p className="text-xs text-slate-500 mt-1">
          {hint}
        </p>
      </div>

      <input
        type="time"
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="w-28 rounded-xl border
          border-slate-200 px-2 py-2
          text-sm text-slate-700
          disabled:bg-slate-100
          disabled:opacity-50"
      />
    </div>
  )
}

export default function Settings() {
  const { department, isAdmin } = useAuth()

  const [settings, setSettings] = useState(() => {
    const existing = api.getSettings()

    // Remove the obsolete attendance deadline.
    const { deadline, ...rest } = existing

    return {
      ...rest,
      reminders_enabled:
        existing.reminders_enabled ?? true,
      reminder_time:
        existing.reminder_time || '08:00',
      followup_time:
        existing.followup_time || '09:30',
      summary_time:
        existing.summary_time || '10:00',
      working_days:
        existing.working_days || [1, 2, 3, 4, 5],
    }
  })

  const { message, show } = useToast()

  const [error, setError] = useState('')

  function updateSetting(key, value) {
    setSettings((previous) => ({
      ...previous,
      [key]: value,
    }))

    setError('')
  }

  function toggleDay(day) {
    setSettings((previous) => ({
      ...previous,
      working_days: previous.working_days.includes(day)
        ? previous.working_days.filter(
            (value) => value !== day
          )
        : [...previous.working_days, day].sort(
            (a, b) => a - b
          ),
    }))

    setError('')
  }

  function saveSettings() {
    setError('')

    if (!isAdmin) {
      setError('Only administrators can change settings.')
      return
    }

    if (settings.working_days.length === 0) {
      setError('Select at least one working day.')
      return
    }

    if (
      !settings.reminder_time ||
      !settings.followup_time ||
      !settings.summary_time
    ) {
      setError('Please complete all reminder times.')
      return
    }

    if (
      settings.reminder_time >= settings.followup_time
    ) {
      setError(
        'Follow-up reminder must be after the daily reminder.'
      )
      return
    }

    if (
      settings.followup_time >= settings.summary_time
    ) {
      setError(
        'Admin summary must be after the follow-up reminder.'
      )
      return
    }

    try {
      api.saveSettings(settings)
      show('Settings saved successfully.')

    } catch (err) {
      setError(
        err.message || 'Unable to save settings.'
      )
    }
  }

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title="Department settings"
        subtitle={`Reminders & working days · ${department}`}
      />

      <div className="max-w-md mx-auto px-4
        pt-4 space-y-5">

        {/* Back to Manage */}
        <Link
          to="/manage"
          className="inline-flex items-center
            gap-2 text-sm font-medium text-teal-700"
        >
          <ArrowLeft size={17} />
          Back to Manage
        </Link>

        {/* Department notification toggle */}
        <section className="space-y-2">

          <h2 className="font-semibold text-slate-800">
            Notifications
          </h2>

          <div className="bg-white rounded-2xl
            p-4 shadow-sm">

            <div className="flex items-center gap-3">

              <div className="w-10 h-10 shrink-0
                rounded-xl bg-teal-50 flex
                items-center justify-center">

                <Bell
                  size={20}
                  className="text-teal-600"
                />
              </div>

              <div className="flex-1">

                <p className="text-sm font-semibold
                  text-slate-800">
                  Department reminders
                </p>

                <p className="text-xs text-slate-500 mt-1">
                  {settings.reminders_enabled
                    ? 'Automated reminders enabled'
                    : 'Automated reminders disabled'}
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-label="Department reminders"
                aria-checked={settings.reminders_enabled}
                onClick={() =>
                  updateSetting(
                    'reminders_enabled',
                    !settings.reminders_enabled
                  )
                }
                className={`relative w-12 h-7
                  shrink-0 rounded-full transition-colors ${
                    settings.reminders_enabled
                      ? 'bg-teal-600'
                      : 'bg-slate-300'
                  }`}
              >
                <span
                  className={`absolute top-1 left-1
                    w-5 h-5 bg-white rounded-full
                    shadow-sm transition-transform ${
                      settings.reminders_enabled
                        ? 'translate-x-5'
                        : 'translate-x-0'
                    }`}
                />
              </button>
            </div>

            <div className="border-t
              border-slate-100 mt-4 pt-3">

              <p className="text-xs text-slate-500
                leading-relaxed">
                Applies to department members,
                subject to their personal
                notification permissions.
              </p>
            </div>
          </div>
        </section>

        {/* Reminder schedule */}
        <section className="space-y-2">

          <h2 className="font-semibold text-slate-800">
            Reminder schedule
          </h2>

          <div className="bg-white rounded-2xl
            px-4 shadow-sm divide-y divide-slate-100">

            <TimeField
              icon={Sun}
              label="Daily reminder"
              hint="Sent to all active members"
              value={settings.reminder_time}
              disabled={!settings.reminders_enabled}
              onChange={(value) =>
                updateSetting('reminder_time', value)
              }
            />

            <TimeField
              icon={Clock}
              label="Follow-up reminder"
              hint="Sent to pending members only"
              value={settings.followup_time}
              disabled={!settings.reminders_enabled}
              onChange={(value) =>
                updateSetting('followup_time', value)
              }
            />

            <TimeField
              icon={ChartNoAxesColumn}
              label="Admin summary"
              hint="Sent to department administrators"
              value={settings.summary_time}
              disabled={!settings.reminders_enabled}
              onChange={(value) =>
                updateSetting('summary_time', value)
              }
            />

            <div className="flex items-center
              gap-2 py-3">

              <Globe
                size={15}
                className="text-slate-400"
              />

              <p className="text-xs text-slate-500">
                Malaysia Time (UTC+8)
              </p>
            </div>
          </div>
        </section>

        {/* Working days */}
        <section className="space-y-2">

          <h2 className="font-semibold text-slate-800">
            Working days
          </h2>

          <div className="bg-white rounded-2xl
            p-4 shadow-sm space-y-4">

            <div className="flex items-center gap-3">

              <div className="w-10 h-10 shrink-0
                rounded-xl bg-teal-50 flex
                items-center justify-center">

                <CalendarDays
                  size={20}
                  className="text-teal-600"
                />
              </div>

              <p className="text-sm text-slate-600
                leading-relaxed">
                Select the days when attendance
                reminders should be sent.
              </p>
            </div>

            <div className="grid grid-cols-7 gap-1.5">

              {DAYS.map((day) => {
                const selected =
                  settings.working_days.includes(day.value)

                return (
                  <button
                    key={day.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleDay(day.value)}
                    className={`rounded-lg py-3
                      text-xs font-semibold transition ${
                        selected
                          ? 'bg-teal-600 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                  >
                    {day.label}
                  </button>
                )
              })}
            </div>

            <p className="text-xs font-medium text-teal-700">
              {settings.working_days.length}
              {' '}working days per week
            </p>
          </div>
        </section>

        {/* Information */}
        <div className="bg-white rounded-2xl
          p-4 shadow-sm">

          <div className="flex items-start gap-3">

            <Info
              size={20}
              className="text-teal-600 shrink-0"
            />

            <div>

              <p className="text-sm font-semibold
                text-slate-800">
                About reminders
              </p>

              <p className="text-xs text-slate-500
                leading-relaxed mt-1">
                Reminders are scheduled on selected
                working days. Members can submit or
                update attendance at any time
                during the current day, including
                non-working days.
              </p>

              <p className="text-xs text-slate-500
                leading-relaxed mt-2">
                Disabling reminders does not disable
                attendance submission.
              </p>
            </div>
          </div>
        </div>

        {/* Validation error */}
        {error && (
          <div
            role="alert"
            className="bg-red-50 border border-red-200
              rounded-xl p-3"
          >
            <p className="text-sm text-red-600">
              {error}
            </p>
          </div>
        )}

        {/* Save settings */}
        <button
          type="button"
          onClick={saveSettings}
          className="w-full bg-teal-600 text-white
            rounded-xl py-3.5 font-semibold text-sm
            flex items-center justify-center gap-2
            shadow-sm active:scale-[0.98] transition"
        >
          <Save size={18} />
          Save settings
        </button>

        <p className="text-xs text-slate-400
          text-center leading-relaxed">
          Settings are managed by department
          administrators.
        </p>

        <Toast message={message} />

      </div>
    </div>
  )
}
