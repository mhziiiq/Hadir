
import { isIOS, isInstalled } from './pwa'

export function getNotificationPermission() {
    if (!window.isSecureContext) {
        return 'insecure'
    }

    if (isIOS() && !isInstalled()) {
        return 'installation-required'
    }

    if (
        !('Notification' in window) ||
        !('serviceWorker' in navigator)
    ) {
        return 'unsupported'
    }

    return Notification.permission
}

export async function requestNotificationPermission() {
    const current = getNotificationPermission()

    if (current !== 'default') {
        return current
    }

    return Notification.requestPermission()
}

export async function sendTestNotification() {
    if (getNotificationPermission() !== 'granted') {
        throw new Error(
            'Notification permission has not been granted.'
        )
    }

    const registration =
        await navigator.serviceWorker.getRegistration()

    if (!registration?.active) {
        throw new Error(
            'Service worker is not active. Open the production version of Hadir.'
        )
    }

    await registration.showNotification('Hadir', {
        body: 'This is a test notification from Hadir.',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: `hadir-test-${Date.now()}`,
        data: {
            destination: 'home',
        },
    })
}
