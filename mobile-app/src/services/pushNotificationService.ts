import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getApps } from '@react-native-firebase/app';
import {
  AuthorizationStatus,
  deleteToken,
  getInitialNotification,
  getMessaging,
  getToken,
  onMessage,
  onNotificationOpenedApp,
  onTokenRefresh,
  requestPermission,
  setBackgroundMessageHandler,
} from '@react-native-firebase/messaging';
import { api } from '../api/client';

const TOKEN_KEY = 'vakeelbhai.fcm.mobile.v1';

function messagingIfReady() {
  if (getApps().length === 0) return null;
  try {
    return getMessaging();
  } catch {
    return null;
  }
}

export async function getSavedMobileFcmToken(): Promise<string | null> {
  return AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
}

async function requestPushPermission() {
  const m = messagingIfReady();
  if (!m) return false;
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    const res = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    if (res !== PermissionsAndroid.RESULTS.GRANTED) return false;
  }
  const status = await requestPermission(m);
  return status === AuthorizationStatus.AUTHORIZED || status === AuthorizationStatus.PROVISIONAL;
}

/** Register mobile FCM token with the backend for the currently signed-in user. */
export async function registerMobileFcmToken(): Promise<string | null> {
  const m = messagingIfReady();
  if (!m) return null;
  try {
    const allowed = await requestPushPermission();
    if (!allowed) return null;
    const token = await getToken(m);
    if (!token) return null;
    await api('/fcm-tokens/mobile/save', { method: 'POST', body: { token } });
    await AsyncStorage.setItem(TOKEN_KEY, token).catch(() => {});
    return token;
  } catch {
    return null;
  }
}

/** Clear local mobile FCM token only (used after server-side account deletion). */
export async function clearLocalMobileFcmToken(): Promise<void> {
  const m = messagingIfReady();
  if (m) await deleteToken(m).catch(() => {});
  await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
}

/** Remove the device's mobile FCM token on logout or push opt-out. Returns the removed token if known. */
export async function unregisterMobileFcmToken(): Promise<string | null> {
  const m = messagingIfReady();
  const saved = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
  const token = saved || (m ? await getToken(m).catch(() => null) : null);
  if (token) {
    await api('/fcm-tokens/remove', { method: 'DELETE', body: { token, platform: 'mobile' } }).catch(() => {});
  }
  await clearLocalMobileFcmToken();
  return token;
}

let initialNotificationHandled = false;

/** Listen for foreground FCM messages, token refreshes, and notification taps while signed in. */
export function subscribeMobilePush({
  onForegroundMessage,
  onNotificationOpen,
  syncOnRefresh = true,
}: {
  onForegroundMessage?: (message: { title?: string; body?: string; data: Record<string, string | undefined> }) => void;
  onNotificationOpen?: (data: Record<string, string | undefined>) => void;
  syncOnRefresh?: boolean;
}): () => void {
  const m = messagingIfReady();
  if (!m) return () => {};
  const unsubMsg = onMessage(m, remoteMessage => {
    onForegroundMessage?.({
      title: remoteMessage?.notification?.title ?? undefined,
      body: remoteMessage?.notification?.body ?? undefined,
      data: (remoteMessage?.data ?? {}) as Record<string, string | undefined>,
    });
  });
  const unsubRefresh = onTokenRefresh(m, token => {
    if (!syncOnRefresh) return;
    api('/fcm-tokens/mobile/save', { method: 'POST', body: { token } }).catch(() => {});
    AsyncStorage.setItem(TOKEN_KEY, token).catch(() => {});
  });
  const unsubOpen = onNotificationOpenedApp(m, remoteMessage => {
    if (remoteMessage?.data) onNotificationOpen?.(remoteMessage.data as Record<string, string | undefined>);
  });
  if (!initialNotificationHandled) {
    getInitialNotification(m)
      .then(remoteMessage => {
        if (initialNotificationHandled) return;
        initialNotificationHandled = true;
        if (remoteMessage?.data) onNotificationOpen?.(remoteMessage.data as Record<string, string | undefined>);
      })
      .catch(() => {});
  }
  return () => {
    unsubMsg();
    unsubRefresh();
    unsubOpen();
  };
}

/** Register background message handler at app startup (when Firebase native config is present). */
export function registerBackgroundPushHandler(): void {
  const m = messagingIfReady();
  if (!m) return;
  setBackgroundMessageHandler(m, async () => {});
}
