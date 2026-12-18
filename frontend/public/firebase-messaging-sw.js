/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/13.5.0/firebase-app-compat.js')
importScripts('https://www.gstatic.com/firebasejs/13.5.0/firebase-messaging-compat.js')

// Credentials are passed via URL query parameters from Vite env vars — never hardcoded in this file.
const params = new URLSearchParams(self.location.search)
const firebaseConfig = {
  apiKey: params.get('apiKey') || '',
  authDomain: params.get('authDomain') || '',
  projectId: params.get('projectId') || '',
  storageBucket: params.get('storageBucket') || '',
  messagingSenderId: params.get('messagingSenderId') || '',
  appId: params.get('appId') || '',
  measurementId: params.get('measurementId') || '',
}

if (firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.messagingSenderId && firebaseConfig.appId) {
  firebase.initializeApp(firebaseConfig)
  const messaging = firebase.messaging()

  messaging.onBackgroundMessage((payload) => {
    // Firebase SW already displays messages that include `notification`; only display data-only payloads here.
    if (payload?.notification) return
    const title = payload?.data?.title || 'Vakeel Bhai'
    const body = payload?.data?.body || ''
    return self.registration.showNotification(title, {
      body,
      icon: '/favicon.png',
      data: payload?.data || {},
    })
  })
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const d = event.notification.data
  const rawLink = d?.link || d?.FCM_MSG?.fcmOptions?.link || d?.FCM_MSG?.data?.link || '/'
  let targetUrl = self.location.origin + '/'
  try {
    const parsed = new URL(String(rawLink), self.location.origin)
    if (parsed.origin === self.location.origin) targetUrl = parsed.href
  } catch {
    /* invalid URL: fall back to site root */
  }

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url === targetUrl && 'focus' in client) return client.focus()
      }
      for (const client of clientList) {
        let sameOrigin = false
        try {
          sameOrigin = new URL(client.url).origin === self.location.origin
        } catch {
          /* ignore */
        }
        if (sameOrigin && 'navigate' in client && 'focus' in client) {
          return client
            .navigate(targetUrl)
            .then((c) => c?.focus())
            .catch(() => clients.openWindow?.(targetUrl))
        }
      }
      if (clients.openWindow) return clients.openWindow(targetUrl)
    }),
  )
})
