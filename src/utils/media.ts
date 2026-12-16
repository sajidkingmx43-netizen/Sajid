import { toBanglaNumber } from './image';

export const MAX_IMAGE_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_VIDEO_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB (Cloudinary free tier limit)
export const MAX_AUDIO_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|gif|heic|heif)$/i;
const VIDEO_EXT_RE = /\.(mp4|mov|webm|m4v|3gp|mkv)$/i;
const AUDIO_EXT_RE = /\.(webm|mp3|m4a|ogg|wav|aac|opus)$/i;

export function formatFileSizeBn(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '০ KB';
  if (bytes >= 1024 * 1024) {
    const mb = (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    return `${mb.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] ?? d)} MB`;
  }
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${toBanglaNumber(kb)} KB`;
}

export function formatFileSize(bytes: number, lang: 'bn' | 'en' = 'bn'): string {
  if (lang === 'bn') return formatFileSizeBn(bytes);
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function formatDurationBn(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${toBanglaNumber(mins)}:${toBanglaNumber(secs).padStart(2, '০')}`;
}

export function formatDuration(seconds: number, lang: 'bn' | 'en' = 'bn'): string {
  if (lang === 'bn') return formatDurationBn(seconds);
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function isImageFile(file: File): boolean {
  return (
    file.type.startsWith('image/') ||
    ((!file.type || file.type === 'application/octet-stream') && IMAGE_EXT_RE.test(file.name))
  );
}

export function isVideoFile(file: File): boolean {
  return (
    file.type.startsWith('video/') ||
    ((!file.type || file.type === 'application/octet-stream') && VIDEO_EXT_RE.test(file.name))
  );
}

export function isAudioFile(file: File | Blob, fileName = ''): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('audio/') || mime === 'video/webm') return true;
  if (fileName && AUDIO_EXT_RE.test(fileName)) return true;
  return false;
}

export function validateImageFile(file: File): void {
  if (!isImageFile(file)) {
    throw new Error('দয়া করে একটি সঠিক ছবি ফাইল (JPG, PNG, WebP) নির্বাচন করুন।');
  }
  if (file.size <= 0) {
    throw new Error('ছবির ফাইলটি খালি। অন্য ছবি নির্বাচন করুন।');
  }
  if (file.size > MAX_IMAGE_UPLOAD_BYTES) {
    throw new Error(
      `ছবিটি অনেক বড় (${formatFileSizeBn(file.size)})। সর্বোচ্চ ৫ MB পর্যন্ত ছবি নির্বাচন করা যাবে।`
    );
  }
}

export function validateVideoFile(file: File, lang: 'bn' | 'en' = 'bn'): void {
  if (!isVideoFile(file)) {
    throw new Error(
      lang === 'en'
        ? 'Please select a valid video file (MP4, MOV, WebM).'
        : 'দয়া করে একটি সঠিক ভিডিও ফাইল (MP4, MOV, WebM) নির্বাচন করুন।'
    );
  }
  if (file.size <= 0) {
    throw new Error(
      lang === 'en' ? 'Selected video file is empty.' : 'ভিডিও ফাইলটি খালি। অন্য ভিডিও নির্বাচন করুন।'
    );
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new Error(
      lang === 'en'
        ? `Video is too large (${formatFileSize(file.size, 'en')}). Maximum allowed is 100 MB.`
        : `ভিডিওটি অনেক বড় (${formatFileSizeBn(file.size)})। সর্বোচ্চ ১০০ MB পর্যন্ত ভিডিও আপলোড করা যাবে।`
    );
  }
}

export function validateAudioBlob(blob: Blob, lang: 'bn' | 'en' = 'bn'): void {
  if (blob.size <= 0) {
    throw new Error(
      lang === 'en' ? 'Recorded audio is empty.' : 'ভয়েস মেসেজটি খালি। আবার রেকর্ড করুন।'
    );
  }
  if (blob.size > MAX_AUDIO_UPLOAD_BYTES) {
    throw new Error(
      lang === 'en'
        ? 'Voice message exceeds the 10 MB limit.'
        : 'ভয়েস মেসেজটি সর্বোচ্চ ১০ MB সীমার চেয়ে বড়।'
    );
  }
}
