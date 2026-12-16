export type MediaPermissionKind = 'microphone' | 'camera';

export type MediaPermissionState =
  | 'granted'
  | 'denied'
  | 'permanently_denied'
  | 'default'
  | 'unsupported';

export type MediaRuntimeEnvironment =
  | 'android-native-bridge'
  | 'android-webview-no-bridge'
  | 'web-browser';

export interface NativeAndroidMediaBridge {
  isSupported?: () => boolean;
  getMediaPermissionState?: (kind: MediaPermissionKind) => string;
  requestMediaPermission?: (kind: MediaPermissionKind) => unknown;
  openAppSettings?: () => void;
}

declare global {
  interface Window {
    BrothersAndroidMedia?: NativeAndroidMediaBridge;
    __brothersOnNativeMediaPermissionResult?: (
      kind: string,
      status: string
    ) => void;
    __brothersOnAppResumePermissions?: () => void;
  }
}

function getNativeMediaBridge(): NativeAndroidMediaBridge | null {
  if (typeof window === 'undefined') return null;
  if (window.BrothersAndroidMedia) return window.BrothersAndroidMedia;
  const pushBridge = window.BrothersAndroidPush as unknown as NativeAndroidMediaBridge | undefined;
  if (
    pushBridge &&
    (typeof pushBridge.getMediaPermissionState === 'function' ||
      typeof pushBridge.requestMediaPermission === 'function')
  ) {
    return pushBridge;
  }
  return null;
}

export function isNativeAndroidMediaBridgeAvailable(): boolean {
  const bridge = getNativeMediaBridge();
  if (
    !bridge ||
    typeof bridge.getMediaPermissionState !== 'function' ||
    typeof bridge.requestMediaPermission !== 'function'
  ) {
    return false;
  }
  if (typeof bridge.isSupported === 'function') {
    try {
      return Boolean(bridge.isSupported());
    } catch {
      return false;
    }
  }
  return true;
}

export function canOpenNativeAppSettings(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = getNativeMediaBridge();
  if (bridge && typeof bridge.openAppSettings === 'function') {
    return true;
  }
  const pushBridge = window.BrothersAndroidPush as unknown as
    | { openAppSettings?: () => void }
    | undefined;
  return Boolean(pushBridge && typeof pushBridge.openAppSettings === 'function');
}

export function isAndroidApkWebView(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isNativeAndroidMediaBridgeAvailable() || window.BrothersAndroidPush) return true;
  const ua = navigator.userAgent || '';
  const hasWvUa = /Android/i.test(ua) && (/; wv\)/i.test(ua) || /Version\/\d+\.\d+/i.test(ua));
  const hasAndroidReferrer =
    typeof document !== 'undefined' &&
    typeof document.referrer === 'string' &&
    document.referrer.startsWith('android-app://');
  const isAndroidFileProtocol =
    /Android/i.test(ua) &&
    (window.location?.protocol === 'file:' || window.location?.protocol === 'content:');
  return hasWvUa || hasAndroidReferrer || isAndroidFileProtocol;
}

export function getMediaRuntimeEnvironment(): MediaRuntimeEnvironment {
  if (isNativeAndroidMediaBridgeAvailable()) {
    return 'android-native-bridge';
  }
  if (isAndroidApkWebView()) {
    return 'android-webview-no-bridge';
  }
  return 'web-browser';
}

function normalizeState(raw: unknown): MediaPermissionState {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'granted') return 'granted';
  if (val === 'permanently_denied') return 'permanently_denied';
  if (val === 'denied') return 'denied';
  if (val === 'unsupported') return 'unsupported';
  if (val === 'default' || val === 'prompt') return 'default';
  return 'default';
}

export async function getMediaPermissionStatus(
  kind: MediaPermissionKind
): Promise<MediaPermissionState> {
  const bridge = getNativeMediaBridge();
  if (bridge?.getMediaPermissionState && isNativeAndroidMediaBridgeAvailable()) {
    try {
      return normalizeState(bridge.getMediaPermissionState(kind));
    } catch {
      // Fall through to browser Permissions API
    }
  }

  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return 'unsupported';
  }

  try {
    if ('permissions' in navigator && typeof navigator.permissions?.query === 'function') {
      const perm = await navigator.permissions.query({
        name: kind as PermissionName,
      });
      if (perm.state === 'granted') return 'granted';
      if (perm.state === 'denied') return 'permanently_denied';
      if (perm.state === 'prompt') return 'default';
    }
  } catch {
    // Permissions API for camera/microphone is not supported on all browsers
  }

  return 'default';
}

function waitForNativeMediaPermissionResult(
  bridge: NativeAndroidMediaBridge,
  kind: MediaPermissionKind
): Promise<MediaPermissionState> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve('default');
      return;
    }

    let settled = false;
    const prevCallback = window.__brothersOnNativeMediaPermissionResult;

    const finish = (state: MediaPermissionState) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      window.clearInterval(pollId);
      window.__brothersOnNativeMediaPermissionResult = prevCallback;
      resolve(state);
    };

    window.__brothersOnNativeMediaPermissionResult = (
      callbackKind: string,
      rawStatus: string
    ) => {
      prevCallback?.(callbackKind, rawStatus);
      if (callbackKind === kind) {
        finish(normalizeState(rawStatus));
      }
    };

    const pollId = window.setInterval(() => {
      try {
        const cur = normalizeState(bridge.getMediaPermissionState?.(kind));
        if (cur === 'granted' || cur === 'denied' || cur === 'permanently_denied') {
          finish(cur);
        }
      } catch {
        // Ignore transient bridge errors
      }
    }, 400);

    const timeoutId = window.setTimeout(() => {
      try {
        finish(normalizeState(bridge.getMediaPermissionState?.(kind)));
      } catch {
        finish('denied');
      }
    }, 30000);
  });
}

export async function ensureNativeMediaPermission(
  kind: MediaPermissionKind
): Promise<MediaPermissionState> {
  const bridge = getNativeMediaBridge();
  if (!bridge?.requestMediaPermission || !isNativeAndroidMediaBridgeAvailable()) {
    // Standard web browsers trigger their genuine OS/browser prompt directly on getUserMedia()
    return await getMediaPermissionStatus(kind);
  }

  const current = normalizeState(bridge.getMediaPermissionState?.(kind));
  if (current === 'granted') {
    return 'granted';
  }
  if (current === 'permanently_denied') {
    return 'permanently_denied';
  }

  try {
    const res = await Promise.resolve(bridge.requestMediaPermission(kind));
    const norm = String(res || '').trim().toLowerCase();
    if (norm === 'granted' || norm === 'true') return 'granted';
    if (norm === 'permanently_denied') return 'permanently_denied';
    if (norm === 'denied' || norm === 'false') return 'denied';
    if (norm === 'pending') {
      return await waitForNativeMediaPermissionResult(bridge, kind);
    }
    return normalizeState(bridge.getMediaPermissionState?.(kind));
  } catch {
    return 'denied';
  }
}

export function openAppSettingsForMedia(): boolean {
  const bridge = getNativeMediaBridge();
  if (bridge && typeof bridge.openAppSettings === 'function') {
    try {
      bridge.openAppSettings();
      return true;
    } catch {
      return false;
    }
  }
  const pushBridge = (typeof window !== 'undefined' ? window.BrothersAndroidPush : null) as
    | { openAppSettings?: () => void }
    | null;
  if (pushBridge && typeof pushBridge.openAppSettings === 'function') {
    try {
      pushBridge.openAppSettings();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export type ClassifiedMediaError =
  | 'denied'
  | 'permanently_denied'
  | 'webview_no_bridge'
  | 'no_device'
  | 'in_use'
  | 'insecure_context'
  | 'unsupported'
  | 'unknown';

export function classifyGetUserMediaError(
  err: unknown,
  priorState?: MediaPermissionState
): ClassifiedMediaError {
  if (priorState === 'permanently_denied') {
    if (getMediaRuntimeEnvironment() === 'android-webview-no-bridge') {
      return 'webview_no_bridge';
    }
    return 'permanently_denied';
  }
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name || '')
      : '';
  const msg = err instanceof Error ? err.message : String(err || '');

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    /permission/i.test(msg) ||
    /not allowed/i.test(msg)
  ) {
    if (getMediaRuntimeEnvironment() === 'android-webview-no-bridge') {
      return 'webview_no_bridge';
    }
    return priorState === 'denied' ? 'permanently_denied' : 'denied';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'no_device';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') {
    return 'in_use';
  }
  if (name === 'SecurityError' || /secure context|https/i.test(msg)) {
    return 'insecure_context';
  }
  if (name === 'NotSupportedError' || name === 'TypeError') {
    return 'unsupported';
  }
  return 'unknown';
}
