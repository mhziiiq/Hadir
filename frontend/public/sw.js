
const CACHE = 'hadir-v5'

const STATIC_ASSETS = [
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
]

const PUSH_DESTINATIONS = Object.freeze({
  reminder: 'attendance',
  followup: 'attendance',
  summary: 'admin-summary',
})

const NOTIFICATION_ROUTES = Object.freeze({
  attendance: '/attendance',
  'admin-summary': '/admin-summary',
  home: '/',
})

// Install service worker
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  )
})

// Remove outdated Hadir caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith('hadir-') &&
                key !== CACHE
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

// Cache only approved public static assets
self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)

  if (request.method !== 'GET') return
  if (url.origin !== self.location.origin) return
  if (request.headers.has('Authorization')) return
  if (url.search) return

  const isStaticAsset =
    STATIC_ASSETS.includes(url.pathname) ||
    (
      url.pathname.startsWith('/assets/') &&
      ['script', 'style', 'image', 'font'].includes(
        request.destination
      )
    )

  // HTML, authentication and API requests
  // remain network-only.
  if (!isStaticAsset) return

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request)

      if (cached) return cached

      const response = await fetch(request)

      const cacheControl =
        response.headers.get('Cache-Control') || ''

      if (
        response.ok &&
        response.type === 'basic' &&
        !/private|no-store|no-cache/i.test(cacheControl)
      ) {
        await cache.put(request, response.clone())
      }

      return response
    })
  )
})

// Validate backend notification payload
function isValidPushPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    return false
  }

  if (payload.v !== 1) return false

  if (
    !Object.prototype.hasOwnProperty.call(
      PUSH_DESTINATIONS,
      payload.kind
    )
  ) {
    return false
  }

  if (
    PUSH_DESTINATIONS[payload.kind] !==
    payload.destination
  ) {
    return false
  }

  if (payload.title !== 'HADIR') {
    return false
  }

  if (
    typeof payload.body !== 'string' ||
    !payload.body.trim() ||
    payload.body.length > 500
  ) {
    return false
  }

  return true
}

// Handle incoming backend push notifications
self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    if (!event.data) return

    let payload

    try {
      payload = event.data.json()
    } catch {
      return
    }

    if (!isValidPushPayload(payload)) {
      return
    }

    await self.registration.showNotification(
      payload.title,
      {
        body: payload.body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',

        tag: `hadir-${payload.kind}`,

        data: {
          destination: payload.destination,
        },
      }
    )
  })())
})

// Resolve only approved notification destinations
function getNotificationRoute(data) {
  if (!data || typeof data !== 'object') {
    return null
  }

  if (
    Object.prototype.hasOwnProperty.call(
      NOTIFICATION_ROUTES,
      data.destination
    )
  ) {
    return NOTIFICATION_ROUTES[data.destination]
  }

  // Compatibility with existing local test
  // notifications and previous Hadir notifications.
  if (!data.destination && data.url === '/') {
    return '/'
  }

  return null
}


// Open the appropriate Hadir page
self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  event.waitUntil((async () => {
    const route = getNotificationRoute(
      event.notification.data
    )

    if (!route) {
      console.warn('[Hadir SW] Unknown notification destination')
      return
    }

    const target = new URL(
      route,
      self.location.origin
    )

    try {
      const windows = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      })

      for (const client of windows) {
        const current = new URL(client.url)

        if (current.origin !== self.location.origin) {
          continue
        }

        try {
          const focused = await client.focus()

          if (current.href === target.href) {
            return
          }

          const navigated = await focused.navigate(
            target.href
          )

          if (navigated) {
            return
          }
        } catch (error) {
          console.warn(
            '[Hadir SW] Existing window navigation failed',
            error
          )
        }
      }

      const opened = await self.clients.openWindow(
        target.href
      )

      if (!opened) {
        console.warn('[Hadir SW] No window returned')
      }
    } catch (error) {
      console.error(
        '[Hadir SW] Notification click failed',
        error
      )
    }
  })())
})
