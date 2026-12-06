
import { useEffect, useState } from 'react'
import {
  Smartphone,
  Download,
  Share,
  SquarePlus,
  X,
} from 'lucide-react'

import {
  isInstalled,
  isIOS,
  canInstall,
  installApp,
} from '../lib/pwa'

export default function InstallPrompt() {
  const [installed, setInstalled] = useState(isInstalled)
  const [available, setAvailable] = useState(canInstall)
  const [dismissed, setDismissed] = useState(
    () => sessionStorage.getItem('hadir_install_dismissed') === '1'
  )
  const [installing, setInstalling] = useState(false)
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
      window.removeEventListener('hadir:pwa-change', refresh)
      window.removeEventListener('focus', refresh)
      media.removeEventListener('change', refresh)
    }
  }, [])

  async function handleInstall() {
    setInstalling(true)
    setError('')

    try {
      await installApp()
    } catch {
      setError(
        'Installation could not be started. Try using your browser menu.'
      )
    } finally {
      setInstalling(false)
    }
  }

  function dismiss() {
    setDismissed(true)

    sessionStorage.setItem(
      'hadir_install_dismissed',
      '1'
    )
  }

  if (installed || dismissed) return null
  if (!available && !ios && !error) return null

  return (
    <div className="mt-4 bg-teal-50 border
      border-teal-200 rounded-2xl p-4 space-y-3">

      <div className="flex items-start gap-3">

        <div className="w-11 h-11 shrink-0
          rounded-xl bg-teal-100
          flex items-center justify-center">

          <Smartphone
            size={23}
            className="text-teal-700"
          />
        </div>

        <div className="flex-1 min-w-0">

          <p className="text-sm font-semibold
            text-teal-900">
            Install Hadir
          </p>

          <p className="text-xs text-teal-700
            leading-relaxed mt-1">
            Add Hadir to your home screen
            for quick access.
          </p>
        </div>

        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss installation prompt"
          className="text-teal-600 p-1"
        >
          <X size={19} />
        </button>
      </div>

      {available && (
        <button
          type="button"
          onClick={handleInstall}
          disabled={installing}
          className="w-full flex items-center
            justify-center gap-2 bg-teal-600
            text-white rounded-xl py-3
            text-sm font-semibold
            disabled:opacity-50"
        >
          <Download size={17} />

          {installing
            ? 'Installing...'
            : 'Install Hadir'}
        </button>
      )}

      {!available && ios && (
        <div className="border-t border-teal-200
          pt-3 space-y-3">

          <p className="text-xs text-teal-800">
            Open Hadir in Safari and follow
            these steps:
          </p>

          <div className="flex items-center gap-2
            text-sm text-teal-800">

            <Share size={17} className="shrink-0" />
            Tap the Share button.
          </div>

          <div className="flex items-center gap-2
            text-sm text-teal-800">

            <SquarePlus
              size={17}
              className="shrink-0"
            />

            Select Add to Home Screen.
          </div>

          <p className="text-xs text-teal-700">
            Tap Add to finish installing Hadir.
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}
