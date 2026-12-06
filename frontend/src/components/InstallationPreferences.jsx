
import { useEffect, useState } from 'react'

import {
  Smartphone,
  Download,
  CheckCircle,
  Share,
  SquarePlus,
  Info,
} from 'lucide-react'

import {
  isInstalled,
  isIOS,
  canInstall,
  installApp,
} from '../lib/pwa'

export default function InstallationPreferences() {
  const [installed, setInstalled] = useState(isInstalled)
  const [available, setAvailable] = useState(canInstall)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const ios = isIOS()

  useEffect(() => {
    function refresh() {
      setInstalled(isInstalled())
      setAvailable(canInstall())
    }

    const media = window.matchMedia(
      '(display-mode: standalone)'
    )

    window.addEventListener('hadir:pwa-change', refresh)
    window.addEventListener('focus', refresh)
    media.addEventListener('change', refresh)

    refresh()

    return () => {
      window.removeEventListener(
        'hadir:pwa-change',
        refresh
      )

      window.removeEventListener('focus', refresh)
      media.removeEventListener('change', refresh)
    }
  }, [])

  async function handleInstall() {
    setBusy(true)
    setMessage('')
    setError('')

    try {
      const accepted = await installApp()

      if (accepted) {
        setMessage(
          'Installation accepted. Open Hadir from your device.'
        )
      } else {
        setMessage(
          'Installation cancelled or unavailable. You can try again from your browser menu.'
        )
      }
    } catch {
      setError(
        'Unable to start installation. Try using your browser menu.'
      )
    } finally {
      setBusy(false)
      setInstalled(isInstalled())
      setAvailable(canInstall())
    }
  }

  return (
    <div className="bg-white rounded-2xl
      p-4 shadow-sm space-y-4">

      <div className="flex items-start gap-3">

        <div className="w-10 h-10 shrink-0
          rounded-xl bg-teal-50
          flex items-center justify-center">

          <Smartphone
            size={20}
            className="text-teal-600"
          />
        </div>

        <div className="flex-1 min-w-0">

          <p className="text-sm font-semibold
            text-slate-800">
            Install Hadir
          </p>

          <p className="text-xs text-slate-500
            leading-relaxed mt-1">

            {installed
              ? "You're using the installed Hadir application."
              : 'Access Hadir directly from your home screen.'}

          </p>
        </div>
      </div>

      {installed && (
        <div className="flex items-center
          justify-between gap-2 bg-teal-50
          text-teal-700 rounded-xl px-3 py-2.5">

          <span className="text-xs font-semibold">
            Running as installed app
          </span>

          <CheckCircle size={17} />
        </div>
      )}

      {!installed && available && (
        <button
          type="button"
          onClick={handleInstall}
          disabled={busy}
          className="w-full flex items-center
            justify-center gap-2 rounded-xl
            border border-teal-600 py-3
            text-sm font-semibold text-teal-700
            disabled:opacity-50 transition"
        >
          <Download size={17} />

          {busy
            ? 'Please wait...'
            : 'Install Hadir'}
        </button>
      )}

      {!installed && !available && ios && (
        <div className="border-t border-slate-100
          pt-3 space-y-3">

          <p className="text-xs text-slate-500">
            Open Hadir in Safari and follow these steps:
          </p>

          <div className="flex items-center gap-2
            text-sm text-slate-700">

            <Share
              size={17}
              className="text-teal-600 shrink-0"
            />

            Tap the Share button.
          </div>

          <div className="flex items-center gap-2
            text-sm text-slate-700">

            <SquarePlus
              size={17}
              className="text-teal-600 shrink-0"
            />

            Select Add to Home Screen.
          </div>

          <div className="flex items-center gap-2
            text-sm text-slate-700">

            <CheckCircle
              size={17}
              className="text-teal-600 shrink-0"
            />

            Tap Add to finish installation.
          </div>
        </div>
      )}

      {!installed && !available && !ios && (
        <div className="flex items-start gap-2
          bg-slate-50 rounded-xl p-3">

          <Info
            size={17}
            className="text-slate-500 shrink-0"
          />

          <p className="text-xs text-slate-500
            leading-relaxed">

            If Hadir is already installed, open it
            from your device's app list. Otherwise,
            look for Install app or Add to Home
            Screen in your browser menu.

          </p>
        </div>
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
    </div>
  )
}
