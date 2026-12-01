import React, { useMemo, useState } from 'react';
import { Check, MessageCircle, Search, UserMinus, UserPlus, Users, X } from 'lucide-react';
import {
  acceptFriendRequest,
  getPairId,
  removeFriendship,
  sendFriendRequest,
} from '../services/brothersApi';
import type { Friendship, UserPublic } from '../types';
import { isUserOnline, toBanglaNumber } from '../utils/image';
import { Avatar } from './Avatar';

interface FriendsViewProps {
  currentUser: UserPublic;
  allUsers: UserPublic[];
  friendships: Friendship[];
  onSelectUser: (userId: string) => void;
  onStartChat: (friendId: string) => void;
}

export const FriendsView: React.FC<FriendsViewProps> = ({
  currentUser,
  allUsers,
  friendships,
  onSelectUser,
  onStartChat,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'discover' | 'requests' | 'friends'>('discover');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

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

  const handleSend = async (target: UserPublic) => {
    setBusyId(target.uid);
    try {
      await sendFriendRequest(currentUser, target);
    } finally {
      setBusyId(null);
    }
  };

  const handleAccept = async (f: Friendship) => {
    setBusyId(f.id);
    try {
      await acceptFriendRequest(f, currentUser);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (pairId: string) => {
    setBusyId(pairId);
    try {
      await removeFriendship(pairId);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-bold text-slate-900">বন্ধু ও কমিউনিটি</h1>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {toBanglaNumber(acceptedFriends.length)} জন বন্ধু
          </span>
        </div>

        {/* Segmented Sub-tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setActiveSubTab('discover')}
            className={`min-h-[40px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              activeSubTab === 'discover'
                ? 'bg-white text-blue-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            বন্ধু খুঁজুন
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('requests')}
            className={`min-h-[40px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap tabular-nums ${
              activeSubTab === 'requests'
                ? 'bg-white text-blue-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            অনুরোধ ({toBanglaNumber(incomingRequests.length)})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('friends')}
            className={`min-h-[40px] px-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap tabular-nums ${
              activeSubTab === 'friends'
                ? 'bg-white text-blue-600 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            আমার বন্ধু ({toBanglaNumber(acceptedFriends.length)})
          </button>
        </div>

        {activeSubTab === 'discover' && (
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="নাম বা পরিচিতি দিয়ে খুঁজুন..."
              className="w-full min-h-[44px] pl-10 pr-4 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
            />
          </div>
        )}
      </div>

      {/* Incoming Requests View */}
      {activeSubTab === 'requests' && (
        <div className="bg-white border border-slate-200/80 rounded-2xl divide-y divide-slate-100 shadow-xs">
          {incomingRequests.length === 0 ? (
            <div className="p-8 text-center">
              <Users className="w-8 h-8 text-blue-200 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">নতুন কোনো অনুরোধ নেই</p>
              <p className="text-xs text-slate-500 mt-1">
                কেউ আপনাকে বন্ধুত্বের অনুরোধ পাঠালে এখানে দেখা যাবে।
              </p>
            </div>
          ) : (
            incomingRequests.map((req) => {
              const requester = userMap.get(req.requesterId);
              if (!requester) return null;
              return (
                <div
                  key={req.id}
                  className="p-4 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onSelectUser(requester.uid)}
                    className="flex items-center gap-3 min-w-0 text-left"
                  >
                    <Avatar src={requester.photoURL} name={requester.displayName} size="lg" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {requester.displayName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {requester.bio || 'brothers সদস্য'}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleAccept(req)}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                    >
                      <Check className="w-4 h-4" />
                      গ্রহণ
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleRemove(req.id)}
                      aria-label="অনুরোধ বাতিল করুন"
                      className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors"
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
        <div className="bg-white border border-slate-200/80 rounded-2xl divide-y divide-slate-100 shadow-xs">
          {acceptedFriends.length === 0 ? (
            <div className="p-8 text-center">
              <Users className="w-8 h-8 text-blue-200 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">আপনার বন্ধু তালিকা খালি</p>
              <p className="text-xs text-slate-500 mt-1">
                বন্ধু খুঁজুন ট্যাব থেকে পরিচিত মানুষদের বন্ধু হিসেবে যোগ করুন।
              </p>
            </div>
          ) : (
            acceptedFriends.map(({ friendship, user }) => {
              const online = isUserOnline(user);
              return (
                <div
                  key={friendship.id}
                  className="p-4 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onSelectUser(user.uid)}
                    className="flex items-center gap-3 min-w-0 text-left flex-1"
                  >
                    <div className="relative shrink-0">
                      <Avatar src={user.photoURL} name={user.displayName} size="lg" />
                      {online && (
                        <span
                          aria-label="অনলাইন"
                          className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-white absolute bottom-0 right-0"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {user.displayName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {online ? 'এখন সক্রিয়' : user.bio || 'brothers সদস্য'}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onStartChat(user.uid)}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      মেসেজ
                    </button>
                    <button
                      type="button"
                      disabled={busyId === friendship.id}
                      onClick={() => handleRemove(friendship.id)}
                      aria-label="বন্ধু থেকে সরান"
                      className="min-w-[40px] min-h-[40px] rounded-xl border border-slate-200 hover:border-red-200 hover:bg-red-50 hover:text-red-600 text-slate-600 flex items-center justify-center transition-colors"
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
        <div className="bg-white border border-slate-200/80 rounded-2xl divide-y divide-slate-100 shadow-xs">
          {otherUsers.length === 0 ? (
            <div className="p-8 text-center">
              <Users className="w-8 h-8 text-blue-200 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-700">কোনো সদস্য পাওয়া যায়নি</p>
              <p className="text-xs text-slate-500 mt-1">
                অন্য কোনো নাম লিখে খুঁজে দেখুন অথবা নতুন অ্যাকাউন্ট তৈরি হলে এখানে দেখতে পাবেন।
              </p>
            </div>
          ) : (
            otherUsers.map((person) => {
              const { pairId } = getPairId(currentUser.uid, person.uid);
              const relation = friendshipMap.get(pairId);

              return (
                <div
                  key={person.uid}
                  className="p-4 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => onSelectUser(person.uid)}
                    className="flex items-center gap-3 min-w-0 text-left flex-1"
                  >
                    <Avatar src={person.photoURL} name={person.displayName} size="lg" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {person.displayName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {person.bio || 'brothers সদস্য'}
                      </p>
                    </div>
                  </button>

                  <div className="shrink-0">
                    {!relation && (
                      <button
                        type="button"
                        disabled={busyId === person.uid}
                        onClick={() => handleSend(person)}
                        className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <UserPlus className="w-4 h-4" />
                        বন্ধু যোগ করুন
                      </button>
                    )}

                    {relation?.status === 'pending' && relation.requesterId === currentUser.uid && (
                      <button
                        type="button"
                        disabled={busyId === relation.id}
                        onClick={() => handleRemove(relation.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <X className="w-4 h-4" />
                        অনুরোধ বাতিল
                      </button>
                    )}

                    {relation?.status === 'pending' && relation.receiverId === currentUser.uid && (
                      <button
                        type="button"
                        disabled={busyId === relation.id}
                        onClick={() => handleAccept(relation)}
                        className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Check className="w-4 h-4" />
                        গ্রহণ করুন
                      </button>
                    )}

                    {relation?.status === 'accepted' && (
                      <button
                        type="button"
                        onClick={() => onStartChat(person.uid)}
                        className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <MessageCircle className="w-4 h-4" />
                        মেসেজ
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
