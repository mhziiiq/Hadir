import { useEffect, useState } from 'react'

// Offers the "Add to Home Screen" install experience (MVP: optional install).
export default function InstallPrompt() {
  const [deferred, setDeferred] = useState(null)
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem('hadir_install_dismissed') === '1'
  )

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault()
      setDeferred(e)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  if (!deferred || dismissed) return null

  return (
    <div className="mt-4 bg-teal-50 border border-teal-200 rounded-2xl p-4 flex items-center gap-3">
      <span className="text-2xl">📱</span>
      <div className="flex-1">
        <p className="text-sm font-semibold text-teal-900">Install Hadir</p>
        <p className="text-xs text-teal-700">Add to your home screen for one-tap access.</p>
      </div>
      <button
        onClick={async () => {
          deferred.prompt()
          await deferred.userChoice
          setDeferred(null)
        }}
        className="bg-teal-600 text-white text-sm font-semibold rounded-xl px-3 py-2"
      >
        Install
      </button>
      <button
        onClick={() => {
          setDismissed(true)
          localStorage.setItem('hadir_install_dismissed', '1')
        }}
        className="text-teal-400 text-sm"
        aria-label="Dismiss install prompt"
      >
        ×
      </button>
    </div>
  )
}
