import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  Eye,
  Film,
  ImagePlus,
  Pause,
  Play,
  Plus,
  Send,
  Smile,
  Sparkles,
  Trash2,
  Type,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  createPost,
  createStory,
  deleteStory,
  markStoryViewed,
  reactToStory,
  subscribeStoryViews,
} from '../services/brothersApi';
import type {
  PostBackgroundStyle,
  StoryItem,
  StoryMediaType,
  StoryViewEntry,
  UserPublic,
} from '../types';
import { fetchMediaHostingStatus, uploadMediaToCloudinary } from '../utils/cloudinaryUpload';
import { useAppPreferences } from '../utils/i18n';
import { compressImageFile } from '../utils/image';
import { formatFileSize, validateImageFile, validateVideoFile } from '../utils/media';
import {
  getPostBackgroundPreset,
  POST_BACKGROUND_PRESETS,
  SOCIAL_EMOJIS,
  STORY_REACTIONS,
} from '../utils/postStyles';
import { Avatar } from './Avatar';
import { CameraCaptureModal } from './CameraCaptureModal';

interface StoriesBarProps {
  currentUser: UserPublic;
  stories: StoryItem[];
  allUsersMap: Map<string, UserPublic>;
  friendIds: Set<string>;
  followingIds: Set<string>;
  isAdmin?: boolean;
  initialOpenStoryId?: string | null;
  onClearInitialStory?: () => void;
  externalCreateTrigger?: {
    key: number;
    target: 'story' | 'post';
    mode?: StoryMediaType;
  } | null;
  onAuthorClick: (userId: string) => void;
}

interface AuthorStoryGroup {
  authorId: string;
  authorName: string;
  authorPhoto: string;
  items: StoryItem[];
  hasUnseen: boolean;
}

const SEEN_STORIES_KEY = 'brothers_seen_stories_v2';
const STORY_IMAGE_DURATION_MS = 6500;

function readSeenStoryIds(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(SEEN_STORIES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((id): id is string => typeof id === 'string'));
    }
  } catch {
    // Ignore storage failures
  }
  return new Set();
}

function persistSeenStoryIds(ids: Set<string>) {
  try {
    if (typeof localStorage === 'undefined') return;
    const recent = Array.from(ids).slice(-250);
    localStorage.setItem(SEEN_STORIES_KEY, JSON.stringify(recent));
  } catch {
    // Ignore storage failures
  }
}

export const StoriesBar: React.FC<StoriesBarProps> = ({
  currentUser,
  stories,
  allUsersMap,
  friendIds,
  followingIds,
  isAdmin = false,
  initialOpenStoryId,
  onClearInitialStory,
  externalCreateTrigger,
  onAuthorClick,
}) => {
  const { t, lang, relTime, num } = useAppPreferences();
  const [seenIds, setSeenIds] = useState<Set<string>>(() => readSeenStoryIds());
  const [viewerGroupIdx, setViewerGroupIdx] = useState<number | null>(null);
  const [viewerItemIdx, setViewerItemIdx] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [reactionBusy, setReactionBusy] = useState(false);
  const [confirmDeleteStory, setConfirmDeleteStory] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [viewerError, setViewerError] = useState('');

  // Viewers drawer (owner only)
  const [showViewersSheet, setShowViewersSheet] = useState(false);
  const [viewersList, setViewersList] = useState<StoryViewEntry[]>([]);

  // Create Story / Post Modal state
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createTarget, setCreateTarget] = useState<'story' | 'post'>('story');
  const [storyMode, setStoryMode] = useState<StoryMediaType>('image');
  const [storyCaption, setStoryCaption] = useState('');
  const [storyBg, setStoryBg] = useState<PostBackgroundStyle>('navy-royal');
  const [storyImageURL, setStoryImageURL] = useState('');
  const [storyVideoFile, setStoryVideoFile] = useState<File | null>(null);
  const [storyVideoPreview, setStoryVideoPreview] = useState('');
  const [publishAsReel, setPublishAsReel] = useState(true);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [creatingStory, setCreatingStory] = useState(false);
  const [createError, setCreateError] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [ownPhotoError, setOwnPhotoError] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const captionInputRef = useRef<HTMLTextAreaElement>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const storyGroups = useMemo<AuthorStoryGroup[]>(() => {
    const grouped = new Map<string, StoryItem[]>();

    for (const s of stories) {
      const list = grouped.get(s.authorId) || [];
      if (list.length < 8) {
        list.push(s);
        grouped.set(s.authorId, list);
      }
    }

    const list: AuthorStoryGroup[] = [];
    for (const [authorId, items] of grouped.entries()) {
      const orderedItems = [...items].sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return ta - tb;
      });
      const prof = allUsersMap.get(authorId);
      const authorName = prof?.displayName || orderedItems[0].authorName;
      const authorPhoto = prof?.photoURL ?? orderedItems[0].authorPhoto;
      const hasUnseen = orderedItems.some((item) => !seenIds.has(item.id));
      list.push({ authorId, authorName, authorPhoto, items: orderedItems, hasUnseen });
    }

    list.sort((a, b) => {
      if (a.authorId === currentUser.uid) return -1;
      if (b.authorId === currentUser.uid) return 1;
      const aFriend = friendIds.has(a.authorId) || followingIds.has(a.authorId) ? 1 : 0;
      const bFriend = friendIds.has(b.authorId) || followingIds.has(b.authorId) ? 1 : 0;
      if (aFriend !== bFriend) return bFriend - aFriend;
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      const ta = a.items[a.items.length - 1]?.createdAt?.toMillis?.() ?? 0;
      const tb = b.items[b.items.length - 1]?.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });

    return list.slice(0, 24);
  }, [stories, allUsersMap, friendIds, followingIds, currentUser.uid, seenIds]);

  const activeGroup =
    viewerGroupIdx !== null && viewerGroupIdx >= 0 && viewerGroupIdx < storyGroups.length
      ? storyGroups[viewerGroupIdx]
      : null;
  const activeStory =
    activeGroup && viewerItemIdx >= 0 && viewerItemIdx < activeGroup.items.length
      ? activeGroup.items[viewerItemIdx]
      : null;

  // Handle deep-link to a specific story from notifications
  useEffect(() => {
    if (!initialOpenStoryId || storyGroups.length === 0) return;
    for (let gIdx = 0; gIdx < storyGroups.length; gIdx += 1) {
      const iIdx = storyGroups[gIdx].items.findIndex((item) => item.id === initialOpenStoryId);
      if (iIdx !== -1) {
        setViewerGroupIdx(gIdx);
        setViewerItemIdx(iIdx);
        setIsPaused(false);
        setProgressPct(0);
        onClearInitialStory?.();
        return;
      }
    }
  }, [initialOpenStoryId, storyGroups, onClearInitialStory]);

  useEffect(() => {
    setOwnPhotoError(false);
  }, [currentUser.photoURL]);

  useEffect(() => {
    if (!externalCreateTrigger?.key) return;
    if (storyVideoPreview) URL.revokeObjectURL(storyVideoPreview);
    const nextMode = externalCreateTrigger.mode || 'image';
    setCreateTarget(externalCreateTrigger.target);
    setStoryMode(nextMode);
    setStoryCaption('');
    setStoryBg(
      externalCreateTrigger.target === 'post' && nextMode === 'text' ? 'none' : 'navy-royal'
    );
    setStoryImageURL('');
    setStoryVideoFile(null);
    setStoryVideoPreview('');
    setPublishAsReel(true);
    setShowEmojiPicker(false);
    setUploadProgress(0);
    setCreateError('');
    setCreateModalOpen(true);
  }, [externalCreateTrigger?.key]);

  useEffect(() => {
    return () => {
      if (storyVideoPreview) URL.revokeObjectURL(storyVideoPreview);
    };
  }, [storyVideoPreview]);

  // Mark story viewed in localStorage and Firestore
  useEffect(() => {
    if (!activeStory) return;
    setConfirmDeleteStory(false);
    setViewerError('');
    setShowViewersSheet(false);
    setProgressPct(0);

    if (!seenIds.has(activeStory.id)) {
      const next = new Set(seenIds);
      next.add(activeStory.id);
      setSeenIds(next);
      persistSeenStoryIds(next);
    }

    if (activeStory.authorId !== currentUser.uid) {
      void markStoryViewed(activeStory, currentUser);
    }
  }, [activeStory?.id, activeStory?.authorId, currentUser, seenIds]);

  // Subscribe to story viewers only when story owner explicitly opens viewers sheet
  useEffect(() => {
    if (!showViewersSheet || !activeStory || activeStory.authorId !== currentUser.uid) {
      setViewersList([]);
      return;
    }
    const unsub = subscribeStoryViews(activeStory.id, setViewersList);
    return () => unsub();
  }, [showViewersSheet, activeStory?.id, activeStory?.authorId, currentUser.uid]);

  const goNextStory = () => {
    if (!activeGroup || viewerGroupIdx === null) return;
    if (viewerItemIdx + 1 < activeGroup.items.length) {
      setViewerItemIdx((prev) => prev + 1);
      setProgressPct(0);
      return;
    }
    if (viewerGroupIdx + 1 < storyGroups.length) {
      setViewerGroupIdx((prev) => (prev !== null ? prev + 1 : null));
      setViewerItemIdx(0);
      setProgressPct(0);
      return;
    }
    setViewerGroupIdx(null);
  };

  const goPrevStory = () => {
    if (!activeGroup || viewerGroupIdx === null) return;
    if (viewerItemIdx > 0) {
      setViewerItemIdx((prev) => prev - 1);
      setProgressPct(0);
      return;
    }
    if (viewerGroupIdx > 0) {
      const prevGroup = storyGroups[viewerGroupIdx - 1];
      setViewerGroupIdx(viewerGroupIdx - 1);
      setViewerItemIdx(Math.max(0, prevGroup.items.length - 1));
      setProgressPct(0);
    }
  };

  // Auto-advance timer for image and text stories (videos auto-advance onEnded)
  useEffect(() => {
    if (!activeStory || isPaused || showViewersSheet || confirmDeleteStory) return;
    if (activeStory.mediaType === 'video') return;

    const tickMs = 80;
    const step = (tickMs / STORY_IMAGE_DURATION_MS) * 100;
    const timer = window.setInterval(() => {
      setProgressPct((prev) => {
        if (prev + step >= 100) {
          goNextStory();
          return 0;
        }
        return prev + step;
      });
    }, tickMs);

    return () => window.clearInterval(timer);
  });

  const openStoryGroup = (idx: number) => {
    const group = storyGroups[idx];
    const firstUnseen = group?.items.findIndex((item) => !seenIds.has(item.id)) ?? -1;
    setViewerGroupIdx(idx);
    setViewerItemIdx(firstUnseen >= 0 ? firstUnseen : 0);
    setIsPaused(false);
    setProgressPct(0);
  };

  const handleStoryReaction = async (emoji: string) => {
    if (!activeStory || reactionBusy) return;
    const currentReaction = activeStory.reactions?.[currentUser.uid] ?? null;
    const nextReaction = currentReaction === emoji ? null : emoji;
    setReactionBusy(true);
    setViewerError('');
    try {
      await reactToStory(activeStory, currentUser, nextReaction);
    } catch (err) {
      setViewerError(
        err instanceof Error
          ? err.message
          : t('রিঅ্যাকশন পাঠানো যায়নি।', 'Failed to send reaction.')
      );
    } finally {
      setReactionBusy(false);
    }
  };

  const handleDeleteActiveStory = async () => {
    if (!activeStory || deleteBusy) return;
    setDeleteBusy(true);
    setViewerError('');
    try {
      await deleteStory(activeStory);
      setConfirmDeleteStory(false);
      setViewerGroupIdx(null);
    } catch (err) {
      setViewerError(
        err instanceof Error
          ? err.message
          : t('স্টোরি মুছে ফেলা যায়নি।', 'Could not delete story.')
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  // --- Create Story / Post Handlers ---
  const resetCreateForm = () => {
    if (storyVideoPreview) URL.revokeObjectURL(storyVideoPreview);
    setCreateTarget('story');
    setStoryMode('image');
    setStoryCaption('');
    setStoryBg('navy-royal');
    setStoryImageURL('');
    setStoryVideoFile(null);
    setStoryVideoPreview('');
    setPublishAsReel(true);
    setShowEmojiPicker(false);
    setUploadProgress(0);
    setCreateError('');
  };

  const openCreateModal = () => {
    resetCreateForm();
    setCreateModalOpen(true);
  };

  const insertCaptionEmoji = (emoji: string) => {
    const maxLen = createTarget === 'post' ? 2000 : 300;
    const el = captionInputRef.current;
    if (!el) {
      setStoryCaption((prev) => `${prev}${emoji}`.slice(0, maxLen));
      return;
    }
    const start = el.selectionStart ?? storyCaption.length;
    const end = el.selectionEnd ?? storyCaption.length;
    const nextValue = `${storyCaption.slice(0, start)}${emoji}${storyCaption.slice(end)}`.slice(0, maxLen);
    setStoryCaption(nextValue);
    window.requestAnimationFrame(() => {
      el.focus();
      const nextCursor = Math.min(nextValue.length, start + emoji.length);
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleStoryImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCreateError('');
    try {
      validateImageFile(file);
      const compressed = await compressImageFile(file, 1080, 340000);
      setStoryImageURL(compressed);
      setStoryMode('image');
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : t('ছবি যুক্ত করা যায়নি।', 'Failed to process image.')
      );
    } finally {
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  };

  const handleCameraStoryCapture = async (file: File) => {
    setCreateError('');
    try {
      validateImageFile(file);
      const compressed = await compressImageFile(file, 1080, 340000);
      setStoryImageURL(compressed);
      setStoryMode('image');
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : t('ক্যামেরা ছবি যুক্ত করা যায়নি।', 'Failed to process photo.')
      );
    }
  };

  const handleStoryVideoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCreateError('');
    try {
      validateVideoFile(file, lang);
      const status = await fetchMediaHostingStatus(true);
      if (!status.cloudinaryConfigured) {
        setCreateError(
          t(
            'ভিডিও স্টোরি আপলোডের জন্য সার্ভার Secrets-এ Cloudinary কনফিগার করুন।',
            'Cloudinary Secrets are required on the server to upload video stories.'
          )
        );
        return;
      }
      if (storyVideoPreview) URL.revokeObjectURL(storyVideoPreview);
      setStoryVideoFile(file);
      setStoryVideoPreview(URL.createObjectURL(file));
      setStoryMode('video');
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : t('ভিডিও নির্বাচন করা যায়নি।', 'Could not select video.')
      );
    } finally {
      if (videoInputRef.current) videoInputRef.current.value = '';
    }
  };

  const handlePublishStory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingStory) return;
    setCreateError('');

    const isPost = createTarget === 'post';

    if (storyMode === 'image' && !storyImageURL) {
      setCreateError(
        isPost
          ? t('পোস্টের জন্য একটি ছবি নির্বাচন করুন।', 'Please select a photo for your post.')
          : t('স্টোরির জন্য একটি ছবি নির্বাচন করুন।', 'Please select a photo for your story.')
      );
      return;
    }
    if (storyMode === 'video' && !storyVideoFile) {
      setCreateError(
        isPost
          ? t('পোস্টের জন্য একটি ভিডিও নির্বাচন করুন।', 'Please select a video for your post.')
          : t('স্টোরির জন্য একটি ভিডিও নির্বাচন করুন।', 'Please select a video for your story.')
      );
      return;
    }
    if (storyMode === 'text' && !storyCaption.trim()) {
      setCreateError(
        isPost
          ? t('পোস্ট করার জন্য কিছু লিখুন।', 'Write something for your post.')
          : t('টেক্সট স্টোরির জন্য কিছু লিখুন।', 'Write something for your text story.')
      );
      return;
    }

    setCreatingStory(true);
    setUploadProgress(0);

    try {
      if (isPost) {
        if (storyMode === 'video' && storyVideoFile) {
          const controller = new AbortController();
          uploadAbortRef.current = controller;
          const uploaded = await uploadMediaToCloudinary({
            file: storyVideoFile,
            mediaKind: 'video',
            purpose: publishAsReel ? 'reel' : 'post',
            onProgress: setUploadProgress,
            signal: controller.signal,
          });
          await createPost(currentUser, storyCaption, '', {
            videoURL: uploaded.url,
            videoThumbURL: uploaded.thumbURL,
            isReel: publishAsReel,
          });
        } else if (storyMode === 'image') {
          await createPost(currentUser, storyCaption, storyImageURL, {
            backgroundStyle: 'none',
          });
        } else {
          await createPost(currentUser, storyCaption, '', {
            backgroundStyle: storyBg,
          });
        }
      } else if (storyMode === 'video' && storyVideoFile) {
        const controller = new AbortController();
        uploadAbortRef.current = controller;
        const uploaded = await uploadMediaToCloudinary({
          file: storyVideoFile,
          mediaKind: 'video',
          purpose: 'reel',
          onProgress: setUploadProgress,
          signal: controller.signal,
        });
        await createStory(currentUser, {
          mediaType: 'video',
          mediaURL: uploaded.url,
          videoThumbURL: uploaded.thumbURL,
          caption: storyCaption,
        });
      } else if (storyMode === 'image') {
        await createStory(currentUser, {
          mediaType: 'image',
          mediaURL: storyImageURL,
          caption: storyCaption,
        });
      } else {
        await createStory(currentUser, {
          mediaType: 'text',
          caption: storyCaption,
          backgroundStyle: storyBg,
        });
      }

      setCreateModalOpen(false);
      resetCreateForm();
    } catch (err) {
      setCreateError(
        err instanceof Error && err.message
          ? err.message
          : isPost
          ? t('পোস্ট প্রকাশ করা যায়নি।', 'Could not publish post.')
          : t('স্টোরি প্রকাশ করা যায়নি।', 'Could not publish story.')
      );
    } finally {
      uploadAbortRef.current = null;
      setCreatingStory(false);
      setUploadProgress(0);
    }
  };

  const myReaction = activeStory?.reactions?.[currentUser.uid] ?? null;
  const canDeleteActive = Boolean(
    activeStory && (activeStory.authorId === currentUser.uid || isAdmin)
  );
  const activeBgPreset = getPostBackgroundPreset(activeStory?.backgroundStyle);
  const createTextPreset = getPostBackgroundPreset(storyBg);

  return (
    <>
      <section
        aria-label={t('স্টোরিজ', 'Stories')}
        className="brothers-surface rounded-none sm:rounded-2xl border-x-0 sm:border-x py-3 px-3 sm:px-3.5"
      >
        <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-0.5">
          {/* First Card: Create Story (Facebook-style Portrait Card) */}
          <button
            type="button"
            onClick={openCreateModal}
            className="group relative w-[104px] h-[168px] sm:w-[112px] sm:h-[180px] rounded-2xl overflow-hidden border border-[#101D35]/12 dark:border-white/12 bg-white dark:bg-[#16243F] flex flex-col shrink-0 shadow-xs active:scale-[0.97] transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#397BDB]"
          >
            <div className="relative h-[64%] w-full overflow-hidden bg-gradient-to-br from-[#397BDB] to-[#101D35] flex items-center justify-center">
              {currentUser.photoURL && !ownPhotoError ? (
                <img
                  src={currentUser.photoURL}
                  alt={currentUser.displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setOwnPhotoError(true)}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
              ) : (
                <span className="font-display text-2xl font-black text-white select-none">
                  {(currentUser.displayName?.trim()?.[0] || 'B').toUpperCase()}
                </span>
              )}
            </div>

            <span
              aria-hidden="true"
              className="absolute left-1/2 top-[64%] -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#397BDB] group-hover:bg-[#2F6AC2] text-white border-[3px] border-white dark:border-[#16243F] flex items-center justify-center shadow-md z-10 transition-colors"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
            </span>

            <div className="flex-1 w-full flex items-end justify-center pb-2.5 px-1.5 bg-white dark:bg-[#16243F]">
              <span className="text-[11px] font-bold text-[#101D35] dark:text-white leading-tight text-center line-clamp-2">
                {t('স্টোরি তৈরি', 'Create story')}
              </span>
            </div>
          </button>

          {storyGroups.map((group, idx) => {
            const previewItem = group.items[group.items.length - 1];
            const cardPreset = getPostBackgroundPreset(previewItem?.backgroundStyle);
            return (
              <motion.button
                key={group.authorId}
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => openStoryGroup(idx)}
                className="group relative w-[104px] h-[168px] sm:w-[112px] sm:h-[180px] rounded-2xl overflow-hidden shrink-0 border border-[#101D35]/10 dark:border-white/12 shadow-xs bg-[#101D35] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#397BDB]"
              >
                {/* Story Preview Media */}
                {previewItem?.mediaType === 'image' && previewItem.mediaURL ? (
                  <img
                    src={previewItem.mediaURL}
                    alt={group.authorName}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : previewItem?.mediaType === 'video' ? (
                  previewItem.videoThumbURL ? (
                    <img
                      src={previewItem.videoThumbURL}
                      alt={group.authorName}
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-[#101D35] via-[#1C3561] to-[#397BDB] flex items-center justify-center">
                      <Film className="w-7 h-7 text-white/75" />
                    </div>
                  )
                ) : (
                  <div
                    className={`absolute inset-0 flex items-center justify-center p-2.5 text-center ${
                      cardPreset.cardClass || 'bg-gradient-to-br from-[#101D35] to-[#397BDB]'
                    }`}
                  >
                    <p className="text-[11px] font-bold text-white line-clamp-4 leading-snug break-words">
                      {previewItem?.caption}
                    </p>
                  </div>
                )}

                {/* Measured Contrast Scrim */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-black/25 pointer-events-none"
                />

                {/* Top-left Author Avatar Ring */}
                <div
                  className={`absolute top-2.5 left-2.5 rounded-full p-[2px] ${
                    group.hasUnseen
                      ? 'bg-[#397BDB] ring-2 ring-[#397BDB]/40'
                      : 'bg-white/55 dark:bg-white/35'
                  }`}
                >
                  <Avatar src={group.authorPhoto} name={group.authorName} size="sm" />
                </div>

                {/* Top-right Video Indicator */}
                {previewItem?.mediaType === 'video' && (
                  <span
                    aria-hidden="true"
                    className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-black/50 text-white flex items-center justify-center backdrop-blur-xs"
                  >
                    <Play className="w-3 h-3 fill-current" />
                  </span>
                )}

                {/* Bottom-left Author Name */}
                <span className="absolute bottom-2.5 inset-x-2.5 text-[11px] font-bold text-white leading-tight line-clamp-2 text-left drop-shadow-xs">
                  {group.authorId === currentUser.uid
                    ? t('আপনার স্টোরি', 'Your Story')
                    : group.authorName}
                </span>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Create Story Modal */}
      <AnimatePresence>
        {createModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#081020]/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={t('নতুন স্টোরি তৈরি', 'Create Story')}
          >
            <motion.form
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onSubmit={handlePublishStory}
              className="w-full max-w-md rounded-3xl brothers-surface overflow-hidden shadow-2xl"
            >
              <div className="px-4 py-3.5 border-b border-[#101D35]/10 dark:border-white/10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-[#101D35] dark:text-white">
                    {createTarget === 'post'
                      ? t('নতুন ফিড পোস্ট তৈরি করুন', 'Create a Feed Post')
                      : t('নতুন স্টোরি তৈরি করুন', 'Create a 24h Story')}
                  </h3>
                  <p className="text-[11px] text-[#101D35]/60 dark:text-[#EAF2FF]/65 flex items-center gap-1 mt-0.5">
                    {createTarget === 'post' ? (
                      <>
                        <Sparkles className="w-3 h-3 text-[#397BDB]" />
                        <span>{t('হোম ফিডে ছবি, ভিডিও বা লেখা প্রকাশ করুন', 'Publish a photo, video, or text post to Home Feed')}</span>
                      </>
                    ) : (
                      <>
                        <Clock className="w-3 h-3 text-[#397BDB]" />
                        <span>{t('২৪ ঘণ্টা পর স্বয়ংক্রিয়ভাবে মুছে যাবে', 'Expires automatically after 24 hours')}</span>
                      </>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={creatingStory}
                  onClick={() => setCreateModalOpen(false)}
                  aria-label={t('বন্ধ করুন', 'Close')}
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[#EAF2FF]/70 dark:bg-[#16243F] text-[#101D35] dark:text-white flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3.5 max-h-[80dvh] overflow-y-auto">
                {/* Destination Switcher: 24h Story vs Feed Post */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#101D35]/6 dark:bg-[#081020]/70">
                  <button
                    type="button"
                    disabled={creatingStory}
                    onClick={() => {
                      setCreateTarget('story');
                      setCreateError('');
                    }}
                    className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      createTarget === 'story'
                        ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                        : 'text-[#101D35]/70 dark:text-[#EAF2FF]/75 hover:text-[#397BDB]'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    <span>{t('২৪ ঘণ্টার স্টোরি', '24h Story')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={creatingStory}
                    onClick={() => {
                      setCreateTarget('post');
                      setCreateError('');
                    }}
                    className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                      createTarget === 'post'
                        ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                        : 'text-[#101D35]/70 dark:text-[#EAF2FF]/75 hover:text-[#397BDB]'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{t('ফিড পোস্ট', 'Feed Post')}</span>
                  </button>
                </div>

                {/* Mode Tabs */}
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#EAF2FF]/75 dark:bg-[#16243F]">
                  {(
                    [
                      { id: 'image', icon: ImagePlus, label: t('ছবি', 'Photo') },
                      { id: 'video', icon: Film, label: t('ভিডিও', 'Video') },
                      { id: 'text', icon: Type, label: t('টেক্সট', 'Text') },
                    ] as const
                  ).map((mode) => {
                    const Icon = mode.icon;
                    const active = storyMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        disabled={creatingStory}
                        onClick={() => {
                          setStoryMode(mode.id);
                          setCreateError('');
                        }}
                        className={`min-h-[40px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                          active
                            ? 'bg-white dark:bg-[#0F1A2E] text-[#397BDB] shadow-xs'
                            : 'text-[#101D35]/70 dark:text-[#EAF2FF]/75'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{mode.label}</span>
                      </button>
                    );
                  })}
                </div>

                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleStoryImageSelect}
                  className="hidden"
                />
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/*"
                  onChange={handleStoryVideoSelect}
                  className="hidden"
                />

                {storyMode === 'image' && (
                  <div className="space-y-2.5">
                    {storyImageURL ? (
                      <div className="relative rounded-2xl overflow-hidden border border-[#101D35]/10 dark:border-white/10 bg-[#081020]">
                        <img
                          src={storyImageURL}
                          alt={t('স্টোরি প্রিভিউ', 'Story preview')}
                          className="w-full max-h-64 object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => setStoryImageURL('')}
                          aria-label={t('ছবি সরান', 'Remove photo')}
                          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/65 text-white flex items-center justify-center"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => imageInputRef.current?.click()}
                          className="min-h-[96px] rounded-2xl border-2 border-dashed border-[#397BDB]/35 bg-[#EAF2FF]/50 dark:bg-[#16243F]/75 flex flex-col items-center justify-center gap-1.5 text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF] hover:border-[#397BDB] transition-colors"
                        >
                          <ImagePlus className="w-6 h-6 text-[#397BDB]" />
                          <span>{t('গ্যালারি থেকে ছবি', 'Choose Photo')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCameraOpen(true)}
                          className="min-h-[96px] rounded-2xl border-2 border-dashed border-[#397BDB]/35 bg-[#EAF2FF]/50 dark:bg-[#16243F]/75 flex flex-col items-center justify-center gap-1.5 text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF] hover:border-[#397BDB] transition-colors"
                        >
                          <Camera className="w-6 h-6 text-[#397BDB]" />
                          <span>{t('ক্যামেরা দিয়ে তুলুন', 'Take Photo')}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {storyMode === 'video' && (
                  <div className="space-y-2.5">
                    {storyVideoPreview ? (
                      <div className="rounded-2xl overflow-hidden bg-black border border-[#101D35]/15">
                        <div className="relative">
                          <video
                            src={storyVideoPreview}
                            controls
                            playsInline
                            className="w-full max-h-64 object-contain"
                          />
                          {!creatingStory && (
                            <button
                              type="button"
                              onClick={() => {
                                URL.revokeObjectURL(storyVideoPreview);
                                setStoryVideoFile(null);
                                setStoryVideoPreview('');
                              }}
                              aria-label={t('ভিডিও সরান', 'Remove video')}
                              className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/70 text-white flex items-center justify-center"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                        {createTarget === 'post' && storyVideoFile && (
                          <div className="px-3 py-2 bg-[#101D35] text-[#EAF2FF] flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="truncate font-medium">
                              {storyVideoFile.name} · {formatFileSize(storyVideoFile.size, lang)}
                            </span>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[#7BB2FF] font-semibold">
                              <input
                                type="checkbox"
                                checked={publishAsReel}
                                onChange={(e) => setPublishAsReel(e.target.checked)}
                                disabled={creatingStory}
                                className="accent-[#397BDB]"
                              />
                              <Clapperboard className="w-3.5 h-3.5" />
                              <span>{t('Reels-এও দেখান', 'Show in Reels')}</span>
                            </label>
                          </div>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => videoInputRef.current?.click()}
                        className="w-full min-h-[112px] rounded-2xl border-2 border-dashed border-[#397BDB]/35 bg-[#EAF2FF]/50 dark:bg-[#16243F]/75 flex flex-col items-center justify-center gap-1.5 text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF] hover:border-[#397BDB] transition-colors"
                      >
                        <Film className="w-6 h-6 text-[#397BDB]" />
                        <span>
                          {createTarget === 'post'
                            ? t('পোস্টের জন্য ভিডিও নির্বাচন করুন', 'Select a Video for Post')
                            : t('স্টোরির জন্য ভিডিও নির্বাচন করুন', 'Select a Video for Story')}
                        </span>
                      </button>
                    )}

                    {creatingStory && (
                      <div className="p-2.5 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF]">
                          <span>
                            {t('ভিডিও আপলোড হচ্ছে...', 'Uploading video...')} {num(uploadProgress)}%
                          </span>
                          <button
                            type="button"
                            onClick={() => uploadAbortRef.current?.abort()}
                            className="text-red-600 dark:text-red-400 font-bold"
                          >
                            {t('বাতিল', 'Cancel')}
                          </button>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-white/80 dark:bg-[#081020] overflow-hidden">
                          <div
                            className="h-full bg-[#397BDB] transition-all"
                            style={{ width: `${Math.max(5, uploadProgress)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {storyMode === 'text' && (
                  <div className="space-y-2.5">
                    {(createTarget === 'story' || storyBg !== 'none') && (
                      <div
                        className={`min-h-[150px] rounded-2xl p-5 flex items-center justify-center text-center shadow-inner ${
                          createTextPreset.cardClass || 'bg-gradient-to-br from-[#101D35] to-[#397BDB]'
                        }`}
                      >
                        <p className="text-lg font-bold text-white whitespace-pre-wrap break-words">
                          {storyCaption.trim() ||
                            (createTarget === 'post'
                              ? t('আপনার পোস্ট প্রিভিউ এখানে দেখা যাবে...', 'Your styled post preview...')
                              : t('আপনার স্টোরি টেক্সট এখানে দেখা যাবে...', 'Your story text preview...'))}
                        </p>
                      </div>
                    )}
                    <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                      {POST_BACKGROUND_PRESETS.filter(
                        (p) => createTarget === 'post' || p.id !== 'none'
                      ).map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setStoryBg(preset.id)}
                          aria-label={lang === 'en' ? preset.labelEn : preset.labelBn}
                          className={`w-8 h-8 rounded-xl shrink-0 ${preset.swatchClass} ${
                            storyBg === preset.id
                              ? 'ring-2 ring-offset-2 ring-[#397BDB] dark:ring-offset-[#0F1A2E]'
                              : ''
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <textarea
                    ref={captionInputRef}
                    value={storyCaption}
                    onChange={(e) => setStoryCaption(e.target.value)}
                    rows={createTarget === 'post' ? 3 : 2}
                    maxLength={createTarget === 'post' ? 2000 : 300}
                    disabled={creatingStory}
                    placeholder={
                      createTarget === 'post'
                        ? storyMode === 'text'
                          ? t('আপনার পোস্ট লিখুন... (#হ্যাশট্যাগ)', 'Write your post... (#hashtags)')
                          : t('পোস্টের ক্যাপশন লিখুন (#হ্যাশট্যাগ)...', 'Write a post caption (#hashtags)...')
                        : storyMode === 'text'
                        ? t('স্টোরির মূল বার্তা লিখুন...', 'Write your story message...')
                        : t('ক্যাপশন যোগ করুন (ঐচ্ছিক)...', 'Add a caption (optional)...')
                    }
                    className="w-full resize-none px-3.5 py-2.5 rounded-xl bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-[#101D35]/10 dark:border-white/10 text-sm text-[#101D35] dark:text-white focus:outline-none focus:border-[#397BDB]"
                  />

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={creatingStory}
                      onClick={() => setShowEmojiPicker((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-3 min-h-[34px] rounded-xl text-xs font-semibold transition-colors ${
                        showEmojiPicker
                          ? 'bg-[#397BDB] text-white'
                          : 'bg-[#EAF2FF]/75 dark:bg-[#16243F] text-[#101D35] dark:text-[#EAF2FF]'
                      }`}
                    >
                      <Smile className="w-3.5 h-3.5" />
                      <span>{t('ইমোজি', 'Emoji')}</span>
                    </button>
                    <span className="text-[11px] tabular-nums text-[#101D35]/50 dark:text-[#EAF2FF]/50">
                      {num(storyCaption.length)}/{num(createTarget === 'post' ? 2000 : 300)}
                    </span>
                  </div>

                  {showEmojiPicker && (
                    <div className="p-2 rounded-2xl bg-[#EAF2FF]/75 dark:bg-[#16243F] border border-[#397BDB]/20 grid grid-cols-8 gap-1">
                      {SOCIAL_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => insertCaptionEmoji(emoji)}
                          className="min-h-[34px] rounded-lg text-base hover:bg-white dark:hover:bg-[#0F1A2E] flex items-center justify-center transition-transform active:scale-90"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {createError && (
                  <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-medium flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{createError}</span>
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={creatingStory}
                    onClick={() => setCreateModalOpen(false)}
                    className="px-4 min-h-[42px] rounded-xl border border-[#101D35]/12 dark:border-white/10 text-xs font-semibold text-[#101D35]/75 dark:text-[#EAF2FF]/80"
                  >
                    {t('বাতিল', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={creatingStory}
                    className="px-5 min-h-[42px] rounded-xl bg-gradient-to-r from-[#397BDB] to-[#2764BF] text-white text-xs font-bold shadow-sm disabled:opacity-50"
                  >
                    {creatingStory
                      ? t('প্রকাশ হচ্ছে...', 'Sharing...')
                      : createTarget === 'post'
                      ? t('পোস্ট করুন', 'Publish Post')
                      : t('স্টোরি শেয়ার করুন', 'Share Story')}
                  </button>
                </div>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fullscreen Story Viewer Modal */}
      <AnimatePresence>
        {activeGroup && activeStory && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 bg-[#081020]/95 backdrop-blur-md flex items-center justify-center p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={activeGroup.authorName}
          >
            <div className="relative w-full h-full sm:h-[88dvh] sm:max-w-md sm:rounded-3xl overflow-hidden bg-[#101D35] border-0 sm:border border-white/10 shadow-2xl flex flex-col">
              {/* Top Progress Bars & Header */}
              <div className="absolute top-0 inset-x-0 z-20 pt-[calc(10px+env(safe-area-inset-top,0px))] px-3 bg-gradient-to-b from-[#081020]/88 via-[#081020]/50 to-transparent pb-6">
                <div
                  className="grid gap-1 mb-2.5"
                  style={{ gridTemplateColumns: `repeat(${activeGroup.items.length}, minmax(0, 1fr))` }}
                >
                  {activeGroup.items.map((item, idx) => {
                    const width =
                      idx < viewerItemIdx
                        ? '100%'
                        : idx === viewerItemIdx
                        ? activeStory.mediaType === 'video'
                          ? '100%'
                          : `${Math.min(100, progressPct)}%`
                        : '0%';
                    return (
                      <div key={item.id} className="h-1 rounded-full bg-white/25 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-white transition-[width] duration-75"
                          style={{ width }}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setViewerGroupIdx(null);
                      onAuthorClick(activeGroup.authorId);
                    }}
                    className="flex items-center gap-2.5 min-w-0 text-left"
                  >
                    <Avatar src={activeGroup.authorPhoto} name={activeGroup.authorName} size="sm" />
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-bold text-white truncate">
                        {activeGroup.authorName}
                      </p>
                      <p className="text-[11px] text-[#EAF2FF]/75">{relTime(activeStory.createdAt)}</p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeStory.mediaType !== 'video' && (
                      <button
                        type="button"
                        onClick={() => setIsPaused((prev) => !prev)}
                        aria-label={isPaused ? t('চালু করুন', 'Resume') : t('থামান', 'Pause')}
                        className="min-w-[38px] min-h-[38px] rounded-full bg-black/35 hover:bg-black/55 text-white flex items-center justify-center"
                      >
                        {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                      </button>
                    )}

                    {canDeleteActive && (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteStory((prev) => !prev)}
                        aria-label={t('স্টোরি মুছুন', 'Delete story')}
                        className="min-w-[38px] min-h-[38px] rounded-full bg-black/35 hover:bg-red-600/80 text-white flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setViewerGroupIdx(null)}
                      aria-label={t('বন্ধ করুন', 'Close')}
                      className="min-w-[38px] min-h-[38px] rounded-full bg-black/35 hover:bg-black/55 text-white flex items-center justify-center"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {confirmDeleteStory && (
                  <div className="mt-2.5 p-2.5 rounded-xl bg-[#081020]/95 border border-red-500/40 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white">
                      {t('এই স্টোরিটি মুছে ফেলবেন?', 'Delete this story?')}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={deleteBusy}
                        onClick={() => void handleDeleteActiveStory()}
                        className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold"
                      >
                        {deleteBusy ? t('মুছছে...', 'Deleting...') : t('মুছুন', 'Delete')}
                      </button>
                      <button
                        type="button"
                        disabled={deleteBusy}
                        onClick={() => setConfirmDeleteStory(false)}
                        className="px-2.5 py-1.5 rounded-lg bg-white/15 text-white text-xs"
                      >
                        {t('বাতিল', 'Cancel')}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Media / Styled Text Body */}
              <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
                {activeStory.mediaType === 'video' && activeStory.mediaURL ? (
                  <video
                    key={activeStory.id}
                    src={activeStory.mediaURL}
                    poster={activeStory.videoThumbURL || undefined}
                    autoPlay
                    playsInline
                    controls
                    onEnded={goNextStory}
                    className="w-full h-full object-contain"
                  />
                ) : activeStory.mediaType === 'text' ? (
                  <div
                    className={`w-full h-full flex items-center justify-center p-8 text-center ${
                      activeBgPreset.cardClass || 'bg-gradient-to-br from-[#101D35] to-[#397BDB]'
                    }`}
                  >
                    <p className="text-xl sm:text-2xl font-bold text-white leading-relaxed whitespace-pre-wrap break-words">
                      {activeStory.caption}
                    </p>
                  </div>
                ) : (
                  <img
                    key={activeStory.id}
                    src={activeStory.mediaURL}
                    alt={activeGroup.authorName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                )}

                {/* Left / Right Nav Controls */}
                <button
                  type="button"
                  onClick={goPrevStory}
                  aria-label={t('আগের স্টোরি', 'Previous story')}
                  className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/40 hover:bg-black/65 text-white items-center justify-center"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={goNextStory}
                  aria-label={t('পরবর্তী স্টোরি', 'Next story')}
                  className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/40 hover:bg-black/65 text-white items-center justify-center"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </div>

              {/* Bottom Caption, Reactions & Viewer Count */}
              <div className="z-20 px-4 pt-3.5 pb-[calc(14px+env(safe-area-inset-bottom,0px))] bg-gradient-to-t from-[#081020] via-[#081020]/95 to-transparent space-y-2.5">
                {activeStory.mediaType !== 'text' && activeStory.caption && (
                  <p className="text-xs sm:text-sm text-[#EAF2FF] line-clamp-3 leading-relaxed">
                    {activeStory.caption}
                  </p>
                )}

                {viewerError && (
                  <p className="text-xs text-red-300 font-medium">{viewerError}</p>
                )}

                {/* Quick Emoji Reaction Strip */}
                <div className="flex items-center justify-between gap-1.5 bg-white/10 rounded-2xl p-1.5">
                  {STORY_REACTIONS.map((emoji) => {
                    const selected = myReaction === emoji;
                    return (
                      <button
                        key={emoji}
                        type="button"
                        disabled={reactionBusy}
                        onClick={() => void handleStoryReaction(emoji)}
                        className={`flex-1 min-h-[38px] rounded-xl text-lg flex items-center justify-center transition-transform hover:scale-110 ${
                          selected ? 'bg-[#397BDB] ring-2 ring-white/80 scale-105' : 'hover:bg-white/10'
                        }`}
                      >
                        {emoji}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={goPrevStory}
                      className="sm:hidden min-w-[38px] min-h-[38px] rounded-xl bg-white/10 text-white flex items-center justify-center"
                      aria-label={t('আগেরটি', 'Previous')}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={goNextStory}
                      className="sm:hidden min-w-[38px] min-h-[38px] rounded-xl bg-white/10 text-white flex items-center justify-center"
                      aria-label={t('পরবর্তীটি', 'Next')}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setViewerGroupIdx(null);
                        onAuthorClick(activeGroup.authorId);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
                    >
                      <UserIcon className="w-3.5 h-3.5" />
                      <span>{t('প্রোফাইল', 'Profile')}</span>
                    </button>
                  </div>

                  {activeStory.authorId === currentUser.uid ? (
                    <button
                      type="button"
                      onClick={() => setShowViewersSheet(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl bg-[#397BDB] hover:bg-[#2F6EC9] text-white text-xs font-bold transition-colors tabular-nums"
                    >
                      <Eye className="w-4 h-4" />
                      <span>
                        {num(activeStory.viewsCount || 0)} {t('দর্শক', 'Viewers')}
                      </span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-white/10 text-[#EAF2FF] text-xs font-semibold tabular-nums">
                      <Eye className="w-3.5 h-3.5" />
                      <span>{num(activeStory.viewsCount || 0)}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Author-Only Viewers Bottom Sheet */}
              <AnimatePresence>
                {showViewersSheet && activeStory.authorId === currentUser.uid && (
                  <motion.div
                    initial={{ y: '100%' }}
                    animate={{ y: 0 }}
                    exit={{ y: '100%' }}
                    transition={{ type: 'spring', stiffness: 320, damping: 32 }}
                    className="absolute inset-x-0 bottom-0 z-30 max-h-[65%] rounded-t-3xl bg-[#0F1A2E] border-t border-white/15 flex flex-col"
                  >
                    <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-white">
                        <Eye className="w-4 h-4 text-[#7BB2FF]" />
                        <span className="text-sm font-bold tabular-nums">
                          {t('স্টোরি দেখেছেন', 'Viewed by')} ({num(viewersList.length || activeStory.viewsCount || 0)})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowViewersSheet(false)}
                        aria-label={t('বন্ধ করুন', 'Close viewers')}
                        className="w-8 h-8 rounded-full bg-white/10 text-white flex items-center justify-center"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-3 space-y-2">
                      {viewersList.length === 0 ? (
                        <p className="text-xs text-[#EAF2FF]/65 text-center py-6">
                          {t('এখনো কেউ আপনার স্টোরি দেখেননি।', 'No viewers yet.')}
                        </p>
                      ) : (
                        viewersList.map((viewer) => {
                          const emojiReaction = activeStory.reactions?.[viewer.userId];
                          return (
                            <button
                              key={viewer.userId}
                              type="button"
                              onClick={() => {
                                setShowViewersSheet(false);
                                setViewerGroupIdx(null);
                                onAuthorClick(viewer.userId);
                              }}
                              className="w-full flex items-center justify-between gap-3 p-2 rounded-2xl hover:bg-white/10 text-left transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar src={viewer.photoURL} name={viewer.displayName} size="sm" />
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-white truncate">
                                    {viewer.displayName}
                                  </p>
                                  <p className="text-[11px] text-[#EAF2FF]/60">
                                    {relTime(viewer.viewedAt)}
                                  </p>
                                </div>
                              </div>
                              {emojiReaction && <span className="text-lg shrink-0">{emojiReaction}</span>}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <CameraCaptureModal
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCaptureFile={(file) => void handleCameraStoryCapture(file)}
      />
    </>
  );
};
