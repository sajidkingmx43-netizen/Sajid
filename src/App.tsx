import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  Bell,
  Home,
  LogOut,
  MessageCircle,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { ChatView } from './components/ChatView';
import { CreatePostCard } from './components/CreatePostCard';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FriendsView } from './components/FriendsView';
import { NotificationsView } from './components/NotificationsView';
import { PostCard } from './components/PostCard';
import { ProfileView } from './components/ProfileView';
import { auth } from './firebase';
import {
  ensureUserProfile,
  getPairId,
  sendFriendRequest,
  subscribeConversations,
  subscribeFriendships,
  subscribeNotifications,
  subscribePosts,
  subscribePublicUsers,
  subscribeUserMessages,
  updateUserPresence,
} from './services/brothersApi';
import {
  clearPushUserSession,
  getBrowserPermissionState,
  getPushNotificationPreference,
  registerDeviceForPush,
  saveDeviceTokenToFirestore,
  subscribeForegroundPushMessages,
  syncPushUserSession,
  type ForegroundChatPushPayload,
} from './services/fcm';
import type {
  ChatMessage,
  Conversation,
  Friendship,
  NavTab,
  NotificationItem,
  Post,
  UserPublic,
} from './types';
import { BRAND_EMBLEM, toBanglaNumber } from './utils/image';

function BrothersApp() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);

  const [allUsers, setAllUsers] = useState<UserPublic[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [feedFilter, setFeedFilter] = useState<'all' | 'friends'>('all');
  const [viewedUserId, setViewedUserId] = useState<string | null>(null);
  const [activeChatFriendId, setActiveChatFriendId] = useState<string | null>(null);
  const [quickAddBusyId, setQuickAddBusyId] = useState<string | null>(null);
  const [pendingPushChatId, setPendingPushChatId] = useState<string | null>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('chat');
    } catch {
      return null;
    }
  });
  const [foregroundBanner, setForegroundBanner] = useState<ForegroundChatPushPayload | null>(null);

  useEffect(() => {
    let resolved = false;
    const fallbackTimer = window.setTimeout(() => {
      if (!resolved) {
        setAuthReady(true);
      }
    }, 4000);

    const unsub = onAuthStateChanged(
      auth,
      async (user) => {
        resolved = true;
        window.clearTimeout(fallbackTimer);
        setFirebaseUser(user);
        if (user) {
          try {
            const profile = await ensureUserProfile(user);
            setCurrentUser(profile);
            void updateUserPresence(user.uid, true);
          } catch (err) {
            console.error('Failed to ensure profile:', err);
          }
        } else {
          setCurrentUser(null);
          setAllUsers([]);
          setPosts([]);
          setFriendships([]);
          setNotifications([]);
          setConversations([]);
          setMessages([]);
          setActiveChatFriendId(null);
        }
        setAuthReady(true);
      },
      (err) => {
        resolved = true;
        window.clearTimeout(fallbackTimer);
        console.error('Firebase auth state error:', err);
        setAuthReady(true);
      }
    );
    return () => {
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, []);

  // Real-time online/offline presence heartbeat & lifecycle
  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const uid = firebaseUser.uid;
    void updateUserPresence(uid, true);

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void updateUserPresence(uid, true);
      }
    }, 60000);

    const handleVisibility = () => {
      void updateUserPresence(uid, document.visibilityState === 'visible');
    };

    const handlePageHide = () => {
      void updateUserPresence(uid, false);
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [authReady, firebaseUser]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const unsubUsers = subscribePublicUsers((users) => {
      setAllUsers(users);
      const me = users.find((u) => u.uid === firebaseUser.uid);
      if (me) {
        setCurrentUser(me);
      }
    });
    const unsubPosts = subscribePosts(setPosts);
    const unsubFriends = subscribeFriendships(firebaseUser.uid, setFriendships);
    const unsubNotifs = subscribeNotifications(firebaseUser.uid, setNotifications);
    const unsubConvs = subscribeConversations(firebaseUser.uid, setConversations);
    const unsubMessages = subscribeUserMessages(firebaseUser.uid, setMessages);

    return () => {
      unsubUsers();
      unsubPosts();
      unsubFriends();
      unsubNotifs();
      unsubConvs();
      unsubMessages();
    };
  }, [authReady, firebaseUser]);

  // Open target chat when launched from a push notification (?chat=uid or Service Worker message)
  useEffect(() => {
    if (!authReady || !firebaseUser || !pendingPushChatId) return;
    setViewedUserId(null);
    setActiveChatFriendId(pendingPushChatId);
    setActiveTab('chat');
    setPendingPushChatId(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('chat')) {
        url.searchParams.delete('chat');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore history errors in restricted frames
    }
  }, [authReady, firebaseUser, pendingPushChatId]);

  useEffect(() => {
    try {
      if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !navigator.serviceWorker) {
        return;
      }
      const sw = navigator.serviceWorker;
      const handleSwMessage = (event: MessageEvent) => {
        const data = event.data as { type?: string; senderId?: string } | undefined;
        if (data?.type === 'BROTHERS_OPEN_CHAT' && data.senderId) {
          setPendingPushChatId(data.senderId);
        }
      };
      sw.addEventListener('message', handleSwMessage);
      return () => {
        try {
          sw.removeEventListener('message', handleSwMessage);
        } catch {
          // Ignore cleanup errors in sandboxed iframes
        }
      };
    } catch {
      return;
    }
  }, []);

  useEffect(() => {
    window.__brothersOnNotificationTap = (senderId: string) => {
      if (typeof senderId === 'string' && senderId.trim()) {
        setPendingPushChatId(senderId.trim());
      }
    };
    const handlePopState = () => {
      try {
        const chatParam = new URLSearchParams(window.location.search).get('chat');
        if (chatParam && chatParam.trim()) {
          setPendingPushChatId(chatParam.trim());
        }
      } catch {
        // Ignore URL parsing errors
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      delete window.__brothersOnNotificationTap;
    };
  }, []);

  // Refresh/sync FCM, OneSignal, or native Android push session on login
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const uid = firebaseUser.uid;
    let active = true;

    window.__brothersOnNativeFcmToken = (token: string) => {
      if (active && typeof token === 'string' && token.trim().length >= 20) {
        void saveDeviceTokenToFirestore(uid, token.trim(), 'android').catch(() => {});
      }
    };

    const syncFcm = async () => {
      await syncPushUserSession(uid);
      const pref = await getPushNotificationPreference(uid);
      if (!active || !pref) return;
      if (getBrowserPermissionState() === 'granted') {
        await registerDeviceForPush(uid, false);
      }
    };
    void syncFcm();
    return () => {
      active = false;
      delete window.__brothersOnNativeFcmToken;
    };
  }, [authReady, firebaseUser]);

  // Handle foreground FCM notifications while app is open
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    let cleanup = () => {};
    let cancelled = false;
    void subscribeForegroundPushMessages((payload) => {
      if (cancelled || !payload.senderId || payload.senderId === firebaseUser.uid) return;
      if (activeTab === 'chat' && activeChatFriendId === payload.senderId) {
        return;
      }
      setForegroundBanner(payload);
    }).then((unsub) => {
      if (cancelled) {
        unsub();
      } else {
        cleanup = unsub;
      }
    });
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [authReady, firebaseUser, activeTab, activeChatFriendId]);

  useEffect(() => {
    if (!foregroundBanner) return;
    const timer = window.setTimeout(() => setForegroundBanner(null), 5000);
    return () => window.clearTimeout(timer);
  }, [foregroundBanner]);

  const allUsersMap = useMemo(() => {
    const map = new Map<string, UserPublic>();
    for (const u of allUsers) {
      map.set(u.uid, u);
    }
    return map;
  }, [allUsers]);

  const acceptedFriendIds = useMemo(() => {
    const set = new Set<string>();
    if (!currentUser) return set;
    for (const f of friendships) {
      if (f.status === 'accepted') {
        const other = f.users.find((id) => id !== currentUser.uid);
        if (other) set.add(other);
      }
    }
    return set;
  }, [friendships, currentUser]);

  const pendingRequestCount = useMemo(() => {
    if (!currentUser) return 0;
    return friendships.filter(
      (f) => f.status === 'pending' && f.receiverId === currentUser.uid
    ).length;
  }, [friendships, currentUser]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const unreadMessagesCount = useMemo(() => {
    if (!currentUser) return 0;
    return conversations.reduce(
      (sum, c) => sum + (c.unreadCounts?.[currentUser.uid] ?? 0),
      0
    );
  }, [conversations, currentUser]);

  const visiblePosts = useMemo(() => {
    if (feedFilter === 'all' || !currentUser) return posts;
    return posts.filter(
      (p) => p.authorId === currentUser.uid || acceptedFriendIds.has(p.authorId)
    );
  }, [posts, feedFilter, currentUser, acceptedFriendIds]);

  const suggestedPeople = useMemo(() => {
    if (!currentUser) return [];
    const existingRelationIds = new Set(friendships.map((f) => f.id));
    return allUsers
      .filter((u) => {
        if (u.uid === currentUser.uid) return false;
        const { pairId } = getPairId(currentUser.uid, u.uid);
        return !existingRelationIds.has(pairId);
      })
      .slice(0, 4);
  }, [allUsers, friendships, currentUser]);

  const handleOpenUserProfile = (userId: string) => {
    if (currentUser && userId === currentUser.uid) {
      setViewedUserId(null);
      setActiveTab('profile');
    } else {
      setViewedUserId(userId);
    }
  };

  const handleStartChat = (friendId: string) => {
    setViewedUserId(null);
    setActiveChatFriendId(friendId);
    setActiveTab('chat');
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  };

  const handleTabSelect = (tab: NavTab) => {
    setViewedUserId(null);
    if (tab !== 'chat') {
      setActiveChatFriendId(null);
    }
    setActiveTab(tab);
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  };

  const handleQuickAddFriend = async (target: UserPublic) => {
    if (!currentUser) return;
    setQuickAddBusyId(target.uid);
    try {
      await sendFriendRequest(currentUser, target);
    } finally {
      setQuickAddBusyId(null);
    }
  };

  const handleNavigateFromNotification = (item: NotificationItem) => {
    if (item.type === 'friend_request' || item.type === 'friend_accept') {
      setViewedUserId(null);
      setActiveTab('friends');
      return;
    }
    setViewedUserId(null);
    setActiveTab('home');
  };

  const handleSignOut = async () => {
    if (firebaseUser) {
      await clearPushUserSession(firebaseUser.uid);
      await updateUserPresence(firebaseUser.uid, false);
    }
    await signOut(auth);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F4F7FB] flex items-center justify-center">
        <div className="text-center space-y-3">
          <img
            src={BRAND_EMBLEM}
            alt="brothers"
            referrerPolicy="no-referrer"
            className="w-16 h-16 rounded-2xl mx-auto object-cover shadow-xs"
          />
          <p className="font-display text-xl font-extrabold text-blue-600">brothers</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !currentUser) {
    return <AuthScreen />;
  }

  const viewedUserProfile = viewedUserId ? allUsersMap.get(viewedUserId) : null;

  const navItems: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount: number;
  }[] = [
    { id: 'home', label: 'হোম', icon: Home, badgeCount: 0 },
    { id: 'friends', label: 'বন্ধু', icon: Users, badgeCount: pendingRequestCount },
    { id: 'chat', label: 'চ্যাট', icon: MessageCircle, badgeCount: unreadMessagesCount },
    { id: 'notifications', label: 'নোটিফিকেশন', icon: Bell, badgeCount: unreadNotificationsCount },
    { id: 'profile', label: 'প্রোফাইল', icon: UserIcon, badgeCount: 0 },
  ];

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-slate-900">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 h-12 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto h-full px-4 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => handleTabSelect('home')}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-none"
          >
            <img
              src={BRAND_EMBLEM}
              alt="brothers"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover"
            />
            <span className="font-display text-xl font-extrabold tracking-tight text-blue-600">
              brothers
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleTabSelect('chat')}
              aria-label="মেসেঞ্জার খুলুন"
              className={`relative min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
                activeTab === 'chat' && !viewedUserProfile
                  ? 'bg-blue-50 text-blue-600'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-blue-600'
              }`}
            >
              <MessageCircle className="w-5 h-5" />
              {unreadMessagesCount > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {toBanglaNumber(unreadMessagesCount)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabSelect('profile')}
              className="flex items-center gap-2 min-h-[40px] pl-1.5 pr-2.5 rounded-xl hover:bg-slate-100 transition-colors"
              aria-label="প্রোফাইল খুলুন"
            >
              <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="sm" />
              <span className="hidden sm:inline text-xs font-semibold text-slate-800 max-w-[140px] truncate">
                {currentUser.displayName}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Foreground Message Push Banner */}
      {foregroundBanner && (
        <div className="fixed top-14 left-3 right-3 sm:left-auto sm:right-4 sm:w-96 z-50 bg-white border border-blue-200 rounded-2xl shadow-lg p-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              const targetId = foregroundBanner.senderId;
              setForegroundBanner(null);
              if (targetId) {
                handleStartChat(targetId);
              }
            }}
            className="flex items-center gap-3 flex-1 min-w-0 text-left"
          >
            <Avatar
              src={foregroundBanner.senderPhoto}
              name={foregroundBanner.senderName}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-bold text-blue-600">BROTHERS · নতুন মেসেজ</p>
              <p className="text-sm font-semibold text-slate-900 truncate">
                {foregroundBanner.senderName}
              </p>
              <p className="text-xs text-slate-600 truncate">{foregroundBanner.preview}</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setForegroundBanner(null)}
            aria-label="বন্ধ করুন"
            className="min-w-[36px] min-h-[36px] rounded-xl hover:bg-slate-100 text-slate-400 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Responsive Workspace */}
      <main className="max-w-6xl mx-auto px-3 sm:px-4 pt-4 pb-20 lg:pb-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Desktop Left Navigation Rail */}
          <aside className="hidden lg:block lg:col-span-3 sticky top-16 space-y-3">
            <nav className="bg-white border border-slate-200/80 rounded-2xl p-2 shadow-xs space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = !viewedUserProfile && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTabSelect(item.id)}
                    className={`w-full min-h-[46px] px-3.5 rounded-xl flex items-center justify-between text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-[18px] h-[18px]" />
                      <span>{item.label}</span>
                    </span>
                    {item.badgeCount > 0 && (
                      <span
                        className={`text-xs font-bold tabular-nums px-2 py-0.5 rounded-md ${
                          isActive
                            ? 'bg-white/20 text-white'
                            : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {toBanglaNumber(item.badgeCount)}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={handleSignOut}
              className="w-full min-h-[44px] px-4 rounded-2xl bg-white border border-slate-200/80 hover:bg-slate-50 text-slate-600 text-xs font-semibold flex items-center gap-2.5 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              অ্যাকাউন্ট থেকে লগআউট
            </button>
          </aside>

          {/* Center Feed / Active View */}
          <section className="lg:col-span-6 space-y-4 min-w-0">
            {viewedUserProfile ? (
              <ProfileView
                profileUser={viewedUserProfile}
                currentUser={currentUser}
                allUsersMap={allUsersMap}
                posts={posts}
                friendships={friendships}
                isOwnProfile={false}
                onBack={() => setViewedUserId(null)}
                onSelectUser={handleOpenUserProfile}
                onStartChat={handleStartChat}
              />
            ) : activeTab === 'home' ? (
              <>
                <CreatePostCard
                  currentUser={currentUser}
                  onProfileClick={() => handleTabSelect('profile')}
                />

                {/* Interactive Feed Filter Tabs */}
                <div className="flex items-center justify-between gap-3 px-1">
                  <h2 className="text-base font-bold text-slate-900">নিউজ ফিড</h2>
                  <div className="flex items-center gap-1 p-1 bg-white border border-slate-200/80 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setFeedFilter('all')}
                      className={`px-3 min-h-[34px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                        feedFilter === 'all'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      সকল পোস্ট
                    </button>
                    <button
                      type="button"
                      onClick={() => setFeedFilter('friends')}
                      className={`px-3 min-h-[34px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                        feedFilter === 'friends'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      শুধু বন্ধু
                    </button>
                  </div>
                </div>

                {visiblePosts.length === 0 ? (
                  <div className="bg-white border border-slate-200/80 rounded-2xl p-10 text-center shadow-xs">
                    <p className="text-sm font-bold text-slate-800">
                      {feedFilter === 'friends'
                        ? 'বন্ধুদের কোনো পোস্ট এখনও দেখা যাচ্ছে না'
                        : 'নিউজ ফিড এখনও খালি'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1.5 leading-relaxed">
                      {feedFilter === 'friends'
                        ? 'নতুন বন্ধু যোগ করুন অথবা ওপরের বক্সে আপনার প্রথম পোস্ট লিখুন।'
                        : 'ওপরের বক্সে লেখা বা ছবি দিয়ে প্রথম পোস্টটি শেয়ার করুন!'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {visiblePosts.map((post) => (
                      <PostCard
                        key={post.id}
                        post={post}
                        currentUser={currentUser}
                        authorProfile={allUsersMap.get(post.authorId)}
                        onAuthorClick={handleOpenUserProfile}
                      />
                    ))}
                  </div>
                )}
              </>
            ) : activeTab === 'friends' ? (
              <FriendsView
                currentUser={currentUser}
                allUsers={allUsers}
                friendships={friendships}
                onSelectUser={handleOpenUserProfile}
                onStartChat={handleStartChat}
              />
            ) : activeTab === 'chat' ? (
              <ChatView
                currentUser={currentUser}
                allUsers={allUsers}
                allUsersMap={allUsersMap}
                friendships={friendships}
                conversations={conversations}
                messages={messages}
                activeFriendId={activeChatFriendId}
                onSelectFriendChat={setActiveChatFriendId}
                onSelectUserProfile={handleOpenUserProfile}
              />
            ) : activeTab === 'notifications' ? (
              <NotificationsView
                currentUserId={currentUser.uid}
                notifications={notifications}
                onNavigateFromNotification={handleNavigateFromNotification}
              />
            ) : (
              <ProfileView
                profileUser={currentUser}
                currentUser={currentUser}
                allUsersMap={allUsersMap}
                posts={posts}
                friendships={friendships}
                isOwnProfile={true}
                onSelectUser={handleOpenUserProfile}
              />
            )}
          </section>

          {/* Desktop Right Community & Friend Suggestions Rail */}
          <aside className="hidden lg:block lg:col-span-3 sticky top-16 space-y-4">
            <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-900">নতুন বন্ধু যোগ করুন</h3>
                <button
                  type="button"
                  onClick={() => handleTabSelect('friends')}
                  className="text-xs font-semibold text-blue-600 hover:underline"
                >
                  সব দেখুন
                </button>
              </div>

              {suggestedPeople.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  নতুন সদস্য যুক্ত হলে এখানে দেখতে পাবেন।
                </p>
              ) : (
                <div className="space-y-3">
                  {suggestedPeople.map((person) => (
                    <div key={person.uid} className="flex items-center justify-between gap-2.5">
                      <button
                        type="button"
                        onClick={() => handleOpenUserProfile(person.uid)}
                        className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                      >
                        <Avatar src={person.photoURL} name={person.displayName} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {person.displayName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {person.bio || 'brothers সদস্য'}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={quickAddBusyId === person.uid}
                        onClick={() => handleQuickAddFriend(person)}
                        aria-label={`${person.displayName}-কে বন্ধু যোগ করুন`}
                        className="min-w-[36px] min-h-[36px] rounded-xl bg-blue-50 hover:bg-blue-600 text-blue-600 hover:text-white flex items-center justify-center transition-colors shrink-0"
                      >
                        <UserPlus className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="মূল নেভিগেশন"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90 pb-safe"
      >
        <div className="grid grid-cols-5 h-14 max-w-lg mx-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = !viewedUserProfile && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabSelect(item.id)}
                className={`relative flex flex-col items-center justify-center min-h-[44px] transition-colors ${
                  isActive ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <div className="relative">
                  <Icon className="w-[20px] h-[20px]" />
                  {item.badgeCount > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {toBanglaNumber(item.badgeCount)}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[10px] mt-0.5 whitespace-nowrap ${
                    isActive ? 'font-bold text-blue-600' : 'font-medium text-slate-600'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrothersApp />
    </ErrorBoundary>
  );
}
