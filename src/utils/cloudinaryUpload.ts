import { auth } from '../firebase';

const PUBLIC_CLOUDINARY_CLOUD_NAME = 'fedgqlek';
const PUBLIC_CLOUDINARY_UPLOAD_PRESET = 'brothers_video_upload';

export interface MediaHostingStatus {
  provider: 'cloudinary';
  cloudinaryConfigured: boolean;
  cloudName: string;
  uploadMode?: 'signed' | 'unsigned';
  uploadPreset?: string;
  maxVideoBytes: number;
  maxAudioBytes: number;
  maxImageBytes: number;
}

export interface SignedUploadCredentials {
  ok: true;
  mode?: 'signed' | 'unsigned';
  cloudName: string;
  apiKey?: string;
  timestamp?: number;
  signature?: string;
  folder?: string;
  uploadPreset?: string;
  resourceType: 'image' | 'video';
  uploadUrl: string;
}

export interface UploadedHostedMedia {
  url: string;
  thumbURL?: string;
  duration?: number;
  bytes: number;
}

function resolveApiBase(): string {
  const configured = (import.meta.env.VITE_PUSH_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  if (typeof window !== 'undefined' && window.location.protocol.startsWith('http')) {
    return window.location.origin;
  }
  return '';
}

let cachedStatus: { value: MediaHostingStatus; at: number } | null = null;

function buildUnsignedFallbackStatus(): MediaHostingStatus {
  const ready = Boolean(PUBLIC_CLOUDINARY_CLOUD_NAME && PUBLIC_CLOUDINARY_UPLOAD_PRESET);
  return {
    provider: 'cloudinary',
    cloudinaryConfigured: ready,
    cloudName: PUBLIC_CLOUDINARY_CLOUD_NAME,
    uploadMode: 'unsigned',
    uploadPreset: PUBLIC_CLOUDINARY_UPLOAD_PRESET,
    maxVideoBytes: 100 * 1024 * 1024,
    maxAudioBytes: 10 * 1024 * 1024,
    maxImageBytes: 10 * 1024 * 1024,
  };
}

export async function fetchMediaHostingStatus(force = false): Promise<MediaHostingStatus> {
  if (!force && cachedStatus && Date.now() - cachedStatus.at < 30000) {
    return cachedStatus.value;
  }
  const base = resolveApiBase();
  const fallback = buildUnsignedFallbackStatus();
  if (!base) return fallback;

  try {
    const res = await fetch(`${base}/api/media/config`);
    if (!res.ok) return fallback;
    const data = (await res.json()) as Partial<MediaHostingStatus>;
    const normalized: MediaHostingStatus = {
      provider: 'cloudinary',
      cloudinaryConfigured:
        typeof data.cloudinaryConfigured === 'boolean'
          ? data.cloudinaryConfigured || fallback.cloudinaryConfigured
          : fallback.cloudinaryConfigured,
      cloudName:
        typeof data.cloudName === 'string' && data.cloudName.trim()
          ? data.cloudName.trim()
          : fallback.cloudName,
      uploadMode: data.uploadMode === 'signed' ? 'signed' : 'unsigned',
      uploadPreset:
        typeof data.uploadPreset === 'string' && data.uploadPreset.trim()
          ? data.uploadPreset.trim()
          : fallback.uploadPreset,
      maxVideoBytes: typeof data.maxVideoBytes === 'number' ? data.maxVideoBytes : fallback.maxVideoBytes,
      maxAudioBytes: typeof data.maxAudioBytes === 'number' ? data.maxAudioBytes : fallback.maxAudioBytes,
      maxImageBytes: typeof data.maxImageBytes === 'number' ? data.maxImageBytes : fallback.maxImageBytes,
    };
    cachedStatus = { value: normalized, at: Date.now() };
    return normalized;
  } catch {
    return fallback;
  }
}

export async function extractVideoPosterDataUrl(file: File): Promise<{ thumbURL: string; duration?: number }> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return { thumbURL: '' };
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 5000);
      video.onloadeddata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('decode-error'));
      };
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration) : undefined;
    if (video.videoWidth > 0 && video.videoHeight > 0) {
      const targetTime = duration && duration > 1 ? Math.min(1, duration * 0.25) : 0;
      if (targetTime > 0) {
        video.currentTime = targetTime;
        await new Promise<void>((resolve) => {
          const t = window.setTimeout(() => resolve(), 1200);
          video.onseeked = () => {
            window.clearTimeout(t);
            resolve();
          };
        });
      }

      const maxDim = 480;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const thumbURL = canvas.toDataURL('image/jpeg', 0.72);
        return {
          thumbURL: thumbURL.length <= 140000 ? thumbURL : '',
          duration,
        };
      }
    }
    return { thumbURL: '', duration };
  } catch {
    return { thumbURL: '' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function resolveUploadParameters(params: {
  mediaKind: 'video' | 'audio' | 'image';
  purpose: 'post' | 'reel' | 'chat-video' | 'chat-audio';
  file: File | Blob;
  signal?: AbortSignal;
}): Promise<SignedUploadCredentials> {
  const { mediaKind, purpose, file, signal } = params;
  const cloudinaryResourceType: 'image' | 'video' = mediaKind === 'image' ? 'image' : 'video';
  const unsignedFallback: SignedUploadCredentials = {
    ok: true,
    mode: 'unsigned',
    cloudName: PUBLIC_CLOUDINARY_CLOUD_NAME,
    uploadPreset: PUBLIC_CLOUDINARY_UPLOAD_PRESET,
    resourceType: cloudinaryResourceType,
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(PUBLIC_CLOUDINARY_CLOUD_NAME)}/${cloudinaryResourceType}/upload`,
  };

  const base = resolveApiBase();
  const user = auth.currentUser;
  if (!base || !user) {
    return unsignedFallback;
  }

  try {
    const idToken = await user.getIdToken();
    const signRes = await fetch(`${base}/api/media/sign-upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        mediaKind,
        purpose,
        fileSize: file.size,
        mimeType: file.type || 'application/octet-stream',
      }),
      signal,
    });

    if (!signRes.ok) {
      if (signRes.status >= 400 && signRes.status < 500 && signRes.status !== 404) {
        const errBody = (await signRes.json().catch(() => ({}))) as { error?: string; message?: string };
        throw new Error(errBody.error || errBody.message || 'আপলোড অনুমতি যাচাই করা যায়নি।');
      }
      return unsignedFallback;
    }

    const creds = (await signRes.json()) as SignedUploadCredentials;
    if (creds.mode === 'signed' && creds.uploadUrl && creds.signature && creds.apiKey && creds.timestamp) {
      return creds;
    }
    if (creds.uploadUrl && creds.uploadPreset) {
      return { ...creds, mode: 'unsigned' };
    }
    return unsignedFallback;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw err;
    }
    return unsignedFallback;
  }
}

export async function uploadMediaToCloudinary(params: {
  file: File | Blob;
  fileName?: string;
  mediaKind: 'video' | 'audio' | 'image';
  purpose: 'post' | 'reel' | 'chat-video' | 'chat-audio';
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}): Promise<UploadedHostedMedia> {
  const { file, fileName, mediaKind, purpose, onProgress, signal } = params;
  const user = auth.currentUser;
  if (!user) {
    throw new Error('আপলোড করার জন্য অনুগ্রহ করে আগে লগইন করুন।');
  }

  const creds = await resolveUploadParameters({ mediaKind, purpose, file, signal });

  let thumbURL: string | undefined;
  let extractedDuration: number | undefined;
  if (mediaKind === 'video' && file instanceof File) {
    const meta = await extractVideoPosterDataUrl(file);
    thumbURL = meta.thumbURL || undefined;
    extractedDuration = meta.duration;
  }

  const formData = new FormData();
  if (file instanceof File) {
    formData.append('file', file);
  } else {
    formData.append('file', file, fileName || `voice_${Date.now()}.webm`);
  }

  if (creds.mode === 'signed' && creds.signature && creds.apiKey && creds.timestamp) {
    formData.append('api_key', creds.apiKey);
    formData.append('timestamp', String(creds.timestamp));
    formData.append('signature', creds.signature);
    if (creds.folder) {
      formData.append('folder', creds.folder);
    }
  } else {
    formData.append('upload_preset', creds.uploadPreset || PUBLIC_CLOUDINARY_UPLOAD_PRESET);
  }

  const uploaded = await new Promise<{ secure_url?: string; duration?: number; bytes?: number }>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', creds.uploadUrl);
      xhr.timeout = 180000; // 3 minute limit for slow mobile networks

      const handleAbort = () => {
        xhr.abort();
        reject(new Error('আপলোড বাতিল করা হয়েছে।'));
      };
      if (signal) {
        if (signal.aborted) {
          handleAbort();
          return;
        }
        signal.addEventListener('abort', handleAbort, { once: true });
      }

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(99, Math.max(1, Math.round((ev.loaded / ev.total) * 100)));
          onProgress?.(pct);
        }
      };

      xhr.onload = () => {
        signal?.removeEventListener('abort', handleAbort);
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const parsed = JSON.parse(xhr.responseText) as {
              secure_url?: string;
              duration?: number;
              bytes?: number;
            };
            resolve(parsed);
          } catch {
            reject(new Error('সার্ভার রেসপন্স পড়া যায়নি।'));
          }
        } else {
          let errMsg = `আপলোড ব্যর্থ হয়েছে (HTTP ${xhr.status})`;
          try {
            const parsed = JSON.parse(xhr.responseText) as { error?: { message?: string } };
            if (parsed.error?.message) {
              errMsg = parsed.error.message;
            }
          } catch {
            // Keep default HTTP message
          }
          reject(new Error(errMsg));
        }
      };

      xhr.onerror = () => {
        signal?.removeEventListener('abort', handleAbort);
        reject(new Error('ইন্টারনেট সংযোগের কারণে আপলোড ব্যর্থ হয়েছে।'));
      };

      xhr.ontimeout = () => {
        signal?.removeEventListener('abort', handleAbort);
        reject(new Error('ধীরগতির ইন্টারনেটের কারণে আপলোড টাইমআউট হয়েছে।'));
      };

      xhr.send(formData);
    }
  );

  if (!uploaded.secure_url || !uploaded.secure_url.startsWith('https://')) {
    throw new Error('আপলোড সম্পন্ন হলেও বৈধ মিডিয়া লিংক পাওয়া যায়নি।');
  }

  onProgress?.(100);
  return {
    url: uploaded.secure_url,
    thumbURL,
    duration:
      typeof uploaded.duration === 'number' && uploaded.duration > 0
        ? Math.round(uploaded.duration)
        : extractedDuration,
    bytes: typeof uploaded.bytes === 'number' ? uploaded.bytes : file.size,
  };
}
