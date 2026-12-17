import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
  type Persistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import { getDatabase, type Database } from 'firebase/database';
import firebaseConfig from '../firebase-applet-config.json';

function isEmbeddedIframe(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function isWebStorageAccessible(kind: 'localStorage' | 'sessionStorage'): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const storage = window[kind];
    if (!storage) return false;
    const testKey = '__brothers_storage_probe__';
    storage.setItem(testKey, '1');
    storage.removeItem(testKey);
    return true;
  } catch {
    return false;
  }
}

function isIndexedDbAccessible(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    if (window.location?.protocol === 'file:' || window.origin === 'null') {
      return false;
    }
    return typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;
  } catch {
    return false;
  }
}

function createResilientAuth(firebaseApp: ReturnType<typeof initializeApp>): Auth {
  const persistenceList: Persistence[] = [];
  const inIframe = isEmbeddedIframe();

  // In cross-origin preview iframes, indexedDB.open() can stall or get partitioned.
  // Prioritize localStorage/sessionStorage inside iframes so Auth resolves immediately.
  if (!inIframe && isIndexedDbAccessible()) {
    persistenceList.push(indexedDBLocalPersistence);
  }
  if (isWebStorageAccessible('localStorage')) {
    persistenceList.push(browserLocalPersistence);
  }
  if (isWebStorageAccessible('sessionStorage')) {
    persistenceList.push(browserSessionPersistence);
  }
  if (inIframe && isIndexedDbAccessible()) {
    persistenceList.push(indexedDBLocalPersistence);
  }
  persistenceList.push(inMemoryPersistence);

  try {
    return initializeAuth(firebaseApp, {
      persistence: persistenceList,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    try {
      return getAuth(firebaseApp);
    } catch {
      return initializeAuth(firebaseApp, { persistence: inMemoryPersistence });
    }
  }
}

function createResilientFirestore(
  firebaseApp: ReturnType<typeof initializeApp>,
  databaseId?: string
): Firestore {
  try {
    return initializeFirestore(
      firebaseApp,
      { experimentalAutoDetectLongPolling: true },
      databaseId
    );
  } catch {
    return databaseId ? getFirestore(firebaseApp, databaseId) : getFirestore(firebaseApp);
  }
}

const configuredRtdbUrl =
  (firebaseConfig as { databaseURL?: string }).databaseURL ||
  (import.meta.env.VITE_FIREBASE_DATABASE_URL || '').trim() ||
  (firebaseConfig.projectId
    ? `https://${firebaseConfig.projectId}-default-rtdb.firebaseio.com`
    : '');

export let firebaseInitError: string | null = null;

const app = (() => {
  try {
    return initializeApp(
      configuredRtdbUrl ? { ...firebaseConfig, databaseURL: configuredRtdbUrl } : firebaseConfig
    );
  } catch (err) {
    firebaseInitError = err instanceof Error ? err.message : String(err || 'Firebase init failed');
    throw err;
  }
})();

export const db: Firestore = createResilientFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth: Auth = createResilientAuth(app);
export const rtdb: Database | null = (() => {
  try {
    return configuredRtdbUrl ? getDatabase(app, configuredRtdbUrl) : getDatabase(app);
  } catch {
    return null;
  }
})();

async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

const QUOTA_PAUSE_STORAGE_KEY = 'brothers_firestore_write_pause_until';
let writeQuotaPausedUntil = (() => {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const raw = Number(localStorage.getItem(QUOTA_PAUSE_STORAGE_KEY) || '0');
    return Number.isFinite(raw) ? raw : 0;
  } catch {
    return 0;
  }
})();

export function isQuotaExceededError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'resource-exhausted' ||
    msg.includes('resource-exhausted') ||
    msg.includes('Quota limit exceeded') ||
    msg.includes('Quota exceeded')
  );
}

export function noteFirestoreWriteResult(error?: unknown): void {
  if (isQuotaExceededError(error)) {
    writeQuotaPausedUntil = Date.now() + 30 * 60 * 1000;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(QUOTA_PAUSE_STORAGE_KEY, String(writeQuotaPausedUntil));
      }
    } catch {
      // Ignore storage errors
    }
  }
}

export function isFirestoreBackgroundWritesPaused(): boolean {
  return Date.now() < writeQuotaPausedUntil;
}

export function getFriendlyFirestoreErrorMessage(error: unknown): string {
  if (isQuotaExceededError(error)) {
    return 'আজকের ফ্রি ডেটাবেস রাইট কোটা শেষ হয়ে গেছে। কিছুক্ষণ বা আগামীকাল আবার চেষ্টা করুন।';
  }

  const code =
    typeof (error as { code?: unknown })?.code === 'string'
      ? (error as { code: string }).code
      : '';
  const rawMessage = error instanceof Error ? error.message : String(error || '');

  if (
    code === 'permission-denied' ||
    rawMessage.includes('permission-denied') ||
    rawMessage.includes('PERMISSION_DENIED') ||
    rawMessage.includes('Missing or insufficient permissions')
  ) {
    return 'Access Denied: এই কাজটি করার অনুমতি পাওয়া যায়নি।';
  }
  if (
    code === 'unavailable' ||
    rawMessage.includes('client is offline') ||
    rawMessage.includes('Failed to get document because the client is offline') ||
    rawMessage.includes('network')
  ) {
    return 'সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না। আপনার ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।';
  }
  if (code === 'unauthenticated' || rawMessage.includes('unauthenticated')) {
    return 'আপনার সেশন মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার লগইন করুন।';
  }
  if (code === 'not-found' || rawMessage.includes('No document to update')) {
    return 'তথ্যটি খুঁজে পাওয়া যায়নি বা মুছে ফেলা হয়েছে।';
  }
  if (code === 'failed-precondition' || rawMessage.includes('requires an index')) {
    return 'ডেটা লোড করতে সাময়িক সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।';
  }

  // Unwrap legacy JSON-encoded error messages if encountered
  if (rawMessage.startsWith('{') && rawMessage.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(rawMessage) as { error?: string };
      if (parsed.error) {
        return getFriendlyFirestoreErrorMessage(new Error(parsed.error));
      }
    } catch {
      // Ignore parse failures
    }
  }

  return rawMessage || 'ডেটা সংরক্ষণ বা লোড করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।';
}

export function reportFirestoreSubscriptionError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  onError?: (err: Error) => void
): void {
  if (isQuotaExceededError(error)) {
    noteFirestoreWriteResult(error);
  }
  const friendlyMessage = getFriendlyFirestoreErrorMessage(error);
  console.warn(`Firestore subscription error [${operationType}] at ${path || '-'}:`, error);
  onError?.(new Error(friendlyMessage));
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  if (isQuotaExceededError(error)) {
    noteFirestoreWriteResult(error);
    console.warn('Firestore daily free quota exceeded at path:', path);
    throw new Error(
      'আজকের ফ্রি ডেটাবেস রাইট কোটা শেষ হয়ে গেছে। আগামীকাল কোটা রিসেট হলে আবার চেষ্টা করুন।'
    );
  }

  const friendlyMessage = getFriendlyFirestoreErrorMessage(error);
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  const wrapped = new Error(friendlyMessage) as Error & { firestoreInfo?: FirestoreErrorInfo };
  wrapped.firestoreInfo = errInfo;
  throw wrapped;
}
