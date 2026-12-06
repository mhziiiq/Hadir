
let deferredPrompt = null

export function isInstalled() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  )
}

export function isIOS() {
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (
      navigator.platform === 'MacIntel' &&
      navigator.maxTouchPoints > 1
    )
  )
}

function notifyChange() {
  window.dispatchEvent(new Event('hadir:pwa-change'))
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  deferredPrompt = event
  notifyChange()
})

window.addEventListener('appinstalled', () => {
  deferredPrompt = null
  notifyChange()
})

export function canInstall() {
  return !!deferredPrompt && !isInstalled()
}

export async function installApp() {
  if (!deferredPrompt) return false

  const prompt = deferredPrompt

  try {
    await prompt.prompt()

    const choice = await prompt.userChoice

    return choice.outcome === 'accepted'
  } finally {
    deferredPrompt = null
    notifyChange()
  }
}
