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
import {
  auth,
  db,
  isFirestoreBackgroundWritesPaused,
  noteFirestoreWriteResult,
} from '../firebase';

export type PushChannelMode =
  | 'android-bridge'
  | 'onesignal-sdk'
  | 'web-fcm'
  | 'webview-no-bridge'
  | 'unsupported';

export interface PushEnvironmentInfo {
  mode: PushChannelMode;
  supported: boolean;
  isAndroidWebView: boolean;
  providerLabel: string;
  detailMessage: string;
}

export interface FcmRegistrationResult {
  ok: boolean;
  mode?: PushChannelMode;
  reason?:
    | 'unsupported'
    | 'webview-no-bridge'
    | 'permission-denied'
    | 'permission-default'
    | 'missing-vapid-key'
    | 'error';
  tokenId?: string;
}

export interface ForegroundChatPushPayload {
  messageId?: string;
  senderId: string;
  senderName: string;
  senderPhoto: string;
  preview: string;
  conversationId: string;
  groupName?: string;
}

interface NativeAndroidPushBridge {
  isSupported?: () => boolean;
  getPlatform?: () => string;
  getPermissionStatus?: () => string;
  hasPromptedBefore?: () => boolean;
  requestPermission?: () => unknown;
  openNotificationSettings?: () => void;
  getFcmToken?: () => string | null | Promise<string | null>;
  setExternalUserId?: (uid: string) => void;
  clearExternalUserId?: () => void;
  removeExternalUserId?: () => void;
  setOneSignalUser?: (uid: string) => void;
  logoutOneSignalUser?: () => void;
  getOneSignalId?: () => string | null;
  setActiveConversation?: (conversationId: string) => void;
}

interface OneSignalLike {
  init?: (config: Record<string, unknown>) => Promise<void> | void;
  login?: (externalId: string) => Promise<void> | void;
  logout?: () => Promise<void> | void;
  setExternalUserId?: (externalId: string) => void;
  removeExternalUserId?: () => void;
  Notifications?: {
    permission?: boolean;
    requestPermission?: () => Promise<boolean> | void;
    addEventListener?: (event: string, cb: (ev: Record<string, unknown>) => void) => void;
  };
  User?: {
    PushSubscription?: {
      id?: string | null;
      optedIn?: boolean;
      optIn?: () => Promise<void> | void;
      optOut?: () => Promise<void> | void;
    };
  };
  push?: (fn: (os: OneSignalLike) => void) => void;
}

declare global {
  interface Window {
    BrothersAndroidPush?: NativeAndroidPushBridge;
    AndroidPush?: NativeAndroidPushBridge;
    Android?: NativeAndroidPushBridge;
    AndroidInterface?: NativeAndroidPushBridge;
    JSInterface?: NativeAndroidPushBridge;
    NativeAndroid?: NativeAndroidPushBridge;
    OneSignal?: OneSignalLike;
    OneSignalDeferred?: Array<(os: OneSignalLike) => void | Promise<void>>;
    __brothersOnNativeFcmToken?: (token: string) => void;
    __brothersOnNotificationTap?: (senderId: string) => void;
    __brothersOnNativePermissionResult?: (status: string) => void;
    __brothersPendingChatTarget?: string;
  }
}

const TOKEN_STORAGE_PREFIX = 'brothers_fcm_token_id_';
const PROMPTED_STORAGE_PREFIX = 'brothers_push_prompted_';
const DEFAULT_HOSTED_PUSH_API_BASE =
  'https://ais-pre-5xi7yag7v4g4u3g7fcchaa-579575187890.asia-southeast1.run.app';

let activePushConversationId = '';
let activePushTargetId = '';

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

export function getPushApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_PUSH_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined') {
    const protocol = window.location?.protocol || '';
    if (protocol.startsWith('http')) {
      return '';
    }
    if (protocol === 'file:' || protocol === 'content:') {
      return DEFAULT_HOSTED_PUSH_API_BASE;
    }
  }
  return '';
}

export function setActivePushConversation(conversationId: string | null, targetId: string | null): void {
  activePushConversationId = (conversationId || '').trim();
  activePushTargetId = (targetId || '').trim();
  const bridge = getNativeBridge();
  if (bridge?.setActiveConversation) {
    try {
      bridge.setActiveConversation(activePushConversationId);
    } catch {
      // Ignore native bridge call errors
    }
  }
}

function hasPushBridgeMethods(candidate: unknown): candidate is NativeAndroidPushBridge {
  if (!candidate || typeof candidate !== 'object') return false;
  const b = candidate as NativeAndroidPushBridge;
  return Boolean(
    typeof b.setExternalUserId === 'function' ||
      typeof b.setOneSignalUser === 'function' ||
      typeof b.getFcmToken === 'function' ||
      typeof b.requestPermission === 'function'
  );
}

function getNativeBridge(): NativeAndroidPushBridge | null {
  if (typeof window === 'undefined') return null;
  if (window.BrothersAndroidPush) return window.BrothersAndroidPush;
  if (window.AndroidPush) return window.AndroidPush;
  const candidates = [
    window.Android,
    window.AndroidInterface,
    window.JSInterface,
    window.NativeAndroid,
  ];
  for (const item of candidates) {
    if (hasPushBridgeMethods(item)) {
      return item;
    }
  }
  return null;
}

export function isAndroidWebViewEnvironment(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const hasWvUa = /Android/i.test(ua) && (/; wv\)/i.test(ua) || /Version\/\d+\.\d+/i.test(ua));
  const isAndroidFileOrAsset =
    /Android/i.test(ua) &&
    (window.location?.protocol === 'file:' || window.location?.protocol === 'content:');
  return Boolean(getNativeBridge() || hasWvUa || isAndroidFileOrAsset);
}

function getInjectedOneSignal(): OneSignalLike | null {
  if (typeof window === 'undefined') return null;
  if (window.OneSignal && (window.OneSignal.login || window.OneSignal.User || window.OneSignal.setExternalUserId)) {
    return window.OneSignal;
  }
  return null;
}

let cachedPublicOneSignalAppId: string | null = null;
let oneSignalWebInitPromise: Promise<OneSignalLike | null> | null = null;

async function resolvePublicOneSignalAppId(): Promise<string> {
  if (cachedPublicOneSignalAppId !== null) return cachedPublicOneSignalAppId;
  const fromEnv = (import.meta.env.VITE_ONESIGNAL_APP_ID || '').trim();
  if (fromEnv) {
    cachedPublicOneSignalAppId = fromEnv;
    return fromEnv;
  }
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return '';
  }
  const baseUrl = getPushApiBaseUrl();
  if (!baseUrl && !window.location?.protocol?.startsWith('http')) {
    return '';
  }
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 3000) : 0;
    const res = await fetch(`${baseUrl}/api/push/config`, {
      signal: controller?.signal,
    });
    if (timer) window.clearTimeout(timer);
    if (!res.ok) return '';
    const json = (await res.json().catch(() => null)) as { oneSignalAppId?: string } | null;
    const fetched = typeof json?.oneSignalAppId === 'string' ? json.oneSignalAppId.trim() : '';
    cachedPublicOneSignalAppId = fetched;
    return fetched;
  } catch {
    return '';
  }
}

async function ensureOneSignalWebSdk(): Promise<OneSignalLike | null> {
  const existing = getInjectedOneSignal();
  if (existing) return existing;

  if (typeof window === 'undefined' || typeof navigator === 'undefined') return null;
  if (getNativeBridge()) return null;
  if (window.location?.protocol !== 'https:' && window.location?.hostname !== 'localhost') {
    return null;
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return null;
  }

  if (oneSignalWebInitPromise) return oneSignalWebInitPromise;

  oneSignalWebInitPromise = (async () => {
    const appId = await resolvePublicOneSignalAppId();
    if (!appId) return null;

    return await new Promise<OneSignalLike | null>((resolve) => {
      let settled = false;
      const done = (val: OneSignalLike | null) => {
        if (!settled) {
          settled = true;
          resolve(val);
        }
      };

      const timeout = window.setTimeout(() => done(getInjectedOneSignal()), 3500);
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async (OneSignal) => {
        try {
          if (typeof OneSignal.init === 'function') {
            await OneSignal.init({
              appId,
              allowLocalhostAsSecureOrigin: true,
              serviceWorkerPath: 'OneSignalSDKWorker.js',
              serviceWorkerParam: { scope: '/' },
            });
          }
          OneSignal.Notifications?.addEventListener?.('click', (event) => {
            const notif = (event as { notification?: { additionalData?: Record<string, unknown>; data?: Record<string, unknown> } })?.notification;
            const additionalData = notif?.additionalData || notif?.data || {};
            const target =
              (typeof additionalData.chatTarget === 'string' && additionalData.chatTarget) ||
              (typeof additionalData.conversationId === 'string' &&
              additionalData.conversationId.startsWith('grp_')
                ? additionalData.conversationId
                : '') ||
              (typeof additionalData.senderId === 'string' ? additionalData.senderId : '');
            if (typeof target === 'string' && target.trim() && window.__brothersOnNotificationTap) {
              window.__brothersOnNotificationTap(target.trim());
            }
          });
          OneSignal.Notifications?.addEventListener?.('foregroundWillDisplay', (event) => {
            const evObj = event as {
              preventDefault?: () => void;
              notification?: { additionalData?: Record<string, unknown>; data?: Record<string, unknown> };
            };
            const additionalData =
              evObj?.notification?.additionalData || evObj?.notification?.data || {};
            const incomingConvId =
              typeof additionalData.conversationId === 'string'
                ? additionalData.conversationId.trim()
                : '';
            const incomingSenderId =
              typeof additionalData.senderId === 'string' ? additionalData.senderId.trim() : '';
            if (
              (activePushConversationId && incomingConvId === activePushConversationId) ||
              (activePushTargetId && incomingSenderId === activePushTargetId)
            ) {
              evObj.preventDefault?.();
            }
          });
          window.clearTimeout(timeout);
          done(OneSignal);
        } catch {
          window.clearTimeout(timeout);
          done(null);
        }
      });

      if (!document.querySelector('script[data-brothers-onesignal="1"]')) {
        const script = document.createElement('script');
        script.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
        script.defer = true;
        script.async = true;
        script.setAttribute('data-brothers-onesignal', '1');
        script.onerror = () => {
          window.clearTimeout(timeout);
          done(null);
        };
        document.head.appendChild(script);
      }
    });
  })();

  return oneSignalWebInitPromise;
}

export function getBrowserPermissionState(): NotificationPermission | 'unsupported' {
  const bridge = getNativeBridge();
  if (bridge?.getPermissionStatus) {
    try {
      const status = String(bridge.getPermissionStatus() || '').toLowerCase();
      if (status === 'granted' || status === 'denied' || status === 'default') {
        return status;
      }
    } catch {
      // Fall through to web check
    }
  }
  const os = getInjectedOneSignal();
  if (os?.Notifications && typeof os.Notifications.permission === 'boolean') {
    return os.Notifications.permission ? 'granted' : 'default';
  }
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function isWebFcmSupported(): Promise<boolean> {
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

export async function getPushEnvironmentInfo(): Promise<PushEnvironmentInfo> {
  const isAndroidWv = isAndroidWebViewEnvironment();
  const bridge = getNativeBridge();

  if (bridge) {
    let bridgeOk = true;
    try {
      if (typeof bridge.isSupported === 'function') {
        bridgeOk = Boolean(bridge.isSupported());
      }
    } catch {
      bridgeOk = true;
    }
    if (bridgeOk) {
      return {
        mode: 'android-bridge',
        supported: true,
        isAndroidWebView: true,
        providerLabel: 'Android Native Push',
        detailMessage: 'অ্যান্ড্রয়েড অ্যাপের নেটিভ পুশ নোটিফিকেশন সক্রিয় আছে।',
      };
    }
  }

  const loadedOneSignal = await ensureOneSignalWebSdk();
  if (loadedOneSignal) {
    return {
      mode: 'onesignal-sdk',
      supported: true,
      isAndroidWebView: isAndroidWv,
      providerLabel: 'OneSignal Push',
      detailMessage: 'OneSignal পুশ নোটিফিকেশন সংযোগ সক্রিয় আছে।',
    };
  }

  const webSupported = await isWebFcmSupported();
  if (webSupported) {
    return {
      mode: 'web-fcm',
      supported: true,
      isAndroidWebView: isAndroidWv,
      providerLabel: 'Web FCM Push',
      detailMessage: '',
    };
  }

  if (isAndroidWv) {
    return {
      mode: 'webview-no-bridge',
      supported: false,
      isAndroidWebView: true,
      providerLabel: 'Android APK WebView',
      detailMessage:
        'অ্যান্ড্রয়েড APK WebView-তে ব্রাউজারের সাধারণ ওয়েব পুশ কাজ করে না। অ্যাপ বন্ধ অবস্থায় মেসেজ নোটিফিকেশন পেতে APK বিল্ডে নেটিভ Android FCM অথবা OneSignal ব্রিজ যুক্ত থাকতে হবে।',
    };
  }

  return {
    mode: 'unsupported',
    supported: false,
    isAndroidWebView: false,
    providerLabel: 'Unsupported',
    detailMessage: 'এই ব্রাউজার বা পরিবেশে পুশ নোটিফিকেশন সমর্থিত নয় (HTTPS ব্রাউজার বা Android অ্যাপ ব্যবহার করুন)।',
  };
}

export async function isFcmEnvironmentSupported(): Promise<boolean> {
  const info = await getPushEnvironmentInfo();
  return info.supported;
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
  if (!uid || isFirestoreBackgroundWritesPaused()) return;
  const ref = doc(db, 'users', uid, 'private', 'info');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      if (Boolean(snap.data()?.pushNotificationsEnabled) === enabled) {
        return;
      }
      await updateDoc(ref, { pushNotificationsEnabled: enabled });
      return;
    }
    await setDoc(
      ref,
      {
        email: `${uid}@brothers.app`,
        pushNotificationsEnabled: enabled,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    noteFirestoreWriteResult(err);
    throw err;
  }
}

export async function saveDeviceTokenToFirestore(
  uid: string,
  token: string,
  platform: 'web' | 'android'
): Promise<string> {
  const tokenId = await hashTokenToId(token);
  safeStorageSet(`${TOKEN_STORAGE_PREFIX}${uid}`, tokenId);
  if (isFirestoreBackgroundWritesPaused()) {
    return tokenId;
  }

  const trimmedToken = token.slice(0, 512);
  const tokenRef = doc(db, 'users', uid, 'fcmTokens', tokenId);
  const ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '').slice(0, 200);

  try {
    const existingSnap = await getDoc(tokenRef);
    if (existingSnap.exists()) {
      const existing = existingSnap.data() as {
        token?: string;
        platform?: string;
        enabled?: boolean;
        updatedAt?: { toMillis?: () => number };
      };
      const updatedMs = existing.updatedAt?.toMillis?.() ?? 0;
      const isFresh = updatedMs > 0 && Date.now() - updatedMs < 24 * 60 * 60 * 1000;
      if (
        existing.token === trimmedToken &&
        existing.platform === platform &&
        existing.enabled === true &&
        isFresh
      ) {
        return tokenId;
      }

      await updateDoc(tokenRef, {
        token: trimmedToken,
        platform,
        enabled: true,
        userAgent: ua,
        updatedAt: serverTimestamp(),
      });
      if (!existing.enabled) {
        await setPushNotificationPreference(uid, true);
      }
    } else {
      await setDoc(tokenRef, {
        token: trimmedToken,
        platform,
        enabled: true,
        userAgent: ua,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setPushNotificationPreference(uid, true);
    }
  } catch (err) {
    noteFirestoreWriteResult(err);
    throw err;
  }

  return tokenId;
}

export async function syncPushUserSession(uid: string): Promise<void> {
  if (!uid) return;
  const bridge = getNativeBridge();
  if (bridge) {
    try {
      bridge.setExternalUserId?.(uid);
      bridge.setOneSignalUser?.(uid);
      const maybeToken = await Promise.resolve(bridge.getFcmToken?.() || null);
      if (typeof maybeToken === 'string' && maybeToken.trim().length >= 20) {
        await saveDeviceTokenToFirestore(uid, maybeToken.trim(), 'android');
      }
    } catch (err) {
      console.warn('Native Android push session sync skipped:', err);
    }
  }

  const os = (await ensureOneSignalWebSdk()) || getInjectedOneSignal();
  if (os) {
    try {
      if (typeof os.login === 'function') {
        await os.login(uid);
      } else if (typeof os.setExternalUserId === 'function') {
        os.setExternalUserId(uid);
      }
    } catch (err) {
      console.warn('OneSignal user login sync skipped:', err);
    }
  }
}

export async function clearPushUserSession(uid?: string): Promise<void> {
  const bridge = getNativeBridge();
  if (bridge) {
    try {
      bridge.clearExternalUserId?.();
      bridge.removeExternalUserId?.();
      bridge.logoutOneSignalUser?.();
    } catch {
      // Ignore native bridge cleanup errors
    }
  }

  const os = getInjectedOneSignal();
  if (os) {
    try {
      if (typeof os.logout === 'function') {
        await os.logout();
      } else if (typeof os.removeExternalUserId === 'function') {
        os.removeExternalUserId();
      }
    } catch {
      // Ignore OneSignal logout errors
    }
  }

  if (uid) {
    const savedTokenId = safeStorageGet(`${TOKEN_STORAGE_PREFIX}${uid}`);
    if (savedTokenId) {
      try {
        await updateDoc(doc(db, 'users', uid, 'fcmTokens', savedTokenId), {
          enabled: false,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if doc already removed or unavailable
      }
    }
  }
}

export function canOpenNativeNotificationSettings(): boolean {
  const bridge = getNativeBridge();
  return Boolean(bridge && typeof bridge.openNotificationSettings === 'function');
}

export function openNativeNotificationSettings(): boolean {
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.openNotificationSettings === 'function') {
    try {
      bridge.openNotificationSettings();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

function waitForNativePermissionResult(
  bridge: NativeAndroidPushBridge
): Promise<'granted' | 'denied' | 'default'> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve('default');
      return;
    }
    let settled = false;
    const prevCallback = window.__brothersOnNativePermissionResult;
    const finish = (status: 'granted' | 'denied' | 'default') => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      window.clearInterval(pollId);
      window.__brothersOnNativePermissionResult = prevCallback;
      resolve(status);
    };

    window.__brothersOnNativePermissionResult = (rawStatus: string) => {
      prevCallback?.(rawStatus);
      const norm = String(rawStatus || '').toLowerCase();
      if (norm === 'granted') finish('granted');
      else if (norm === 'denied') finish('denied');
      else finish('default');
    };

    const pollId = window.setInterval(() => {
      try {
        const cur = String(bridge.getPermissionStatus?.() || '').toLowerCase();
        if (cur === 'granted') finish('granted');
        else if (cur === 'denied') finish('denied');
      } catch {
        // Ignore bridge polling errors
      }
    }, 500);

    const timeoutId = window.setTimeout(() => {
      const cur = String(bridge.getPermissionStatus?.() || '').toLowerCase();
      if (cur === 'granted') finish('granted');
      else if (cur === 'denied') finish('denied');
      else finish('default');
    }, 30000);
  });
}

export async function requestNotificationPermissionOnceAfterLogin(uid: string): Promise<void> {
  if (!uid) return;
  const storageKey = `${PROMPTED_STORAGE_PREFIX}${uid}`;
  if (safeStorageGet(storageKey) === '1') {
    return;
  }

  const bridge = getNativeBridge();
  if (bridge?.hasPromptedBefore?.()) {
    safeStorageSet(storageKey, '1');
    return;
  }

  const env = await getPushEnvironmentInfo();
  if (
    env.mode !== 'android-bridge' &&
    env.mode !== 'onesignal-sdk' &&
    !(env.mode === 'web-fcm' && Boolean(getVapidKey()))
  ) {
    return;
  }

  const perm = getBrowserPermissionState();
  if (perm !== 'default') {
    safeStorageSet(storageKey, '1');
    if (perm === 'granted') {
      await registerDeviceForPush(uid, false);
    }
    return;
  }

  // Record immediately so permission prompt is never shown repeatedly
  safeStorageSet(storageKey, '1');
  await registerDeviceForPush(uid, true);
}

export async function registerDeviceForPush(
  uid: string,
  requestPermissionIfDefault: boolean
): Promise<FcmRegistrationResult> {
  const env = await getPushEnvironmentInfo();

  if (env.mode === 'android-bridge') {
    const bridge = getNativeBridge()!;
    try {
      let perm = getBrowserPermissionState();
      if (perm !== 'granted' && perm !== 'denied' && requestPermissionIfDefault && bridge.requestPermission) {
        safeStorageSet(`${PROMPTED_STORAGE_PREFIX}${uid}`, '1');
        const res = await Promise.resolve(bridge.requestPermission());
        if (res === true || res === 'granted') {
          perm = 'granted';
        } else if (res === false || res === 'denied') {
          perm = 'denied';
        } else if (res === 'pending' || res === 'default') {
          perm = await waitForNativePermissionResult(bridge);
        } else {
          perm = getBrowserPermissionState();
        }
      }

      if (perm === 'denied') {
        await setPushNotificationPreference(uid, false).catch(() => {});
        return { ok: false, mode: 'android-bridge', reason: 'permission-denied' };
      }
      if (perm !== 'granted') {
        return { ok: false, mode: 'android-bridge', reason: 'permission-default' };
      }

      await syncPushUserSession(uid);
      const token = await Promise.resolve(
        bridge.getFcmToken?.() || bridge.getOneSignalId?.() || null
      );
      if (typeof token === 'string' && token.trim().length >= 20) {
        const trimmed = token.trim();
        const prevTokenId = safeStorageGet(`${TOKEN_STORAGE_PREFIX}${uid}`);
        const candidateId = await hashTokenToId(trimmed);
        if (!requestPermissionIfDefault && prevTokenId === candidateId) {
          return { ok: true, mode: 'android-bridge', tokenId: prevTokenId };
        }
        const tokenId = await saveDeviceTokenToFirestore(uid, trimmed, 'android');
        return { ok: true, mode: 'android-bridge', tokenId };
      }

      if (requestPermissionIfDefault) {
        await setPushNotificationPreference(uid, true);
      }
      return { ok: true, mode: 'android-bridge' };
    } catch (err) {
      console.warn('Android bridge push registration failed:', err);
      return { ok: false, mode: 'android-bridge', reason: 'error' };
    }
  }

  if (env.mode === 'onesignal-sdk') {
    const os = getInjectedOneSignal()!;
    try {
      let perm = getBrowserPermissionState();
      if (perm !== 'granted' && requestPermissionIfDefault) {
        safeStorageSet(`${PROMPTED_STORAGE_PREFIX}${uid}`, '1');
        if (os.Notifications?.requestPermission) {
          const granted = await os.Notifications.requestPermission();
          if (granted === false) {
            await setPushNotificationPreference(uid, false).catch(() => {});
            return { ok: false, mode: 'onesignal-sdk', reason: 'permission-denied' };
          }
          perm = granted ? 'granted' : getBrowserPermissionState();
        }
        if (os.User?.PushSubscription?.optIn) {
          await os.User.PushSubscription.optIn();
        }
      }

      if (perm === 'denied') {
        if (requestPermissionIfDefault) {
          await setPushNotificationPreference(uid, false).catch(() => {});
        }
        return { ok: false, mode: 'onesignal-sdk', reason: 'permission-denied' };
      }
      if (perm !== 'granted') {
        return { ok: false, mode: 'onesignal-sdk', reason: 'permission-default' };
      }

      await syncPushUserSession(uid);
      if (!requestPermissionIfDefault) {
        // Silent boot sync already connected OneSignal.login(uid); avoid extra Firestore write
        return { ok: true, mode: 'onesignal-sdk' };
      }

      const subId = os.User?.PushSubscription?.id;
      if (typeof subId === 'string' && subId.trim().length >= 20) {
        const platform = env.isAndroidWebView ? 'android' : 'web';
        const tokenId = await saveDeviceTokenToFirestore(uid, subId.trim(), platform);
        return { ok: true, mode: 'onesignal-sdk', tokenId };
      }

      await setPushNotificationPreference(uid, true);
      return { ok: true, mode: 'onesignal-sdk' };
    } catch (err) {
      console.warn('OneSignal push registration failed:', err);
      return { ok: false, mode: 'onesignal-sdk', reason: 'error' };
    }
  }

  if (env.mode === 'webview-no-bridge') {
    return { ok: false, mode: 'webview-no-bridge', reason: 'webview-no-bridge' };
  }

  if (env.mode !== 'web-fcm') {
    return { ok: false, mode: 'unsupported', reason: 'unsupported' };
  }

  let permission = Notification.permission;
  if (permission === 'default' && requestPermissionIfDefault) {
    permission = await Notification.requestPermission();
  }

  if (permission === 'denied') {
    return { ok: false, mode: 'web-fcm', reason: 'permission-denied' };
  }
  if (permission !== 'granted') {
    return { ok: false, mode: 'web-fcm', reason: 'permission-default' };
  }

  const vapidKey = getVapidKey();
  if (!vapidKey) {
    return { ok: false, mode: 'web-fcm', reason: 'missing-vapid-key' };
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
      return { ok: false, mode: 'web-fcm', reason: 'error' };
    }

    const tokenId = await saveDeviceTokenToFirestore(uid, token, 'web');
    return { ok: true, mode: 'web-fcm', tokenId };
  } catch (err) {
    console.warn('FCM token registration failed:', err);
    return { ok: false, mode: 'web-fcm', reason: 'error' };
  }
}

export async function unregisterDevicePush(uid: string): Promise<void> {
  if (!uid) return;
  try {
    await setPushNotificationPreference(uid, false);
  } catch (err) {
    console.warn('Failed to update push preference:', err);
  }

  await clearPushUserSession(uid);

  const savedTokenId = safeStorageGet(`${TOKEN_STORAGE_PREFIX}${uid}`);
  if (savedTokenId) {
    try {
      await deleteDoc(doc(db, 'users', uid, 'fcmTokens', savedTokenId));
    } catch (err) {
      console.warn('Failed to remove saved FCM token doc:', err);
    }
    safeStorageRemove(`${TOKEN_STORAGE_PREFIX}${uid}`);
  }

  const os = getInjectedOneSignal();
  if (os?.User?.PushSubscription?.optOut) {
    try {
      await os.User.PushSubscription.optOut();
    } catch {
      // Ignore opt-out errors
    }
  }

  try {
    const supported = await isWebFcmSupported();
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
  let fcmUnsub = () => {};

  const supported = await isWebFcmSupported();
  if (!supported || !getVapidKey()) {
    return fcmUnsub;
  }

  try {
    const messaging = getMessaging();
    fcmUnsub = onMessage(messaging, (raw: MessagePayload) => {
      const data = raw.data || {};
      const notif = raw.notification || {};
      onChatMessage({
        messageId: data.messageId || undefined,
        senderId: data.senderId || '',
        senderName: data.senderName || 'BROTHERS Member',
        senderPhoto: data.senderPhoto || notif.icon || '',
        preview: data.preview || notif.body || 'Sent you a message',
        conversationId: data.conversationId || '',
        groupName: data.groupName || undefined,
      });
    });
    return fcmUnsub;
  } catch {
    return fcmUnsub;
  }
}

export async function notifyNewChatMessage(params: {
  messageId: string;
  conversationId: string;
  senderId: string;
  receiverId: string;
  receiverIds?: string[];
  groupName?: string;
  senderName?: string;
  senderPhoto?: string;
  preview: string;
}): Promise<void> {
  const targetList =
    params.receiverIds && params.receiverIds.length > 0
      ? params.receiverIds.filter((id) => id && id !== params.senderId)
      : params.receiverId && params.receiverId !== params.senderId
      ? [params.receiverId]
      : [];

  if (targetList.length === 0) return;
  const user = auth.currentUser;
  if (!user || user.uid !== params.senderId) return;

  try {
    const idToken = await user.getIdToken();
    const baseUrl = getPushApiBaseUrl();
    const endpoint = `${baseUrl}/api/push/notify-message`;

    await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        messageId: params.messageId,
        conversationId: params.conversationId,
        receiverId: targetList[0],
        ...(params.receiverIds ? { receiverIds: targetList } : {}),
        ...(params.groupName ? { groupName: params.groupName.slice(0, 60) } : {}),
        senderName: (params.senderName || user.displayName || '').slice(0, 60),
        senderPhoto:
          params.senderPhoto && params.senderPhoto.startsWith('https://')
            ? params.senderPhoto
            : user.photoURL && user.photoURL.startsWith('https://')
            ? user.photoURL
            : '',
        preview: params.preview.slice(0, 180),
      }),
    });
  } catch (err) {
    // Non-blocking: chat delivery in Firestore already succeeded
    console.warn('Background push dispatch skipped:', err);
  }
}
