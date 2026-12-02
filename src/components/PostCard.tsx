import React, { useEffect, useState } from 'react';
import { Check, Heart, MessageCircle, Send, Share2, Trash2, X } from 'lucide-react';
import {
  addPostComment,
  deletePost,
  deletePostComment,
  subscribePostComments,
  subscribePostLikeStatus,
  togglePostLike,
} from '../services/brothersApi';
import type { Post, PostComment, UserPublic } from '../types';
import { formatRelativeTimeBn, toBanglaNumber } from '../utils/image';
import { Avatar, ResilientImage } from './Avatar';
import { VideoPlayer } from './VideoPlayer';

interface PostCardProps {
  post: Post;
  currentUser: UserPublic;
  authorProfile?: UserPublic;
  onAuthorClick: (userId: string) => void;
}

export const PostCard: React.FC<PostCardProps> = ({
  post,
  currentUser,
  authorProfile,
  onAuthorClick,
}) => {
  const [liked, setLiked] = useState(false);
  const [likeBusy, setLikeBusy] = useState(false);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [lightboxImage, setLightboxImage] = useState('');

  const displayAuthorName = authorProfile?.displayName || post.authorName;
  const displayAuthorPhoto = authorProfile?.photoURL ?? post.authorPhoto;
  const isAuthor = post.authorId === currentUser.uid;

  useEffect(() => {
    const unsub = subscribePostLikeStatus(post.id, currentUser.uid, setLiked);
    return () => unsub();
  }, [post.id, currentUser.uid]);

  useEffect(() => {
    if (!showComments) return;
    const unsub = subscribePostComments(post.id, setComments);
    return () => unsub();
  }, [post.id, showComments]);

  const handleToggleLike = async () => {
    if (likeBusy) return;
    setLikeBusy(true);
    try {
      await togglePostLike(post, currentUser, liked);
    } finally {
      setLikeBusy(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || commentBusy) return;
    setCommentBusy(true);
    try {
      await addPostComment(post, currentUser, commentText);
      setCommentText('');
    } finally {
      setCommentBusy(false);
    }
  };

  const handleDeletePost = async () => {
    await deletePost(post);
    setConfirmDelete(false);
  };

  const handleSharePost = async () => {
    const shareTitle = `${displayAuthorName} · brothers`;
    const shareBody = post.text
      ? `${displayAuthorName}: ${post.text}`
      : `${displayAuthorName} brothers-এ একটি পোস্ট শেয়ার করেছেন`;
    const shareUrl =
      typeof window !== 'undefined' && window.location.href.startsWith('http')
        ? window.location.href
        : '';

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
      // User dismissed share sheet or share failed; fallback cleanly below
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl ? `${shareBody}\n${shareUrl}` : shareBody);
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 2000);
      }
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  return (
    <>
      <article className="bg-white border border-slate-200/85 rounded-2xl overflow-hidden shadow-xs transition-shadow hover:shadow-sm">
        {/* Post Header */}
        <div className="p-4 pb-3 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onAuthorClick(post.authorId)}
            className="flex items-center gap-3 text-left min-w-0 group focus-visible:outline-none"
          >
            <Avatar src={displayAuthorPhoto} name={displayAuthorName} size="md" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                {displayAuthorName}
              </p>
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <span>{formatRelativeTimeBn(post.createdAt)}</span>
                <span aria-hidden="true">·</span>
                <span>{post.videoURL ? 'ভিডিও পোস্ট' : 'সবার জন্য'}</span>
              </div>
            </div>
          </button>

          {isAuthor && (
            <div className="shrink-0">
              {confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDeletePost}
                    className="px-3 min-h-[36px] rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors"
                  >
                    মুছুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2.5 min-h-[36px] rounded-lg bg-slate-100 text-slate-700 text-xs font-medium hover:bg-slate-200 transition-colors"
                  >
                    বাতিল
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  aria-label="পোস্ট মুছুন"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Post Text / Caption */}
        {post.text && (
          <div className="px-4 pb-3">
            <p className="text-[15px] leading-relaxed text-slate-800 whitespace-pre-wrap break-words">
              {post.text}
            </p>
          </div>
        )}

        {/* Post Video */}
        {post.videoURL && (
          <div className="border-y border-slate-100 bg-slate-950">
            <VideoPlayer src={post.videoURL} poster={post.videoThumbURL} variant="feed" />
          </div>
        )}

        {/* Post Image */}
        {post.imageURL && !post.videoURL && (
          <button
            type="button"
            onClick={() => setLightboxImage(post.imageURL)}
            className="block w-full bg-slate-100 border-y border-slate-100 focus-visible:outline-none"
          >
            <ResilientImage
              src={post.imageURL}
              alt={`${displayAuthorName}-এর পোস্টের ছবি`}
              className="w-full max-h-[440px] object-cover"
            />
          </button>
        )}

        {/* Counts Summary */}
        <div className="px-4 py-2.5 flex items-center justify-between text-xs text-slate-500 border-b border-slate-100">
          <span className="tabular-nums font-medium">{toBanglaNumber(post.likesCount)} লাইক</span>
          <button
            type="button"
            onClick={() => setShowComments((prev) => !prev)}
            className="hover:text-blue-600 transition-colors tabular-nums font-medium"
          >
            {toBanglaNumber(post.commentsCount)} মন্তব্য
          </button>
        </div>

        {/* Action Buttons */}
        <div className="grid grid-cols-3 divide-x divide-slate-100">
          <button
            type="button"
            onClick={handleToggleLike}
            disabled={likeBusy}
            className={`min-h-[46px] flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              liked
                ? 'text-blue-600 bg-blue-50/60'
                : 'text-slate-600 hover:bg-slate-50 hover:text-blue-600'
            }`}
          >
            <Heart className={`w-[17px] h-[17px] ${liked ? 'fill-blue-600 text-blue-600' : ''}`} />
            <span>{liked ? 'লাইক করা' : 'লাইক'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowComments((prev) => !prev)}
            className={`min-h-[46px] flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              showComments
                ? 'text-blue-600 bg-blue-50/40'
                : 'text-slate-600 hover:bg-slate-50 hover:text-blue-600'
            }`}
          >
            <MessageCircle className="w-[17px] h-[17px]" />
            <span>কমেন্ট</span>
          </button>

          <button
            type="button"
            onClick={handleSharePost}
            className={`min-h-[46px] flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
              shareCopied
                ? 'text-blue-600 bg-blue-50/50'
                : 'text-slate-600 hover:bg-slate-50 hover:text-blue-600'
            }`}
          >
            {shareCopied ? (
              <>
                <Check className="w-[17px] h-[17px]" />
                <span>কপি হয়েছে</span>
              </>
            ) : (
              <>
                <Share2 className="w-[17px] h-[17px]" />
                <span>শেয়ার</span>
              </>
            )}
          </button>
        </div>

        {/* Comments Section */}
        {showComments && (
          <div className="bg-slate-50/70 border-t border-slate-100 p-4 space-y-3.5">
            {comments.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-2">
                এখনও কোনো মন্তব্য নেই। প্রথম মন্তব্যটি করুন!
              </p>
            ) : (
              <div className="space-y-3">
                {comments.map((c) => (
                  <div key={c.id} className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() => onAuthorClick(c.authorId)}
                      className="shrink-0 mt-0.5"
                    >
                      <Avatar src={c.authorPhoto} name={c.authorName} size="sm" />
                    </button>
                    <div className="flex-1 min-w-0 bg-white border border-slate-200/80 rounded-2xl px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onAuthorClick(c.authorId)}
                          className="text-xs font-bold text-slate-900 hover:text-blue-600 truncate"
                        >
                          {c.authorName}
                        </button>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] text-slate-400">
                            {formatRelativeTimeBn(c.createdAt)}
                          </span>
                          {c.authorId === currentUser.uid && (
                            <button
                              type="button"
                              onClick={() => deletePostComment(post.id, c.id)}
                              aria-label="মন্তব্য মুছুন"
                              className="text-slate-400 hover:text-red-600 p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <p className="text-sm text-slate-700 mt-1 break-words">{c.text}</p>
                    </div>
                  </div>
                ))}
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
                placeholder="একটি মন্তব্য লিখুন..."
                className="flex-1 min-h-[42px] px-3.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
              />
              <button
                type="submit"
                disabled={!commentText.trim() || commentBusy}
                aria-label="মন্তব্য পাঠান"
                className="min-w-[42px] min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white flex items-center justify-center transition-colors shrink-0"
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
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImage('')}
            aria-label="ছবি বন্ধ করুন"
            className="absolute top-4 right-4 min-w-[44px] min-h-[44px] rounded-full bg-white/15 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt="বড় ছবি"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </>
  );
};
