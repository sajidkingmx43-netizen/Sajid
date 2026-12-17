import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  Clapperboard,
  Compass,
  Film,
  Hash,
  Home,
  Image as ImageIcon,
  ImagePlus,
  Languages,
  LogOut,
  MessageCircle,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  User as UserIcon,
  UserPlus,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AdminModerationView } from './components/AdminModerationView';
import { AuthScreen } from './components/AuthScreen';
import { Avatar } from './components/Avatar';
import { ChatView } from './components/ChatView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExploreView } from './components/ExploreView';
import { FriendsView } from './components/FriendsView';
import { NotificationsView } from './components/NotificationsView';
import { PostCard } from './components/PostCard';
import { ProfileView } from './components/ProfileView';
import { ReelsView } from './components/ReelsView';
import { SettingsView } from './components/SettingsView';
import { SplashScreen } from './components/SplashScreen';
import { StoriesBar } from './components/StoriesBar';
import { auth, db, firebaseInitError } from './firebase';
import {
  buildFallbackUserProfile,
  checkIsUserAdmin,
  ensureUserProfile,
  getPairId,
  markMessagesDelivered,
  sendFriendRequest,
  subscribeConversations,
  subscribeFollows,
  subscribeFriendships,
  subscribeNotifications,
  subscribePosts,
  subscribePublicUsers,
  subscribeSavedPostIds,
  subscribeStories,
  subscribeUserMessages,
  subscribeVideoPosts,
  toggleSavePost,
  updateUserPresence,
} from './services/brothersApi';
import {
  clearPushUserSession,
  getBrowserPermissionState,
  getPushNotificationPreference,
  registerDeviceForPush,
  requestNotificationPermissionOnceAfterLogin,
  saveDeviceTokenToFirestore,
  setActivePushConversation,
  subscribeForegroundPushMessages,
  syncPushUserSession,
  type ForegroundChatPushPayload,
} from './services/fcm';
import type {
  ChatMessage,
  Conversation,
  FollowEdge,
  Friendship,
  NavTab,
  NotificationItem,
  Post,
  StoryItem,
  UserPublic,
} from './types';
import { AppPreferencesProvider, useAppPreferences } from './utils/i18n';
import { BRAND_EMBLEM } from './utils/image';

interface BrothersAppProps {
  splashActive: boolean;
  onAuthReady: () => void;
}

function BrothersApp({ splashActive, onAuthReady }: BrothersAppProps) {
  const { t, num, theme, toggleTheme, lang, toggleLang } = useAppPreferences();

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string>(() => firebaseInitError || '');
  const [profileUser, setProfileUser] = useState<UserPublic | null>(null);
  const currentUser = useMemo(
    () => profileUser || (firebaseUser ? buildFallbackUserProfile(firebaseUser) : null),
    [profileUser, firebaseUser]
  );

  const [allUsers, setAllUsers] = useState<UserPublic[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [videoPosts, setVideoPosts] = useState<Post[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [postLimit, setPostLimit] = useState(40);
  const [feedLoading, setFeedLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [syncWarning, setSyncWarning] = useState('');
  const [subscriptionsRetryKey, setSubscriptionsRetryKey] = useState(0);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [follows, setFollows] = useState<FollowEdge[]>([]);
  const [savedPostIds, setSavedPostIds] = useState<Set<string>>(() => new Set());
  const [isAdmin, setIsAdmin] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [feedFilter, setFeedFilter] = useState<'all' | 'following' | 'friends' | 'photos' | 'videos'>('all');
  const [feedSearchQuery, setFeedSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [reelsSearchSeed, setReelsSearchSeed] = useState('');
  const [viewedUserId, setViewedUserId] = useState<string | null>(null);
  const [activeChatFriendId, setActiveChatFriendId] = useState<string | null>(null);
  const [focusedPost, setFocusedPost] = useState<Post | null>(null);
  const [initialOpenStoryId, setInitialOpenStoryId] = useState<string | null>(null);
  const [isOnlineNetwork, setIsOnlineNetwork] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const prefersReducedMotion = useReducedMotion();
  const [quickAddBusyId, setQuickAddBusyId] = useState<string | null>(null);
  const [createTrigger, setCreateTrigger] = useState<{
    key: number;
    target: 'story' | 'post';
    mode?: 'image' | 'video' | 'text';
  } | null>(null);
  const [pendingPushChatId, setPendingPushChatId] = useState<string | null>(() => {
    try {
      const nativePending = window.__brothersPendingChatTarget;
      if (typeof nativePending === 'string' && nativePending.trim()) {
        delete window.__brothersPendingChatTarget;
        return nativePending.trim();
      }
      const params = new URLSearchParams(window.location.search);
      return params.get('chat');
    } catch {
      return null;
    }
  });
  const [foregroundBanner, setForegroundBanner] = useState<ForegroundChatPushPayload | null>(null);

  useEffect(() => {
    let mounted = true;
    let resolved = false;
    let activeUid: string | null = null;

    const markAuthSettled = () => {
      if (!mounted) return;
      resolved = true;
      setAuthReady(true);
      onAuthReady();
    };

    const fallbackTimer = window.setTimeout(() => {
      if (!resolved && mounted) {
        if (firebaseInitError) {
          setAuthError(firebaseInitError);
        }
        markAuthSettled();
      }
    }, 2500);

    let unsub: (() => void) | undefined;
    try {
      unsub = onAuthStateChanged(
        auth,
        (user) => {
          if (!mounted) return;
          window.clearTimeout(fallbackTimer);
          activeUid = user ? user.uid : null;
          setFirebaseUser(user);

          if (user) {
            const fallbackProfile = buildFallbackUserProfile(user);
            setProfileUser((prev) =>
              prev && prev.uid === user.uid ? prev : fallbackProfile
            );
            setAuthError('');
            markAuthSettled();

            // Hydrate and auto-repair user profile & admin role without blocking login
            void Promise.allSettled([
              ensureUserProfile(user, undefined, true, false),
              checkIsUserAdmin(user),
            ]).then(([profileRes, adminRes]) => {
              if (!mounted || activeUid !== user.uid) return;
              if (profileRes.status === 'fulfilled' && profileRes.value) {
                setProfileUser(profileRes.value);
              }
              if (adminRes.status === 'fulfilled') {
                setIsAdmin(Boolean(adminRes.value));
              }
            });
          } else {
            setProfileUser(null);
            setAllUsers([]);
            setPosts([]);
            setVideoPosts([]);
            setStories([]);
            setFocusedPost(null);
            setInitialOpenStoryId(null);
            setFeedLoading(false);
            setFeedError('');
            setSyncWarning('');
            setPostLimit(40);
            setFriendships([]);
            setFollows([]);
            setSavedPostIds(new Set());
            setIsAdmin(false);
            setNotifications([]);
            setConversations([]);
            setMessages([]);
            setActiveChatFriendId(null);
            setReelsSearchSeed('');
            markAuthSettled();
          }
        },
        (err) => {
          if (!mounted) return;
          window.clearTimeout(fallbackTimer);
          console.error('Firebase auth state error:', err);
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Authentication service could not initialize.'
          );
          markAuthSettled();
        }
      );
    } catch (err) {
      window.clearTimeout(fallbackTimer);
      console.error('Failed to attach auth state listener:', err);
      setAuthError(
        err instanceof Error ? err.message : 'Authentication initialization failed.'
      );
      markAuthSettled();
    }

    return () => {
      mounted = false;
      window.clearTimeout(fallbackTimer);
      if (unsub) {
        unsub();
      }
    };
  }, [onAuthReady]);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;

    const handleSyncError = (err: Error) => {
      setSyncWarning((prev) => prev || err.message);
    };

    const unsubUsers = subscribePublicUsers((users) => {
      setAllUsers(users);
      const me = users.find((u) => u.uid === firebaseUser.uid);
      if (me) {
        setProfileUser(me);
      }
    }, handleSyncError);
    const unsubFriends = subscribeFriendships(firebaseUser.uid, setFriendships, handleSyncError);
    const unsubFollows = subscribeFollows(setFollows, handleSyncError);
    const unsubStories = subscribeStories(setStories, 80, handleSyncError);
    const unsubSaved = subscribeSavedPostIds(firebaseUser.uid, setSavedPostIds, handleSyncError);
    const unsubNotifs = subscribeNotifications(firebaseUser.uid, setNotifications, handleSyncError);
    const unsubConvs = subscribeConversations(firebaseUser.uid, setConversations, handleSyncError);
    const unsubMessages = subscribeUserMessages(firebaseUser.uid, setMessages, handleSyncError);

    return () => {
      unsubUsers();
      unsubFriends();
      unsubFollows();
      unsubStories();
      unsubSaved();
      unsubNotifs();
      unsubConvs();
      unsubMessages();
    };
  }, [authReady, firebaseUser, subscriptionsRetryKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => setIsOnlineNetwork(true);
    const handleOffline = () => setIsOnlineNetwork(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    setFeedLoading(true);
    setFeedError('');
    const unsubPosts = subscribePosts(
      (nextPosts) => {
        setPosts(nextPosts);
        setFeedLoading(false);
        setFeedError('');
      },
      postLimit,
      (err) => {
        setFeedLoading(false);
        setFeedError(err.message);
      }
    );
    const unsubVideos = subscribeVideoPosts(
      (nextVideos) => {
        setVideoPosts(nextVideos);
      },
      40,
      (err) => {
        setSyncWarning((prev) => prev || err.message);
      }
    );
    return () => {
      unsubPosts();
      unsubVideos();
    };
  }, [authReady, firebaseUser, postLimit, subscriptionsRetryKey]);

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
        const data = event.data as
          | { type?: string; senderId?: string; conversationId?: string }
          | undefined;
        if (data?.type === 'BROTHERS_OPEN_CHAT') {
          const target =
            data.conversationId?.startsWith('grp_')
              ? data.conversationId
              : data.senderId || data.conversationId;
          if (target) {
            setPendingPushChatId(target);
          }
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
    if (typeof window.__brothersPendingChatTarget === 'string' && window.__brothersPendingChatTarget.trim()) {
      setPendingPushChatId(window.__brothersPendingChatTarget.trim());
      delete window.__brothersPendingChatTarget;
    }
    window.__brothersOnNotificationTap = (targetId: string) => {
      if (typeof targetId === 'string' && targetId.trim()) {
        delete window.__brothersPendingChatTarget;
        setPendingPushChatId(targetId.trim());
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

  useEffect(() => {
    if (!firebaseUser || activeTab !== 'chat' || !activeChatFriendId) {
      setActivePushConversation(null, null);
      return;
    }
    const convId = activeChatFriendId.startsWith('grp_')
      ? activeChatFriendId
      : getPairId(firebaseUser.uid, activeChatFriendId).pairId;
    setActivePushConversation(convId, activeChatFriendId);
  }, [firebaseUser, activeTab, activeChatFriendId]);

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
      if (!active) return;
      if (pref && getBrowserPermissionState() === 'granted') {
        await registerDeviceForPush(uid, false);
      }
    };
    void syncFcm();
    return () => {
      active = false;
      delete window.__brothersOnNativeFcmToken;
    };
  }, [authReady, firebaseUser]);

  // Request OS notification permission only when user actually uses Notifications or Messages
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    if (activeTab !== 'notifications' && activeTab !== 'chat') return;
    void requestNotificationPermissionOnceAfterLogin(firebaseUser.uid);
  }, [authReady, firebaseUser, activeTab]);

  // Mark incoming messages as delivered while recipient is online in the app
  useEffect(() => {
    if (!authReady || !firebaseUser || messages.length === 0) return;
    void markMessagesDelivered(firebaseUser.uid, messages);
  }, [authReady, firebaseUser, messages]);

  // Handle foreground FCM notifications while app is open
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    let cleanup = () => {};
    let cancelled = false;
    const seenMessageIds = new Set<string>();
    void subscribeForegroundPushMessages((payload) => {
      if (cancelled || !payload.senderId || payload.senderId === firebaseUser.uid) return;
      if (payload.messageId) {
        if (seenMessageIds.has(payload.messageId)) return;
        seenMessageIds.add(payload.messageId);
        if (seenMessageIds.size > 100) {
          const oldest = seenMessageIds.values().next().value;
          if (oldest) seenMessageIds.delete(oldest);
        }
      }
      const isGroup = payload.conversationId?.startsWith('grp_');
      const targetConv = conversations.find((c) => c.conversationId === payload.conversationId);
      if (targetConv?.mutedBy?.[firebaseUser.uid]) return;
      if (targetConv?.blockedBy && Object.values(targetConv.blockedBy).some(Boolean)) return;
      if (
        activeTab === 'chat' &&
        ((isGroup && activeChatFriendId === payload.conversationId) ||
          (!isGroup && activeChatFriendId === payload.senderId))
      ) {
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
  }, [authReady, firebaseUser, activeTab, activeChatFriendId, conversations]);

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

  const followingIds = useMemo(() => {
    const set = new Set<string>();
    if (!currentUser) return set;
    for (const f of follows) {
      if (f.followerId === currentUser.uid) {
        set.add(f.followingId);
      }
    }
    return set;
  }, [follows, currentUser]);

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
    return conversations.reduce((sum, c) => {
      if (c.archivedBy?.[currentUser.uid]) return sum;
      if (c.blockedBy && Object.values(c.blockedBy).some(Boolean)) return sum;
      return sum + (c.unreadCounts?.[currentUser.uid] ?? 0);
    }, 0);
  }, [conversations, currentUser]);

  const visiblePosts = useMemo(() => {
    const q = feedSearchQuery.trim().toLowerCase();
    return posts.filter((p) => {
      if (feedFilter === 'friends' && currentUser) {
        if (p.authorId !== currentUser.uid && !acceptedFriendIds.has(p.authorId)) {
          return false;
        }
      } else if (feedFilter === 'following' && currentUser) {
        if (p.authorId !== currentUser.uid && !followingIds.has(p.authorId)) {
          return false;
        }
      } else if (feedFilter === 'photos') {
        if (!p.imageURL || p.videoURL) return false;
      } else if (feedFilter === 'videos') {
        if (!p.videoURL) return false;
      }
      if (!q) return true;
      const authorName = (allUsersMap.get(p.authorId)?.displayName || p.authorName).toLowerCase();
      const text = (p.text || '').toLowerCase();
      const tags = (p.hashtags || []).join(' ').toLowerCase();
      return authorName.includes(q) || text.includes(q) || tags.includes(q);
    });
  }, [posts, feedFilter, feedSearchQuery, currentUser, acceptedFriendIds, followingIds, allUsersMap]);

  const globalSearchResults = useMemo(() => {
    const raw = globalSearchQuery.trim();
    const q = raw.toLowerCase().replace(/^#/, '');
    const people = allUsers
      .filter((u) => {
        if (currentUser && u.uid === currentUser.uid) return false;
        if (!q) return true;
        return u.displayName.toLowerCase().includes(q) || u.bio.toLowerCase().includes(q);
      })
      .slice(0, 6);

    const tagCounts = new Map<string, number>();
    for (const p of posts) {
      const tags =
        p.hashtags && p.hashtags.length > 0
          ? p.hashtags
          : (p.text.match(/#([\p{L}\p{N}_]{1,36})/gu) || []).map((tag) => tag.slice(1).toLowerCase());
      for (const tag of tags) {
        if (!q || tag.toLowerCase().includes(q)) {
          tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
        }
      }
    }
    const hashtags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([tag, count]) => ({ tag, count }));

    const matchedPosts = q
      ? posts
          .filter((p) => {
            const authorName = (allUsersMap.get(p.authorId)?.displayName || p.authorName).toLowerCase();
            return (
              authorName.includes(q) ||
              (p.text || '').toLowerCase().includes(q) ||
              (p.hashtags || []).some((tag) => tag.toLowerCase().includes(q))
            );
          })
          .slice(0, 5)
      : [];

    return { people, hashtags, matchedPosts };
  }, [globalSearchQuery, allUsers, posts, allUsersMap, currentUser]);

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

  const openCreateEntry = (
    target: 'story' | 'post' = 'post',
    mode: 'image' | 'video' | 'text' = 'text'
  ) => {
    setViewedUserId(null);
    setActiveTab('home');
    setCreateTrigger((prev) => ({
      key: (prev?.key ?? 0) + 1,
      target,
      mode,
    }));
  };

  const handleToggleSavePost = (postId: string, currentlySaved: boolean) => {
    if (!currentUser) return;
    void toggleSavePost(currentUser.uid, postId, currentlySaved).catch((err) => {
      setSyncWarning(
        err instanceof Error ? err.message : t('পোস্ট সংরক্ষণ করা যায়নি।', 'Could not update saved post.')
      );
    });
  };

  const handleHashtagClick = (tag: string) => {
    setViewedUserId(null);
    setReelsSearchSeed(tag.startsWith('#') ? tag : `#${tag}`);
    setActiveTab('reels');
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  };

  const handlePostDeleted = (postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    setVideoPosts((prev) => prev.filter((p) => p.id !== postId));
  };

  const handleQuickAddFriend = async (target: UserPublic) => {
    if (!currentUser) return;
    setQuickAddBusyId(target.uid);
    try {
      await sendFriendRequest(currentUser, target);
    } catch (err) {
      setSyncWarning(
        err instanceof Error ? err.message : t('বন্ধুত্বের অনুরোধ পাঠানো যায়নি।', 'Could not send friend request.')
      );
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
    if (item.type === 'follow' && item.actorId) {
      handleOpenUserProfile(item.actorId);
      return;
    }
    if ((item.type === 'story_reaction' || item.type === 'story_view') && item.postId) {
      setViewedUserId(null);
      setActiveTab('home');
      setInitialOpenStoryId(item.postId);
      return;
    }
    if ((item.type === 'like' || item.type === 'comment') && item.postId) {
      const localMatch =
        posts.find((p) => p.id === item.postId) ||
        videoPosts.find((p) => p.id === item.postId) ||
        null;
      if (localMatch) {
        setFocusedPost(localMatch);
        return;
      }
      void getDoc(doc(db, 'posts', item.postId))
        .then((snap) => {
          if (snap.exists()) {
            setFocusedPost({ id: snap.id, ...(snap.data() as Omit<Post, 'id'>) });
          } else {
            setViewedUserId(null);
            setActiveTab('home');
          }
        })
        .catch(() => {
          setViewedUserId(null);
          setActiveTab('home');
        });
      return;
    }
    setViewedUserId(null);
    setActiveTab('home');
  };

  const handleSignOut = async () => {
    if (firebaseUser) {
      await Promise.allSettled([
        clearPushUserSession(firebaseUser.uid),
        updateUserPresence(firebaseUser.uid, false),
      ]);
    }
    await signOut(auth);
  };

  if (!authReady) {
    if (splashActive) {
      return <div aria-hidden="true" className="min-h-screen bg-[#081020]" />;
    }
    return (
      <div className="min-h-screen bg-[#F4F8FF] dark:bg-[#081020] flex items-center justify-center p-6">
        <div className="w-full max-w-sm brothers-surface rounded-3xl p-6 text-center">
          <div className="w-10 h-10 mx-auto mb-4 rounded-full border-[3px] border-[#EAF2FF] dark:border-[#16243F] border-t-[#397BDB] animate-spin" />
          <h2 className="text-base font-extrabold tracking-[0.08em] text-[#101D35] dark:text-white">
            BROTHERS
          </h2>
          <p className="mt-1.5 text-xs text-[#101D35]/65 dark:text-[#EAF2FF]/70">
            {authError || t('অ্যাকাউন্ট প্রস্তুত হচ্ছে...', 'Preparing your session...')}
          </p>
          {authError && (
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 px-4 min-h-[40px] rounded-xl bg-[#397BDB] hover:bg-[#2F6AC2] text-white text-xs font-semibold"
            >
              {t('আবার চেষ্টা করুন', 'Retry')}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!firebaseUser || !currentUser) {
    return <AuthScreen startupError={authError} />;
  }

  const viewedUserProfile = viewedUserId ? allUsersMap.get(viewedUserId) : null;

  const isMobileActiveChat =
    !viewedUserProfile && activeTab === 'chat' && Boolean(activeChatFriendId);

  const mobileNavItems: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount: number;
  }[] = [
    { id: 'home', label: t('হোম', 'Home'), icon: Home, badgeCount: 0 },
    { id: 'reels', label: t('রিলস', 'Reels'), icon: Clapperboard, badgeCount: 0 },
    { id: 'friends', label: t('বন্ধু', 'Friends'), icon: Users, badgeCount: pendingRequestCount },
    {
      id: 'notifications',
      label: t('নোটিফিকেশন', 'Notifications'),
      icon: Bell,
      badgeCount: unreadNotificationsCount,
    },
    { id: 'profile', label: t('প্রোফাইল', 'Profile'), icon: UserIcon, badgeCount: 0 },
  ];

  const desktopNavItems: {
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeCount: number;
  }[] = [
    { id: 'home', label: t('হোম', 'Home'), icon: Home, badgeCount: 0 },
    { id: 'explore', label: t('এক্সপ্লোর', 'Explore'), icon: Compass, badgeCount: 0 },
    { id: 'friends', label: t('বন্ধু', 'Friends'), icon: Users, badgeCount: pendingRequestCount },
    { id: 'reels', label: t('রিলস', 'Reels'), icon: Clapperboard, badgeCount: 0 },
    { id: 'chat', label: t('চ্যাট', 'Messages'), icon: MessageCircle, badgeCount: unreadMessagesCount },
    {
      id: 'notifications',
      label: t('নোটিফিকেশন', 'Notifications'),
      icon: Bell,
      badgeCount: unreadNotificationsCount,
    },
    { id: 'profile', label: t('প্রোফাইল', 'Profile'), icon: UserIcon, badgeCount: 0 },
  ];

  const feedFilterTabs: {
    id: 'all' | 'following' | 'friends' | 'photos' | 'videos';
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'all', label: t('সব পোস্ট', 'All') },
    { id: 'following', label: t('ফলোয়িং', 'Following') },
    { id: 'friends', label: t('বন্ধু', 'Friends') },
    { id: 'photos', label: t('ছবি', 'Photos'), icon: ImageIcon },
    { id: 'videos', label: t('ভিডিও', 'Videos'), icon: Film },
  ];

  return (
    <div className="min-h-screen bg-[#F4F8FF] dark:bg-[#081020] text-[#101D35] dark:text-[#F1F6FF] transition-colors overflow-x-clip">
      {/* Compact Facebook-Style Glass Sticky Top Header */}
      <header className="sticky top-0 z-30 pt-safe brothers-glass-header">
        <div className="max-w-6xl mx-auto h-13 sm:h-14 px-3 sm:px-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleTabSelect('home')}
            className="group flex items-center gap-2 sm:gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none min-h-[44px]"
          >
            <span className="p-0.5 rounded-xl bg-gradient-to-br from-[#397BDB]/30 via-[#EAF2FF]/60 to-[#101D35]/25 ring-1 ring-[#397BDB]/30 shadow-xs transition-transform duration-200 group-hover:scale-[1.03]">
              <img
                src={BRAND_EMBLEM}
                alt="BROTHERS"
                referrerPolicy="no-referrer"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-[10px] object-cover"
              />
            </span>
            <span className="font-display text-[19px] sm:text-[22px] font-black uppercase tracking-[0.07em] bg-gradient-to-r from-[#101D35] via-[#397BDB] to-[#101D35] dark:from-white dark:via-[#93C0FF] dark:to-[#EAF2FF] bg-clip-text text-transparent">
              BROTHERS
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => openCreateEntry('post', 'text')}
              aria-label={t('নতুন তৈরি করুন', 'Create post or story')}
              className="min-w-[40px] min-h-[40px] rounded-full bg-[#EAF2FF]/80 dark:bg-[#16243F] hover:bg-[#397BDB] hover:text-white dark:hover:bg-[#397BDB] text-[#101D35] dark:text-[#EAF2FF] flex items-center justify-center transition-colors"
            >
              <Plus className="w-[19px] h-[19px] stroke-[2.5]" />
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label={t('খুঁজুন', 'Search')}
              className="min-w-[40px] min-h-[40px] rounded-full bg-[#EAF2FF]/80 dark:bg-[#16243F] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3154] text-[#101D35] dark:text-[#EAF2FF] hover:text-[#397BDB] flex items-center justify-center transition-colors"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => handleTabSelect('notifications')}
              aria-label={t('নোটিফিকেশন দেখুন', 'Open notifications')}
              className={`relative min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center transition-colors ${
                activeTab === 'notifications' && !viewedUserProfile
                  ? 'bg-[#397BDB] text-white shadow-xs'
                  : 'bg-[#EAF2FF]/80 dark:bg-[#16243F] text-[#101D35] dark:text-[#EAF2FF] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3154] hover:text-[#397BDB]'
              }`}
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-[#0F1A2E]">
                  {num(unreadNotificationsCount)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTabSelect('chat')}
              aria-label={t('মেসেঞ্জার খুলুন', 'Open Messenger')}
              className={`relative min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center transition-colors ${
                activeTab === 'chat' && !viewedUserProfile
                  ? 'bg-[#397BDB] text-white shadow-xs'
                  : 'bg-[#EAF2FF]/80 dark:bg-[#16243F] text-[#101D35] dark:text-[#EAF2FF] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3154] hover:text-[#397BDB]'
              }`}
            >
              <MessageCircle className="w-[18px] h-[18px]" />
              {unreadMessagesCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#397BDB] text-white text-[10px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-[#0F1A2E]">
                  {num(unreadMessagesCount)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={toggleLang}
              aria-label={t('ভাষা পরিবর্তন করুন', 'Switch language')}
              title={t('Switch to English', 'বাংলায় দেখুন')}
              className="hidden sm:inline-flex min-w-[40px] min-h-[40px] px-2.5 rounded-full bg-[#EAF2FF]/80 dark:bg-[#16243F] items-center justify-center gap-1 text-[11px] font-bold text-[#101D35] dark:text-[#EAF2FF] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3154] hover:text-[#397BDB] transition-colors"
            >
              <Languages className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'EN' : 'বাং'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t('লাইট মোড', 'Light mode') : t('ডার্ক মোড', 'Dark mode')}
              className="hidden sm:flex min-w-[40px] min-h-[40px] rounded-full bg-[#EAF2FF]/80 dark:bg-[#16243F] items-center justify-center text-[#101D35] dark:text-[#EAF2FF] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3154] hover:text-[#397BDB] transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => handleTabSelect('settings')}
              aria-label={t('সেটিংস ও নিরাপত্তা', 'Settings & Security')}
              className={`hidden md:flex min-w-[40px] min-h-[40px] rounded-full items-center justify-center transition-colors ${
                activeTab === 'settings' && !viewedUserProfile
                  ? 'bg-[#397BDB] text-white shadow-xs'
                  : 'bg-[#EAF2FF]/80 dark:bg-[#16243F] text-[#101D35] dark:text-[#EAF2FF] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3154] hover:text-[#397BDB]'
              }`}
            >
              <Settings className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => handleTabSelect('profile')}
              className={`hidden md:flex items-center gap-2 min-w-[40px] min-h-[40px] pl-1 pr-2.5 rounded-full transition-colors ${
                activeTab === 'profile' && !viewedUserProfile
                  ? 'ring-2 ring-[#397BDB]'
                  : 'hover:bg-[#EAF2FF]/75 dark:hover:bg-[#16243F]'
              }`}
              aria-label={t('প্রোফাইল খুলুন', 'Open Profile')}
            >
              <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="sm" />
              <span className="text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF] max-w-[110px] truncate">
                {currentUser.displayName}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Global Search Sheet */}
      {searchOpen && (
        <div
          onClick={() => setSearchOpen(false)}
          className="fixed inset-0 z-50 bg-[#081020]/70 backdrop-blur-xs flex items-start justify-center p-0 sm:p-4 sm:pt-14"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[100dvh] sm:max-h-[82dvh] brothers-surface sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden pt-safe"
          >
            <div className="px-3 py-2.5 border-b border-[#101D35]/10 dark:border-white/10 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label={t('সার্চ বন্ধ করুন', 'Close search')}
                className="min-w-[40px] min-h-[40px] rounded-full text-[#101D35]/65 dark:text-[#EAF2FF]/70 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] flex items-center justify-center shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-[#101D35]/45 dark:text-[#EAF2FF]/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={globalSearchQuery}
                  onChange={(e) => setGlobalSearchQuery(e.target.value)}
                  placeholder={t(
                    'মানুষ, পোস্ট বা #হ্যাশট্যাগ খুঁজুন...',
                    'Search people, posts, or #hashtags...'
                  )}
                  className="w-full min-h-[42px] pl-9 pr-9 rounded-full bg-[#F4F8FF] dark:bg-[#16243F] text-sm text-[#101D35] dark:text-white placeholder:text-[#101D35]/45 dark:placeholder:text-[#EAF2FF]/45 focus:outline-none focus:ring-2 focus:ring-[#397BDB]/35"
                />
                {globalSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setGlobalSearchQuery('')}
                    aria-label={t('মুছুন', 'Clear')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#101D35]/45 dark:text-[#EAF2FF]/50 hover:text-[#397BDB]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {globalSearchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setFeedSearchQuery(globalSearchQuery.trim());
                    setViewedUserId(null);
                    setActiveTab('home');
                    setSearchOpen(false);
                  }}
                  className="px-3 min-h-[38px] rounded-xl bg-[#397BDB] hover:bg-[#2F6AC2] text-white text-xs font-semibold shrink-0"
                >
                  {t('ফিডে খুঁজুন', 'Search')}
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {/* People Results */}
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#101D35]/45 dark:text-[#EAF2FF]/45 px-1">
                  {t('সদস্যবৃন্দ', 'People')}
                </p>
                {globalSearchResults.people.length === 0 ? (
                  <p className="text-xs text-[#101D35]/55 dark:text-[#EAF2FF]/55 px-1 py-1.5">
                    {t('কোনো সদস্য পাওয়া যায়নি', 'No matching people')}
                  </p>
                ) : (
                  <div className="divide-y divide-[#101D35]/8 dark:divide-white/8">
                    {globalSearchResults.people.map((person) => (
                      <button
                        key={person.uid}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          handleOpenUserProfile(person.uid);
                        }}
                        className="w-full py-2.5 px-2 flex items-center gap-3 text-left hover:bg-[#EAF2FF]/55 dark:hover:bg-[#16243F] rounded-xl transition-colors"
                      >
                        <Avatar src={person.photoURL} name={person.displayName} size="md" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold text-[#101D35] dark:text-white truncate">
                            {person.displayName}
                          </p>
                          <p className="text-xs text-[#101D35]/60 dark:text-[#EAF2FF]/60 truncate">
                            {person.bio || t('BROTHERS সদস্য', 'BROTHERS member')}
                          </p>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Trending / Matching Hashtags */}
              {globalSearchResults.hashtags.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#101D35]/45 dark:text-[#EAF2FF]/45 px-1">
                    {t('হ্যাশট্যাগ ও রিলস', 'Hashtags & Reels')}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {globalSearchResults.hashtags.map(({ tag, count }) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          setSearchOpen(false);
                          handleHashtagClick(tag);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 min-h-[36px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF] text-xs font-semibold hover:bg-[#DCE9FF] transition-colors"
                      >
                        <Hash className="w-3.5 h-3.5" />
                        <span>{tag}</span>
                        <span className="text-[10px] opacity-75 tabular-nums">({num(count)})</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Matching Posts */}
              {globalSearchQuery.trim() && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#101D35]/45 dark:text-[#EAF2FF]/45 px-1">
                    {t('সম্পর্কিত পোস্ট', 'Matching Posts')}
                  </p>
                  {globalSearchResults.matchedPosts.length === 0 ? (
                    <p className="text-xs text-[#101D35]/55 dark:text-[#EAF2FF]/55 px-1 py-1.5">
                      {t('কোনো পোস্ট পাওয়া যায়নি', 'No matching posts')}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {globalSearchResults.matchedPosts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setFeedSearchQuery(globalSearchQuery.trim());
                            setViewedUserId(null);
                            setActiveTab('home');
                            setSearchOpen(false);
                          }}
                          className="w-full p-2.5 rounded-xl border border-[#101D35]/10 dark:border-white/10 hover:bg-[#EAF2FF]/55 dark:hover:bg-[#16243F] text-left space-y-1 transition-colors"
                        >
                          <p className="text-xs font-bold text-[#101D35] dark:text-white truncate">
                            {allUsersMap.get(p.authorId)?.displayName || p.authorName}
                          </p>
                          <p className="text-xs text-[#101D35]/70 dark:text-[#EAF2FF]/75 line-clamp-2 break-words">
                            {p.text || t('ছবি বা ভিডিও পোস্ট', 'Photo or video post')}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Foreground Message Push Banner */}
      {foregroundBanner && (
        <div className="fixed top-16 left-3 right-3 sm:left-auto sm:right-4 sm:w-96 z-50 brothers-surface rounded-2xl shadow-xl p-3 flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              const targetId = foregroundBanner.conversationId?.startsWith('grp_')
                ? foregroundBanner.conversationId
                : foregroundBanner.senderId;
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
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#397BDB] dark:text-[#8AB9FF]">
                {foregroundBanner.groupName
                  ? `${foregroundBanner.groupName} · BROTHERS`
                  : t('BROTHERS · নতুন মেসেজ', 'BROTHERS · New Message')}
              </p>
              <p className="text-sm font-bold text-[#101D35] dark:text-white truncate">
                {foregroundBanner.senderName}
              </p>
              <p className="text-xs text-[#101D35]/70 dark:text-[#EAF2FF]/75 truncate">
                {`${foregroundBanner.senderName} sent you a message: ${foregroundBanner.preview}`}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setForegroundBanner(null)}
            aria-label={t('বন্ধ করুন', 'Dismiss')}
            className="min-w-[36px] min-h-[36px] rounded-xl hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] text-[#101D35]/50 dark:text-[#EAF2FF]/60 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Responsive Workspace */}
      <main
        className={`max-w-6xl mx-auto px-0 sm:px-4 overflow-x-clip ${
          isMobileActiveChat
            ? 'pt-0 sm:pt-4 pb-[calc(14px+env(safe-area-inset-bottom,0px))] lg:pb-10'
            : 'pt-1.5 sm:pt-4 pb-[calc(74px+env(safe-area-inset-bottom,0px))] lg:pb-10'
        }`}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Desktop Left Navigation Rail */}
          <aside className="hidden lg:block lg:col-span-3 sticky top-18 space-y-3">
            <nav className="brothers-surface rounded-2xl p-2 space-y-1">
              {desktopNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = !viewedUserProfile && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTabSelect(item.id)}
                    className={`w-full min-h-[46px] px-3.5 rounded-xl flex items-center justify-between text-sm font-semibold transition-all ${
                      isActive
                        ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-sm'
                        : 'text-[#101D35]/80 dark:text-[#EAF2FF]/85 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] hover:text-[#397BDB]'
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
                            : 'bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF]'
                        }`}
                      >
                        {num(item.badgeCount)}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {isAdmin && (
              <button
                type="button"
                onClick={() => handleTabSelect('admin')}
                className={`w-full min-h-[44px] px-4 rounded-2xl text-xs font-semibold flex items-center gap-2.5 transition-all ${
                  !viewedUserProfile && activeTab === 'admin'
                    ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-sm'
                    : 'brothers-surface hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F] hover:text-[#397BDB] text-[#101D35]/85 dark:text-[#EAF2FF]/85'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
                {t('অ্যাডমিন মডারেশন', 'Admin Moderation')}
              </button>
            )}

            <button
              type="button"
              onClick={() => handleTabSelect('settings')}
              className={`w-full min-h-[44px] px-4 rounded-2xl text-xs font-semibold flex items-center gap-2.5 transition-all ${
                !viewedUserProfile && activeTab === 'settings'
                  ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-sm'
                  : 'brothers-surface hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F] hover:text-[#397BDB] text-[#101D35]/85 dark:text-[#EAF2FF]/85'
              }`}
            >
              <Settings className="w-4 h-4" />
              {t('সেটিংস ও প্রাইভেসি', 'Settings & Privacy')}
            </button>

            <button
              type="button"
              onClick={handleSignOut}
              className="w-full min-h-[44px] px-4 rounded-2xl brothers-surface hover:bg-red-50 dark:hover:bg-red-950/35 hover:text-red-600 text-[#101D35]/75 dark:text-[#EAF2FF]/75 text-xs font-semibold flex items-center gap-2.5 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              {t('অ্যাকাউন্ট থেকে লগআউট', 'Log Out')}
            </button>
          </aside>

          {/* Center Feed / Active View */}
          <section className="lg:col-span-6 space-y-2.5 sm:space-y-4 min-w-0">
            {!isOnlineNetwork && (
              <div className="mx-3 sm:mx-0 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-semibold flex items-center gap-2">
                <WifiOff className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <span>
                  {t(
                    'ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে। সংযোগ ফিরে এলে ডেটা স্বয়ংক্রিয়ভাবে সিঙ্ক হবে।',
                    'You are offline. Changes will sync automatically once reconnected.'
                  )}
                </span>
              </div>
            )}

            {syncWarning && (
              <div className="mx-3 sm:mx-0 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="truncate">{syncWarning}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSyncWarning('');
                      setSubscriptionsRetryKey((k) => k + 1);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold"
                  >
                    <RefreshCw className="w-3 h-3" />
                    {t('রিফ্রেশ', 'Retry')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSyncWarning('')}
                    aria-label={t('বন্ধ করুন', 'Dismiss')}
                    className="p-1 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/50"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            <AnimatePresence mode="wait">
              <motion.div
                key={viewedUserProfile ? `profile_${viewedUserProfile.uid}` : activeTab}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="space-y-2.5 sm:space-y-4"
              >
            {viewedUserProfile ? (
              <ProfileView
                profileUser={viewedUserProfile}
                currentUser={currentUser}
                allUsersMap={allUsersMap}
                posts={posts}
                friendships={friendships}
                follows={follows}
                savedPostIds={savedPostIds}
                isAdmin={isAdmin}
                isOwnProfile={false}
                onBack={() => setViewedUserId(null)}
                onSelectUser={handleOpenUserProfile}
                onStartChat={handleStartChat}
                onToggleSave={handleToggleSavePost}
                onHashtagClick={handleHashtagClick}
                onPostDeleted={handlePostDeleted}
              />
            ) : activeTab === 'home' ? (
              <>
                {/* Compact Facebook-Style Quick Post Entry Row */}
                <div className="brothers-surface rounded-none sm:rounded-2xl border-x-0 sm:border-x px-3.5 py-2.5 flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleTabSelect('profile')}
                    aria-label={t('প্রোফাইল দেখুন', 'Open Profile')}
                    className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#397BDB]"
                  >
                    <Avatar src={currentUser.photoURL} name={currentUser.displayName} size="md" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateEntry('post', 'text')}
                    className="flex-1 min-w-0 min-h-[40px] px-4 rounded-full bg-[#F2F6FC] dark:bg-[#16243F] hover:bg-[#E7EFFB] dark:hover:bg-[#1D2F52] border border-[#101D35]/8 dark:border-white/10 text-left text-sm text-[#101D35]/65 dark:text-[#EAF2FF]/75 truncate transition-colors"
                  >
                    {t('আপনার মনে কী আছে?', "What's on your mind?")}
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateEntry('post', 'image')}
                    aria-label={t('ছবি পোস্ট করুন', 'Create photo post')}
                    className="min-w-[40px] min-h-[40px] rounded-full hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 transition-colors"
                  >
                    <ImagePlus className="w-5 h-5" />
                  </button>
                </div>

                {/* Facebook-Style Horizontal Stories Bar */}
                <StoriesBar
                  currentUser={currentUser}
                  stories={stories}
                  allUsersMap={allUsersMap}
                  friendIds={acceptedFriendIds}
                  followingIds={followingIds}
                  isAdmin={isAdmin}
                  initialOpenStoryId={initialOpenStoryId}
                  onClearInitialStory={() => setInitialOpenStoryId(null)}
                  externalCreateTrigger={createTrigger}
                  onAuthorClick={handleOpenUserProfile}
                />

                {/* Active Feed Search Filter Notice */}
                {feedSearchQuery.trim() && (
                  <div className="mx-3 sm:mx-0 px-3.5 py-2.5 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] border border-[#397BDB]/25 flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF] truncate">
                      {t('ফলাফল:', 'Showing results for:')}{' '}
                      <strong className="font-bold">"{feedSearchQuery}"</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setFeedSearchQuery('')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-[#0F1A2E] text-xs font-semibold text-[#101D35] dark:text-[#EAF2FF] shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      {t('সব দেখুন', 'Clear')}
                    </button>
                  </div>
                )}

                {/* Feed Filter Strip + Mobile Explore Shortcut */}
                <div className="flex items-center justify-between gap-2 px-3 sm:px-0.5">
                  <div className="flex items-center gap-2 shrink-0">
                    <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-[#101D35] dark:text-white">
                      {t('ফিড', 'Feed')}
                    </h2>
                    <button
                      type="button"
                      onClick={() => handleTabSelect('explore')}
                      className="lg:hidden inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-[#397BDB] dark:text-[#8AB9FF] hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] transition-colors"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>{t('এক্সপ্লোর', 'Explore')}</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1 p-1 brothers-surface rounded-xl overflow-x-auto no-scrollbar max-w-full">
                    {feedFilterTabs.map((tab) => {
                      const TabIcon = tab.icon;
                      const active = feedFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setFeedFilter(tab.id)}
                          className={`inline-flex items-center gap-1 px-2.5 sm:px-3 min-h-[34px] text-xs font-semibold rounded-lg transition-all whitespace-nowrap shrink-0 active:scale-[0.98] ${
                            active
                              ? 'bg-[#397BDB] text-white shadow-xs'
                              : 'text-[#101D35]/70 dark:text-[#EAF2FF]/75 hover:bg-[#EAF2FF]/70 dark:hover:bg-[#16243F]'
                          }`}
                        >
                          {TabIcon && <TabIcon className="w-3.5 h-3.5" />}
                          <span>{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {feedLoading && visiblePosts.length === 0 ? (
                  <div className="space-y-3">
                    {[0, 1].map((idx) => (
                      <div
                        key={idx}
                        className="brothers-surface rounded-none sm:rounded-2xl border-x-0 sm:border-x p-4 space-y-3 animate-pulse"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-[#EAF2FF] dark:bg-[#16243F]" />
                          <div className="space-y-2 flex-1">
                            <div className="h-3.5 w-32 rounded bg-[#EAF2FF] dark:bg-[#16243F]" />
                            <div className="h-2.5 w-20 rounded bg-[#EAF2FF]/60 dark:bg-[#16243F]/70" />
                          </div>
                        </div>
                        <div className="h-3.5 w-5/6 rounded bg-[#EAF2FF] dark:bg-[#16243F]" />
                        <div className="h-44 w-full rounded-xl bg-[#EAF2FF]/60 dark:bg-[#16243F]/70" />
                      </div>
                    ))}
                  </div>
                ) : feedError && visiblePosts.length === 0 ? (
                  <div className="brothers-surface rounded-none sm:rounded-2xl border-x-0 sm:border-x p-8 text-center space-y-3">
                    <AlertCircle className="w-9 h-9 text-red-500 mx-auto" />
                    <p className="text-sm font-bold text-[#101D35] dark:text-white">
                      {t('ফিড লোড করা যায়নি', 'Could not load feed')}
                    </p>
                    <p className="text-xs text-[#101D35]/65 dark:text-[#EAF2FF]/65 max-w-sm mx-auto">
                      {feedError}
                    </p>
                    <button
                      type="button"
                      onClick={() => setSubscriptionsRetryKey((k) => k + 1)}
                      className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl bg-[#397BDB] hover:bg-[#2F6AC2] text-white text-xs font-semibold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      {t('আবার চেষ্টা করুন', 'Retry')}
                    </button>
                  </div>
                ) : visiblePosts.length === 0 ? (
                  <div className="brothers-surface rounded-none sm:rounded-2xl border-x-0 sm:border-x p-8 sm:p-10 text-center rfc-surface-card">
                    <p className="text-sm font-bold text-[#101D35] dark:text-white">
                      {feedSearchQuery.trim()
                        ? t('এই অনুসন্ধানে কোনো পোস্ট মেলেনি', 'No posts match your search')
                        : feedFilter === 'friends'
                        ? t('বন্ধুদের কোনো পোস্ট এখনও দেখা যাচ্ছে না', 'No friend posts yet')
                        : feedFilter === 'following'
                        ? t('ফলো করা কারও পোস্ট এখনও নেই', 'No posts from people you follow yet')
                        : feedFilter === 'photos'
                        ? t('এখনও কোনো ছবি পোস্ট নেই', 'No photo posts yet')
                        : feedFilter === 'videos'
                        ? t('এখনও কোনো ভিডিও পোস্ট নেই', 'No video posts yet')
                        : t('নিউজ ফিড এখনও খালি', 'News feed is empty')}
                    </p>
                    <p className="text-xs text-[#101D35]/60 dark:text-[#EAF2FF]/65 mt-1.5 leading-relaxed">
                      {feedSearchQuery.trim()
                        ? t('অন্য কীওয়ার্ড লিখে আবার চেষ্টা করুন।', 'Try clearing or changing your search keyword.')
                        : feedFilter === 'friends'
                        ? t(
                            'নতুন বন্ধু যোগ করুন অথবা স্টোরির + বাটন থেকে আপনার প্রথম পোস্ট শেয়ার করুন।',
                            'Add friends or tap the + button in Stories to create a post.'
                          )
                        : t(
                            'স্টোরির + বাটন থেকে স্টোরি, ছবি বা ভিডিও পোস্ট শেয়ার করুন!',
                            'Tap the + button in Stories to share a story, photo, or video post!'
                          )}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5 sm:space-y-4">
                    {visiblePosts.map((post) => (
                      <PostCard
                        key={post.id}
                        post={post}
                        currentUser={currentUser}
                        authorProfile={allUsersMap.get(post.authorId)}
                        isSaved={savedPostIds.has(post.id)}
                        isAdmin={isAdmin}
                        onToggleSave={handleToggleSavePost}
                        onAuthorClick={handleOpenUserProfile}
                        onHashtagClick={handleHashtagClick}
                        onPostDeleted={handlePostDeleted}
                      />
                    ))}

                    {posts.length >= postLimit && (
                      <div className="pt-1 pb-2 flex justify-center px-3">
                        <button
                          type="button"
                          onClick={() => setPostLimit((prev) => prev + 20)}
                          className="w-full sm:w-auto px-5 min-h-[44px] rounded-xl brothers-surface hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] text-xs font-semibold text-[#397BDB] dark:text-[#8AB9FF] transition-all active:scale-[0.98]"
                        >
                          {t('আরও পোস্ট দেখুন', 'Load More Posts')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : activeTab === 'explore' ? (
              <ExploreView
                currentUser={currentUser}
                posts={posts}
                videoPosts={videoPosts}
                allUsers={allUsers}
                allUsersMap={allUsersMap}
                friendships={friendships}
                follows={follows}
                savedPostIds={savedPostIds}
                isAdmin={isAdmin}
                onToggleSave={handleToggleSavePost}
                onAuthorClick={handleOpenUserProfile}
                onOpenReelsWithTag={(q) => handleHashtagClick(q)}
                onHashtagFilter={(tag) => setFeedSearchQuery(`#${tag}`)}
              />
            ) : activeTab === 'reels' ? (
              <ReelsView
                currentUser={currentUser}
                posts={posts}
                videoPosts={videoPosts}
                usersById={allUsersMap}
                savedPostIds={savedPostIds}
                follows={follows}
                isAdmin={isAdmin}
                initialSearchQuery={reelsSearchSeed}
                onClearInitialSearch={() => setReelsSearchSeed('')}
                onToggleSave={handleToggleSavePost}
                onAuthorClick={handleOpenUserProfile}
                onPostDeleted={handlePostDeleted}
              />
            ) : activeTab === 'friends' ? (
              <FriendsView
                currentUser={currentUser}
                allUsers={allUsers}
                friendships={friendships}
                follows={follows}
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
            ) : activeTab === 'settings' ? (
              <SettingsView
                currentUser={currentUser}
                allUsersMap={allUsersMap}
                conversations={conversations}
                isAdmin={isAdmin}
                onBack={() => handleTabSelect('profile')}
                onOpenProfile={() => handleTabSelect('profile')}
                onOpenFriends={() => handleTabSelect('friends')}
                onOpenAdmin={() => handleTabSelect('admin')}
                onSignOut={handleSignOut}
              />
            ) : activeTab === 'admin' ? (
              <AdminModerationView
                currentUser={currentUser}
                isAdmin={isAdmin}
                posts={posts}
                allUsers={allUsers}
                allUsersMap={allUsersMap}
                onBack={() => handleTabSelect('settings')}
                onSelectUser={handleOpenUserProfile}
                onPostDeleted={handlePostDeleted}
              />
            ) : (
              <ProfileView
                profileUser={currentUser}
                currentUser={currentUser}
                allUsersMap={allUsersMap}
                posts={posts}
                friendships={friendships}
                follows={follows}
                savedPostIds={savedPostIds}
                isAdmin={isAdmin}
                isOwnProfile={true}
                onSelectUser={handleOpenUserProfile}
                onStartChat={handleStartChat}
                onOpenSettings={() => handleTabSelect('settings')}
                onToggleSave={handleToggleSavePost}
                onHashtagClick={handleHashtagClick}
                onPostDeleted={handlePostDeleted}
              />
            )}
              </motion.div>
            </AnimatePresence>
          </section>

          {/* Desktop Right Community & Friend Suggestions Rail */}
          <aside className="hidden lg:block lg:col-span-3 sticky top-18 space-y-4">
            <div className="brothers-surface rounded-2xl p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-[#101D35] dark:text-white">
                  {t('নতুন বন্ধু যোগ করুন', 'People You May Know')}
                </h3>
                <button
                  type="button"
                  onClick={() => handleTabSelect('friends')}
                  className="text-xs font-semibold text-[#397BDB] dark:text-[#8AB9FF] hover:underline"
                >
                  {t('সব দেখুন', 'See All')}
                </button>
              </div>

              {suggestedPeople.length === 0 ? (
                <p className="text-xs text-[#101D35]/60 dark:text-[#EAF2FF]/60 py-2">
                  {t('নতুন সদস্য যুক্ত হলে এখানে দেখতে পাবেন।', 'New members will appear here.')}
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
                          <p className="text-xs font-bold text-[#101D35] dark:text-white truncate">
                            {person.displayName}
                          </p>
                          <p className="text-[11px] text-[#101D35]/60 dark:text-[#EAF2FF]/60 truncate">
                            {person.bio || t('BROTHERS সদস্য', 'BROTHERS member')}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        disabled={quickAddBusyId === person.uid}
                        onClick={() => handleQuickAddFriend(person)}
                        aria-label={t(`${person.displayName}-কে বন্ধু যোগ করুন`, `Add ${person.displayName}`)}
                        className="min-w-[36px] min-h-[36px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-[#397BDB] text-[#397BDB] dark:text-[#8AB9FF] hover:text-white flex items-center justify-center transition-colors shrink-0"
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

      {/* Mobile Fixed 5-Tab Bottom Navigation */}
      {!isMobileActiveChat && (
        <nav
          aria-label={t('মূল নেভিগেশন', 'Main navigation')}
          className="lg:hidden fixed bottom-0 inset-x-0 z-40 pb-safe bg-white/95 dark:bg-[#0F1A2E]/95 backdrop-blur-lg border-t border-[#101D35]/10 dark:border-white/10 shadow-[0_-4px_20px_-8px_rgba(16,29,53,0.12)]"
        >
          <div className="max-w-lg mx-auto h-14 px-1 grid grid-cols-5 items-stretch">
            {mobileNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = !viewedUserProfile && activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTabSelect(item.id)}
                  className={`relative flex flex-col items-center justify-center min-w-0 px-1 transition-colors ${
                    isActive
                      ? 'text-[#397BDB] dark:text-[#8AB9FF]'
                      : 'text-[#101D35]/60 dark:text-[#EAF2FF]/60 hover:text-[#101D35] dark:hover:text-white'
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="brothers-mobile-nav-indicator"
                      transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                      aria-hidden="true"
                      className="absolute top-0 inset-x-3 h-[2.5px] rounded-b-full bg-[#397BDB]"
                    />
                  )}
                  <div className="relative">
                    <Icon className="w-[21px] h-[21px]" />
                    {item.badgeCount > 0 && (
                      <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums ring-2 ring-white dark:ring-[#0F1A2E]">
                        {num(item.badgeCount)}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[10px] leading-tight mt-0.5 truncate max-w-full ${
                      isActive
                        ? 'font-bold text-[#397BDB] dark:text-[#8AB9FF]'
                        : 'font-medium text-[#101D35]/65 dark:text-[#EAF2FF]/65'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Focused Post Detail Modal (Smart Notification Deep-Link Target) */}
      <AnimatePresence>
        {focusedPost && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setFocusedPost(null)}
            className="fixed inset-0 z-50 bg-[#081020]/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={t('পোস্ট বিস্তারিত', 'Post details')}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl max-h-[90dvh] overflow-y-auto rounded-2xl shadow-2xl relative"
            >
              <div className="sticky top-0 z-20 flex items-center justify-between px-4 py-2.5 bg-[#0F1A2E] text-white border-b border-white/10">
                <span className="text-xs font-bold uppercase tracking-wide">
                  {t('পোস্ট বিস্তারিত', 'Post Details')}
                </span>
                <button
                  type="button"
                  onClick={() => setFocusedPost(null)}
                  aria-label={t('বন্ধ করুন', 'Close')}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <PostCard
                post={posts.find((p) => p.id === focusedPost.id) || focusedPost}
                currentUser={currentUser}
                authorProfile={allUsersMap.get(focusedPost.authorId)}
                isSaved={savedPostIds.has(focusedPost.id)}
                isAdmin={isAdmin}
                defaultShowComments={true}
                onToggleSave={handleToggleSavePost}
                onAuthorClick={(uid) => {
                  setFocusedPost(null);
                  handleOpenUserProfile(uid);
                }}
                onHashtagClick={(tag) => {
                  setFocusedPost(null);
                  handleHashtagClick(tag);
                }}
                onPostDeleted={(pid) => {
                  handlePostDeleted(pid);
                  setFocusedPost(null);
                }}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

let startupSplashShown = false;

export default function App() {
  const [showSplash, setShowSplash] = useState(
    () =>
      !startupSplashShown &&
      !(typeof window !== 'undefined' && Boolean(window.__brothersStartupDone))
  );
  const [authReadyForSplash, setAuthReadyForSplash] = useState(false);

  const handleAuthReady = React.useCallback(() => {
    setAuthReadyForSplash(true);
  }, []);

  const handleSplashComplete = React.useCallback(() => {
    startupSplashShown = true;
    if (typeof window !== 'undefined') {
      window.__brothersStartupDone = true;
    }
    setShowSplash(false);
  }, []);

  return (
    <ErrorBoundary>
      <AppPreferencesProvider>
        <BrothersApp splashActive={showSplash} onAuthReady={handleAuthReady} />
        {showSplash && (
          <SplashScreen authReady={authReadyForSplash} onComplete={handleSplashComplete} />
        )}
      </AppPreferencesProvider>
    </ErrorBoundary>
  );
}
