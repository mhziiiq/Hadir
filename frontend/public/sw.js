
const CACHE = 'hadir-v3'

const STATIC_ASSETS = [
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
]

// Install service worker
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(STATIC_ASSETS)
    )
  )

  self.skipWaiting()
})

// Remove outdated Hadir caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) =>
              key.startsWith('hadir-') && key !== CACHE
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

// Cache only approved static assets
self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)

  if (request.method !== 'GET') return
  if (url.origin !== self.location.origin) return
  if (request.headers.has('Authorization')) return

  const isStaticAsset =
    STATIC_ASSETS.includes(url.pathname) ||
    (
      url.pathname.startsWith('/assets/') &&
      ['script', 'style', 'image', 'font'].includes(
        request.destination
      )
    )

  // Keep HTML, API and authentication requests network-only
  if (!isStaticAsset) return

  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request)

      if (cached) return cached

      const response = await fetch(request)

      if (response.ok && response.type === 'basic') {
        await cache.put(request, response.clone())
      }

      return response
    })
  )
})

// Display incoming attendance reminders
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification(
      'Hadir',
      {
        body: 'Open Hadir to check your attendance.',
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'hadir-attendance-reminder',
        data: {
          url: '/',
        },
      }
    )
  )
})

// Open Hadir when a notification is selected
// Open Hadir when a notification is selected
self.addEventListener('notificationclick', (event) => {
  event.notification.close()

  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    })

    for (const client of clients) {
      if (new URL(client.url).origin !== self.location.origin) {
        continue
      }

      try {
        await client.focus()

        if (new URL(client.url).pathname !== '/') {
          const navigatedClient = await client.navigate('/')

          if (!navigatedClient) continue
        }

        return
      } catch (error) {
        // Client may have closed or become inactive.
        // Try another available client.
        continue
      }
    }

    await self.clients.openWindow('/')
  })())
})
