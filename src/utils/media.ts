import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTask,
} from 'firebase/storage';
import { storage } from '../firebase';
import { toBanglaNumber } from './image';

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_VIDEO_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|3gp|mkv)$/i;
const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif|heic|heif)$/i;

export function formatFileSizeBn(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '০ KB';
  if (bytes >= 1024 * 1024) {
    const mb = (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    return `${mb.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] ?? d)} MB`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${toBanglaNumber(kb)} KB`;
}

export function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || (!file.type && IMAGE_EXT_RE.test(file.name));
}

export function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || ((!file.type || file.type === 'application/octet-stream') && VIDEO_EXT_RE.test(file.name));
}

export function validateImageFile(file: File): void {
  if (!isImageFile(file)) {
    throw new Error('দয়া করে একটি সঠিক ছবি ফাইল (JPG, PNG, WebP) নির্বাচন করুন।');
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error(
      `ছবিটি অনেক বড় (${formatFileSizeBn(file.size)})। সর্বোচ্চ ৫ MB পর্যন্ত ছবি নির্বাচন করা যাবে।`
    );
  }
}

export function validateVideoFile(file: File): void {
  if (!isVideoFile(file)) {
    throw new Error('দয়া করে একটি সঠিক ভিডিও ফাইল (MP4, WebM, MOV) নির্বাচন করুন।');
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error(
      `ভিডিওটি অনেক বড় (${formatFileSizeBn(file.size)})। দ্রুত আপলোডের জন্য সর্বোচ্চ ২৫ MB পর্যন্ত ভিডিও পাঠানো যাবে।`
    );
  }
}

export function inferVideoExtension(file: File): string {
  const nameMatch = file.name.toLowerCase().match(/\.(mp4|webm|mov|m4v|3gp)$/);
  if (nameMatch) return nameMatch[1];
  if (file.type.includes('webm')) return 'webm';
  if (file.type.includes('quicktime')) return 'mov';
  return 'mp4';
}

export function inferVideoContentType(file: File): string {
  if (file.type && file.type.startsWith('video/')) return file.type;
  const ext = inferVideoExtension(file);
  if (ext === 'webm') return 'video/webm';
  if (ext === 'mov') return 'video/quicktime';
  return 'video/mp4';
}

/**
 * Extracts a lightweight JPEG thumbnail from a selected video file on-device.
 * Always revokes temporary Object URLs to prevent memory leaks on low-end Android devices.
 */
export async function generateVideoThumbnail(file: File): Promise<string> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return '';
  }

  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(file);
  } catch {
    return '';
  }

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  return new Promise<string>((resolve) => {
    let settled = false;
    const finish = (thumb: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // Ignore cleanup errors
      }
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore revoke errors
      }
      resolve(thumb);
    };

    const timeoutId = window.setTimeout(() => finish(''), 4500);

    const captureFrame = () => {
      try {
        const vw = video.videoWidth || 480;
        const vh = video.videoHeight || 270;
        if (vw <= 0 || vh <= 0) {
          finish('');
          return;
        }
        const maxWidth = 480;
        const scale = vw > maxWidth ? maxWidth / vw : 1;
        const width = Math.max(1, Math.round(vw * scale));
        const height = Math.max(1, Math.round(vh * scale));

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish('');
          return;
        }
        ctx.drawImage(video, 0, 0, width, height);

        let quality = 0.72;
        let thumb = canvas.toDataURL('image/jpeg', quality);
        while (thumb.length > 110000 && quality > 0.35) {
          quality -= 0.12;
          thumb = canvas.toDataURL('image/jpeg', quality);
        }
        finish(thumb.length <= 140000 ? thumb : '');
      } catch {
        finish('');
      }
    };

    video.onerror = () => finish('');
    video.onloadedmetadata = () => {
      try {
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const seekTarget = duration > 0.8 ? Math.min(0.6, duration * 0.2) : 0;
        if (seekTarget > 0) {
          video.onseeked = captureFrame;
          video.currentTime = seekTarget;
        } else {
          window.setTimeout(captureFrame, 120);
        }
      } catch {
        finish('');
      }
    };

    video.src = objectUrl;
  });
}

export function mapStorageUploadError(error: unknown): string {
  const code = typeof (error as { code?: unknown })?.code === 'string'
    ? (error as { code: string }).code
    : '';
  if (code === 'storage/unauthorized') {
    return 'Firebase Storage-এ আপলোডের অনুমতি নেই। দয়া করে Storage Rules আপডেট করুন বা আবার লগইন করুন।';
  }
  if (code === 'storage/canceled') {
    return 'আপলোড বাতিল করা হয়েছে।';
  }
  if (code === 'storage/quota-exceeded') {
    return 'Firebase Storage কোটা পূর্ণ হয়েছে।';
  }
  if (code === 'storage/retry-limit-exceeded') {
    return 'দুর্বল নেটওয়ার্কের কারণে আপলোড সম্পন্ন হয়নি। আবার চেষ্টা করুন।';
  }
  if (code === 'storage/unauthenticated') {
    return 'মিডিয়া আপলোড করতে আগে অ্যাকাউন্টে লগইন করুন।';
  }
  return 'ফাইল আপলোড করা যায়নি। Firebase Storage চালু আছে কিনা নিশ্চিত করে আবার চেষ্টা করুন।';
}

export function uploadMediaToStorage(params: {
  storagePath: string;
  fileOrBlob: Blob;
  contentType: string;
  onProgress?: (percent: number) => void;
  onTaskCreated?: (task: UploadTask) => void;
}): Promise<string> {
  const { storagePath, fileOrBlob, contentType, onProgress, onTaskCreated } = params;
  const storageRef = ref(storage, storagePath);
  const uploadTask = uploadBytesResumable(storageRef, fileOrBlob, {
    contentType,
    cacheControl: 'public,max-age=31536000',
  });

  onTaskCreated?.(uploadTask);
  onProgress?.(1);

  return new Promise<string>((resolve, reject) => {
    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (snapshot.totalBytes > 0) {
          const pct = Math.min(99, Math.max(1, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)));
          onProgress?.(pct);
        }
      },
      (error) => {
        reject(new Error(mapStorageUploadError(error)));
      },
      async () => {
        try {
          const url = await getDownloadURL(uploadTask.snapshot.ref);
          onProgress?.(100);
          resolve(url);
        } catch (err) {
          reject(new Error(mapStorageUploadError(err)));
        }
      }
    );
  });
}

export async function deleteStorageUrlQuietly(url?: string | null): Promise<void> {
  if (!url || !url.startsWith('https://')) return;
  if (!url.includes('firebasestorage.googleapis.com') && !url.includes('firebasestorage.app')) {
    return;
  }
  try {
    const fileRef = ref(storage, url);
    await deleteObject(fileRef);
  } catch {
    // Non-blocking cleanup (e.g. already deleted or legacy external URL)
  }
}
