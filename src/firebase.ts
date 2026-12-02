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
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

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
  if (isIndexedDbAccessible()) {
    persistenceList.push(indexedDBLocalPersistence);
  }
  if (isWebStorageAccessible('localStorage')) {
    persistenceList.push(browserLocalPersistence);
  }
  if (isWebStorageAccessible('sessionStorage')) {
    persistenceList.push(browserSessionPersistence);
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

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = createResilientAuth(app);
export const storage = getStorage(app);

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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
