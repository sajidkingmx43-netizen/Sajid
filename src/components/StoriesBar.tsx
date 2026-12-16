import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Plus,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { setPostReaction } from '../services/brothersApi';
import type { Post, UserPublic } from '../types';
import { useAppPreferences } from '../utils/i18n';
import { Avatar } from './Avatar';

interface StoriesBarProps {
  currentUser: UserPublic;
  posts: Post[];
  allUsersMap: Map<string, UserPublic>;
  friendIds: Set<string>;
  followingIds: Set<string>;
  onAddStoryClick: () => void;
  onAuthorClick: (userId: string) => void;
}

interface AuthorStoryGroup {
  authorId: string;
  authorName: string;
  authorPhoto: string;
  items: Post[];
  hasUnseen: boolean;
}

const SEEN_STORIES_KEY = 'brothers_seen_stories_v1';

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
  posts,
  allUsersMap,
  friendIds,
  followingIds,
  onAddStoryClick,
  onAuthorClick,
}) => {
  const { t, relTime, num } = useAppPreferences();
  const [seenIds, setSeenIds] = useState<Set<string>>(() => readSeenStoryIds());
  const [viewerGroupIdx, setViewerGroupIdx] = useState<number | null>(null);
  const [viewerItemIdx, setViewerItemIdx] = useState(0);
  const [likeBusy, setLikeBusy] = useState(false);

  const storyGroups = useMemo<AuthorStoryGroup[]>(() => {
    const mediaPosts = posts.filter((p) => Boolean(p.imageURL || p.videoURL));
    const grouped = new Map<string, Post[]>();

    for (const p of mediaPosts) {
      const list = grouped.get(p.authorId) || [];
      if (list.length < 5) {
        list.push(p);
        grouped.set(p.authorId, list);
      }
    }

    const list: AuthorStoryGroup[] = [];
    for (const [authorId, items] of grouped.entries()) {
      const prof = allUsersMap.get(authorId);
      const authorName = prof?.displayName || items[0].authorName;
      const authorPhoto = prof?.photoURL ?? items[0].authorPhoto;
      const hasUnseen = items.some((item) => !seenIds.has(item.id));
      list.push({ authorId, authorName, authorPhoto, items, hasUnseen });
    }

    list.sort((a, b) => {
      if (a.authorId === currentUser.uid) return -1;
      if (b.authorId === currentUser.uid) return 1;
      const aFriend = friendIds.has(a.authorId) || followingIds.has(a.authorId) ? 1 : 0;
      const bFriend = friendIds.has(b.authorId) || followingIds.has(b.authorId) ? 1 : 0;
      if (aFriend !== bFriend) return bFriend - aFriend;
      if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
      const ta = a.items[0]?.createdAt?.toMillis?.() ?? 0;
      const tb = b.items[0]?.createdAt?.toMillis?.() ?? 0;
      return tb - ta;
    });

    return list.slice(0, 18);
  }, [posts, allUsersMap, friendIds, followingIds, currentUser.uid, seenIds]);

  const activeGroup =
    viewerGroupIdx !== null && viewerGroupIdx >= 0 && viewerGroupIdx < storyGroups.length
      ? storyGroups[viewerGroupIdx]
      : null;
  const activePost =
    activeGroup && viewerItemIdx >= 0 && viewerItemIdx < activeGroup.items.length
      ? activeGroup.items[viewerItemIdx]
      : null;

  useEffect(() => {
    if (!activePost) return;
    if (seenIds.has(activePost.id)) return;
    const next = new Set(seenIds);
    next.add(activePost.id);
    setSeenIds(next);
    persistSeenStoryIds(next);
  }, [activePost, seenIds]);

  const openStoryGroup = (idx: number) => {
    setViewerGroupIdx(idx);
    setViewerItemIdx(0);
  };

  const goNextStory = () => {
    if (!activeGroup || viewerGroupIdx === null) return;
    if (viewerItemIdx + 1 < activeGroup.items.length) {
      setViewerItemIdx((prev) => prev + 1);
      return;
    }
    if (viewerGroupIdx + 1 < storyGroups.length) {
      setViewerGroupIdx((prev) => (prev !== null ? prev + 1 : null));
      setViewerItemIdx(0);
      return;
    }
    setViewerGroupIdx(null);
  };

  const goPrevStory = () => {
    if (!activeGroup || viewerGroupIdx === null) return;
    if (viewerItemIdx > 0) {
      setViewerItemIdx((prev) => prev - 1);
      return;
    }
    if (viewerGroupIdx > 0) {
      const prevGroup = storyGroups[viewerGroupIdx - 1];
      setViewerGroupIdx(viewerGroupIdx - 1);
      setViewerItemIdx(Math.max(0, prevGroup.items.length - 1));
    }
  };

  const handleToggleStoryLike = async () => {
    if (!activePost || likeBusy) return;
    const myReaction = activePost.reactions?.[currentUser.uid] ?? null;
    setLikeBusy(true);
    try {
      await setPostReaction(
        activePost,
        currentUser,
        myReaction !== null,
        myReaction ? null : 'love'
      );
    } finally {
      setLikeBusy(false);
    }
  };

  const activeLiked = Boolean(activePost?.reactions?.[currentUser.uid]);

  return (
    <>
      <section
        aria-label={t('স্টোরিজ', 'Stories')}
        className="brothers-surface rounded-none sm:rounded-2xl border-x-0 sm:border-x py-3 px-3 sm:px-3.5"
      >
        <div className="flex items-center gap-3 overflow-x-auto no-scrollbar pb-0.5">
          {/* Add Story Tile */}
          <button
            type="button"
            onClick={onAddStoryClick}
            className="group flex flex-col items-center gap-1.5 shrink-0 w-[68px] focus-visible:outline-none"
          >
            <div className="relative p-[2.5px] rounded-full bg-[#EAF2FF] dark:bg-[#16243F] border border-[#397BDB]/30 group-hover:border-[#397BDB] transition-colors">
              <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="lg" />
              <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#397BDB] text-white border-2 border-white dark:border-[#0F1A2E] flex items-center justify-center shadow-xs">
                <Plus className="w-3 h-3 stroke-[3]" />
              </span>
            </div>
            <span className="text-[11px] font-semibold text-[#101D35] dark:text-[#EAF2FF] truncate w-full text-center">
              {t('নতুন স্টোরি', 'Add Story')}
            </span>
          </button>

          {storyGroups.length === 0 ? (
            <div className="flex-1 min-w-[200px] px-3 py-2 rounded-2xl bg-[#EAF2FF]/55 dark:bg-[#16243F]/75 border border-[#397BDB]/15 text-xs text-[#101D35]/70 dark:text-[#EAF2FF]/75">
              {t(
                'ছবি বা ভিডিও পোস্ট করলে বন্ধুদের হাইলাইট এখানে স্টোরি আকারে দেখা যাবে।',
                'Photo and video highlights from your community will appear here.'
              )}
            </div>
          ) : (
            storyGroups.map((group, idx) => (
              <motion.button
                key={group.authorId}
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => openStoryGroup(idx)}
                className="group flex flex-col items-center gap-1.5 shrink-0 w-[68px] focus-visible:outline-none"
              >
                <div
                  className={`p-[2.5px] rounded-full transition-transform group-hover:scale-[1.03] ${
                    group.hasUnseen
                      ? 'brothers-story-ring'
                      : 'bg-[#101D35]/15 dark:bg-white/20'
                  }`}
                >
                  <div className="p-[2px] rounded-full bg-white dark:bg-[#0F1A2E]">
                    <Avatar src={group.authorPhoto} name={group.authorName} size="lg" />
                  </div>
                </div>
                <span className="text-[11px] font-semibold text-[#101D35]/85 dark:text-[#EAF2FF]/90 truncate w-full text-center">
                  {group.authorId === currentUser.uid
                    ? t('আপনি', 'You')
                    : group.authorName.split(' ')[0]}
                </span>
              </motion.button>
            ))
          )}
        </div>
      </section>

      {/* Fullscreen Story Viewer Modal */}
      <AnimatePresence>
        {activeGroup && activePost && (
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
              {/* Top Progress Bars */}
              <div className="absolute top-0 inset-x-0 z-20 pt-[calc(10px+env(safe-area-inset-top,0px))] px-3 bg-gradient-to-b from-[#081020]/85 via-[#081020]/45 to-transparent pb-6">
                <div className="grid gap-1 mb-2.5" style={{ gridTemplateColumns: `repeat(${activeGroup.items.length}, minmax(0, 1fr))` }}>
                  {activeGroup.items.map((item, idx) => (
                    <div
                      key={item.id}
                      className="h-1 rounded-full bg-white/25 overflow-hidden"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          idx <= viewerItemIdx ? 'bg-white w-full' : 'w-0'
                        }`}
                      />
                    </div>
                  ))}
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
                      <p className="text-[11px] text-[#EAF2FF]/75">
                        {relTime(activePost.createdAt)}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setViewerGroupIdx(null)}
                    aria-label={t('বন্ধ করুন', 'Close')}
                    className="min-w-[40px] min-h-[40px] rounded-full bg-black/35 hover:bg-black/55 text-white flex items-center justify-center shrink-0"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Media Body */}
              <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
                {activePost.videoURL ? (
                  <video
                    key={activePost.id}
                    src={activePost.videoURL}
                    poster={activePost.videoThumbURL || undefined}
                    autoPlay
                    playsInline
                    controls
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <img
                    key={activePost.id}
                    src={activePost.imageURL}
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

              {/* Bottom Caption & Actions */}
              <div className="z-20 px-4 pt-4 pb-[calc(14px+env(safe-area-inset-bottom,0px))] bg-gradient-to-t from-[#081020] via-[#081020]/90 to-transparent space-y-3">
                {activePost.text && (
                  <p className="text-xs sm:text-sm text-[#EAF2FF] line-clamp-3 leading-relaxed">
                    {activePost.text}
                  </p>
                )}

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={goPrevStory}
                      className="sm:hidden min-w-[40px] min-h-[40px] rounded-xl bg-white/10 text-white flex items-center justify-center"
                      aria-label={t('আগেরটি', 'Previous')}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={goNextStory}
                      className="sm:hidden min-w-[40px] min-h-[40px] rounded-xl bg-white/10 text-white flex items-center justify-center"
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
                      className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-white/12 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
                    >
                      <UserIcon className="w-3.5 h-3.5" />
                      <span>{t('প্রোফাইল', 'Profile')}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={likeBusy}
                    onClick={() => void handleToggleStoryLike()}
                    className={`inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl text-xs font-bold transition-colors ${
                      activeLiked
                        ? 'bg-[#397BDB] text-white'
                        : 'bg-white/14 hover:bg-white/22 text-white'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${activeLiked ? 'fill-white' : ''}`} />
                    <span className="tabular-nums">{num(activePost.likesCount)}</span>
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
