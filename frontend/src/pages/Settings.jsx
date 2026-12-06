
import { useEffect, useRef, useState } from 'react'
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
  RefreshCw,
  LoaderCircle,
} from 'lucide-react'

import { useAuth } from '../lib/auth'
import * as api from '../lib/settingsService'
import AppHeader, {
  Toast,
  useToast,
} from '../components/AppHeader'

const DAYS = api.WORKING_DAYS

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
        className="w-28 min-w-0 rounded-xl border
          border-slate-200 px-2 py-2
          text-sm text-slate-700
          disabled:bg-slate-100
          disabled:opacity-50"
      />
    </div>
  )
}

function settingsMatch(a, b) {
  if (!a || !b) return false

  return (
    a.department_id === b.department_id &&
    a.reminders_enabled === b.reminders_enabled &&
    a.reminder_time === b.reminder_time &&
    a.followup_time === b.followup_time &&
    a.summary_time === b.summary_time &&
    JSON.stringify([...a.working_days].sort()) ===
      JSON.stringify([...b.working_days].sort())
  )
}

export default function Settings() {
  const { user } = useAuth()

  return (
    <SettingsContent
      key={`${user.user_id}:${user.department_id}`}
    />
  )
}

function SettingsContent() {
  const {
    department,
    departmentId,
    isAdmin,
  } = useAuth()

  const [settings, setSettings] = useState(null)
  const [original, setOriginal] = useState(null)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  const mounted = useRef(false)
  const saveLock = useRef(false)

  const { message, show } = useToast()

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    let active = true

    async function loadSettings() {
      setLoading(true)
      setLoadError('')
      setError('')
      setSettings(null)
      setOriginal(null)

      try {
        if (!isAdmin) {
          throw new Error(
            'Only administrators can manage settings.'
          )
        }

        const result = await api.getSettings(
          departmentId
        )

        if (!active) return

        setSettings(result)
        setOriginal(result)

      } catch (err) {
        if (!active) return

        setLoadError(
          err.message ||
          'Unable to load department settings.'
        )

      } finally {
        if (active) setLoading(false)
      }
    }

    loadSettings()

    return () => {
      active = false
    }
  }, [departmentId, isAdmin, retry])

  const dirty =
    !!settings &&
    !!original &&
    !settingsMatch(settings, original)

  function updateSetting(key, value) {
    if (saveLock.current) return

    setSettings((previous) => ({
      ...previous,
      [key]: value,
    }))

    setError('')
  }

  function toggleDay(day) {
    if (saveLock.current) return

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

  function discardChanges() {
    if (saveLock.current || !original) return

    setSettings({
      ...original,
      working_days: [...original.working_days],
    })

    setError('')
  }

  async function saveSettings() {
    if (
      saveLock.current ||
      loading ||
      !settings ||
      !dirty
    ) {
      return
    }

    setError('')

    if (!isAdmin) {
      setError(
        'Only administrators can change settings.'
      )
      return
    }

    const validationError =
      api.validateSettings(settings)

    if (validationError) {
      setError(validationError)
      return
    }

    saveLock.current = true
    setSaving(true)

    try {
      const saved = await api.saveSettings(
        settings,
        departmentId
      )

      if (!mounted.current) return

      setSettings(saved)
      setOriginal(saved)

      show('Settings saved successfully.')

    } catch (err) {
      if (!mounted.current) return

      setError(
        err.message ||
        'Unable to save settings.'
      )

    } finally {
      saveLock.current = false

      if (mounted.current) {
        setSaving(false)
      }
    }
  }

  function reloadSettings() {
    if (saveLock.current) return

    if (
      dirty &&
      !window.confirm(
        'Discard unsaved changes and reload settings?'
      )
    ) {
      return
    }

    setRetry((value) => value + 1)
  }

  return (
    <div className="min-h-dvh bg-slate-100 pb-8">

      <AppHeader
        title="Department settings"
        subtitle={`Reminders & working days · ${department}`}
      />

      <div className="max-w-md mx-auto px-4
        pt-4 space-y-5">

        <div className="flex items-center
          justify-between gap-3">

          <Link
            to="/manage"
            className="inline-flex items-center
              gap-2 text-sm font-medium text-teal-700"
          >
            <ArrowLeft size={17} />
            Back to Manage
          </Link>

          <button
            type="button"
            onClick={reloadSettings}
            disabled={loading || saving}
            aria-label="Reload department settings"
            className="w-10 h-10 rounded-xl
              bg-white shadow-sm flex items-center
              justify-center text-teal-700
              disabled:opacity-50"
          >
            <RefreshCw
              size={17}
              className={loading ? 'animate-spin' : ''}
            />
          </button>

        </div>

        {loading ? (

          <div className="bg-white rounded-2xl
            p-8 shadow-sm text-center">

            <LoaderCircle
              size={28}
              className="animate-spin text-teal-600
                mx-auto mb-3"
            />

            <p className="text-sm text-slate-500">
              Loading department settings...
            </p>

          </div>

        ) : loadError || !settings ? (

          <div
            role="alert"
            className="bg-white rounded-2xl
              p-5 shadow-sm text-center space-y-3"
          >

            <p className="text-sm text-red-600">
              {loadError ||
                'Department settings are unavailable.'}
            </p>

            <button
              type="button"
              onClick={reloadSettings}
              className="bg-teal-600 text-white
                rounded-xl px-5 py-2.5
                text-sm font-semibold"
            >
              Try again
            </button>

          </div>

        ) : (

          <>

            {/* Department notification toggle */}

            <section className="space-y-2">

              <h2 className="font-semibold
                text-slate-800">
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

                  <div className="flex-1 min-w-0">

                    <p className="text-sm font-semibold
                      text-slate-800">
                      Department reminders
                    </p>

                    <p className="text-xs
                      text-slate-500 mt-1">
                      {settings.reminders_enabled
                        ? 'Automated reminders enabled'
                        : 'Automated reminders disabled'}
                    </p>

                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-label="Department reminders"
                    aria-checked={
                      settings.reminders_enabled
                    }
                    disabled={saving}
                    onClick={() =>
                      updateSetting(
                        'reminders_enabled',
                        !settings.reminders_enabled
                      )
                    }
                    className={`relative w-12 h-7
                      shrink-0 rounded-full
                      transition-colors
                      disabled:opacity-50 ${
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
                    subject to device notification
                    permissions.
                  </p>

                </div>

              </div>

            </section>

            {/* Reminder schedule */}

            <section className="space-y-2">

              <h2 className="font-semibold
                text-slate-800">
                Reminder schedule
              </h2>

              <div className="bg-white rounded-2xl
                px-4 shadow-sm divide-y divide-slate-100">

                <TimeField
                  icon={Sun}
                  label="Daily reminder"
                  hint="Scheduled for all active members"
                  value={settings.reminder_time}
                  disabled={
                    saving || !settings.reminders_enabled
                  }
                  onChange={(value) =>
                    updateSetting(
                      'reminder_time',
                      value
                    )
                  }
                />

                <TimeField
                  icon={Clock}
                  label="Follow-up reminder"
                  hint="Scheduled for pending members"
                  value={settings.followup_time}
                  disabled={
                    saving || !settings.reminders_enabled
                  }
                  onChange={(value) =>
                    updateSetting(
                      'followup_time',
                      value
                    )
                  }
                />

                <TimeField
                  icon={ChartNoAxesColumn}
                  label="Admin summary"
                  hint="Scheduled for department administrators"
                  value={settings.summary_time}
                  disabled={
                    saving || !settings.reminders_enabled
                  }
                  onChange={(value) =>
                    updateSetting(
                      'summary_time',
                      value
                    )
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

              <h2 className="font-semibold
                text-slate-800">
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

                <div className="grid grid-cols-7 gap-1">

                  {DAYS.map((day) => {
                    const selected =
                      settings.working_days.includes(
                        day.value
                      )

                    return (
                      <button
                        key={day.value}
                        type="button"
                        aria-pressed={selected}
                        disabled={saving}
                        onClick={() =>
                          toggleDay(day.value)
                        }
                        className={`min-w-0 rounded-lg
                          min-h-[44px] px-0.5
                          text-[11px] font-semibold
                          transition disabled:opacity-50 ${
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

                <p className="text-xs font-medium
                  text-teal-700">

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

                  <p className="text-xs text-slate-500
                    leading-relaxed mt-2">
                    Notification delivery requires an
                    active notification service and
                    supported device permissions.
                  </p>

                </div>

              </div>

            </div>

            {/* Validation and request errors */}

            {error && (

              <div
                role="alert"
                className="bg-red-50 border
                  border-red-200 rounded-xl p-3"
              >

                <p className="text-sm text-red-600">
                  {error}
                </p>

              </div>

            )}

            {/* Save and discard changes */}

            {dirty && (

              <div className="flex items-center
                justify-between gap-2">

                <p className="text-xs font-medium
                  text-amber-600">
                  Unsaved changes
                </p>

                <button
                  type="button"
                  onClick={discardChanges}
                  disabled={saving}
                  className="text-xs font-semibold
                    text-slate-500 py-2
                    disabled:opacity-50"
                >
                  Discard changes
                </button>

              </div>

            )}

            <button
              type="button"
              onClick={saveSettings}
              disabled={saving || !dirty}
              className="w-full bg-teal-600 text-white
                rounded-xl py-3.5 font-semibold text-sm
                flex items-center justify-center gap-2
                shadow-sm active:scale-[0.98]
                transition disabled:opacity-50
                disabled:cursor-not-allowed"
            >

              {saving ? (
                <LoaderCircle
                  size={18}
                  className="animate-spin"
                />
              ) : (
                <Save size={18} />
              )}

              {saving
                ? 'Saving settings...'
                : 'Save settings'}

            </button>

            <p
              aria-live="polite"
              className="text-xs text-slate-400
                text-center leading-relaxed"
            >
              {dirty
                ? 'Save to apply your changes.'
                : 'No unsaved changes.'}
            </p>

            <p className="text-xs text-slate-400
              text-center leading-relaxed">
              Settings are managed by department
              administrators.
            </p>

          </>

        )}

        <Toast message={message} />

      </div>

    </div>
  )
}
