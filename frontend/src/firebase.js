import { initializeApp, getApps } from 'firebase/app'
import { getMessaging, isSupported } from 'firebase/messaging'

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || '',
}

export const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY || ''

export function isFirebaseConfigured() {
  return Boolean(
    firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.messagingSenderId &&
      firebaseConfig.appId &&
      VAPID_KEY,
  )
}

let messagingPromise = null

export async function getFirebaseMessaging() {
  if (!isFirebaseConfigured()) return null
  messagingPromise ??= isSupported()
    .then((ok) => {
      if (!ok) return null
      const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig)
      return getMessaging(app)
    })
    .catch(() => null)
  return messagingPromise
}
