import type { Timestamp } from 'firebase/firestore';
import type { UserPublic } from '../types';
import {
  INLINE_BRAND_EMBLEM,
  INLINE_COVER_ARCH,
  INLINE_COVER_OCEAN,
  INLINE_POST_COFFEE,
  INLINE_POST_FRIENDS,
} from './inlineAssets';

export const BRAND_EMBLEM = INLINE_BRAND_EMBLEM;

export const COVER_PRESETS = [
  {
    id: 'arch',
    label: 'নীল স্থাপত্য',
    url: INLINE_COVER_ARCH,
  },
  {
    id: 'ocean',
    label: 'সমুদ্র দিগন্ত',
    url: INLINE_COVER_OCEAN,
  },
];

export const SAMPLE_POST_IMAGES = [
  {
    id: 'coffee',
    label: 'সকালের কফি',
    url: INLINE_POST_COFFEE,
  },
  {
    id: 'friends',
    label: 'বন্ধুদের আড্ডা',
    url: INLINE_POST_FRIENDS,
  },
];

/**
 * Compresses an uploaded image file on-device using Canvas so it fits cleanly
 * inside Firestore document size limits while preserving crisp mobile quality.
 */
export async function compressImageFile(
  file: File,
  maxWidth = 960,
  maxBytes = 320000
): Promise<string> {
  const { dataUrl } = await compressImageToAssets(file, maxWidth, maxBytes);
  return dataUrl;
}

const IMAGE_EXT_FALLBACK_RE = /\.(jpg|jpeg|png|webp|gif|heic|heif)$/i;

export async function compressImageToAssets(
  file: File,
  maxWidth = 960,
  maxBytes = 280000
): Promise<{ dataUrl: string; blob: Blob }> {
  const hasImageMime = file.type.startsWith('image/');
  const hasImageExt =
    (!file.type || file.type === 'application/octet-stream') &&
    IMAGE_EXT_FALLBACK_RE.test(file.name);
  if (!hasImageMime && !hasImageExt) {
    throw new Error('দয়া করে একটি সঠিক ছবি ফাইল নির্বাচন করুন।');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ছবিটি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () =>
      reject(new Error('এই ছবির ফরম্যাটটি ব্রাউজারে সমর্থিত নয়। JPG বা PNG ছবি ব্যবহার করুন।'));
    image.src = rawDataUrl;
  });

  const scale = img.width > maxWidth ? maxWidth / img.width : 1;
  const targetWidth = Math.max(1, Math.round(img.width * scale));
  const targetHeight = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ছবি প্রসেস করা যায়নি।');
  }

  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  let quality = 0.82;
  let output = canvas.toDataURL('image/jpeg', quality);
  while (output.length > maxBytes && quality > 0.35) {
    quality -= 0.12;
    output = canvas.toDataURL('image/jpeg', quality);
  }

  let finalCanvas = canvas;
  if (output.length > 440000) {
    const smallerCanvas = document.createElement('canvas');
    smallerCanvas.width = Math.round(targetWidth * 0.65);
    smallerCanvas.height = Math.round(targetHeight * 0.65);
    const smallCtx = smallerCanvas.getContext('2d');
    if (smallCtx) {
      smallCtx.drawImage(canvas, 0, 0, smallerCanvas.width, smallerCanvas.height);
      output = smallerCanvas.toDataURL('image/jpeg', 0.68);
      finalCanvas = smallerCanvas;
    }
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    finalCanvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('ছবি তৈরি করা যায়নি।'));
      },
      'image/jpeg',
      quality
    );
  });

  return { dataUrl: output, blob };
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaNumber(num: number): string {
  return String(Math.max(0, Math.floor(num))).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function formatRelativeTimeBn(timestamp?: Timestamp | null): string {
  if (!timestamp || typeof timestamp.toMillis !== 'function') {
    return 'এইমাত্র';
  }
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp.toMillis()) / 1000));
  if (diffSec < 45) return 'এইমাত্র';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${toBanglaNumber(diffMin)} মি. আগে`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${toBanglaNumber(diffHr)} ঘণ্টা আগে`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${toBanglaNumber(diffDay)} দিন আগে`;
  const date = timestamp.toDate();
  return date.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short' });
}

export function formatMessageTimeBn(timestamp?: Timestamp | null): string {
  if (!timestamp || typeof timestamp.toMillis !== 'function') {
    return 'পাঠানো হচ্ছে...';
  }
  const date = timestamp.toDate();
  const now = new Date();
  const isToday =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (isToday) {
    return date.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function isUserOnline(user?: UserPublic | null): boolean {
  if (!user?.isOnline) return false;
  if (!user.lastSeen || typeof user.lastSeen.toMillis !== 'function') return true;
  return Date.now() - user.lastSeen.toMillis() < 3 * 60 * 1000;
}

export function formatPresenceBn(user?: UserPublic | null): string {
  if (isUserOnline(user)) return 'এখন সক্রিয়';
  if (user?.lastSeen && typeof user.lastSeen.toMillis === 'function') {
    return `সর্বশেষ সক্রিয় ${formatRelativeTimeBn(user.lastSeen)}`;
  }
  return 'অফলাইন';
}
