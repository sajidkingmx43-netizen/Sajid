import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Bookmark,
  Check,
  CheckCircle2,
  Clapperboard,
  CornerDownRight,
  Eye,
  Flag,
  Heart,
  Loader2,
  MessageCircle,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  Share2,
  Trash2,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  addPostComment,
  createPost,
  deletePost,
  deletePostComment,
  incrementPostShareCount,
  incrementPostViewCount,
  setPostReaction,
  subscribePostComments,
  toggleFollowCreator,
} from '../services/brothersApi';
import type { FollowEdge, Post, PostComment, ReactionType, UserPublic } from '../types';
import {
  fetchMediaHostingStatus,
  uploadMediaToCloudinary,
} from '../utils/cloudinaryUpload';
import { useAppPreferences } from '../utils/i18n';
import { formatFileSize, validateVideoFile } from '../utils/media';
import { Avatar } from './Avatar';
import { ReportModal } from './ReportModal';

interface ReelsViewProps {
  currentUser: UserPublic;
  posts: Post[];
  videoPosts?: Post[];
  usersById: Map<string, UserPublic>;
  savedPostIds: Set<string>;
  follows: FollowEdge[];
  isAdmin?: boolean;
  initialSearchQuery?: string;
  onClearInitialSearch?: () => void;
  onToggleSave: (postId: string, currentlySaved: boolean) => void;
  onAuthorClick: (userId: string) => void;
  onPostDeleted?: (postId: string) => void;
}

type ReelFilterTab = 'all' | 'following' | 'saved';

interface ReelSlideProps {
  post: Post;
  isActive: boolean;
  isNearActive: boolean;
  isMuted: boolean;
  onToggleMute: () => void;
  currentUser: UserPublic;
  authorProfile?: UserPublic;
  isFollowing: boolean;
  isSaved: boolean;
  isAdmin: boolean;
  onToggleFollow: (author: UserPublic, currentlyFollowing: boolean) => void;
  onToggleSave: (postId: string, currentlySaved: boolean) => void;
  onOpenComments: (post: Post) => void;
  onReport: (post: Post) => void;
  onAuthorClick: (userId: string) => void;
  onTagClick: (tag: string) => void;
  onPostDeleted?: (postId: string) => void;
}

const ReelSlide: React.FC<ReelSlideProps> = ({
  post,
  isActive,
  isNearActive,
  isMuted,
  onToggleMute,
  currentUser,
  authorProfile,
  isFollowing,
  isSaved,
  isAdmin,
  onToggleFollow,
  onToggleSave,
  onOpenComments,
  onReport,
  onAuthorClick,
  onTagClick,
  onPostDeleted,
}) => {
  const { t, num, relTime } = useAppPreferences();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [optimisticReaction, setOptimisticReaction] = useState<ReactionType | null | undefined>(
    undefined
  );
  const [likeBusy, setLikeBusy] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [videoError, setVideoError] = useState(false);

  const displayAuthorName = authorProfile?.displayName || post.authorName;
  const displayAuthorPhoto = authorProfile?.photoURL ?? post.authorPhoto;
  const isAuthor = post.authorId === currentUser.uid;
  const serverReaction = post.reactions?.[currentUser.uid] ?? null;

  useEffect(() => {
    setOptimisticReaction(undefined);
  }, [post.id, serverReaction]);

  const myReaction = optimisticReaction !== undefined ? optimisticReaction : serverReaction;
  const displayLikesCount = useMemo(() => {
    if (optimisticReaction === undefined) return Math.max(0, post.likesCount);
    const delta = (optimisticReaction ? 1 : 0) - (serverReaction ? 1 : 0);
    return Math.max(0, post.likesCount + delta);
  }, [post.likesCount, serverReaction, optimisticReaction]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = isMuted;
    if (isActive && !videoError) {
      setIsPaused(false);
      void video.play().catch(() => {
        setIsPaused(true);
      });
    } else {
      video.pause();
    }
  }, [isActive, isMuted, videoError]);

  useEffect(() => {
    if (!isActive || !post.videoURL || videoError) return;
    const timer = window.setTimeout(() => {
      void incrementPostViewCount(post.id);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [isActive, post.id, post.videoURL, videoError]);

  const handleTapVideo = () => {
    const video = videoRef.current;
    if (!video || videoError) return;
    if (video.paused) {
      void video
        .play()
        .then(() => setIsPaused(false))
        .catch(() => setIsPaused(true));
    } else {
      video.pause();
      setIsPaused(true);
    }
  };

  const handleToggleHeart = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (likeBusy) return;
    const nextReaction: ReactionType | null = myReaction ? null : 'love';
    setLikeBusy(true);
    setDeleteError('');
    setOptimisticReaction(nextReaction);
    try {
      await setPostReaction(post, currentUser, serverReaction !== null, nextReaction);
    } catch (err) {
      setOptimisticReaction(undefined);
      setDeleteError(
        err instanceof Error && err.message
          ? err.message
          : t('রিঅ্যাকশন আপডেট করা যায়নি।', 'Could not update reaction.')
      );
    } finally {
      setLikeBusy(false);
    }
  };

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const shareBody = post.text
      ? `${displayAuthorName}: ${post.text}`
      : `${displayAuthorName} · BROTHERS Reels`;
    const shareUrl =
      typeof window !== 'undefined' && window.location.href.startsWith('http')
        ? window.location.href
        : '';

    void incrementPostShareCount(post.id);

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${displayAuthorName} · BROTHERS Reels`,
          text: shareBody,
          ...(shareUrl ? { url: shareUrl } : {}),
        });
        return;
      }
    } catch {
      // Fallback to clipboard
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl ? `${shareBody}\n${shareUrl}` : shareBody);
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 1800);
      }
    } catch {
      // Ignore clipboard failure
    }
  };

  const renderCaption = (caption: string) => {
    const parts = caption.split(/(#[\p{L}\p{N}_]{1,36})/gu);
    return parts.map((part, idx) => {
      if (part.startsWith('#') && part.length > 1) {
        const tag = part.slice(1).toLowerCase();
        return (
          <button
            key={`${part}-${idx}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTagClick(tag);
            }}
            className="text-blue-300 font-semibold hover:underline"
          >
            {part}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const authorForFollow: UserPublic = authorProfile || {
    uid: post.authorId,
    displayName: post.authorName,
    bio: '',
    photoURL: post.authorPhoto,
    coverURL: '',
    isPublic: true,
  };

  return (
    <div
      onClick={handleTapVideo}
      className="relative w-full h-full snap-start shrink-0 bg-black flex items-center justify-center overflow-hidden select-none"
    >
      {isNearActive && post.videoURL && !videoError ? (
        <video
          ref={videoRef}
          src={post.videoURL}
          poster={post.videoThumbURL || undefined}
          loop
          playsInline
          muted={isMuted}
          preload={isActive ? 'auto' : 'metadata'}
          onPlay={() => setIsPaused(false)}
          onPause={() => setIsPaused(true)}
          onError={() => setVideoError(true)}
          className="w-full h-full object-contain bg-black"
        />
      ) : post.videoThumbURL && !videoError ? (
        <img
          src={post.videoThumbURL}
          alt={displayAuthorName}
          className="w-full h-full object-contain bg-black opacity-85"
        />
      ) : (
        <div className="text-center text-slate-300 px-6 space-y-2.5">
          <Clapperboard className="w-10 h-10 mx-auto opacity-60" />
          <p className="text-sm font-semibold">
            {videoError
              ? t('ভিডিওটি চালানো যায়নি', 'Unable to play video')
              : t('ভিডিও প্রস্তুত হচ্ছে...', 'Loading video...')}
          </p>
          {videoError && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setVideoError(false);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('আবার চেষ্টা করুন', 'Retry')}</span>
            </button>
          )}
        </div>
      )}

      {/* Subtle gradient overlays */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/55 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-52 bg-gradient-to-t from-black/85 via-black/45 to-transparent" />

      {/* Center Play/Pause indicator when paused */}
      {isPaused && !videoError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="w-16 h-16 rounded-full bg-black/55 text-white flex items-center justify-center backdrop-blur-xs">
            <Play className="w-7 h-7 fill-white ml-0.5" />
          </span>
        </div>
      )}

      {/* Top right sound & play toggle */}
      <div className="absolute top-3.5 right-3.5 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleTapVideo();
          }}
          aria-label={isPaused ? t('চালান', 'Play') : t('থামান', 'Pause')}
          className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-xs"
        >
          {isPaused ? <Play className="w-4 h-4 ml-0.5" /> : <Pause className="w-4 h-4" />}
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMute();
          }}
          aria-label={isMuted ? t('শব্দ চালু করুন', 'Unmute') : t('শব্দ বন্ধ করুন', 'Mute')}
          className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center backdrop-blur-xs"
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>

      {/* Right vertical action column */}
      <div className="absolute right-3 bottom-5 z-10 flex flex-col items-center gap-3.5">
        <motion.button
          type="button"
          whileTap={{ scale: 0.88 }}
          onClick={handleToggleHeart}
          disabled={likeBusy}
          className="flex flex-col items-center gap-1 text-white"
        >
          <span
            className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm transition-colors ${
              myReaction ? 'bg-rose-600 text-white shadow-md' : 'bg-[#101D35]/60 hover:bg-[#101D35]/85 text-white border border-white/15'
            }`}
          >
            <Heart className={`w-5 h-5 ${myReaction ? 'fill-white' : ''}`} />
          </span>
          <span className="text-[11px] font-semibold tabular-nums drop-shadow">
            {num(displayLikesCount)}
          </span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.88 }}
          onClick={(e) => {
            e.stopPropagation();
            onOpenComments(post);
          }}
          className="flex flex-col items-center gap-1 text-white"
        >
          <span className="w-11 h-11 rounded-full bg-[#101D35]/60 hover:bg-[#101D35]/85 border border-white/15 flex items-center justify-center backdrop-blur-sm">
            <MessageCircle className="w-5 h-5" />
          </span>
          <span className="text-[11px] font-semibold tabular-nums drop-shadow">
            {num(post.commentsCount)}
          </span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.88 }}
          onClick={(e) => {
            e.stopPropagation();
            onToggleSave(post.id, isSaved);
          }}
          className="flex flex-col items-center gap-1 text-white"
        >
          <span
            className={`w-11 h-11 rounded-full flex items-center justify-center backdrop-blur-sm border ${
              isSaved
                ? 'bg-[#397BDB] border-[#8AB9FF]/40 text-white shadow-md'
                : 'bg-[#101D35]/60 hover:bg-[#101D35]/85 border-white/15 text-white'
            }`}
          >
            <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-white' : ''}`} />
          </span>
          <span className="text-[11px] font-semibold drop-shadow">
            {isSaved ? t('সেভড', 'Saved') : t('সেভ', 'Save')}
          </span>
        </motion.button>

        <motion.button
          type="button"
          whileTap={{ scale: 0.88 }}
          onClick={handleShare}
          className="flex flex-col items-center gap-1 text-white"
        >
          <span className="w-11 h-11 rounded-full bg-[#101D35]/60 hover:bg-[#101D35]/85 border border-white/15 flex items-center justify-center backdrop-blur-sm">
            {shareCopied ? <Check className="w-5 h-5 text-emerald-400" /> : <Share2 className="w-5 h-5" />}
          </span>
          <span className="text-[11px] font-semibold tabular-nums drop-shadow">
            {shareCopied ? t('কপি', 'Copied') : num(post.sharesCount || 0)}
          </span>
        </motion.button>

        {!isAuthor && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onReport(post);
            }}
            aria-label={t('ভিডিও রিপোর্ট করুন', 'Report video')}
            className="w-10 h-10 rounded-full bg-black/50 hover:bg-amber-600/80 text-white flex items-center justify-center backdrop-blur-xs"
          >
            <Flag className="w-4 h-4" />
          </button>
        )}

        {(isAuthor || isAdmin) && (
          <button
            type="button"
            disabled={deleteBusy}
            onClick={async (e) => {
              e.stopPropagation();
              if (deleteBusy) return;
              setDeleteError('');
              if (confirmDelete) {
                setDeleteBusy(true);
                try {
                  await deletePost(post);
                  setConfirmDelete(false);
                  onPostDeleted?.(post.id);
                } catch (err) {
                  setConfirmDelete(false);
                  setDeleteError(
                    err instanceof Error && err.message
                      ? err.message
                      : t('Access Denied: ভিডিওটি মুছে ফেলা যায়নি।', 'Access Denied: Could not delete video.')
                  );
                } finally {
                  setDeleteBusy(false);
                }
              } else {
                setConfirmDelete(true);
              }
            }}
            aria-label={t('ভিডিও মুছুন', 'Delete video')}
            className={`w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-xs transition-all active:scale-95 ${
              confirmDelete ? 'bg-red-600 text-white shadow-lg' : 'bg-black/50 hover:bg-red-600/80 text-white'
            } disabled:opacity-60`}
            title={
              confirmDelete
                ? t('নিশ্চিত করতে আবার চাপুন', 'Tap again to confirm delete')
                : t('ভিডিও মুছুন', 'Delete video')
            }
          >
            {deleteBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
          </button>
        )}
      </div>

      {deleteError && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-4 left-3.5 right-3.5 z-20 px-3 py-2 rounded-xl bg-red-600/95 text-white text-xs font-semibold flex items-center justify-between gap-2 shadow-lg"
        >
          <span>{deleteError}</span>
          <button
            type="button"
            onClick={() => setDeleteError('')}
            className="p-1 rounded-lg hover:bg-white/15 shrink-0"
            aria-label={t('বন্ধ করুন', 'Dismiss')}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Bottom left creator info & caption */}
      <div className="absolute left-3.5 right-16 bottom-4 z-10 text-white space-y-2">
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAuthorClick(post.authorId);
            }}
            className="flex items-center gap-2 text-left min-w-0"
          >
            <Avatar src={displayAuthorPhoto} name={displayAuthorName} size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-white drop-shadow truncate">
                {displayAuthorName}
              </p>
              <p className="text-[11px] text-white/75 drop-shadow flex items-center gap-2 tabular-nums">
                <span>{relTime(post.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Eye className="w-3 h-3" />
                  <span>{num(post.viewsCount || 0)}</span>
                </span>
              </p>
            </div>
          </button>

          {!isAuthor && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFollow(authorForFollow, isFollowing);
              }}
              className={`inline-flex items-center gap-1 px-3 min-h-[32px] rounded-xl text-xs font-bold transition-colors ${
                isFollowing
                  ? 'bg-white/20 text-white border border-white/30'
                  : 'bg-[#397BDB] hover:bg-[#2E6BC7] text-white'
              }`}
            >
              {isFollowing ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>{isFollowing ? t('ফলোয়িং', 'Following') : t('ফলো', 'Follow')}</span>
            </button>
          )}
        </div>

        {post.text && (
          <p className="text-xs sm:text-sm text-white/95 leading-relaxed line-clamp-3 drop-shadow break-words">
            {renderCaption(post.text)}
          </p>
        )}
      </div>
    </div>
  );
};

export const ReelsView: React.FC<ReelsViewProps> = ({
  currentUser,
  posts,
  videoPosts,
  usersById,
  savedPostIds,
  follows,
  isAdmin = false,
  initialSearchQuery = '',
  onClearInitialSearch,
  onToggleSave,
  onAuthorClick,
  onPostDeleted,
}) => {
  const { t, lang, num, relTime } = useAppPreferences();
  const [filterTab, setFilterTab] = useState<ReelFilterTab>('all');
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);

  const [commentPost, setCommentPost] = useState<Post | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState<{ id: string; name: string } | null>(null);
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState('');

  const [reportTarget, setReportTarget] = useState<Post | null>(null);

  // Reel Upload Modal state
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [uploadSuccess, setUploadSuccess] = useState('');
  const videoPickerRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const feedScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialSearchQuery) {
      setSearchQuery(initialSearchQuery);
      setFilterTab('all');
      onClearInitialSearch?.();
    }
  }, [initialSearchQuery, onClearInitialSearch]);

  useEffect(() => {
    return () => {
      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
    };
  }, [uploadPreviewUrl]);

  useEffect(() => {
    if (!commentPost) {
      setComments([]);
      setReplyingTo(null);
      setCommentError('');
      return;
    }
    const unsub = subscribePostComments(commentPost.id, setComments, (err) => {
      setCommentError(err.message);
    });
    return () => unsub();
  }, [commentPost]);

  const followingIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of follows) {
      if (f.followerId === currentUser.uid) {
        set.add(f.followingId);
      }
    }
    return set;
  }, [follows, currentUser.uid]);

  const allVideos = useMemo(() => {
    const merged = new Map<string, Post>();
    for (const p of videoPosts || []) {
      if (p.videoURL && p.videoURL.startsWith('https://')) {
        merged.set(p.id, p);
      }
    }
    for (const p of posts) {
      if (p.videoURL && p.videoURL.startsWith('https://')) {
        merged.set(p.id, p);
      }
    }
    return Array.from(merged.values()).sort((a, b) => {
      const ta = a.createdAt?.toMillis?.() ?? Date.now();
      const tb = b.createdAt?.toMillis?.() ?? Date.now();
      return tb - ta;
    });
  }, [posts, videoPosts]);

  const trendingTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const v of allVideos) {
      const tags =
        v.hashtags && v.hashtags.length > 0
          ? v.hashtags
          : (v.text.match(/#([\p{L}\p{N}_]{1,36})/gu) || []).map((t) =>
              t.slice(1).toLowerCase()
            );
      for (const tag of tags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([tag]) => tag);
  }, [allVideos]);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase().replace(/^#/, '');
    return allVideos.filter((v) => {
      if (filterTab === 'following' && !followingIds.has(v.authorId)) return false;
      if (filterTab === 'saved' && !savedPostIds.has(v.id)) return false;
      if (!q) return true;
      const authorName = (usersById.get(v.authorId)?.displayName || v.authorName).toLowerCase();
      const text = (v.text || '').toLowerCase();
      const tags = (v.hashtags || []).join(' ').toLowerCase();
      return authorName.includes(q) || text.includes(q) || tags.includes(q);
    });
  }, [allVideos, filterTab, followingIds, savedPostIds, searchQuery, usersById]);

  useEffect(() => {
    setActiveIndex(0);
    if (feedScrollRef.current) {
      feedScrollRef.current.scrollTop = 0;
    }
  }, [filterTab, searchQuery]);

  const handleFeedScroll = () => {
    const el = feedScrollRef.current;
    if (!el || el.clientHeight <= 0) return;
    const idx = Math.round(el.scrollTop / el.clientHeight);
    if (idx !== activeIndex && idx >= 0 && idx < filteredVideos.length) {
      setActiveIndex(idx);
    }
  };

  const handleToggleFollow = async (targetUser: UserPublic, currentlyFollowing: boolean) => {
    try {
      await toggleFollowCreator(currentUser, targetUser, currentlyFollowing);
    } catch (err) {
      console.warn('Follow toggle failed:', err);
    }
  };

  const handlePickReelVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setUploadSuccess('');
    try {
      validateVideoFile(file, lang);
      const status = await fetchMediaHostingStatus(true);
      if (!status.cloudinaryConfigured) {
        setUploadError(
          t(
            'ফ্রি ভিডিও হোস্টিং (Cloudinary) কনফিগার করা নেই। সার্ভার Secrets-এ CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY এবং CLOUDINARY_API_SECRET সেট করুন।',
            'Cloudinary free video hosting is not configured yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in server Secrets.'
          )
        );
        return;
      }
      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
      setUploadFile(file);
      setUploadPreviewUrl(URL.createObjectURL(file));
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : t('ভিডিও নির্বাচন ব্যর্থ হয়েছে।', 'Failed to pick video.')
      );
    } finally {
      if (videoPickerRef.current) {
        videoPickerRef.current.value = '';
      }
    }
  };

  const handleUploadReelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile || uploading) return;
    setUploadError('');
    setUploadSuccess('');
    setUploading(true);
    setUploadProgress(0);
    try {
      const controller = new AbortController();
      abortRef.current = controller;
      const uploaded = await uploadMediaToCloudinary({
        file: uploadFile,
        mediaKind: 'video',
        purpose: 'reel',
        onProgress: setUploadProgress,
        signal: controller.signal,
      });
      await createPost(currentUser, uploadCaption, '', {
        videoURL: uploaded.url,
        videoThumbURL: uploaded.thumbURL,
        isReel: true,
      });
      setUploadCaption('');
      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
      setUploadFile(null);
      setUploadPreviewUrl('');
      setUploadSuccess(t('রিলস ভিডিও সফলভাবে প্রকাশিত হয়েছে!', 'Reel published successfully!'));
      window.setTimeout(() => {
        setUploadOpen(false);
        setUploadSuccess('');
      }, 1100);
    } catch (err) {
      setUploadError(
        err instanceof Error && err.message
          ? err.message
          : t('ভিডিও আপলোড করা যায়নি।', 'Could not upload video.')
      );
    } finally {
      abortRef.current = null;
      setUploading(false);
      setUploadProgress(0);
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentPost || !commentText.trim() || commentBusy) return;
    setCommentError('');
    setCommentBusy(true);
    try {
      await addPostComment(
        commentPost,
        currentUser,
        commentText,
        replyingTo
          ? { parentCommentId: replyingTo.id, replyToName: replyingTo.name }
          : undefined
      );
      setCommentText('');
      setReplyingTo(null);
    } catch (err) {
      setCommentError(
        err instanceof Error && err.message
          ? err.message
          : t('মন্তব্য পাঠানো যায়নি।', 'Could not post comment.')
      );
    } finally {
      setCommentBusy(false);
    }
  };

  return (
    <div className="space-y-2.5 sm:space-y-3">
      {/* Reels Top Control Strip */}
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3 sm:p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            {(
              [
                { id: 'all', label: t('সব রিলস', 'For You') },
                { id: 'following', label: t('ফলোয়িং', 'Following') },
                { id: 'saved', label: t('সংরক্ষিত', 'Saved') },
              ] as const
            ).map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-3.5 min-h-[38px] rounded-xl text-xs font-semibold whitespace-nowrap transition-all active:scale-[0.98] ${
                    active
                      ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                      : 'bg-[#EAF2FF]/70 dark:bg-[#16243F] text-[#101D35] dark:text-slate-200 hover:bg-[#EAF2FF] dark:hover:bg-[#1E3156]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setUploadError('');
              setUploadSuccess('');
              setUploadOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 text-white text-xs font-semibold whitespace-nowrap transition-all active:scale-[0.98] shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>{t('রিলস আপলোড', 'Upload Reel')}</span>
          </button>
        </div>

        {/* Dedicated Video Search */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(
              'ভিডিও, #হ্যাশট্যাগ বা ক্রিয়েটরের নাম খুঁজুন...',
              'Search videos, #hashtags, or creators...'
            )}
            className="w-full min-h-[40px] pl-10 pr-9 rounded-xl bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-slate-200/80 dark:border-[#243758] text-xs sm:text-sm text-[#101D35] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('সার্চ মুছুন', 'Clear search')}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {trendingTags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {trendingTags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSearchQuery(`#${tag}`)}
                className="px-2.5 py-1 rounded-lg bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-blue-100 dark:hover:bg-[#1E3156] text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Vertical Full-Screen Snap Reels Player */}
      {filteredVideos.length === 0 ? (
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-8 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF] flex items-center justify-center mx-auto">
            <Clapperboard className="w-7 h-7" />
          </div>
          <h3 className="font-display font-bold text-base text-[#101D35] dark:text-white">
            {searchQuery
              ? t('কোনো ভিডিও খুঁজে পাওয়া যায়নি', 'No matching videos found')
              : t('এখনও কোনো রিলস ভিডিও নেই', 'No Reels videos yet')}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {searchQuery
              ? t(
                  'অন্য কীওয়ার্ড বা হ্যাশট্যাগ দিয়ে চেষ্টা করুন।',
                  'Try another keyword or clear your search filter.'
                )
              : t(
                  'প্রথম শর্ট ভিডিও আপলোড করে BROTHERS কমিউনিটির সাথে শেয়ার করুন!',
                  'Be the first to upload a short video to BROTHERS Reels!'
                )}
          </p>
          <button
            type="button"
            onClick={() => setUploadOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 text-white text-xs sm:text-sm font-semibold"
          >
            <Plus className="w-4 h-4" />
            <span>{t('নতুন রিলস আপলোড করুন', 'Upload a Reel')}</span>
          </button>
        </div>
      ) : (
        <div
          ref={feedScrollRef}
          onScroll={handleFeedScroll}
          className="h-[calc(100dvh-236px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] min-h-[360px] max-h-[760px] w-full overflow-y-scroll snap-y snap-mandatory rounded-none sm:rounded-3xl bg-[#081020] border-y sm:border border-x-0 sm:border-x border-[#1E3156] shadow-md no-scrollbar"
        >
          {filteredVideos.map((post, idx) => (
            <ReelSlide
              key={post.id}
              post={post}
              isActive={idx === activeIndex}
              isNearActive={Math.abs(idx - activeIndex) <= 1}
              isMuted={isMuted}
              onToggleMute={() => setIsMuted((prev) => !prev)}
              currentUser={currentUser}
              authorProfile={usersById.get(post.authorId)}
              isFollowing={followingIds.has(post.authorId)}
              isSaved={savedPostIds.has(post.id)}
              isAdmin={isAdmin}
              onToggleFollow={handleToggleFollow}
              onToggleSave={onToggleSave}
              onOpenComments={setCommentPost}
              onReport={setReportTarget}
              onAuthorClick={onAuthorClick}
              onTagClick={(tag) => setSearchQuery(`#${tag}`)}
              onPostDeleted={onPostDeleted}
            />
          ))}
        </div>
      )}

      {/* Reel Comments Bottom Sheet / Drawer */}
      {commentPost && (
        <div
          onClick={() => setCommentPost(null)}
          className="fixed inset-0 z-50 bg-[#081020]/65 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[78dvh] brothers-surface rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-100 dark:border-[#1E3156] flex items-center justify-between">
              <h3 className="font-display font-bold text-sm text-[#101D35] dark:text-white">
                {t('মন্তব্যসমূহ', 'Comments')} ({num(commentPost.commentsCount)})
              </h3>
              <button
                type="button"
                onClick={() => setCommentPost(null)}
                aria-label={t('বন্ধ করুন', 'Close')}
                className="min-w-[36px] min-h-[36px] rounded-lg text-slate-500 dark:text-slate-300 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {comments.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                  {t('এখনও কোনো মন্তব্য নেই। প্রথম মন্তব্য করুন!', 'No comments yet. Say something nice!')}
                </p>
              ) : (
                comments.map((c) => (
                  <div
                    key={c.id}
                    className={`flex items-start gap-2.5 ${c.parentCommentId ? 'ml-5 sm:ml-7' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setCommentPost(null);
                        onAuthorClick(c.authorId);
                      }}
                      className="shrink-0 mt-0.5"
                    >
                      <Avatar src={c.authorPhoto} name={c.authorName} size="sm" />
                    </button>
                    <div className="flex-1 min-w-0 bg-[#EAF2FF]/60 dark:bg-[#16243F] rounded-2xl px-3 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#101D35] dark:text-white truncate">
                          {c.authorName}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-slate-400">
                            {relTime(c.createdAt)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setReplyingTo({ id: c.parentCommentId || c.id, name: c.authorName })
                            }
                            className="text-[11px] font-semibold text-[#397BDB] dark:text-[#8AB9FF]"
                          >
                            {t('উত্তর', 'Reply')}
                          </button>
                          {(c.authorId === currentUser.uid || isAdmin) && (
                            <button
                              type="button"
                              onClick={async () => {
                                setCommentError('');
                                try {
                                  await deletePostComment(commentPost.id, c.id);
                                } catch (err) {
                                  setCommentError(
                                    err instanceof Error && err.message
                                      ? err.message
                                      : t('মন্তব্য মুছে ফেলা যায়নি।', 'Could not delete comment.')
                                  );
                                }
                              }}
                              className="text-slate-400 hover:text-red-600 p-0.5"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      {c.replyToName && (
                        <div className="flex items-center gap-1 text-[11px] font-semibold text-[#397BDB] dark:text-[#8AB9FF] mt-0.5">
                          <CornerDownRight className="w-3 h-3" />
                          <span>@{c.replyToName}</span>
                        </div>
                      )}
                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 mt-1 break-words">
                        {c.text}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-3 border-t border-slate-100 dark:border-[#1E3156] space-y-2 bg-white dark:bg-[#0F1A2E]">
              {commentError && (
                <div className="px-3 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  {commentError}
                </div>
              )}
              {replyingTo && (
                <div className="flex items-center justify-between px-3 py-1 rounded-lg bg-[#EAF2FF] dark:bg-[#16243F] text-xs text-[#101D35] dark:text-[#8AB9FF]">
                  <span>@{replyingTo.name}</span>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    className="font-semibold"
                  >
                    {t('বাতিল', 'Cancel')}
                  </button>
                </div>
              )}
              <form onSubmit={handleSendComment} className="flex items-center gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  maxLength={1000}
                  placeholder={t('মন্তব্য লিখুন...', 'Add a comment...')}
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-slate-200 dark:border-[#243758] text-sm text-[#101D35] dark:text-slate-100 focus:outline-none focus:border-[#397BDB]"
                />
                <button
                  type="submit"
                  disabled={!commentText.trim() || commentBusy}
                  className="min-w-[42px] min-h-[42px] rounded-xl bg-[#397BDB] hover:bg-[#2E6BC7] disabled:opacity-50 text-white flex items-center justify-center"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Upload Reel Modal */}
      {uploadOpen && (
        <div
          onClick={() => !uploading && setUploadOpen(false)}
          className="fixed inset-0 z-50 bg-[#081020]/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md brothers-surface rounded-3xl shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-100 dark:border-[#1E3156] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clapperboard className="w-5 h-5 text-[#397BDB] dark:text-[#8AB9FF]" />
                <h3 className="font-display font-bold text-base text-[#101D35] dark:text-white">
                  {t('নতুন রিলস ভিডিও আপলোড', 'Upload New Reel')}
                </h3>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => setUploadOpen(false)}
                className="min-w-[36px] min-h-[36px] rounded-lg text-slate-500 dark:text-slate-300 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUploadReelSubmit} className="p-5 space-y-4">
              <input
                ref={videoPickerRef}
                type="file"
                accept="video/*"
                onChange={handlePickReelVideo}
                className="hidden"
              />

              {uploadFile && uploadPreviewUrl ? (
                <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-[#243758] bg-black">
                  <video
                    src={uploadPreviewUrl}
                    controls
                    playsInline
                    className="w-full max-h-60 object-contain"
                  />
                  <div className="px-3 py-2 bg-[#101D35] text-slate-200 text-xs flex items-center justify-between gap-2">
                    <span className="truncate">
                      {uploadFile.name} · {formatFileSize(uploadFile.size, lang)}
                    </span>
                    {!uploading && (
                      <button
                        type="button"
                        onClick={() => videoPickerRef.current?.click()}
                        className="text-[#8AB9FF] font-semibold shrink-0"
                      >
                        {t('বদলান', 'Change')}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => videoPickerRef.current?.click()}
                  className="w-full py-10 border-2 border-dashed border-[#397BDB]/45 dark:border-[#397BDB]/40 rounded-2xl bg-[#EAF2FF]/65 dark:bg-[#16243F] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3156] flex flex-col items-center justify-center gap-2 text-[#101D35] dark:text-[#EAF2FF] transition-colors"
                >
                  <Clapperboard className="w-8 h-8 text-[#397BDB] dark:text-[#8AB9FF]" />
                  <span className="text-sm font-bold">
                    {t('গ্যালারি থেকে ভিডিও বেছে নিন', 'Select Video from Device')}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {t('MP4 / MOV / WebM · সর্বোচ্চ ১০০ MB', 'MP4 / MOV / WebM · Up to 100 MB')}
                  </span>
                </button>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t('ক্যাপশন ও #হ্যাশট্যাগ', 'Caption & #Hashtags')}
                </label>
                <textarea
                  value={uploadCaption}
                  onChange={(e) => setUploadCaption(e.target.value)}
                  rows={3}
                  maxLength={2000}
                  disabled={uploading}
                  placeholder={t(
                    'ভিডিও সম্পর্কে লিখুন... যেমন: #ভাইরাল #বন্ধু #বাংলাদেশ',
                    'Describe your video... e.g. #BROTHERS #trending'
                  )}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-slate-200 dark:border-[#243758] text-sm text-[#101D35] dark:text-slate-100 focus:outline-none focus:border-[#397BDB]"
                />
              </div>

              {uploading && (
                <div className="p-3 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] border border-[#397BDB]/30 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF]">
                    <span>
                      {t('আপলোড হচ্ছে...', 'Uploading...')} {num(uploadProgress)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => abortRef.current?.abort()}
                      className="text-red-600 dark:text-red-400 font-bold"
                    >
                      {t('বাতিল', 'Cancel')}
                    </button>
                  </div>
                  <div className="w-full h-2 rounded-full bg-blue-100 dark:bg-[#081020] overflow-hidden">
                    <div
                      className="h-full bg-[#397BDB] transition-all duration-200"
                      style={{ width: `${Math.max(4, uploadProgress)}%` }}
                    />
                  </div>
                </div>
              )}

              {uploadSuccess && (
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{uploadSuccess}</span>
                </div>
              )}

              {uploadError && (
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{uploadError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={!uploadFile || uploading}
                className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all"
              >
                {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{uploading ? t('প্রকাশ হচ্ছে...', 'Publishing...') : t('রিলস পোস্ট করুন', 'Publish Reel')}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {reportTarget && (
        <ReportModal
          isOpen={Boolean(reportTarget)}
          onClose={() => setReportTarget(null)}
          currentUser={currentUser}
          targetType="video"
          targetId={reportTarget.id}
          targetAuthorId={reportTarget.authorId}
          targetLabel={usersById.get(reportTarget.authorId)?.displayName || reportTarget.authorName}
        />
      )}
    </div>
  );
};
