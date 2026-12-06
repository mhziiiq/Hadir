
import { useEffect, useState } from 'react'

import {
  Bell,
  BellOff,
  CheckCircle,
  AlertCircle,
} from 'lucide-react'

import {
  getNotificationPermission,
  requestNotificationPermission,
  sendTestNotification,
} from '../lib/notifications'

const STATES = {
  default: {
    label: 'Not enabled',
    description:
      'Allow Hadir to display notifications on this device.',
    style: 'bg-amber-50 text-amber-700',
  },

  granted: {
    label: 'Permission granted',
    description:
      'Hadir has permission to display notifications on this device.',
    style: 'bg-teal-50 text-teal-700',
  },

  denied: {
    label: 'Blocked',
    description:
      'Allow notifications in your browser or device settings.',
    style: 'bg-red-50 text-red-700',
  },

  unsupported: {
    label: 'Not supported',
    description:
      'This browser or device does not support the required notification features.',
    style: 'bg-slate-100 text-slate-600',
  },

  insecure: {
    label: 'Secure connection required',
    description:
      'Open Hadir using HTTPS to enable notifications.',
    style: 'bg-amber-50 text-amber-700',
  },

  'installation-required': {
    label: 'Installation required',
    description:
      'Add Hadir to your home screen and open the installed app to enable notifications on a supported iPhone or iPad.',
    style: 'bg-amber-50 text-amber-700',
  },
}

export default function NotificationPreferences() {
  const [permission, setPermission] = useState(
    getNotificationPermission
  )

  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    function refresh() {
      setPermission(getNotificationPermission())
    }

    window.addEventListener('focus', refresh)

    document.addEventListener(
      'visibilitychange',
      refresh
    )

    refresh()

    return () => {
      window.removeEventListener('focus', refresh)

      document.removeEventListener(
        'visibilitychange',
        refresh
      )
    }
  }, [])

  async function enableNotifications() {
    setBusy(true)
    setError('')
    setMessage('')

    try {
      const result =
        await requestNotificationPermission()

      setPermission(result)

      if (result === 'granted') {
        setMessage(
          'Notification permission granted successfully.'
        )
      }
    } catch {
      setError(
        'Unable to request notification permission.'
      )
    } finally {
      setBusy(false)
    }
  }

  async function testNotification() {
    setBusy(true)
    setError('')
    setMessage('')

    try {
      await sendTestNotification()

      setMessage(
        'Test notification requested successfully.'
      )
    } catch (err) {
      setError(
        err.message ||
        'Unable to display the test notification.'
      )
    } finally {
      setBusy(false)
    }
  }

  const state =
    STATES[permission] || STATES.unsupported

  const StatusIcon =
    permission === 'granted'
      ? CheckCircle
      : permission === 'denied'
        ? BellOff
        : AlertCircle

  return (
    <div className="bg-white rounded-2xl
      p-4 shadow-sm space-y-4">

      <div className="flex items-start gap-3">

        <div className="w-10 h-10 shrink-0
          rounded-xl bg-teal-50
          flex items-center justify-center">

          <Bell
            size={20}
            className="text-teal-600"
          />
        </div>

        <div className="flex-1 min-w-0">

          <p className="text-sm font-semibold
            text-slate-800">
            Attendance reminders
          </p>

          <p className="text-xs text-slate-500
            leading-relaxed mt-1">
            {state.description}
          </p>
        </div>
      </div>

      <div className={`flex items-center
        justify-between gap-2 rounded-xl
        px-3 py-2.5 ${state.style}`}>

        <span className="text-xs font-semibold">
          {state.label}
        </span>

        <StatusIcon size={17} />
      </div>

      {permission === 'default' && (
        <button
          type="button"
          disabled={busy}
          onClick={enableNotifications}
          className="w-full rounded-xl bg-teal-600
            py-3 text-sm font-semibold text-white
            disabled:opacity-50 transition"
        >
          {busy
            ? 'Please wait...'
            : 'Enable notifications'}
        </button>
      )}

      {permission === 'granted' && (
        <button
          type="button"
          disabled={busy}
          onClick={testNotification}
          className="w-full rounded-xl border
            border-teal-600 py-3 text-sm
            font-semibold text-teal-700
            disabled:opacity-50 transition"
        >
          {busy
            ? 'Sending...'
            : 'Send test notification'}
        </button>
      )}

      {message && (
        <p
          role="status"
          className="text-xs text-teal-700"
        >
          {message}
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="text-xs text-red-600"
        >
          {error}
        </p>
      )}

      <div className="border-t
        border-slate-100 pt-3 space-y-2">

        <p className="text-xs text-slate-500
          leading-relaxed">
          Reminder schedules are managed by your
          department administrator.
        </p>

        <p className="text-xs text-slate-400
          leading-relaxed">
          Scheduled push reminders require an
          active backend connection and push
          subscription.
        </p>
      </div>
    </div>
  )
}
