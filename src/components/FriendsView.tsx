import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  MessageCircle,
  Search,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  acceptFriendRequest,
  getPairId,
  removeFriendship,
  sendFriendRequest,
  toggleFollowCreator,
} from '../services/brothersApi';
import type { FollowEdge, Friendship, UserPublic } from '../types';
import { getMutualConnectionsForUser } from '../utils/achievements';
import { useAppPreferences } from '../utils/i18n';
import { isUserOnline } from '../utils/image';
import { Avatar } from './Avatar';

interface FriendsViewProps {
  currentUser: UserPublic;
  allUsers: UserPublic[];
  friendships: Friendship[];
  follows?: FollowEdge[];
  onSelectUser: (userId: string) => void;
  onStartChat: (friendId: string) => void;
}

export const FriendsView: React.FC<FriendsViewProps> = ({
  currentUser,
  allUsers,
  friendships,
  follows = [],
  onSelectUser,
  onStartChat,
}) => {
  const { t, num } = useAppPreferences();
  const [activeSubTab, setActiveSubTab] = useState<'discover' | 'requests' | 'friends'>('discover');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const userMap = useMemo(() => {
    const map = new Map<string, UserPublic>();
    for (const u of allUsers) {
      map.set(u.uid, u);
    }
    return map;
  }, [allUsers]);

  const friendshipMap = useMemo(() => {
    const map = new Map<string, Friendship>();
    for (const f of friendships) {
      map.set(f.id, f);
    }
    return map;
  }, [friendships]);

  const followingSet = useMemo(() => {
    const s = new Set<string>();
    for (const f of follows) {
      if (f.followerId === currentUser.uid) s.add(f.followingId);
    }
    return s;
  }, [follows, currentUser.uid]);

  const incomingRequests = useMemo(
    () =>
      friendships.filter(
        (f) => f.status === 'pending' && f.receiverId === currentUser.uid
      ),
    [friendships, currentUser.uid]
  );

  const acceptedFriends = useMemo(() => {
    return friendships
      .filter((f) => f.status === 'accepted')
      .map((f) => {
        const otherId = f.users.find((id) => id !== currentUser.uid) || '';
        return { friendship: f, user: userMap.get(otherId) };
      })
      .filter((item): item is { friendship: Friendship; user: UserPublic } => Boolean(item.user));
  }, [friendships, currentUser.uid, userMap]);

  const myFriendIds = useMemo(() => {
    const s = new Set<string>();
    for (const f of friendships) {
      if (f.status === 'accepted' && f.users.includes(currentUser.uid)) {
        const other = f.users.find((id) => id !== currentUser.uid);
        if (other) s.add(other);
      }
    }
    return s;
  }, [friendships, currentUser.uid]);

  const otherUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (u.uid === currentUser.uid) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.bio.toLowerCase().includes(q)
      );
    });
  }, [allUsers, currentUser.uid, searchQuery]);

  const suggestedPeople = useMemo(() => {
    if (searchQuery.trim()) return [];
    return allUsers
      .filter((u) => {
        if (u.uid === currentUser.uid) return false;
        const { pairId } = getPairId(currentUser.uid, u.uid);
        return !friendshipMap.has(pairId);
      })
      .map((person) => {
        const mutual = getMutualConnectionsForUser(
          currentUser.uid,
          person.uid,
          myFriendIds,
          follows,
          userMap
        );
        const score = mutual.count * 10 + (isUserOnline(person) ? 3 : 0) + (followingSet.has(person.uid) ? 2 : 0);
        return { person, mutual, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  }, [allUsers, currentUser.uid, friendshipMap, myFriendIds, follows, userMap, followingSet, searchQuery]);

  const handleSend = async (target: UserPublic) => {
    setBusyId(target.uid);
    setErrorMsg('');
    try {
      await sendFriendRequest(currentUser, target);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('বন্ধুত্বের অনুরোধ পাঠানো যায়নি।', 'Could not send friend request.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleAccept = async (f: Friendship) => {
    setBusyId(f.id);
    setErrorMsg('');
    try {
      await acceptFriendRequest(f, currentUser);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('অনুরোধ গ্রহণ করা যায়নি।', 'Could not accept friend request.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (pairId: string) => {
    setBusyId(pairId);
    setErrorMsg('');
    try {
      await removeFriendship(pairId);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('বন্ধুত্ব আপডেট করা যায়নি।', 'Could not update friendship.')
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleFollow = async (target: UserPublic, isFollowing: boolean) => {
    setBusyId(`follow_${target.uid}`);
    setErrorMsg('');
    try {
      await toggleFollowCreator(currentUser, target, isFollowing);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('ফলো অবস্থা পরিবর্তন করা যায়নি।', 'Could not update follow status.')
      );
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-2.5 sm:space-y-4">
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-extrabold text-[#101D35] dark:text-slate-100">
            {t('বন্ধু ও কমিউনিটি', 'Friends & Community')}
          </h1>
          <span className="px-2.5 py-1 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] text-xs font-semibold text-[#101D35] dark:text-[#8AB9FF] tabular-nums">
            {num(acceptedFriends.length)} {t('জন বন্ধু', 'Friends')}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#EAF2FF]/75 dark:bg-[#081020] rounded-2xl border border-[#D5E3F9]/70 dark:border-[#1E3156]">
          <button
            type="button"
            onClick={() => setActiveSubTab('discover')}
            className={`min-h-[44px] px-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap ${
              activeSubTab === 'discover'
                ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#101D35] dark:hover:text-white'
            }`}
          >
            {t('বন্ধু খুঁজুন', 'Discover')}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('requests')}
            className={`min-h-[44px] px-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap tabular-nums ${
              activeSubTab === 'requests'
                ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#101D35] dark:hover:text-white'
            }`}
          >
            {t('অনুরোধ', 'Requests')} ({num(incomingRequests.length)})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('friends')}
            className={`min-h-[44px] px-2 text-xs font-semibold rounded-xl transition-all whitespace-nowrap tabular-nums ${
              activeSubTab === 'friends'
                ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-[#101D35] dark:hover:text-white'
            }`}
          >
            {t('আমার বন্ধু', 'Friends')} ({num(acceptedFriends.length)})
          </button>
        </div>

        {activeSubTab === 'discover' && (
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('নাম বা পরিচিতি দিয়ে খুঁজুন...', 'Search by name or bio...')}
              className="w-full min-h-[46px] pl-10 pr-4 bg-[#F7FAFF] dark:bg-[#081020] border border-[#D5E3F9] dark:border-[#1E3156] rounded-xl text-sm text-[#101D35] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#081020] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/20"
            />
          </div>
        )}

        {errorMsg && (
          <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              aria-label={t('বন্ধ করুন', 'Dismiss')}
              className="p-1.5 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/50 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Incoming Requests View */}
      {activeSubTab === 'requests' && (
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl divide-y divide-[#E3ECFA] dark:divide-[#1E3156] overflow-hidden">
          {incomingRequests.length === 0 ? (
            <div className="p-8 text-center">
              <Users className="w-8 h-8 text-[#397BDB]/40 dark:text-[#8AB9FF]/40 mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#101D35] dark:text-slate-200">
                {t('নতুন কোনো অনুরোধ নেই', 'No new requests')}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t(
                  'কেউ আপনাকে বন্ধুত্বের অনুরোধ পাঠালে এখানে দেখা যাবে।',
                  'Friend requests sent to you will appear here.'
                )}
              </p>
            </div>
          ) : (
            incomingRequests.map((req) => {
              const requester = userMap.get(req.requesterId);
              if (!requester) return null;
              return (
                <div key={req.id} className="p-3.5 sm:p-4 flex items-center justify-between gap-2 sm:gap-3 hover:bg-[#EAF2FF]/45 dark:hover:bg-[#16243F] transition-colors">
                  <button
                    type="button"
                    onClick={() => onSelectUser(requester.uid)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <Avatar src={requester.photoURL} name={requester.displayName} size="lg" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#101D35] dark:text-slate-100 truncate">
                        {requester.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {requester.bio || t('BROTHERS সদস্য', 'BROTHERS member')}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleAccept(req)}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:from-[#16243F] hover:to-[#4B8CE6] text-white text-xs font-semibold transition-all shadow-xs"
                    >
                      <Check className="w-4 h-4" />
                      {t('গ্রহণ', 'Accept')}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleRemove(req.id)}
                      aria-label={t('অনুরোধ বাতিল করুন', 'Decline request')}
                      className="min-w-[44px] min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] dark:hover:bg-[#1E3156] text-[#101D35] dark:text-slate-300 flex items-center justify-center transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Accepted Friends View */}
      {activeSubTab === 'friends' && (
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl divide-y divide-[#E3ECFA] dark:divide-[#1E3156] overflow-hidden">
          {acceptedFriends.length === 0 ? (
            <div className="p-8 text-center">
              <Users className="w-8 h-8 text-[#397BDB]/40 dark:text-[#8AB9FF]/40 mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#101D35] dark:text-slate-200">
                {t('আপনার বন্ধু তালিকা খালি', 'Your friend list is empty')}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t(
                  'বন্ধু খুঁজুন ট্যাব থেকে পরিচিত মানুষদের বন্ধু হিসেবে যোগ করুন।',
                  'Find people you know in Discover to connect.'
                )}
              </p>
            </div>
          ) : (
            acceptedFriends.map(({ friendship, user }) => {
              const online = isUserOnline(user);
              return (
                <div key={friendship.id} className="p-3.5 sm:p-4 flex items-center justify-between gap-2 sm:gap-3 hover:bg-[#EAF2FF]/45 dark:hover:bg-[#16243F] transition-colors">
                  <button
                    type="button"
                    onClick={() => onSelectUser(user.uid)}
                    className="flex items-center gap-3 min-w-0 text-left flex-1"
                  >
                    <div className="relative shrink-0">
                      <Avatar src={user.photoURL} name={user.displayName} size="lg" />
                      {online && (
                        <span
                          aria-label={t('অনলাইন', 'Online')}
                          className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-white dark:border-[#0F1A2E] absolute bottom-0 right-0"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#101D35] dark:text-slate-100 truncate">
                        {user.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {online ? t('এখন সক্রিয়', 'Active now') : user.bio || t('BROTHERS সদস্য', 'BROTHERS member')}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartChat(user.uid)}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:from-[#16243F] hover:to-[#4B8CE6] text-white text-xs font-semibold transition-all shadow-xs"
                    >
                      <MessageCircle className="w-4 h-4" />
                      {t('মেসেজ', 'Message')}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === friendship.id}
                      onClick={() => handleRemove(friendship.id)}
                      aria-label={t('বন্ধু থেকে সরান', 'Unfriend')}
                      className="min-w-[44px] min-h-[44px] rounded-xl border border-[#D5E3F9] dark:border-[#1E3156] hover:border-red-200 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
                    >
                      <UserMinus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* Discover People View */}
      {activeSubTab === 'discover' && (
        <div className="space-y-3">
          {suggestedPeople.length > 0 && (
            <section className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#397BDB]" />
                  <h2 className="text-xs sm:text-sm font-extrabold text-[#101D35] dark:text-white">
                    {t('আপনার পরিচিত হতে পারেন', 'People You May Know')}
                  </h2>
                </div>
                <span className="text-[11px] font-semibold text-[#101D35]/55 dark:text-[#EAF2FF]/60 tabular-nums">
                  {num(suggestedPeople.length)} {t('জন প্রস্তাবিত', 'Suggested')}
                </span>
              </div>

              <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1">
                {suggestedPeople.map(({ person, mutual }) => (
                  <div
                    key={person.uid}
                    className="w-[152px] shrink-0 rounded-2xl bg-[#EAF2FF]/55 dark:bg-[#16243F]/80 border border-[#397BDB]/15 p-3 flex flex-col items-center text-center gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectUser(person.uid)}
                      className="flex flex-col items-center gap-1.5 min-w-0 w-full"
                    >
                      <Avatar
                        src={person.photoURL}
                        name={person.displayName}
                        size="lg"
                        showOnline={isUserOnline(person)}
                      />
                      <p className="text-xs font-bold text-[#101D35] dark:text-white truncate w-full">
                        {person.displayName}
                      </p>
                    </button>
                    <p className="text-[11px] text-[#101D35]/60 dark:text-[#EAF2FF]/65 truncate w-full">
                      {mutual.count > 0
                        ? t(`${num(mutual.count)} পারস্পরিক সংযোগ`, `${num(mutual.count)} mutual`)
                        : person.bio || t('নতুন বন্ধু', 'Suggested')}
                    </p>
                    <button
                      type="button"
                      disabled={busyId === person.uid}
                      onClick={() => handleSend(person)}
                      className="w-full min-h-[36px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white text-xs font-semibold flex items-center justify-center gap-1"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>{t('বন্ধু যোগ', 'Add Friend')}</span>
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl divide-y divide-[#E3ECFA] dark:divide-[#1E3156] overflow-hidden">
          {otherUsers.length === 0 ? (
            <div className="p-8 text-center">
              <Users className="w-8 h-8 text-[#397BDB]/40 dark:text-[#8AB9FF]/40 mx-auto mb-2" />
              <p className="text-sm font-semibold text-[#101D35] dark:text-slate-200">
                {t('কোনো সদস্য পাওয়া যায়নি', 'No members found')}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t(
                  'অন্য কোনো নাম লিখে খুঁজে দেখুন অথবা নতুন অ্যাকাউন্ট তৈরি হলে এখানে দেখতে পাবেন।',
                  'Try searching another name.'
                )}
              </p>
            </div>
          ) : (
            otherUsers.map((person) => {
              const { pairId } = getPairId(currentUser.uid, person.uid);
              const relation = friendshipMap.get(pairId);
              const isFollowing = followingSet.has(person.uid);
              const mutual = getMutualConnectionsForUser(
                currentUser.uid,
                person.uid,
                myFriendIds,
                follows,
                userMap
              );

              return (
                <div key={person.uid} className="p-3.5 sm:p-4 flex items-center justify-between gap-2 sm:gap-3 hover:bg-[#EAF2FF]/45 dark:hover:bg-[#16243F] transition-colors">
                  <button
                    type="button"
                    onClick={() => onSelectUser(person.uid)}
                    className="flex items-center gap-3 min-w-0 text-left flex-1"
                  >
                    <Avatar src={person.photoURL} name={person.displayName} size="lg" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#101D35] dark:text-slate-100 truncate">
                        {person.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {mutual.count > 0
                          ? t(
                              `${num(mutual.count)} জন পারস্পরিক সংযোগ`,
                              `${num(mutual.count)} mutual connections`
                            )
                          : person.bio || t('BROTHERS সদস্য', 'BROTHERS member')}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === `follow_${person.uid}`}
                      onClick={() => handleToggleFollow(person, isFollowing)}
                      aria-label={isFollowing ? t('আনফলো', 'Unfollow') : t('ফলো', 'Follow')}
                      className={`min-w-[44px] min-h-[44px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1 transition-colors ${
                        isFollowing
                          ? 'bg-[#EAF2FF] dark:bg-[#1E3156] text-[#101D35] dark:text-white'
                          : 'bg-[#F0F5FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF] hover:bg-[#EAF2FF]'
                      }`}
                    >
                      {isFollowing ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                      <span className="hidden sm:inline">
                        {isFollowing ? t('ফলোয়িং', 'Following') : t('ফলো', 'Follow')}
                      </span>
                    </button>

                    {!relation && (
                      <button
                        type="button"
                        disabled={busyId === person.uid}
                        onClick={() => handleSend(person)}
                        className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:from-[#16243F] hover:to-[#4B8CE6] text-white text-xs font-semibold transition-all whitespace-nowrap shadow-xs"
                      >
                        <Users className="w-4 h-4" />
                        {t('বন্ধু যোগ', 'Add')}
                      </button>
                    )}

                    {relation?.status === 'pending' && relation.requesterId === currentUser.uid && (
                      <button
                        type="button"
                        disabled={busyId === relation.id}
                        onClick={() => handleRemove(relation.id)}
                        className="inline-flex items-center gap-1 px-3 min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] text-[#101D35] dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <X className="w-4 h-4" />
                        {t('বাতিল', 'Cancel')}
                      </button>
                    )}

                    {relation?.status === 'pending' && relation.receiverId === currentUser.uid && (
                      <button
                        type="button"
                        disabled={busyId === relation.id}
                        onClick={() => handleAccept(relation)}
                        className="inline-flex items-center gap-1 px-3 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white text-xs font-semibold transition-all whitespace-nowrap shadow-xs"
                      >
                        <Check className="w-4 h-4" />
                        {t('গ্রহণ', 'Accept')}
                      </button>
                    )}

                    {relation?.status === 'accepted' && (
                      <button
                        type="button"
                        onClick={() => onStartChat(person.uid)}
                        className="inline-flex items-center gap-1 px-3 min-h-[44px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#DBE9FE] text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="w-4 h-4" />
                        {t('মেসেজ', 'Chat')}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
          </div>
        </div>
      )}
    </div>
  );
};
