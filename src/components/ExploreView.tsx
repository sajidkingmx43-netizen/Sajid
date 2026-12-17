import React, { useMemo, useState } from 'react';
import {
  Compass,
  Film,
  Flame,
  Hash,
  Play,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toggleFollowCreator } from '../services/brothersApi';
import type { FollowEdge, Friendship, Post, UserPublic } from '../types';
import { getMutualConnectionsForUser } from '../utils/achievements';
import { useAppPreferences } from '../utils/i18n';
import { Avatar } from './Avatar';
import { PostCard } from './PostCard';

interface ExploreViewProps {
  currentUser: UserPublic;
  posts: Post[];
  videoPosts: Post[];
  allUsers: UserPublic[];
  allUsersMap: Map<string, UserPublic>;
  friendships: Friendship[];
  follows: FollowEdge[];
  savedPostIds: Set<string>;
  isAdmin: boolean;
  onToggleSave: (postId: string, currentlySaved: boolean) => void;
  onAuthorClick: (userId: string) => void;
  onOpenReelsWithTag: (query: string) => void;
  onHashtagFilter: (tag: string) => void;
}

type ExploreSection = 'trending' | 'videos' | 'members';

export const ExploreView: React.FC<ExploreViewProps> = ({
  currentUser,
  posts,
  videoPosts,
  allUsers,
  allUsersMap,
  friendships,
  follows,
  savedPostIds,
  isAdmin,
  onToggleSave,
  onAuthorClick,
  onOpenReelsWithTag,
  onHashtagFilter,
}) => {
  const { t, num, relTime } = useAppPreferences();
  const [section, setSection] = useState<ExploreSection>('trending');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [followBusyUid, setFollowBusyUid] = useState<string | null>(null);

  const myFollowingIds = useMemo(() => {
    const set = new Set<string>();
    for (const edge of follows) {
      if (edge.followerId === currentUser.uid) {
        set.add(edge.followingId);
      }
    }
    return set;
  }, [follows, currentUser.uid]);

  const myFriendIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of friendships) {
      if (f.status === 'accepted' && f.users.includes(currentUser.uid)) {
        const other = f.users.find((u) => u !== currentUser.uid);
        if (other) set.add(other);
      }
    }
    return set;
  }, [friendships, currentUser.uid]);

  const trendingHashtags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const post of posts) {
      for (const rawTag of post.hashtags || []) {
        const tag = rawTag.toLowerCase();
        if (!tag) continue;
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12);
  }, [posts]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const trendingPosts = useMemo(() => {
    const now = Date.now();
    const scorePost = (p: Post) => {
      const ageHours = Math.max(1, (now - (p.createdAt?.toMillis?.() ?? now)) / 3600000);
      const engagement =
        (p.likesCount || 0) * 2 +
        (p.commentsCount || 0) * 3 +
        (p.sharesCount || 0) * 3 +
        (p.viewsCount || 0) * 0.15;
      return (engagement + 1) / Math.pow(ageHours + 2, 0.45);
    };

    return posts
      .filter((p) => {
        if (selectedTag && !(p.hashtags || []).map((h) => h.toLowerCase()).includes(selectedTag)) {
          return false;
        }
        if (!normalizedQuery) return true;
        return (
          (p.text || '').toLowerCase().includes(normalizedQuery) ||
          (allUsersMap.get(p.authorId)?.displayName || p.authorName)
            .toLowerCase()
            .includes(normalizedQuery)
        );
      })
      .sort((a, b) => scorePost(b) - scorePost(a));
  }, [posts, selectedTag, normalizedQuery, allUsersMap]);

  const popularVideos = useMemo(() => {
    const combined = [...videoPosts];
    const seen = new Set(combined.map((v) => v.id));
    for (const p of posts) {
      if ((p.mediaType === 'video' || p.videoURL) && !seen.has(p.id)) {
        combined.push(p);
        seen.add(p.id);
      }
    }
    return combined
      .filter((v) => {
        if (selectedTag && !(v.hashtags || []).map((h) => h.toLowerCase()).includes(selectedTag)) {
          return false;
        }
        if (!normalizedQuery) return true;
        return (
          (v.text || '').toLowerCase().includes(normalizedQuery) ||
          (allUsersMap.get(v.authorId)?.displayName || v.authorName)
            .toLowerCase()
            .includes(normalizedQuery)
        );
      })
      .sort((a, b) => {
        const sa = (a.viewsCount || 0) + (a.likesCount || 0) * 3 + (a.commentsCount || 0) * 4;
        const sb = (b.viewsCount || 0) + (b.likesCount || 0) * 3 + (b.commentsCount || 0) * 4;
        return sb - sa;
      });
  }, [videoPosts, posts, selectedTag, normalizedQuery, allUsersMap]);

  const { activeMembers, newMembers } = useMemo(() => {
    const others = allUsers.filter((u) => {
      if (u.uid === currentUser.uid) return false;
      if (!normalizedQuery) return true;
      return (
        u.displayName.toLowerCase().includes(normalizedQuery) ||
        (u.bio || '').toLowerCase().includes(normalizedQuery)
      );
    });

    const active = others
      .filter((u) => Boolean(u.isOnline))
      .sort((a, b) => (b.lastSeen?.toMillis?.() ?? 0) - (a.lastSeen?.toMillis?.() ?? 0))
      .slice(0, 12);

    const newest = [...others]
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0))
      .slice(0, 16);

    return { activeMembers: active, newMembers: newest };
  }, [allUsers, currentUser.uid, normalizedQuery]);

  const handleToggleFollow = async (target: UserPublic) => {
    if (followBusyUid) return;
    setFollowBusyUid(target.uid);
    try {
      await toggleFollowCreator(currentUser, target, myFollowingIds.has(target.uid));
    } finally {
      setFollowBusyUid(null);
    }
  };

  const renderMemberCard = (member: UserPublic, badgeLabel?: string) => {
    const isFollowing = myFollowingIds.has(member.uid);
    const mutual = getMutualConnectionsForUser(
      currentUser.uid,
      member.uid,
      myFriendIds,
      follows,
      allUsersMap
    );

    return (
      <div
        key={member.uid}
        className="brothers-surface rounded-2xl p-3 flex items-center justify-between gap-3"
      >
        <button
          type="button"
          onClick={() => onAuthorClick(member.uid)}
          className="flex items-center gap-3 min-w-0 flex-1 text-left"
        >
          <Avatar
            src={member.photoURL}
            name={member.displayName}
            size="md"
            showOnline={Boolean(member.isOnline)}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className="text-sm font-bold text-[#101D35] dark:text-white truncate">
                {member.displayName}
              </p>
              {badgeLabel && (
                <span className="px-1.5 py-0.5 rounded-md bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#7BB2FF] text-[10px] font-bold shrink-0">
                  {badgeLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-[#101D35]/60 dark:text-[#EAF2FF]/65 truncate">
              {mutual.count > 0
                ? t(
                    `${num(mutual.count)} জন পারস্পরিক সংযোগ`,
                    `${num(mutual.count)} mutual connections`
                  )
                : member.bio || t('BROTHERS সদস্য', 'BROTHERS Member')}
            </p>
          </div>
        </button>

        <button
          type="button"
          disabled={followBusyUid === member.uid}
          onClick={() => void handleToggleFollow(member)}
          className={`inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl text-xs font-bold shrink-0 transition-colors ${
            isFollowing
              ? 'bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#7BB2FF]'
              : 'bg-[#397BDB] hover:bg-[#2F6EC9] text-white'
          }`}
        >
          {isFollowing ? (
            <>
              <UserCheck className="w-3.5 h-3.5" />
              <span>{t('ফলোয়িং', 'Following')}</span>
            </>
          ) : (
            <>
              <UserPlus className="w-3.5 h-3.5" />
              <span>{t('ফলো', 'Follow')}</span>
            </>
          )}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-6">
      {/* Header Banner */}
      <section className="brothers-surface rounded-none sm:rounded-2xl border-x-0 sm:border-x p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#101D35] to-[#397BDB] text-white flex items-center justify-center shrink-0">
              <Compass className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-[#101D35] dark:text-white truncate">
                {t('এক্সপ্লোর কমিউনিটি', 'Explore BROTHERS')}
              </h1>
              <p className="text-xs text-[#101D35]/60 dark:text-[#EAF2FF]/65 truncate">
                {t(
                  'ট্রেন্ডিং পোস্ট, জনপ্রিয় ভিডিও, হ্যাশট্যাগ ও নতুন সদস্য খুঁজুন',
                  'Discover trending posts, popular videos, hashtags, and members'
                )}
              </p>
            </div>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-[#101D35]/45 dark:text-[#EAF2FF]/50 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t(
              'পোস্ট, ভিডিও, সদস্য বা #হ্যাশট্যাগ খুঁজুন...',
              'Search posts, videos, members, or #hashtags...'
            )}
            className="w-full min-h-[42px] pl-10 pr-9 rounded-xl bg-[#EAF2FF]/55 dark:bg-[#16243F] border border-[#101D35]/10 dark:border-white/10 text-sm text-[#101D35] dark:text-white placeholder:text-[#101D35]/45 dark:placeholder:text-[#EAF2FF]/45 focus:outline-none focus:border-[#397BDB]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={t('মুছুন', 'Clear')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#101D35]/50 dark:text-[#EAF2FF]/60"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Section Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[#EAF2FF]/75 dark:bg-[#16243F]">
          {(
            [
              { id: 'trending', icon: Flame, label: t('ট্রেন্ডিং', 'Trending') },
              { id: 'videos', icon: Film, label: t('জনপ্রিয় ভিডিও', 'Popular Videos') },
              { id: 'members', icon: Users, label: t('সদস্যবৃন্দ', 'Members') },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`min-h-[40px] px-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#0F1A2E] text-[#397BDB] shadow-xs'
                    : 'text-[#101D35]/70 dark:text-[#EAF2FF]/75'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Trending Hashtags */}
        {trendingHashtags.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-0.5">
            {selectedTag && (
              <button
                type="button"
                onClick={() => setSelectedTag('')}
                className="inline-flex items-center gap-1 px-3 min-h-[34px] rounded-xl bg-[#101D35] text-white text-xs font-bold shrink-0"
              >
                <span>#{selectedTag}</span>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {trendingHashtags.map(([tag, count]) => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setSelectedTag(active ? '' : tag)}
                  className={`inline-flex items-center gap-1 px-3 min-h-[34px] rounded-xl text-xs font-semibold shrink-0 transition-colors ${
                    active
                      ? 'bg-[#397BDB] text-white'
                      : 'bg-[#EAF2FF]/80 dark:bg-[#16243F] text-[#397BDB] dark:text-[#7BB2FF] hover:bg-[#EAF2FF]'
                  }`}
                >
                  <Hash className="w-3 h-3" />
                  <span>{tag}</span>
                  <span className="opacity-70 tabular-nums">({num(count)})</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Section Content */}
      {section === 'trending' && (
        <div className="space-y-4">
          {trendingPosts.length === 0 ? (
            <div className="brothers-surface rounded-none sm:rounded-2xl p-8 text-center text-sm text-[#101D35]/65 dark:text-[#EAF2FF]/65">
              {t('এই মুহূর্তে কোনো মিল পাওয়া যায়নি।', 'No trending posts matched your filter.')}
            </div>
          ) : (
            trendingPosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                currentUser={currentUser}
                authorProfile={allUsersMap.get(post.authorId)}
                isSaved={savedPostIds.has(post.id)}
                onToggleSave={onToggleSave}
                isAdmin={isAdmin}
                onAuthorClick={onAuthorClick}
                onHashtagClick={(tag) => {
                  setSelectedTag(tag);
                  onHashtagFilter(tag);
                }}
              />
            ))
          )}
        </div>
      )}

      {section === 'videos' && (
        <div className="px-3 sm:px-0">
          {popularVideos.length === 0 ? (
            <div className="brothers-surface rounded-2xl p-8 text-center text-sm text-[#101D35]/65 dark:text-[#EAF2FF]/65">
              {t('এখনও কোনো জনপ্রিয় ভিডিও নেই।', 'No videos available to explore yet.')}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {popularVideos.map((video) => {
                const author = allUsersMap.get(video.authorId);
                const authorName = author?.displayName || video.authorName;
                return (
                  <div
                    key={video.id}
                    className="brothers-surface rounded-2xl overflow-hidden flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenReelsWithTag(video.hashtags?.[0] || authorName)}
                      className="relative aspect-video bg-[#081020] overflow-hidden group text-left"
                    >
                      {video.videoThumbURL ? (
                        <img
                          src={video.videoThumbURL}
                          alt={authorName}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <video
                          src={video.videoURL}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent flex items-center justify-center">
                        <span className="w-12 h-12 rounded-full bg-[#397BDB]/90 text-white flex items-center justify-center shadow-lg">
                          <Play className="w-5 h-5 fill-white ml-0.5" />
                        </span>
                      </div>
                      <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[11px] font-bold text-white">
                        <span className="truncate">{authorName}</span>
                        <span className="tabular-nums shrink-0 bg-black/55 px-2 py-0.5 rounded-lg">
                          {num(video.viewsCount || 0)} {t('ভিউ', 'Views')}
                        </span>
                      </div>
                    </button>
                    <div className="p-3 space-y-1.5">
                      <p className="text-xs font-medium text-[#101D35] dark:text-[#EAF2FF] line-clamp-2">
                        {video.text || t('রিলস ভিডিও', 'Reels Video')}
                      </p>
                      <div className="flex items-center justify-between text-[11px] text-[#101D35]/55 dark:text-[#EAF2FF]/60 tabular-nums">
                        <span>{relTime(video.createdAt)}</span>
                        <span>
                          {num(video.likesCount)} ❤️ · {num(video.commentsCount)} 💬
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {section === 'members' && (
        <div className="space-y-4 px-3 sm:px-0">
          {activeMembers.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2 px-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#101D35]/75 dark:text-[#EAF2FF]/80">
                  {t('এখন সক্রিয় সদস্য', 'Active Members Now')} ({num(activeMembers.length)})
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {activeMembers.map((member) =>
                  renderMemberCard(member, t('অ্যাক্টিভ', 'Online'))
                )}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <div className="flex items-center gap-2 px-1">
              <Sparkles className="w-4 h-4 text-[#397BDB]" />
              <h2 className="text-xs font-extrabold uppercase tracking-wide text-[#101D35]/75 dark:text-[#EAF2FF]/80">
                {t('নতুন ও কমিউনিটি সদস্য', 'New & Community Members')}
              </h2>
            </div>
            {newMembers.length === 0 ? (
              <div className="brothers-surface rounded-2xl p-6 text-center text-xs text-[#101D35]/60 dark:text-[#EAF2FF]/65">
                {t('কোনো সদস্য পাওয়া যায়নি।', 'No members matched your search.')}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {newMembers.map((member) => renderMemberCard(member))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
