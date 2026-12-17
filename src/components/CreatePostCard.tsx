import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Clapperboard,
  Film,
  ImagePlus,
  Palette,
  Send,
  Smile,
  X,
} from 'lucide-react';
import { createPost } from '../services/brothersApi';
import type { PostBackgroundStyle, UserPublic } from '../types';
import {
  fetchMediaHostingStatus,
  uploadMediaToCloudinary,
} from '../utils/cloudinaryUpload';
import { useAppPreferences } from '../utils/i18n';
import { compressImageFile, SAMPLE_POST_IMAGES } from '../utils/image';
import { formatFileSize, validateImageFile, validateVideoFile } from '../utils/media';
import {
  getPostBackgroundPreset,
  POST_BACKGROUND_PRESETS,
  SOCIAL_EMOJIS,
} from '../utils/postStyles';
import { Avatar } from './Avatar';
import { CameraCaptureModal } from './CameraCaptureModal';

interface CreatePostCardProps {
  currentUser: UserPublic;
  onProfileClick: () => void;
  composerRef?: React.RefObject<HTMLFormElement | null>;
}

export const CreatePostCard: React.FC<CreatePostCardProps> = ({
  currentUser,
  onProfileClick,
  composerRef,
}) => {
  const { t, lang, num } = useAppPreferences();
  const [text, setText] = useState('');
  const [imageURL, setImageURL] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [publishAsReel, setPublishAsReel] = useState(true);
  const [backgroundStyle, setBackgroundStyle] = useState<PostBackgroundStyle>('none');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showBgPicker, setShowBgPicker] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [showSamplePicker, setShowSamplePicker] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cloudinaryReady, setCloudinaryReady] = useState<boolean | null>(null);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    void fetchMediaHostingStatus().then((status) => {
      setCloudinaryReady(status.cloudinaryConfigured);
    });
  }, []);

  useEffect(() => {
    if (!successMsg) return;
    const timer = window.setTimeout(() => setSuccessMsg(''), 4500);
    return () => window.clearTimeout(timer);
  }, [successMsg]);

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  const clearImage = () => {
    setImageURL('');
  };

  const clearVideo = () => {
    if (videoPreviewUrl) {
      URL.revokeObjectURL(videoPreviewUrl);
    }
    setVideoFile(null);
    setVideoPreviewUrl('');
    setUploadProgress(0);
  };

  const handleImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccessMsg('');
    try {
      validateImageFile(file);
      const compressed = await compressImageFile(file, 1080, 320000);
      clearVideo();
      setImageURL(compressed);
      setShowSamplePicker(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('ছবি যুক্ত করা যায়নি।', 'Failed to attach image.')
      );
    } finally {
      if (imageInputRef.current) {
        imageInputRef.current.value = '';
      }
    }
  };

  const handleCameraPhoto = async (file: File) => {
    setError('');
    setSuccessMsg('');
    try {
      validateImageFile(file);
      const compressed = await compressImageFile(file, 1080, 320000);
      clearVideo();
      setImageURL(compressed);
      setShowSamplePicker(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('ছবি যুক্ত করা যায়নি।', 'Failed to attach captured photo.')
      );
    }
  };

  const handleVideoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSuccessMsg('');
    try {
      validateVideoFile(file, lang);
      const status = await fetchMediaHostingStatus(true);
      setCloudinaryReady(status.cloudinaryConfigured);
      if (!status.cloudinaryConfigured) {
        setError(
          t(
            'ভিডিও আপলোডের জন্য সার্ভার Secrets-এ CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY এবং CLOUDINARY_API_SECRET কনফিগার করুন।',
            'Video hosting is not configured yet. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in server Secrets.'
          )
        );
        return;
      }
      clearImage();
      clearVideo();
      setShowSamplePicker(false);
      setVideoFile(file);
      setVideoPreviewUrl(URL.createObjectURL(file));
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('ভিডিও নির্বাচন করা যায়নি।', 'Could not select video.')
      );
    } finally {
      if (videoInputRef.current) {
        videoInputRef.current.value = '';
      }
    }
  };

  const cancelUpload = () => {
    abortRef.current?.abort();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!text.trim() && !imageURL && !videoFile) {
      setError(
        t(
          'কিছু লিখুন অথবা একটি ছবি বা ভিডিও যোগ করুন।',
          'Write something or attach a photo/video.'
        )
      );
      return;
    }

    const hadImage = Boolean(imageURL);
    const hadVideo = Boolean(videoFile);

    setError('');
    setSuccessMsg('');
    setIsSubmitting(true);
    setUploadProgress(0);

    try {
      if (videoFile) {
        const controller = new AbortController();
        abortRef.current = controller;
        const uploaded = await uploadMediaToCloudinary({
          file: videoFile,
          mediaKind: 'video',
          purpose: publishAsReel ? 'reel' : 'post',
          onProgress: setUploadProgress,
          signal: controller.signal,
        });
        await createPost(currentUser, text, '', {
          videoURL: uploaded.url,
          videoThumbURL: uploaded.thumbURL,
          isReel: publishAsReel,
        });
      } else {
        await createPost(currentUser, text, imageURL, {
          backgroundStyle: !imageURL ? backgroundStyle : 'none',
        });
      }

      setText('');
      setBackgroundStyle('none');
      setShowEmojiPicker(false);
      setShowBgPicker(false);
      clearImage();
      clearVideo();
      setShowSamplePicker(false);
      setSuccessMsg(
        hadVideo
          ? t('ভিডিও সফলভাবে প্রকাশিত হয়েছে!', 'Video published successfully!')
          : hadImage
          ? t('ছবি সফলভাবে পোস্ট হয়েছে!', 'Photo posted successfully!')
          : t('আপনার পোস্ট সফলভাবে প্রকাশিত হয়েছে!', 'Post published successfully!')
      );
    } catch (err) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : t('পোস্ট প্রকাশ করা যায়নি। আবার চেষ্টা করুন।', 'Failed to publish post. Try again.')
      );
    } finally {
      abortRef.current = null;
      setIsSubmitting(false);
      setUploadProgress(0);
    }
  };

  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    if (!el) {
      setText((prev) => `${prev}${emoji}`.slice(0, 2000));
      return;
    }
    const start = el.selectionStart ?? text.length;
    const end = el.selectionEnd ?? text.length;
    const nextValue = `${text.slice(0, start)}${emoji}${text.slice(end)}`.slice(0, 2000);
    setText(nextValue);
    window.requestAnimationFrame(() => {
      el.focus();
      const nextCursor = Math.min(nextValue.length, start + emoji.length);
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const hasMedia = Boolean(imageURL || videoFile);
  const activeBgPreset = getPostBackgroundPreset(!hasMedia ? backgroundStyle : 'none');

  return (
    <>
      <form
        ref={composerRef}
        onSubmit={handleSubmit}
        className="brothers-surface rounded-none sm:rounded-2xl border-x-0 sm:border-x p-3.5 sm:p-4 rfc-card-enter"
      >
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onProfileClick}
            className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#397BDB]"
            aria-label={t('আপনার প্রোফাইল দেখুন', 'View your profile')}
          >
            <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="md" />
          </button>
          <div className="flex-1 min-w-0 space-y-2">
            {!hasMedia && backgroundStyle !== 'none' ? (
              <div
                className={`rounded-2xl p-4 sm:p-5 min-h-[132px] flex items-center justify-center shadow-inner transition-all ${activeBgPreset.cardClass}`}
              >
                <textarea
                  ref={textareaRef}
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    if (successMsg) setSuccessMsg('');
                  }}
                  rows={3}
                  maxLength={2000}
                  disabled={isSubmitting}
                  placeholder={
                    lang === 'en'
                      ? `Write a styled post, ${currentUser.displayName}...`
                      : `রঙিন ব্যাকগ্রাউন্ডে কিছু লিখুন, ${currentUser.displayName}...`
                  }
                  className="w-full resize-none bg-transparent text-center text-base sm:text-lg font-bold text-white placeholder:text-white/70 focus:outline-none"
                />
              </div>
            ) : (
              <textarea
                ref={textareaRef}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (successMsg) setSuccessMsg('');
                }}
                rows={2}
                maxLength={2000}
                disabled={isSubmitting}
                placeholder={
                  lang === 'en'
                    ? `Share what's new, ${currentUser.displayName}... (#hashtags)`
                    : `নতুন কিছু শেয়ার করুন, ${currentUser.displayName}... (#হ্যাশট্যাগ)`
                }
                className="w-full resize-none bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-[#101D35]/10 dark:border-white/10 rounded-2xl px-3.5 py-2.5 text-sm text-[#101D35] dark:text-white placeholder:text-[#101D35]/45 dark:placeholder:text-[#EAF2FF]/45 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20 transition-colors disabled:opacity-60"
              />
            )}
          </div>
        </div>

        {/* Emoji Picker Panel */}
        {showEmojiPicker && (
          <div className="mt-3 p-2.5 rounded-2xl bg-[#EAF2FF]/75 dark:bg-[#16243F] border border-[#397BDB]/20">
            <div className="flex items-center justify-between mb-1.5 px-1">
              <span className="text-[11px] font-bold text-[#101D35]/75 dark:text-[#EAF2FF]/80">
                {t('ইমোজি যোগ করুন', 'Insert Emoji')}
              </span>
              <button
                type="button"
                onClick={() => setShowEmojiPicker(false)}
                className="text-[11px] font-semibold text-[#397BDB] hover:underline"
              >
                {t('বন্ধ করুন', 'Close')}
              </button>
            </div>
            <div className="grid grid-cols-8 gap-1">
              {SOCIAL_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => insertEmoji(emoji)}
                  className="min-h-[36px] rounded-xl text-lg hover:bg-white dark:hover:bg-[#0F1A2E] transition-transform active:scale-90 flex items-center justify-center"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Background Style Selector (Text Posts Only) */}
        {showBgPicker && !hasMedia && (
          <div className="mt-3 p-2.5 rounded-2xl bg-[#EAF2FF]/75 dark:bg-[#16243F] border border-[#397BDB]/20">
            <p className="text-[11px] font-bold text-[#101D35]/75 dark:text-[#EAF2FF]/80 mb-2 px-1">
              {t('পোস্ট ব্যাকগ্রাউন্ড বেছে নিন:', 'Choose Post Background:')}
            </p>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 px-1">
              {POST_BACKGROUND_PRESETS.map((preset) => {
                const selected = backgroundStyle === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setBackgroundStyle(preset.id)}
                    title={lang === 'en' ? preset.labelEn : preset.labelBn}
                    aria-label={lang === 'en' ? preset.labelEn : preset.labelBn}
                    className={`w-9 h-9 rounded-xl shrink-0 transition-transform ${preset.swatchClass} ${
                      selected
                        ? 'ring-2 ring-offset-2 ring-[#397BDB] dark:ring-offset-[#0F1A2E] scale-105'
                        : 'hover:scale-105'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Photo Preview */}
        {imageURL && (
          <div className="relative mt-3 rounded-2xl overflow-hidden border border-[#101D35]/10 dark:border-white/10 bg-[#EAF2FF]/35 dark:bg-[#16243F]">
            <img
              src={imageURL}
              alt={t('পোস্টের প্রিভিউ ছবি', 'Post preview image')}
              referrerPolicy="no-referrer"
              className="w-full max-h-72 object-cover"
            />
            {!isSubmitting && (
              <button
                type="button"
                onClick={clearImage}
                aria-label={t('ছবি সরান', 'Remove image')}
                className="absolute top-2.5 right-2.5 min-w-[36px] min-h-[36px] rounded-full bg-[#101D35]/80 text-white flex items-center justify-center hover:bg-[#101D35] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Video Preview */}
        {videoFile && videoPreviewUrl && (
          <div className="mt-3 rounded-2xl overflow-hidden border border-[#101D35]/12 dark:border-white/10 bg-[#081020]">
            <div className="relative">
              <video
                src={videoPreviewUrl}
                controls
                playsInline
                className="w-full max-h-72 object-contain bg-black"
              />
              {!isSubmitting && (
                <button
                  type="button"
                  onClick={clearVideo}
                  aria-label={t('ভিডিও সরান', 'Remove video')}
                  className="absolute top-2.5 right-2.5 min-w-[36px] min-h-[36px] rounded-full bg-[#101D35]/85 text-white flex items-center justify-center hover:bg-[#101D35] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="px-3.5 py-2.5 bg-[#101D35] text-[#EAF2FF] flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium">
                {videoFile.name} · {formatFileSize(videoFile.size, lang)}
              </span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[#7BB2FF] font-semibold">
                <input
                  type="checkbox"
                  checked={publishAsReel}
                  onChange={(e) => setPublishAsReel(e.target.checked)}
                  disabled={isSubmitting}
                  className="accent-[#397BDB]"
                />
                <Clapperboard className="w-3.5 h-3.5" />
                <span>{t('Reels-এও দেখান', 'Show in Reels')}</span>
              </label>
            </div>
          </div>
        )}

        {/* Upload Progress Indicator */}
        {isSubmitting && videoFile && (
          <div className="mt-3 p-3 rounded-2xl bg-[#EAF2FF] dark:bg-[#16243F] border border-[#397BDB]/25 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF]">
              <span>
                {t('ভিডিও আপলোড হচ্ছে...', 'Uploading video...')} {num(uploadProgress)}%
              </span>
              <button
                type="button"
                onClick={cancelUpload}
                className="text-red-600 dark:text-red-400 hover:underline font-bold"
              >
                {t('বাতিল', 'Cancel')}
              </button>
            </div>
            <div className="w-full h-2 rounded-full bg-white/80 dark:bg-[#081020] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#397BDB] to-[#5B9AF2] transition-all duration-200"
                style={{ width: `${Math.max(4, uploadProgress)}%` }}
              />
            </div>
          </div>
        )}

        {showSamplePicker && !hasMedia && (
          <div className="mt-3 p-3 bg-[#EAF2FF]/70 dark:bg-[#16243F] border border-[#397BDB]/20 rounded-2xl">
            <p className="text-xs font-medium text-[#101D35] dark:text-[#EAF2FF] mb-2">
              {t('অথবা নমুনা ছবি বেছে নিন:', 'Or choose a sample image:')}
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {SAMPLE_POST_IMAGES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setImageURL(item.url);
                    setShowSamplePicker(false);
                  }}
                  className="group relative rounded-xl overflow-hidden border border-[#397BDB]/25 text-left bg-white dark:bg-[#0F1A2E] hover:border-[#397BDB] transition-colors"
                >
                  <img
                    src={item.url}
                    alt={item.label}
                    referrerPolicy="no-referrer"
                    className="w-full h-20 object-cover"
                  />
                  <span className="block px-2.5 py-1.5 text-xs font-medium text-[#101D35] dark:text-[#EAF2FF] truncate">
                    {item.label}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {successMsg && (
          <div className="mt-3 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {error && (
          <div className="mt-3 p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-medium leading-relaxed flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="mt-3 pt-2.5 border-t border-[#101D35]/8 dark:border-white/8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="grid grid-cols-5 sm:flex items-center gap-1.5 w-full sm:w-auto">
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
              className="inline-flex items-center justify-center gap-1 px-1.5 sm:px-2.5 min-h-[44px] min-w-0 rounded-xl text-[11px] sm:text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF] bg-[#EAF2FF]/80 dark:bg-[#16243F] hover:bg-[#EAF2FF] dark:hover:bg-[#1E2F52] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <ImagePlus className="w-4 h-4 text-[#397BDB] shrink-0" />
              <span className="hidden xs:inline sm:inline truncate">{t('ছবি', 'Photo')}</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setCameraOpen(true)}
              className="inline-flex items-center justify-center gap-1 px-1.5 sm:px-2.5 min-h-[44px] min-w-0 rounded-xl text-[11px] sm:text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF] bg-[#EAF2FF]/80 dark:bg-[#16243F] hover:bg-[#EAF2FF] dark:hover:bg-[#1E2F52] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Camera className="w-4 h-4 text-[#397BDB] shrink-0" />
              <span className="hidden xs:inline sm:inline truncate">{t('ক্যামেরা', 'Camera')}</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => videoInputRef.current?.click()}
              title={
                cloudinaryReady === false
                  ? t('Cloudinary Secrets প্রয়োজন', 'Requires Cloudinary Secrets')
                  : undefined
              }
              className="inline-flex items-center justify-center gap-1 px-1.5 sm:px-2.5 min-h-[44px] min-w-0 rounded-xl text-[11px] sm:text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF] bg-[#EAF2FF]/80 dark:bg-[#16243F] hover:bg-[#EAF2FF] dark:hover:bg-[#1E2F52] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Film className="w-4 h-4 text-[#397BDB] shrink-0" />
              <span className="hidden xs:inline sm:inline truncate">{t('ভিডিও', 'Video')}</span>
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setShowEmojiPicker((prev) => !prev)}
              aria-label={t('ইমোজি', 'Emoji')}
              className={`inline-flex items-center justify-center gap-1 px-1.5 sm:px-2.5 min-h-[44px] min-w-0 rounded-xl text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                showEmojiPicker
                  ? 'bg-[#397BDB] text-white'
                  : 'text-[#101D35] dark:text-[#EAF2FF] bg-[#EAF2FF]/80 dark:bg-[#16243F] hover:bg-[#EAF2FF] dark:hover:bg-[#1E2F52]'
              }`}
            >
              <Smile className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline truncate">{t('ইমোজি', 'Emoji')}</span>
            </button>
            {!hasMedia ? (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowBgPicker((prev) => !prev)}
                aria-label={t('ব্যাকগ্রাউন্ড', 'Background')}
                className={`inline-flex items-center justify-center gap-1 px-1.5 sm:px-2.5 min-h-[44px] min-w-0 rounded-xl text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap ${
                  showBgPicker || backgroundStyle !== 'none'
                    ? 'bg-[#397BDB] text-white'
                    : 'text-[#101D35]/75 dark:text-[#EAF2FF]/80 bg-[#EAF2FF]/60 dark:bg-[#16243F]/80 hover:bg-[#EAF2FF] dark:hover:bg-[#1E2F52]'
                }`}
              >
                <Palette className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline truncate">{t('রঙ', 'Theme')}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowSamplePicker((prev) => !prev)}
                className="inline-flex items-center justify-center px-1.5 sm:px-2.5 min-h-[44px] min-w-0 rounded-xl text-[11px] sm:text-xs font-semibold text-[#101D35]/70 dark:text-[#EAF2FF]/75 bg-[#EAF2FF]/45 dark:bg-[#16243F]/70 hover:bg-[#EAF2FF]/70 transition-colors whitespace-nowrap"
              >
                <span className="truncate">{t('নমুনা', 'Sample')}</span>
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={isSubmitting || (!text.trim() && !hasMedia)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#397BDB] to-[#2764BF] hover:from-[#2F6EC9] hover:to-[#1F54A8] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 shadow-xs shadow-[#397BDB]/20 active:scale-[0.98]"
          >
            <Send className="w-4 h-4" />
            {isSubmitting ? t('পোস্ট হচ্ছে...', 'Posting...') : t('পোস্ট করুন', 'Post')}
          </button>
        </div>
      </form>
      <CameraCaptureModal
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCaptureFile={(file) => void handleCameraPhoto(file)}
      />
    </>
  );
};
