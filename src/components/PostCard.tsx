import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  CornerDownRight,
  Flag,
  Heart,
  MessageCircle,
  Pencil,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import {
  addPostComment,
  deletePost,
  deletePostComment,
  incrementPostShareCount,
  setPostReaction,
  subscribePostComments,
  updatePostText,
} from '../services/brothersApi';
import type { Post, PostBackgroundStyle, PostComment, ReactionType, UserPublic } from '../types';
import { useAppPreferences } from '../utils/i18n';
import { getPostBackgroundPreset, POST_BACKGROUND_PRESETS } from '../utils/postStyles';
import { Avatar, ResilientImage } from './Avatar';
import { ReportModal } from './ReportModal';
import { VideoPlayer } from './VideoPlayer';

interface PostCardProps {
  post: Post;
  currentUser: UserPublic;
  authorProfile?: UserPublic;
  isSaved?: boolean;
  onToggleSave?: (postId: string, currentlySaved: boolean) => void;
  isAdmin?: boolean;
  defaultShowComments?: boolean;
  onAuthorClick: (userId: string) => void;
  onHashtagClick?: (tag: string) => void;
  onPostDeleted?: (postId: string) => void;
}

const REACTIONS: Array<{ type: ReactionType; emoji: string; bn: string; en: string }> = [
  { type: 'like', emoji: '👍', bn: 'লাইক', en: 'Like' },
  { type: 'love', emoji: '❤️', bn: 'ভালোবাসা', en: 'Love' },
  { type: 'haha', emoji: '😂', bn: 'হাহা', en: 'Haha' },
  { type: 'wow', emoji: '😮', bn: 'ওয়াও', en: 'Wow' },
  { type: 'sad', emoji: '😢', bn: 'দুঃখিত', en: 'Sad' },
  { type: 'angry', emoji: '😡', bn: 'রাগ', en: 'Angry' },
];

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentUser,
  authorProfile,
  isSaved = false,
  onToggleSave,
  isAdmin = false,
  defaultShowComments = false,
  onAuthorClick,
  onHashtagClick,
  onPostDeleted,
}) => {
  const { t, lang, num, relTime } = useAppPreferences();
  const [optimisticReaction, setOptimisticReaction] = useState<ReactionType | null | undefined>(
    undefined
  );
  const [likeBusy, setLikeBusy] = useState(false);
  const [showReactionTray, setShowReactionTray] = useState(false);
  const [showComments, setShowComments] = useState(defaultShowComments);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [replyingTo, setReplyingTo] = useState<{ id: string; name: string } | null>(null);
  const [commentBusy, setCommentBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(post.text || '');
  const [editBgStyle, setEditBgStyle] = useState<PostBackgroundStyle>(post.backgroundStyle || 'none');
  const [editBusy, setEditBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [shareCopied, setShareCopied] = useState(false);
  const [lightboxImage, setLightboxImage] = useState('');
  const [reportOpen, setReportOpen] = useState(false);

  const displayAuthorName = authorProfile?.displayName || post.authorName;
  const displayAuthorPhoto = authorProfile?.photoURL ?? post.authorPhoto;
  const isAuthor = post.authorId === currentUser.uid;
  const canDelete = isAuthor || isAdmin;

  const serverReaction = post.reactions?.[currentUser.uid] ?? null;

  useEffect(() => {
    setOptimisticReaction(undefined);
  }, [post.id, serverReaction]);

  const myReaction: ReactionType | null =
    optimisticReaction !== undefined ? optimisticReaction : serverReaction;

  const displayLikesCount = useMemo(() => {
    if (optimisticReaction === undefined) return Math.max(0, post.likesCount);
    const serverLiked = serverReaction !== null;
    const targetLiked = optimisticReaction !== null;
    const delta = (targetLiked ? 1 : 0) - (serverLiked ? 1 : 0);
    return Math.max(0, post.likesCount + delta);
  }, [post.likesCount, serverReaction, optimisticReaction]);

  const topReactionEmojis = useMemo(() => {
    const map = post.reactions || {};
    const counts = new Map<ReactionType, number>();
    for (const val of Object.values(map)) {
      counts.set(val, (counts.get(val) || 0) + 1);
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([type]) => REACTIONS.find((r) => r.type === type)?.emoji || '👍');
    if (sorted.length === 0 && displayLikesCount > 0) return ['👍'];
    return sorted;
  }, [post.reactions, displayLikesCount]);

  useEffect(() => {
    if (!showComments) return;
    const unsub = subscribePostComments(post.id, setComments, (err) => {
      setActionError(err.message);
    });
    return () => unsub();
  }, [post.id, showComments]);

  const handleSelectReaction = async (reaction: ReactionType | null) => {
    if (likeBusy) return;
    setActionError('');
    setLikeBusy(true);
    setShowReactionTray(false);
    setOptimisticReaction(reaction);
    try {
      await setPostReaction(post, currentUser, serverReaction !== null, reaction);
    } catch (err) {
      setOptimisticReaction(undefined);
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : t('রিঅ্যাকশন আপডেট করা যায়নি।', 'Could not update reaction.')
      );
    } finally {
      setLikeBusy(false);
    }
  };

  const handlePrimaryReactionClick = () => {
    if (myReaction) {
      void handleSelectReaction(null);
    } else {
      void handleSelectReaction('like');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || commentBusy) return;
    setActionError('');
    setCommentBusy(true);
    try {
      await addPostComment(
        post,
        currentUser,
        commentText,
        replyingTo
          ? { parentCommentId: replyingTo.id, replyToName: replyingTo.name }
          : undefined
      );
      setCommentText('');
      setReplyingTo(null);
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : t('মন্তব্য পাঠানো যায়নি।', 'Could not post comment.')
      );
    } finally {
      setCommentBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editBusy) return;
    if (!editText.trim() && !post.imageURL && !post.videoURL) return;
    setActionError('');
    setEditBusy(true);
    try {
      await updatePostText(
        post.id,
        editText,
        !post.imageURL && !post.videoURL ? editBgStyle : undefined
      );
      setIsEditing(false);
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : t('Access Denied: পোস্ট এডিট করা যায়নি।', 'Access Denied: Could not edit post.')
      );
    } finally {
      setEditBusy(false);
    }
  };

  const handleDeletePost = async () => {
    if (deleteBusy) return;
    setActionError('');
    setDeleteBusy(true);
    try {
      await deletePost(post);
      setConfirmDelete(false);
      onPostDeleted?.(post.id);
    } catch (err) {
      setConfirmDelete(false);
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : t('Access Denied: পোস্ট মুছে ফেলা যায়নি।', 'Access Denied: Could not delete post.')
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleSharePost = async () => {
    const shareTitle = `${displayAuthorName} · BROTHERS`;
    const shareBody = post.text
      ? `${displayAuthorName}: ${post.text}`
      : t(
          `${displayAuthorName} BROTHERS-এ একটি পোস্ট শেয়ার করেছেন`,
          `${displayAuthorName} shared a post on BROTHERS`
        );
    const shareUrl =
      typeof window !== 'undefined' && window.location.href.startsWith('http')
        ? window.location.href
        : '';

    void incrementPostShareCount(post.id);

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: shareTitle,
          text: shareBody,
          ...(shareUrl ? { url: shareUrl } : {}),
        });
        return;
      }
    } catch {
      // Fall back to clipboard below
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl ? `${shareBody}\n${shareUrl}` : shareBody);
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 2000);
      }
    } catch {
      // Ignore clipboard failures
    }
  };

  const activeReactionMeta = REACTIONS.find((r) => r.type === myReaction);

  const renderCaptionWithHashtags = (caption: string, onStyledBg = false) => {
    const regex = /(#[\p{L}\p{N}_]{1,36})/gu;
    const parts = caption.split(regex);
    return parts.map((part, idx) => {
      if (part.startsWith('#') && part.length > 1) {
        const tag = part.slice(1).toLowerCase();
        return (
          <button
            key={`${part}-${idx}`}
            type="button"
            onClick={() => onHashtagClick?.(tag)}
            className={
              onStyledBg
                ? 'text-white underline decoration-white/70 font-bold hover:opacity-90'
                : 'text-[#397BDB] dark:text-[#7BB2FF] font-semibold hover:underline'
            }
          >
            {part}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const hasStyledBackground =
    Boolean(post.backgroundStyle && post.backgroundStyle !== 'none') &&
    !post.imageURL &&
    !post.videoURL;
  const postBgPreset = getPostBackgroundPreset(post.backgroundStyle);

  return (
    <>
      <article className="brothers-surface rounded-none sm:rounded-2xl border-x-0 sm:border-x overflow-hidden rfc-surface-card rfc-card-enter">
        {/* Post Header */}
        <div className="px-3.5 sm:px-4 pt-3.5 sm:pt-4 pb-2.5 sm:pb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onAuthorClick(post.authorId)}
            className="flex items-center gap-3 text-left min-w-0 group focus-visible:outline-none"
          >
            <Avatar src={displayAuthorPhoto} name={displayAuthorName} size="md" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#101D35] dark:text-white group-hover:text-[#397BDB] transition-colors truncate">
                {displayAuthorName}
              </p>
              <div className="flex items-center gap-1.5 text-xs text-[#101D35]/55 dark:text-[#EAF2FF]/60">
                <span>{relTime(post.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {post.videoURL
                    ? post.isReel
                      ? t('রিলস ভিডিও', 'Reels Video')
                      : t('ভিডিও পোস্ট', 'Video Post')
                    : t('সবার জন্য', 'Public')}
                </span>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1 shrink-0">
            {onToggleSave && (
              <button
                type="button"
                onClick={() => onToggleSave(post.id, isSaved)}
                aria-label={isSaved ? t('সংরক্ষণ সরান', 'Unsave post') : t('সংরক্ষণ করুন', 'Save post')}
                className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition-colors ${
                  isSaved
                    ? 'text-[#397BDB] bg-[#EAF2FF] dark:bg-[#16243F]'
                    : 'text-[#101D35]/45 dark:text-[#EAF2FF]/50 hover:text-[#397BDB] hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F]'
                }`}
              >
                <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
              </button>
            )}

            {isAuthor && !confirmDelete && (
              <button
                type="button"
                onClick={() => {
                  setEditText(post.text || '');
                  setEditBgStyle(post.backgroundStyle || 'none');
                  setIsEditing((prev) => !prev);
                }}
                aria-label={t('পোস্ট এডিট করুন', 'Edit post')}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#101D35]/45 dark:text-[#EAF2FF]/50 hover:text-[#397BDB] hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F] transition-colors"
              >
                <Pencil className="w-4 h-4" />
              </button>
            )}

            {!isAuthor && (
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                aria-label={t('রিপোর্ট করুন', 'Report post')}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-[#101D35]/45 dark:text-[#EAF2FF]/50 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition-colors"
              >
                <Flag className="w-4 h-4" />
              </button>
            )}

            {canDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete((prev) => !prev)}
                aria-label={
                  confirmDelete ? t('মুছে ফেলা বাতিল করুন', 'Cancel delete') : t('পোস্ট মুছুন', 'Delete post')
                }
                className={`min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl transition-colors ${
                  confirmDelete
                    ? 'text-red-600 bg-red-50 dark:bg-red-950/50'
                    : 'text-[#101D35]/45 dark:text-[#EAF2FF]/50 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40'
                }`}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Dedicated Delete Confirmation Banner */}
        {confirmDelete && (
          <div className="mx-3.5 sm:mx-4 mb-3 px-3 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs font-semibold text-red-700 dark:text-red-300">
              {t('এই পোস্টটি স্থায়ীভাবে মুছে ফেলবেন?', 'Delete this post permanently?')}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={deleteBusy}
                onClick={handleDeletePost}
                className="px-3 min-h-[36px] rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-60 transition-colors"
              >
                {deleteBusy ? t('মুছছে...', 'Deleting...') : t('মুছুন', 'Delete')}
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={() => setConfirmDelete(false)}
                className="px-3 min-h-[36px] rounded-lg bg-white dark:bg-[#16243F] border border-[#101D35]/12 dark:border-white/10 text-[#101D35] dark:text-[#EAF2FF] text-xs font-medium hover:bg-[#EAF2FF]/60 dark:hover:bg-white/10 disabled:opacity-50 transition-colors"
              >
                {t('বাতিল', 'Cancel')}
              </button>
            </div>
          </div>
        )}

        {/* Action / Access Denied Error Notice */}
        {actionError && (
          <div className="mx-4 mb-3 px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError('')}
              aria-label={t('বন্ধ করুন', 'Dismiss')}
              className="p-1 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/50 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Post Text / Inline Edit */}
        {isEditing ? (
          <form onSubmit={handleSaveEdit} className="px-4 pb-3 space-y-2.5">
            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              rows={3}
              maxLength={2000}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#397BDB] bg-[#EAF2FF]/45 dark:bg-[#16243F] text-sm text-[#101D35] dark:text-white focus:outline-none"
            />
            {!post.imageURL && !post.videoURL && (
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar py-0.5">
                {POST_BACKGROUND_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setEditBgStyle(preset.id)}
                    aria-label={lang === 'en' ? preset.labelEn : preset.labelBn}
                    className={`w-7 h-7 rounded-lg shrink-0 ${preset.swatchClass} ${
                      editBgStyle === preset.id
                        ? 'ring-2 ring-offset-1 ring-[#397BDB]'
                        : ''
                    }`}
                  />
                ))}
              </div>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-3 min-h-[36px] rounded-lg border border-[#101D35]/12 dark:border-white/10 text-xs font-semibold text-[#101D35]/70 dark:text-[#EAF2FF]/80"
              >
                {t('বাতিল', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={editBusy}
                className="px-4 min-h-[36px] rounded-lg bg-[#397BDB] hover:bg-[#2F6EC9] text-white text-xs font-semibold"
              >
                {editBusy ? t('সংরক্ষণ হচ্ছে...', 'Saving...') : t('সেভ করুন', 'Save')}
              </button>
            </div>
          </form>
        ) : (
          post.text && (
            hasStyledBackground ? (
              <div
                className={`min-h-[190px] sm:min-h-[220px] px-6 py-8 flex items-center justify-center text-center ${postBgPreset.cardClass}`}
              >
                <p className="text-lg sm:text-xl font-bold leading-relaxed text-white whitespace-pre-wrap break-words max-w-lg">
                  {renderCaptionWithHashtags(post.text, true)}
                </p>
              </div>
            ) : (
              <div className="px-4 pb-3">
                <p className="text-[15px] leading-relaxed text-[#101D35]/90 dark:text-[#EAF2FF]/90 whitespace-pre-wrap break-words">
                  {renderCaptionWithHashtags(post.text)}
                </p>
              </div>
            )
          )
        )}

        {/* Post Video */}
        {post.videoURL && (
          <div className="border-y border-[#101D35]/8 dark:border-white/8 bg-[#081020]">
            <VideoPlayer src={post.videoURL} poster={post.videoThumbURL} variant="feed" />
          </div>
        )}

        {/* Post Image */}
        {post.imageURL && !post.videoURL && (
          <button
            type="button"
            onClick={() => setLightboxImage(post.imageURL)}
            className="block w-full bg-[#EAF2FF]/35 dark:bg-[#16243F] border-y border-[#101D35]/8 dark:border-white/8 focus-visible:outline-none overflow-hidden"
          >
            <ResilientImage
              src={post.imageURL}
              alt={`${displayAuthorName}`}
              className="w-full max-h-[440px] object-cover transition-transform duration-300 hover:scale-[1.01]"
            />
          </button>
        )}

        {/* Counts Summary */}
        <div className="px-4 py-2.5 flex items-center justify-between text-xs text-[#101D35]/60 dark:text-[#EAF2FF]/60 border-b border-[#101D35]/8 dark:border-white/8">
          <div className="flex items-center gap-1.5">
            {topReactionEmojis.length > 0 && (
              <span className="inline-flex items-center -space-x-0.5 text-sm">
                {topReactionEmojis.map((e, i) => (
                  <span key={`${e}-${i}`}>{e}</span>
                ))}
              </span>
            )}
            <span className="tabular-nums font-medium">
              {num(displayLikesCount)} {t('রিঅ্যাকশন', 'Reactions')}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {(post.viewsCount ?? 0) > 0 && (
              <span className="tabular-nums font-medium">
                {num(post.viewsCount || 0)} {t('ভিউ', 'Views')}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowComments((prev) => !prev)}
              className="hover:text-[#397BDB] transition-colors tabular-nums font-medium"
            >
              {num(post.commentsCount)} {t('মন্তব্য', 'Comments')}
            </button>
            {(post.sharesCount ?? 0) > 0 && (
              <span className="tabular-nums font-medium">
                {num(post.sharesCount || 0)} {t('শেয়ার', 'Shares')}
              </span>
            )}
          </div>
        </div>

        {/* Emoji Reaction Tray */}
        {showReactionTray && (
          <div className="grid grid-cols-6 gap-1 px-2 sm:px-3 py-2 bg-[#EAF2FF]/65 dark:bg-[#16243F] border-b border-[#101D35]/8 dark:border-white/8">
            {REACTIONS.map((item) => {
              const selected = myReaction === item.type;
              return (
                <button
                  key={item.type}
                  type="button"
                  onClick={() => void handleSelectReaction(selected ? null : item.type)}
                  disabled={likeBusy}
                  title={lang === 'en' ? item.en : item.bn}
                  className={`min-w-0 w-full min-h-[42px] rounded-xl flex items-center justify-center text-xl transition-transform hover:scale-110 ${
                    selected
                      ? 'bg-[#397BDB]/15 ring-2 ring-[#397BDB]'
                      : 'hover:bg-white dark:hover:bg-[#0F1A2E]'
                  }`}
                >
                  {item.emoji}
                </button>
              );
            })}
          </div>
        )}

        {/* Action Buttons */}
        <div className="grid grid-cols-3 divide-x divide-[#101D35]/8 dark:divide-white/8">
          <div className="flex items-stretch min-w-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              onClick={handlePrimaryReactionClick}
              onContextMenu={(e) => {
                e.preventDefault();
                setShowReactionTray((prev) => !prev);
              }}
              disabled={likeBusy}
              className={`flex-1 min-w-0 min-h-[46px] px-1 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                myReaction
                  ? 'text-[#397BDB] dark:text-[#7BB2FF] bg-[#EAF2FF]/75 dark:bg-[#16243F]'
                  : 'text-[#101D35]/70 dark:text-[#EAF2FF]/75 hover:bg-[#EAF2FF]/45 dark:hover:bg-[#16243F]/70 hover:text-[#397BDB]'
              }`}
            >
              {activeReactionMeta && activeReactionMeta.type !== 'like' ? (
                <span className="text-base leading-none">{activeReactionMeta.emoji}</span>
              ) : (
                <Heart
                  className={`w-[17px] h-[17px] shrink-0 transition-transform ${
                    myReaction ? 'fill-[#397BDB] text-[#397BDB] scale-110' : ''
                  }`}
                />
              )}
              <span className="truncate">
                {activeReactionMeta
                  ? lang === 'en'
                    ? activeReactionMeta.en
                    : activeReactionMeta.bn
                  : t('লাইক', 'Like')}
              </span>
            </motion.button>
            <button
              type="button"
              onClick={() => setShowReactionTray((prev) => !prev)}
              aria-label={t('রিঅ্যাকশন বেছে নিন', 'Choose reaction')}
              className="px-1.5 sm:px-2 min-h-[46px] text-xs text-[#101D35]/45 dark:text-[#EAF2FF]/50 hover:text-[#397BDB] hover:bg-[#EAF2FF]/45 dark:hover:bg-[#16243F]/70 transition-colors shrink-0"
            >
              ▾
            </button>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={() => setShowComments((prev) => !prev)}
            className={`min-w-0 min-h-[46px] px-1 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              showComments
                ? 'text-[#397BDB] dark:text-[#7BB2FF] bg-[#EAF2FF]/60 dark:bg-[#16243F]'
                : 'text-[#101D35]/70 dark:text-[#EAF2FF]/75 hover:bg-[#EAF2FF]/45 dark:hover:bg-[#16243F]/70 hover:text-[#397BDB]'
            }`}
          >
            <MessageCircle className="w-[17px] h-[17px] shrink-0" />
            <span className="truncate">{t('কমেন্ট', 'Comment')}</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            onClick={handleSharePost}
            className={`min-w-0 min-h-[46px] px-1 flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              shareCopied
                ? 'text-[#397BDB] dark:text-[#7BB2FF] bg-[#EAF2FF]/60 dark:bg-[#16243F]'
                : 'text-[#101D35]/70 dark:text-[#EAF2FF]/75 hover:bg-[#EAF2FF]/45 dark:hover:bg-[#16243F]/70 hover:text-[#397BDB]'
            }`}
          >
            {shareCopied ? (
              <>
                <Check className="w-[17px] h-[17px] shrink-0" />
                <span className="truncate">{t('কপি হয়েছে', 'Copied')}</span>
              </>
            ) : (
              <>
                <Share2 className="w-[17px] h-[17px] shrink-0" />
                <span className="truncate">{t('শেয়ার', 'Share')}</span>
              </>
            )}
          </motion.button>
        </div>

        {/* Comments Section */}
        {showComments && (
          <div className="bg-[#EAF2FF]/35 dark:bg-[#081020]/65 border-t border-[#101D35]/8 dark:border-white/8 p-3 sm:p-4 space-y-3">
            {comments.length === 0 ? (
              <p className="text-xs text-[#101D35]/55 dark:text-[#EAF2FF]/60 text-center py-2">
                {t('এখনও কোনো মন্তব্য নেই। প্রথম মন্তব্যটি করুন!', 'No comments yet. Be the first to comment!')}
              </p>
            ) : (
              <div className="space-y-3">
                {comments.map((c) => {
                  const isReply = Boolean(c.parentCommentId);
                  return (
                    <div
                      key={c.id}
                      className={`flex items-start gap-2.5 ${isReply ? 'ml-5 sm:ml-8' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => onAuthorClick(c.authorId)}
                        className="shrink-0 mt-0.5"
                      >
                        <Avatar src={c.authorPhoto} name={c.authorName} size="sm" />
                      </button>
                      <div className="flex-1 min-w-0 bg-white dark:bg-[#0F1A2E] border border-[#101D35]/8 dark:border-white/10 rounded-2xl px-3.5 py-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onAuthorClick(c.authorId)}
                            className="text-xs font-bold text-[#101D35] dark:text-white hover:text-[#397BDB] truncate"
                          >
                            {c.authorName}
                          </button>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] text-[#101D35]/45 dark:text-[#EAF2FF]/45">
                              {relTime(c.createdAt)}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setReplyingTo({ id: c.parentCommentId || c.id, name: c.authorName })
                              }
                              className="text-[11px] font-semibold text-[#397BDB] hover:underline"
                            >
                              {t('উত্তর', 'Reply')}
                            </button>
                            {(c.authorId === currentUser.uid || isAdmin) && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setActionError('');
                                  try {
                                    await deletePostComment(post.id, c.id);
                                  } catch (err) {
                                    setActionError(
                                      err instanceof Error && err.message
                                        ? err.message
                                        : t('মন্তব্য মুছে ফেলা যায়নি।', 'Could not delete comment.')
                                    );
                                  }
                                }}
                                aria-label={t('মন্তব্য মুছুন', 'Delete comment')}
                                className="text-[#101D35]/40 dark:text-[#EAF2FF]/45 hover:text-red-600 p-1"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        {c.replyToName && (
                          <div className="flex items-center gap-1 text-[11px] font-semibold text-[#397BDB] mt-0.5">
                            <CornerDownRight className="w-3 h-3" />
                            <span>@{c.replyToName}</span>
                          </div>
                        )}
                        <p className="text-sm text-[#101D35]/85 dark:text-[#EAF2FF]/90 mt-1 break-words">
                          {c.text}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {replyingTo && (
              <div className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] border border-[#397BDB]/25 text-xs text-[#101D35] dark:text-[#EAF2FF]">
                <span>
                  {t('উত্তর দিচ্ছেন:', 'Replying to:')} <strong>@{replyingTo.name}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="font-semibold text-[#397BDB] hover:underline"
                >
                  {t('বাতিল', 'Cancel')}
                </button>
              </div>
            )}

            {/* Add Comment Form */}
            <form onSubmit={handleAddComment} className="flex items-center gap-2 pt-1">
              <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="sm" />
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                maxLength={1000}
                placeholder={
                  replyingTo
                    ? t(`@${replyingTo.name}-কে উত্তর লিখুন...`, `Reply to @${replyingTo.name}...`)
                    : t('একটি মন্তব্য লিখুন...', 'Write a comment...')
                }
                className="flex-1 min-h-[42px] px-3.5 bg-white dark:bg-[#0F1A2E] border border-[#101D35]/12 dark:border-white/10 rounded-xl text-sm text-[#101D35] dark:text-white placeholder:text-[#101D35]/40 dark:placeholder:text-[#EAF2FF]/40 focus:outline-none focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20"
              />
              <button
                type="submit"
                disabled={!commentText.trim() || commentBusy}
                aria-label={t('মন্তব্য পাঠান', 'Send comment')}
                className="min-w-[42px] min-h-[42px] rounded-xl bg-[#397BDB] hover:bg-[#2F6EC9] disabled:opacity-50 text-white flex items-center justify-center transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        )}
      </article>

      {/* Fullscreen Image Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage('')}
          className="fixed inset-0 z-50 bg-[#081020]/92 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImage('')}
            aria-label={t('ছবি বন্ধ করুন', 'Close image')}
            className="absolute top-[calc(16px+env(safe-area-inset-top,0px))] right-4 min-w-[44px] min-h-[44px] rounded-full bg-white/15 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt={t('বড় ছবি', 'Full image')}
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] rounded-2xl object-contain"
          />
        </div>
      )}

      <ReportModal
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        currentUser={currentUser}
        targetType={post.videoURL ? 'video' : 'post'}
        targetId={post.id}
        targetAuthorId={post.authorId}
        targetLabel={displayAuthorName}
      />
    </>
  );
};
