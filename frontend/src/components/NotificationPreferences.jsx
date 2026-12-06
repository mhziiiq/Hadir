
import { useEffect, useRef, useState } from 'react'
import {
  Bell,
  BellOff,
  CheckCircle,
  AlertCircle,
  RefreshCw,
} from 'lucide-react'

import { useAuth } from '../lib/auth'
import {
  getPushSupport,
  getPushStatus,
  enablePush,
} from '../lib/pushService'

import {
  sendTestNotification,
} from '../lib/notifications'

const STATES = {
  default: {
    label: 'Not enabled',
    description:
      'Allow Hadir to send attendance reminders to this device.',
    style: 'bg-amber-50 text-amber-700',
  },

  granted: {
    label: 'Permission granted',
    description:
      'Connect this device to receive attendance reminders.',
    style: 'bg-amber-50 text-amber-700',
  },

  connected: {
    label: 'Device registered',
    description:
      'This device is registered to receive attendance reminders.',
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
      'This browser or device does not support Web Push notifications.',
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

  'worker-unavailable': {
    label: 'Notification service unavailable',
    description:
      'Open or reload the production version of Hadir.',
    style: 'bg-amber-50 text-amber-700',
  },
}

export default function NotificationPreferences() {
  const { user } = useAuth()

  if (!user) return null

  return (
    <NotificationContent
      key={user.user_id}
      userId={user.user_id}
    />
  )
}

function NotificationContent({ userId }) {
  const [status, setStatus] = useState(() => ({
    permission: getPushSupport(),
    connected: false,
    workerReady: false,
  }))

  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const lock = useRef(false)
  const mounted = useRef(false)
  const requestId = useRef(0)

  async function refreshStatus() {
    const id = ++requestId.current

    try {
      const result = await getPushStatus(userId)

      if (
        mounted.current &&
        id === requestId.current
      ) {
        setStatus(result)
      }
    } catch {
      if (
        mounted.current &&
        id === requestId.current
      ) {
        setStatus({
          permission: getPushSupport(),
          connected: false,
          workerReady: false,
        })

        setError(
          'Unable to check device registration.'
        )
      }
    } finally {
      if (
        mounted.current &&
        id === requestId.current
      ) {
        setLoading(false)
      }
    }
  }

  useEffect(() => {
    mounted.current = true

    function refresh() {
      if (lock.current) return

      refreshStatus()
    }

    function handleVisibility() {
      if (document.visibilityState === 'visible') {
        refresh()
      }
    }

    refresh()

    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)

    document.addEventListener(
      'visibilitychange',
      handleVisibility
    )

    navigator.serviceWorker?.addEventListener(
      'controllerchange',
      refresh
    )

    return () => {
      mounted.current = false
      ++requestId.current

      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)

      document.removeEventListener(
        'visibilitychange',
        handleVisibility
      )

      navigator.serviceWorker?.removeEventListener(
        'controllerchange',
        refresh
      )
    }
  }, [userId])

  async function handleEnable() {
    if (lock.current) return

    lock.current = true
    ++requestId.current

    setBusy(true)
    setMessage('')
    setError('')

    try {
      const result = await enablePush(userId)

      if (!mounted.current) return

      if (result.connected) {
        setMessage(
          'Device registered successfully.'
        )
      } else if (result.permission === 'denied') {
        setError(
          'Notification permission was denied.'
        )
      } else {
        setMessage(
          'Notification permission was not granted.'
        )
      }
    } catch (err) {
      if (mounted.current) {
        setError(
          err.message ||
          'Unable to register this device.'
        )
      }
    } finally {
      if (mounted.current) {
        await refreshStatus()
        setBusy(false)
      }

      lock.current = false
    }
  }

  async function handleTest() {
    if (lock.current) return

    lock.current = true

    setBusy(true)
    setMessage('')
    setError('')

    try {
      await sendTestNotification()

      if (mounted.current) {
        setMessage(
          'Local test notification requested successfully.'
        )
      }
    } catch (err) {
      if (mounted.current) {
        setError(
          err.message ||
          'Unable to display the test notification.'
        )
      }
    } finally {
      lock.current = false

      if (mounted.current) {
        setBusy(false)
      }
    }
  }

  async function handleRefresh() {
    if (lock.current) return

    setLoading(true)
    setError('')
    setMessage('')

    await refreshStatus()
  }

  const stateKey =
    status.permission === 'granted'
      ? !status.workerReady
        ? 'worker-unavailable'
        : status.connected
          ? 'connected'
          : 'granted'
      : status.permission

  const state =
    STATES[stateKey] || STATES.unsupported

  const StatusIcon =
    stateKey === 'connected'
      ? CheckCircle
      : stateKey === 'denied'
        ? BellOff
        : AlertCircle

  const canConnect =
    status.permission === 'default' ||
    (
      status.permission === 'granted' &&
      status.workerReady &&
      !status.connected
    )

  return (
    <div className="bg-white rounded-2xl
      p-4 shadow-sm space-y-4">

      <div className="flex items-start gap-3">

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
            Attendance reminders
          </p>

          <p className="text-xs text-slate-500
            leading-relaxed mt-1">
            {loading
              ? 'Checking notification status...'
              : state.description}
          </p>

        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={busy || loading}
          aria-label="Refresh notification status"
          className="w-9 h-9 shrink-0 rounded-lg
            bg-slate-50 text-slate-500 flex
            items-center justify-center
            disabled:opacity-50"
        >
          <RefreshCw
            size={16}
            className={
              loading ? 'animate-spin' : ''
            }
          />
        </button>

      </div>

      {!loading && (

        <div className={`flex items-center
          justify-between gap-2 rounded-xl
          px-3 py-2.5 ${state.style}`}>

          <span className="text-xs font-semibold">
            {state.label}
          </span>

          <StatusIcon size={17} />

        </div>

      )}

      {!loading && canConnect && (

        <button
          type="button"
          disabled={busy}
          onClick={handleEnable}
          className="w-full rounded-xl bg-teal-600
            py-3 text-sm font-semibold text-white
            disabled:opacity-50 transition"
        >

          {busy
            ? 'Connecting device...'
            : status.permission === 'default'
              ? 'Enable notifications'
              : 'Connect this device'}

        </button>

      )}

      {!loading &&
        status.permission === 'granted' &&
        status.workerReady && (

          <button
            type="button"
            disabled={busy}
            onClick={handleTest}
            className="w-full rounded-xl border
              border-teal-600 py-3 text-sm
              font-semibold text-teal-700
              disabled:opacity-50 transition"
          >

            Send local test notification

          </button>

      )}

      {!loading && status.connected && (

        <button
          type="button"
          disabled={busy}
          onClick={handleEnable}
          className="w-full rounded-xl bg-slate-50
            py-3 text-xs font-semibold text-slate-600
            disabled:opacity-50"
        >

          {busy
            ? 'Please wait...'
            : 'Reconnect device'}

        </button>

      )}

      {message && (

        <p
          role="status"
          className="text-xs text-teal-700
            leading-relaxed"
        >
          {message}
        </p>

      )}

      {error && (

        <p
          role="alert"
          className="text-xs text-red-600
            leading-relaxed"
        >
          {error}
        </p>

      )}

      <div className="border-t border-slate-100
        pt-3 space-y-2">

        <p className="text-xs text-slate-500
          leading-relaxed">

          Reminder schedules are managed by your
          department administrator.

        </p>

        <p className="text-xs text-slate-500
          leading-relaxed">

          Attendance remains available even if
          notifications are not enabled.

        </p>

        <p className="text-xs text-slate-400
          leading-relaxed">

          Device registration does not guarantee
          notification delivery. Scheduled reminders
          require an active backend notification
          service.

        </p>

      </div>

    </div>
  )
}
