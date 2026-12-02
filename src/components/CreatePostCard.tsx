import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Send, Video, X } from 'lucide-react';
import { createPost } from '../services/brothersApi';
import type { UserPublic } from '../types';
import { compressImageFile, SAMPLE_POST_IMAGES, toBanglaNumber } from '../utils/image';
import {
  formatFileSizeBn,
  generateVideoThumbnail,
  validateImageFile,
  validateVideoFile,
} from '../utils/media';
import { Avatar } from './Avatar';

interface CreatePostCardProps {
  currentUser: UserPublic;
  onProfileClick: () => void;
}

export const CreatePostCard: React.FC<CreatePostCardProps> = ({
  currentUser,
  onProfileClick,
}) => {
  const [text, setText] = useState('');
  const [imageURL, setImageURL] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [videoThumbURL, setVideoThumbURL] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [showSamplePicker, setShowSamplePicker] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) {
        try {
          URL.revokeObjectURL(videoPreviewUrl);
        } catch {
          // Ignore revoke errors
        }
      }
    };
  }, [videoPreviewUrl]);

  const clearVideo = () => {
    if (videoPreviewUrl) {
      try {
        URL.revokeObjectURL(videoPreviewUrl);
      } catch {
        // Ignore revoke errors
      }
    }
    setVideoFile(null);
    setVideoPreviewUrl('');
    setVideoThumbURL('');
  };

  const clearImage = () => {
    setImageFile(null);
    setImageURL('');
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      validateImageFile(file);
      const compressed = await compressImageFile(file, 1080, 320000);
      clearVideo();
      setImageFile(file);
      setImageURL(compressed);
      setShowSamplePicker(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ছবি যুক্ত করা যায়নি।');
    } finally {
      if (imageInputRef.current) {
        imageInputRef.current.value = '';
      }
    }
  };

  const handleVideoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      validateVideoFile(file);
      clearImage();
      clearVideo();
      const previewUrl = URL.createObjectURL(file);
      setVideoFile(file);
      setVideoPreviewUrl(previewUrl);
      setShowSamplePicker(false);

      const thumb = await generateVideoThumbnail(file);
      if (thumb) {
        setVideoThumbURL(thumb);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ভিডিও যুক্ত করা যায়নি।');
    } finally {
      if (videoInputRef.current) {
        videoInputRef.current.value = '';
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !imageURL && !imageFile && !videoFile) {
      setError('কিছু লিখুন অথবা একটি ছবি বা ভিডিও যোগ করুন।');
      return;
    }

    setError('');
    setIsSubmitting(true);
    setUploadProgress(videoFile || imageFile ? 1 : null);

    try {
      await createPost(currentUser, text, imageFile ? '' : imageURL, {
        imageFile,
        videoFile,
        videoThumbURL,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setText('');
      clearImage();
      clearVideo();
      setShowSamplePicker(false);
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : 'পোস্ট প্রকাশ করা যায়নি। আবার চেষ্টা করুন।'
      );
    } finally {
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  };

  const hasMedia = Boolean(imageURL || imageFile || videoFile);

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-xs transition-shadow hover:shadow-sm"
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onProfileClick}
          className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          aria-label="আপনার প্রোফাইল দেখুন"
        >
          <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="md" />
        </button>
        <div className="flex-1 min-w-0">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            maxLength={2000}
            disabled={isSubmitting}
            placeholder={`আজ আপনার মনে কী চলছে, ${currentUser.displayName}?`}
            className="w-full resize-none bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 transition-colors disabled:opacity-60"
          />
        </div>
      </div>

      {/* Photo Preview */}
      {imageURL && !videoFile && (
        <div className="relative mt-3 rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
          <img
            src={imageURL}
            alt="পোস্টের প্রিভিউ ছবি"
            referrerPolicy="no-referrer"
            className="w-full max-h-72 object-cover"
          />
          {!isSubmitting && (
            <button
              type="button"
              onClick={clearImage}
              aria-label="ছবি সরান"
              className="absolute top-2.5 right-2.5 min-w-[36px] min-h-[36px] rounded-full bg-slate-900/75 text-white flex items-center justify-center hover:bg-slate-900 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Video Preview */}
      {videoFile && videoPreviewUrl && (
        <div className="mt-3 rounded-xl overflow-hidden border border-slate-200 bg-slate-950">
          <div className="relative">
            <video
              src={videoPreviewUrl}
              poster={videoThumbURL || undefined}
              controls
              playsInline
              muted
              preload="metadata"
              className="w-full max-h-72 bg-slate-950"
            />
            {!isSubmitting && (
              <button
                type="button"
                onClick={clearVideo}
                aria-label="ভিডিও সরান"
                className="absolute top-2.5 right-2.5 min-w-[36px] min-h-[36px] rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-slate-900 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="px-3 py-2 bg-slate-900 text-slate-200 flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-medium">{videoFile.name || 'নির্বাচিত ভিডিও'}</span>
            <span className="text-slate-400 shrink-0 tabular-nums">
              {formatFileSizeBn(videoFile.size)}
            </span>
          </div>
        </div>
      )}

      {/* Upload Progress Bar */}
      {isSubmitting && uploadProgress !== null && (
        <div className="mt-3 p-3 rounded-xl bg-blue-50/70 border border-blue-100 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-blue-800">
            <span>{videoFile ? 'ভিডিও আপলোড হচ্ছে...' : 'ছবি আপলোড হচ্ছে...'}</span>
            <span className="tabular-nums">{toBanglaNumber(uploadProgress)}%</span>
          </div>
          <div className="w-full h-2 rounded-full bg-blue-100 overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-200"
              style={{ width: `${Math.max(4, uploadProgress)}%` }}
            />
          </div>
        </div>
      )}

      {showSamplePicker && !hasMedia && (
        <div className="mt-3 p-3 bg-blue-50/70 border border-blue-100 rounded-xl">
          <p className="text-xs font-medium text-slate-700 mb-2">অথবা নমুনা ছবি বেছে নিন:</p>
          <div className="grid grid-cols-2 gap-2.5">
            {SAMPLE_POST_IMAGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setImageFile(null);
                  setImageURL(item.url);
                  setShowSamplePicker(false);
                }}
                className="group relative rounded-lg overflow-hidden border border-blue-200 text-left bg-white hover:border-blue-500 transition-colors"
              >
                <img
                  src={item.url}
                  alt={item.label}
                  referrerPolicy="no-referrer"
                  className="w-full h-20 object-cover"
                />
                <span className="block px-2 py-1 text-xs font-medium text-slate-700 truncate">
                  {item.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <p className="mt-2.5 text-xs text-red-600 font-medium leading-relaxed">{error}</p>}

      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap sm:flex-nowrap">
        <div className="flex items-center gap-1.5">
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageChange}
            className="hidden"
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/*"
            onChange={handleVideoChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => imageInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <ImagePlus className="w-4 h-4" />
            ছবি
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => videoInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Video className="w-4 h-4" />
            ভিডিও
          </button>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => setShowSamplePicker((prev) => !prev)}
            className="px-2.5 min-h-[44px] rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            নমুনা
          </button>
        </div>

        <button
          type="submit"
          disabled={isSubmitting || (!text.trim() && !hasMedia)}
          className="inline-flex items-center gap-2 px-5 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 shadow-2xs"
        >
          <Send className="w-4 h-4" />
          {isSubmitting ? 'পোস্ট হচ্ছে...' : 'পোস্ট করুন'}
        </button>
      </div>
    </form>
  );
};
