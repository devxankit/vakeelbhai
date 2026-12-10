import { deleteToken, getToken, onMessage } from 'firebase/messaging'
import { userApi } from '@/lib/api'
import { VAPID_KEY, firebaseConfig, getFirebaseMessaging, isFirebaseConfigured } from '@/firebase'

const TOKEN_STORAGE_KEY = 'fcm_token_web'
const TOKEN_USER_KEY = 'fcm_token_web_uid'
let inFlightRegister = null

export const getSavedWebFcmToken = () => localStorage.getItem(TOKEN_STORAGE_KEY)

function swUrl() {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(firebaseConfig)) {
    if (v) qs.set(k, v)
  }
  return '/firebase-messaging-sw.js?' + qs.toString()
}

export async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) throw new Error('Service Workers are not supported')
  const registration = await navigator.serviceWorker.register(swUrl())
  await registration.update().catch(() => {})
  return registration
}

export async function requestNotificationPermission() {
  if (!('Notification' in window)) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  const permission = await Notification.requestPermission()
  return permission === 'granted'
}

export async function getFCMToken() {
  const messaging = await getFirebaseMessaging()
  if (!messaging) return null
  const registration = await registerServiceWorker()
  const token = await getToken(messaging, {
    vapidKey: VAPID_KEY,
    serviceWorkerRegistration: registration,
  })
  return token || null
}

/** Request permission, obtain a web FCM token, and save it on the backend for the signed-in user. */
export async function registerFCMToken({ forceUpdate = false, userId = '' } = {}) {
  if (!isFirebaseConfigured()) return null
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return null

  const saved = localStorage.getItem(TOKEN_STORAGE_KEY)
  const savedUid = localStorage.getItem(TOKEN_USER_KEY) || ''
  if (saved && !forceUpdate && (!userId || savedUid === String(userId))) return saved

  if (inFlightRegister) return inFlightRegister

  inFlightRegister = (async () => {
    const granted = await requestNotificationPermission()
    if (!granted) return null

    const token = await getFCMToken()
    if (!token) return null

    await userApi('/fcm-tokens/save', { method: 'POST', body: { token, platform: 'web' } })
    localStorage.setItem(TOKEN_STORAGE_KEY, token)
    if (userId) localStorage.setItem(TOKEN_USER_KEY, String(userId))
    return token
  })().finally(() => {
    inFlightRegister = null
  })

  return inFlightRegister
}

/** Remove the browser's FCM token from the backend (call before clearing auth on logout). */
export async function unregisterFCMToken() {
  const token = localStorage.getItem(TOKEN_STORAGE_KEY)
  try {
    if (token) await userApi('/fcm-tokens/remove', { method: 'DELETE', body: { token, platform: 'web' } })
    const messaging = await getFirebaseMessaging().catch(() => null)
    if (messaging) await deleteToken(messaging).catch(() => {})
  } finally {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
    localStorage.removeItem(TOKEN_USER_KEY)
  }
}

/** Listen for foreground FCM messages while the portal tab is active. Returns an unsubscribe fn. */
export async function setupForegroundNotificationHandler(handler) {
  const messaging = await getFirebaseMessaging()
  if (!messaging) return () => {}
  return onMessage(messaging, (payload) => {
    const title = payload?.notification?.title || payload?.data?.title
    const body = payload?.notification?.body || payload?.data?.body || ''
    const link = payload?.data?.link
    if (title && 'Notification' in window && Notification.permission === 'granted') {
      const icon = payload?.notification?.icon || '/favicon.png'
      try {
        const n = new Notification(title, { body, icon, data: payload?.data })
        if (link) {
          n.onclick = () => {
            window.focus()
            window.location.assign(link)
            n.close()
          }
        }
      } catch {
        // Mobile browsers (e.g. Android Chrome) require ServiceWorkerRegistration.showNotification().
        navigator.serviceWorker?.ready
          .then((reg) => reg.showNotification(title, { body, icon, data: payload?.data || {} }))
          .catch(() => {})
      }
    }
    handler?.(payload)
  })
}
