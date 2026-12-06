
import { supabase } from './supabase'
import {
  getNotificationPermission,
  requestNotificationPermission,
} from './notifications'

const STORAGE_KEY = 'hadir-push-device-v1'
const LOCK_NAME = 'hadir-push-operation'
const BLOCK_KEY = 'hadir-auth-blocked-v1'

const VAPID_PUBLIC_KEY =
  import.meta.env.VITE_HADIR_VAPID_PUBLIC_KEY

let operation = null

function runExclusive(action) {
  if (operation) {
    throw new Error(
      'A notification operation is already in progress.'
    )
  }

  operation = Promise.resolve()
    .then(() => {
      if (navigator.locks?.request) {
        return navigator.locks.request(
          LOCK_NAME,
          { mode: 'exclusive' },
          action
        )
      }

      return action()
    })
    .finally(() => {
      operation = null
    })

  return operation
}

function readDevice() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)

    if (!raw) return null

    const value = JSON.parse(raw)

    if (
      typeof value.userId !== 'string' ||
      typeof value.subscriptionId !== 'string'
    ) {
      return null
    }

    return value
  } catch {
    return null
  }
}

function saveDevice(
  userId,
  subscriptionId,
  fingerprint
) {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      userId,
      subscriptionId,
      fingerprint,
    })
  )
}

function clearDevice() {
  localStorage.removeItem(STORAGE_KEY)
}

async function fingerprintSubscription(subscription) {
  const { endpoint, keys } = subscription.toJSON()

  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    throw new Error(
      'The browser returned an incomplete subscription.'
    )
  }

  const bytes = new TextEncoder().encode(
    JSON.stringify([
      endpoint,
      keys.p256dh,
      keys.auth,
    ])
  )

  const hash = await crypto.subtle.digest(
    'SHA-256',
    bytes
  )

  return Array.from(new Uint8Array(hash))
    .map((byte) =>
      byte.toString(16).padStart(2, '0')
    )
    .join('')
}

export function getPushSupport() {
  const permission = getNotificationPermission()

  if (
    permission === 'unsupported' ||
    permission === 'insecure' ||
    permission === 'installation-required'
  ) {
    return permission
  }

  if (!('PushManager' in window)) {
    return 'unsupported'
  }

  return permission
}

function decodeVapidKey(value) {
  if (!value) {
    throw new Error(
      'Push notification configuration is missing.'
    )
  }

  try {
    const padding =
      '='.repeat((4 - value.length % 4) % 4)

    const base64 = (value + padding)
      .replace(/-/g, '+')
      .replace(/_/g, '/')

    const raw = window.atob(base64)

    const bytes = Uint8Array.from(
      raw,
      (character) => character.charCodeAt(0)
    )

    if (bytes.length !== 65 || bytes[0] !== 4) {
      throw new Error('Invalid key')
    }

    return bytes
  } catch {
    throw new Error(
      'Push notification configuration is invalid.'
    )
  }
}

async function verifyAccount(
  userId,
  allowBlocked = false
) {
  if (
    !allowBlocked &&
    localStorage.getItem(BLOCK_KEY) === '1'
  ) {
    throw new Error(
      'Your authentication session is changing.'
    )
  }

  const { data, error } =
    await supabase.auth.getSession()

  if (
    error ||
    !userId ||
    data.session?.user?.id !== userId
  ) {
    throw new Error(
      'Your session has changed. Please sign in again.'
    )
  }

  if (
    !allowBlocked &&
    localStorage.getItem(BLOCK_KEY) === '1'
  ) {
    throw new Error(
      'Your authentication session is changing.'
    )
  }
}

async function findRegistration() {
  if (!('serviceWorker' in navigator)) {
    return null
  }

  return navigator.serviceWorker.getRegistration()
}

async function getRegistration() {
  const registration = await findRegistration()

  if (!registration?.active) {
    throw new Error(
      'Notification service is not ready. Reload the production version of Hadir.'
    )
  }

  return registration
}

function checkError(error) {
  if (!error) return

  switch (error.code) {
    case '42501':
      throw new Error(
        'Your account is not authorised to register notifications.'
      )

    case '22023':
      throw new Error(
        'This browser subscription is not supported.'
      )

    case '23505':
      throw new Error(
        'This subscription conflicts with an existing registration. Please reconnect.'
      )

    default:
      throw new Error(
        'Unable to connect to the notification service. Please retry.'
      )
  }
}

async function registerSubscription(subscription) {
  const { endpoint, keys } = subscription.toJSON()

  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    throw new Error(
      'The browser returned an incomplete subscription.'
    )
  }

  return supabase.rpc(
    'register_push_subscription',
    {
      p_endpoint: endpoint,
      p_p256dh: keys.p256dh,
      p_auth: keys.auth,
    }
  )
}

async function removeServerRegistration(
  userId,
  device
) {
  if (
    !device ||
    device.userId !== userId
  ) {
    return false
  }

  await verifyAccount(userId, true)

  const { data, error } = await supabase.rpc(
    'remove_push_subscription',
    {
      p_subscription_id: device.subscriptionId,
    }
  )

  checkError(error)

  if (typeof data !== 'boolean') {
    throw new Error(
      'Unable to confirm subscription removal.'
    )
  }

  return true
}

async function unsubscribeBrowser(registration) {
  if (!registration?.pushManager) return

  const subscription =
    await registration.pushManager.getSubscription()

  if (!subscription) return

  await subscription.unsubscribe()

  const remaining =
    await registration.pushManager.getSubscription()

  if (remaining) {
    throw new Error(
      'Unable to remove the browser subscription.'
    )
  }
}

async function closeNotifications(registration) {
  if (!registration?.getNotifications) return

  const notifications =
    await registration.getNotifications()

  notifications.forEach(
    (notification) => notification.close()
  )
}

async function cleanupBrowser(registration) {
  await unsubscribeBrowser(registration)
  await closeNotifications(registration)
}

async function matchesDevice(
  subscription,
  device,
  userId
) {
  if (
    !subscription ||
    !device ||
    device.userId !== userId ||
    !device.fingerprint
  ) {
    return false
  }

  return (
    await fingerprintSubscription(subscription)
  ) === device.fingerprint
}

export async function getPushStatus(userId) {
  const permission = getPushSupport()

  const result = {
    permission,
    workerReady: false,
    connected: false,
  }

  if (permission !== 'granted') {
    return result
  }

  const registration = await findRegistration()

  if (!registration?.active) {
    return result
  }

  result.workerReady = true

  const subscription =
    await registration.pushManager.getSubscription()

  result.connected = await matchesDevice(
    subscription,
    readDevice(),
    userId
  )

  return result
}

export async function enablePush(userId) {
  const support = getPushSupport()

  if (
    support !== 'default' &&
    support !== 'granted'
  ) {
    throw new Error(
      'Notifications are unavailable on this device.'
    )
  }

  if (operation) {
    throw new Error(
      'A notification operation is already in progress.'
    )
  }

  const applicationServerKey =
    decodeVapidKey(VAPID_PUBLIC_KEY)

  // Permission must be requested from the user gesture.
  const permissionRequest =
    requestNotificationPermission()

  return runExclusive(async () => {
    const permission = await permissionRequest

    if (permission !== 'granted') {
      return {
        permission,
        connected: false,
      }
    }

    await verifyAccount(userId)

    const registration = await getRegistration()

    let subscription =
      await registration.pushManager.getSubscription()

    const device = readDevice()

    const matches = await matchesDevice(
      subscription,
      device,
      userId
    )

    if (!matches) {
      // Remove a stale registration when it belongs
      // to the currently authenticated account.
      if (device?.userId === userId) {
        try {
          await removeServerRegistration(
            userId,
            device
          )
        } catch {
          // Local cleanup must still be attempted.
        }
      }

      await cleanupBrowser(registration)
      clearDevice()

      subscription = null
    }

    try {
      await verifyAccount(userId)

      if (!subscription) {
        subscription =
          await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey,
          })
      }

      await verifyAccount(userId)

      let result =
        await registerSubscription(subscription)

      if (result.error?.code === '23505') {
        await cleanupBrowser(registration)
        clearDevice()

        await verifyAccount(userId)

        subscription =
          await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey,
          })

        await verifyAccount(userId)

        result =
          await registerSubscription(subscription)
      }

      checkError(result.error)

      const subscriptionId = result.data

      if (
        typeof subscriptionId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
          .test(subscriptionId)
      ) {
        throw new Error(
          'Unable to confirm device registration.'
        )
      }

      const fingerprint =
        await fingerprintSubscription(subscription)

      await verifyAccount(userId)

      saveDevice(
        userId,
        subscriptionId,
        fingerprint
      )

      return {
        permission: 'granted',
        connected: true,
        subscriptionId,
      }
    } catch (error) {
      // Do not retain an unconfirmed browser subscription.
      try {
        await cleanupBrowser(registration)
      } finally {
        clearDevice()
      }

      throw error
    }
  })
}

export async function disconnectPush(userId) {
  return runExclusive(async () => {
    const device = readDevice()

    let serverConfirmed = !device

    if (device?.userId === userId) {
      try {
        serverConfirmed =
          await removeServerRegistration(
            userId,
            device
          )
      } catch {
        serverConfirmed = false
      }
    }

    const registration =
      await findRegistration()

    // Local cleanup remains mandatory even if
    // the backend cannot be reached.
    await cleanupBrowser(registration)

    clearDevice()

    return {
      browserDisconnected: true,
      serverConfirmed,
    }
  })
}

export async function reconcilePush(userId = null) {
  return runExclusive(async () => {
    const registration =
      await findRegistration()

    const subscription =
      await registration?.pushManager?.getSubscription()

    const device = readDevice()

    const matches =
      userId &&
      getPushSupport() === 'granted' &&
      await matchesDevice(
        subscription,
        device,
        userId
      )

    if (matches) {
      return {
        connected: true,
      }
    }

    if (device && device.userId === userId) {
      try {
        await removeServerRegistration(
          userId,
          device
        )
      } catch {
        // An expired session may prevent server cleanup.
      }
    }

    await cleanupBrowser(registration)
    clearDevice()

    return {
      connected: false,
    }
  })
}
