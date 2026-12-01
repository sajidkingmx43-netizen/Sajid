import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  type MessagePayload,
} from 'firebase/messaging';
import { db } from '../firebase';

export interface FcmRegistrationResult {
  ok: boolean;
  reason?:
    | 'unsupported'
    | 'permission-denied'
    | 'permission-default'
    | 'missing-vapid-key'
    | 'error';
  tokenId?: string;
}

export interface ForegroundChatPushPayload {
  senderId: string;
  senderName: string;
  senderPhoto: string;
  preview: string;
  conversationId: string;
}

const TOKEN_STORAGE_PREFIX = 'brothers_fcm_token_id_';

function safeStorageGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage errors in restricted WebViews
  }
}

function safeStorageRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors in restricted WebViews
  }
}

async function hashTokenToId(token: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const bytes = new TextEncoder().encode(token);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `tok_${hex.slice(0, 60)}`;
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < token.length; i++) {
    const code = token.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ code, 0x85ebca6b);
  }
  return `tok_${(h1 >>> 0).toString(16)}${(h2 >>> 0).toString(16)}`;
}

export function getVapidKey(): string {
  return (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
}

export function getBrowserPermissionState(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function isFcmEnvironmentSupported(): Promise<boolean> {
  try {
    if (
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      !('serviceWorker' in navigator) ||
      !navigator.serviceWorker
    ) {
      return false;
    }
    return await isSupported();
  } catch {
    return false;
  }
}

export async function getPushNotificationPreference(uid: string): Promise<boolean> {
  if (!uid) return false;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
    if (!snap.exists()) return false;
    return Boolean(snap.data()?.pushNotificationsEnabled);
  } catch {
    return false;
  }
}

export async function setPushNotificationPreference(
  uid: string,
  enabled: boolean
): Promise<void> {
  if (!uid) return;
  const ref = doc(db, 'users', uid, 'private', 'info');
  try {
    await updateDoc(ref, { pushNotificationsEnabled: enabled });
  } catch {
    // Private info doc may not exist yet for very old accounts
    await setDoc(
      ref,
      {
        email: `${uid}@brothers.app`,
        pushNotificationsEnabled: enabled,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  }
}

export async function registerDeviceForPush(
  uid: string,
  requestPermissionIfDefault: boolean
): Promise<FcmRegistrationResult> {
  const supported = await isFcmEnvironmentSupported();
  if (!supported) {
    return { ok: false, reason: 'unsupported' };
  }

  let permission = Notification.permission;
  if (permission === 'default' && requestPermissionIfDefault) {
    permission = await Notification.requestPermission();
  }

  if (permission === 'denied') {
    return { ok: false, reason: 'permission-denied' };
  }
  if (permission !== 'granted') {
    return { ok: false, reason: 'permission-default' };
  }

  const vapidKey = getVapidKey();
  if (!vapidKey) {
    return { ok: false, reason: 'missing-vapid-key' };
  }

  try {
    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js');
    await navigator.serviceWorker.ready;

    const messaging = getMessaging();
    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });

    if (!token || token.length < 20) {
      return { ok: false, reason: 'error' };
    }

    const tokenId = await hashTokenToId(token);
    const tokenRef = doc(db, 'users', uid, 'fcmTokens', tokenId);
    const existingSnap = await getDoc(tokenRef);
    const ua = navigator.userAgent.slice(0, 200);

    if (existingSnap.exists()) {
      await updateDoc(tokenRef, {
        token: token.slice(0, 512),
        platform: 'web',
        enabled: true,
        userAgent: ua,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(tokenRef, {
        token: token.slice(0, 512),
        platform: 'web',
        enabled: true,
        userAgent: ua,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    safeStorageSet(`${TOKEN_STORAGE_PREFIX}${uid}`, tokenId);
    await setPushNotificationPreference(uid, true);

    return { ok: true, tokenId };
  } catch (err) {
    console.warn('FCM token registration failed:', err);
    return { ok: false, reason: 'error' };
  }
}

export async function unregisterDevicePush(uid: string): Promise<void> {
  if (!uid) return;
  try {
    await setPushNotificationPreference(uid, false);
  } catch (err) {
    console.warn('Failed to update push preference:', err);
  }

  const savedTokenId = safeStorageGet(`${TOKEN_STORAGE_PREFIX}${uid}`);
  if (savedTokenId) {
    try {
      await deleteDoc(doc(db, 'users', uid, 'fcmTokens', savedTokenId));
    } catch (err) {
      console.warn('Failed to remove saved FCM token doc:', err);
    }
    safeStorageRemove(`${TOKEN_STORAGE_PREFIX}${uid}`);
  }

  try {
    const supported = await isFcmEnvironmentSupported();
    if (supported) {
      const messaging = getMessaging();
      await deleteToken(messaging);
    }
  } catch {
    // Ignore if no token existed in browser
  }
}

export async function subscribeForegroundPushMessages(
  onChatMessage: (payload: ForegroundChatPushPayload) => void
): Promise<() => void> {
  const supported = await isFcmEnvironmentSupported();
  if (!supported || !getVapidKey()) {
    return () => {};
  }

  try {
    const messaging = getMessaging();
    const unsub = onMessage(messaging, (raw: MessagePayload) => {
      const data = raw.data || {};
      const notif = raw.notification || {};
      onChatMessage({
        senderId: data.senderId || '',
        senderName: data.senderName || 'নতুন বার্তা',
        senderPhoto: data.senderPhoto || notif.icon || '',
        preview: data.preview || notif.body || 'একটি নতুন মেসেজ পাঠিয়েছেন',
        conversationId: data.conversationId || '',
      });
    });
    return unsub;
  } catch {
    return () => {};
  }
}
