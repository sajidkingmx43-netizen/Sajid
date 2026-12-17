import React, { useMemo, useRef, useState } from 'react';
import { sendEmailVerification, signOut, updateProfile } from 'firebase/auth';
import {
  ArrowLeft,
  Award,
  Bookmark,
  Camera,
  Check,
  Edit3,
  Film,
  Flag,
  Flame,
  Globe,
  Image as ImageIcon,
  Lock,
  LogOut,
  MailCheck,
  MessageCircle,
  Play,
  Settings,
  Star,
  Trophy,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  acceptFriendRequest,
  getPairId,
  removeFriendship,
  sendFriendRequest,
  toggleFollowCreator,
  updateUserProfile,
} from '../services/brothersApi';
import type { FollowEdge, Friendship, Post, UserPublic } from '../types';
import { computeUserAchievements } from '../utils/achievements';
import { useAppPreferences } from '../utils/i18n';
import { compressImageFile, COVER_PRESETS, isUserOnline } from '../utils/image';
import { Avatar, ResilientImage } from './Avatar';
import { PostCard } from './PostCard';
import { ReportModal } from './ReportModal';
import { VideoPlayer } from './VideoPlayer';

interface ProfileViewProps {
  profileUser: UserPublic;
  currentUser: UserPublic;
  allUsersMap: Map<string, UserPublic>;
  posts: Post[];
  friendships: Friendship[];
  follows?: FollowEdge[];
  savedPostIds?: Set<string>;
  isAdmin?: boolean;
  isOwnProfile: boolean;
  onBack?: () => void;
  onSelectUser: (userId: string) => void;
  onStartChat?: (friendId: string) => void;
  onOpenSettings?: () => void;
  onToggleSave?: (postId: string, currentlySaved: boolean) => void;
  onHashtagClick?: (tag: string) => void;
  onPostDeleted?: (postId: string) => void;
}

type ProfileSectionTab = 'posts' | 'friends' | 'photos' | 'videos' | 'saved';

export const ProfileView: React.FC<ProfileViewProps> = ({
  profileUser,
  currentUser,
  allUsersMap,
  posts,
  friendships,
  follows = [],
  savedPostIds = new Set<string>(),
  isAdmin = false,
  isOwnProfile,
  onBack,
  onSelectUser,
  onStartChat,
  onOpenSettings,
  onToggleSave,
  onHashtagClick,
  onPostDeleted,
}) => {
  const { t, num, presence } = useAppPreferences();
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(profileUser.displayName);
  const [editBio, setEditBio] = useState(profileUser.bio);
  const [editPhoto, setEditPhoto] = useState(profileUser.photoURL);
  const [editCover, setEditCover] = useState(profileUser.coverURL);
  const [editPrivacy, setEditPrivacy] = useState<'public' | 'friends'>(
    profileUser.privacyMode === 'friends' ? 'friends' : 'public'
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [verifySent, setVerifySent] = useState(false);
  const [verifyTick, setVerifyTick] = useState(0);
  const [friendBusy, setFriendBusy] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<ProfileSectionTab>('posts');
  const [lightboxImage, setLightboxImage] = useState('');
  const [videoModalPost, setVideoModalPost] = useState<Post | null>(null);
  const [reportOpen, setReportOpen] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const userPosts = useMemo(
    () => posts.filter((p) => p.authorId === profileUser.uid),
    [posts, profileUser.uid]
  );

  const photoPosts = useMemo(
    () => userPosts.filter((p) => Boolean(p.imageURL && !p.videoURL)),
    [userPosts]
  );

  const videoPosts = useMemo(
    () => userPosts.filter((p) => Boolean(p.videoURL)),
    [userPosts]
  );

  const savedPosts = useMemo(
    () => (isOwnProfile ? posts.filter((p) => savedPostIds.has(p.id)) : []),
    [isOwnProfile, posts, savedPostIds]
  );

  const ownFriendsList = useMemo(() => {
    if (!isOwnProfile) return [];
    return friendships
      .filter((f) => f.status === 'accepted')
      .map((f) => {
        const otherId = f.users.find((id) => id !== currentUser.uid) || '';
        return allUsersMap.get(otherId);
      })
      .filter((u): u is UserPublic => Boolean(u));
  }, [isOwnProfile, friendships, currentUser.uid, allUsersMap]);

  const ownFriendCount = ownFriendsList.length;

  const followersCount = useMemo(
    () => follows.filter((f) => f.followingId === profileUser.uid).length,
    [follows, profileUser.uid]
  );

  const followingCount = useMemo(
    () => follows.filter((f) => f.followerId === profileUser.uid).length,
    [follows, profileUser.uid]
  );

  const isFollowing = useMemo(
    () =>
      follows.some(
        (f) => f.followerId === currentUser.uid && f.followingId === profileUser.uid
      ),
    [follows, currentUser.uid, profileUser.uid]
  );

  const { pairId } = getPairId(currentUser.uid, profileUser.uid);
  const relation = useMemo(
    () => friendships.find((f) => f.id === pairId),
    [friendships, pairId]
  );

  const isLockedByPrivacy =
    !isOwnProfile &&
    !isAdmin &&
    profileUser.privacyMode === 'friends' &&
    relation?.status !== 'accepted';

  const achievements = useMemo(
    () =>
      computeUserAchievements({
        userId: profileUser.uid,
        posts,
        friendships,
        follows,
      }),
    [profileUser.uid, posts, friendships, follows]
  );

  const openEditor = () => {
    setEditName(profileUser.displayName);
    setEditBio(profileUser.bio);
    setEditPhoto(profileUser.photoURL);
    setEditCover(profileUser.coverURL);
    setEditPrivacy(profileUser.privacyMode === 'friends' ? 'friends' : 'public');
    setErrorMsg('');
    setEditing(true);
  };

  const handleQuickAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 420, 200000);
      if (editing) {
        setEditPhoto(compressed);
      } else {
        await updateUserProfile(profileUser.uid, {
          displayName: profileUser.displayName,
          bio: profileUser.bio,
          photoURL: compressed,
          coverURL: profileUser.coverURL,
          privacyMode: profileUser.privacyMode,
        });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t('ছবি আপডেট করা যায়নি।', 'Failed to update profile photo.')
      );
    } finally {
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  const handleQuickCoverChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 1080, 260000);
      if (editing) {
        setEditCover(compressed);
      } else {
        await updateUserProfile(profileUser.uid, {
          displayName: profileUser.displayName,
          bio: profileUser.bio,
          photoURL: profileUser.photoURL,
          coverURL: compressed,
          privacyMode: profileUser.privacyMode,
        });
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t('কভার ছবি আপডেট করা যায়নি।', 'Failed to update cover photo.')
      );
    } finally {
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      setErrorMsg(t('আপনার নাম লিখুন।', 'Enter your display name.'));
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await updateUserProfile(profileUser.uid, {
        displayName: editName,
        bio: editBio,
        photoURL: editPhoto,
        coverURL: editCover,
        privacyMode: editPrivacy,
      });
      if (auth.currentUser && auth.currentUser.uid === profileUser.uid) {
        await updateProfile(auth.currentUser, { displayName: editName.trim().slice(0, 60) });
      }
      setEditing(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('প্রোফাইল সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save profile. Try again.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSendVerifyEmail = async () => {
    if (!auth.currentUser) return;
    setErrorMsg('');
    try {
      await sendEmailVerification(auth.currentUser);
      setVerifySent(true);
    } catch (err) {
      setVerifySent(false);
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('ভেরিফিকেশন ইমেইল পাঠানো যায়নি।', 'Could not send verification email.')
      );
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    setErrorMsg('');
    try {
      await auth.currentUser.reload();
      setVerifyTick((v) => v + 1);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('স্ট্যাটাস রিফ্রেশ করা যায়নি।', 'Could not refresh verification status.')
      );
    }
  };

  const handleFriendAction = async (action: 'add' | 'accept' | 'remove') => {
    setFriendBusy(true);
    setErrorMsg('');
    try {
      if (action === 'add') {
        await sendFriendRequest(currentUser, profileUser);
      } else if (action === 'accept' && relation) {
        await acceptFriendRequest(relation, currentUser);
      } else if (action === 'remove' && relation) {
        await removeFriendship(relation.id);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('বন্ধু তালিকা আপডেট করা যায়নি।', 'Could not update friendship.')
      );
    } finally {
      setFriendBusy(false);
    }
  };

  const handleFollowToggle = async () => {
    if (followBusy || isOwnProfile) return;
    setFollowBusy(true);
    setErrorMsg('');
    try {
      await toggleFollowCreator(currentUser, profileUser, isFollowing);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('ফলো অবস্থা পরিবর্তন করা যায়নি।', 'Could not update follow status.')
      );
    } finally {
      setFollowBusy(false);
    }
  };

  const showEmailVerifyBanner =
    verifyTick >= 0 &&
    isOwnProfile &&
    auth.currentUser &&
    auth.currentUser.email &&
    !auth.currentUser.emailVerified;

  return (
    <div className="space-y-3 sm:space-y-4">
      {!isOwnProfile && onBack && (
        <button
          type="button"
          onClick={onBack}
          className="mx-3 sm:mx-0 inline-flex items-center gap-2 px-3.5 min-h-[42px] brothers-surface rounded-xl text-sm font-semibold text-[#101D35] dark:text-[#EAF2FF] hover:text-[#397BDB] dark:hover:text-[#8AB9FF] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('ফিরে যান', 'Back')}
        </button>
      )}

      {/* Hidden File Inputs */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        onChange={handleQuickAvatarChange}
        className="hidden"
      />
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        onChange={handleQuickCoverChange}
        className="hidden"
      />

      {/* Profile Header Card */}
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl overflow-hidden">
        <div className="relative h-44 sm:h-56 bg-gradient-to-br from-[#101D35] via-[#1B3A6B] to-[#397BDB]">
          <ResilientImage
            src={profileUser.coverURL || COVER_PRESETS[0].url}
            alt={profileUser.displayName}
            className="w-full h-full object-cover"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#101D35]/60 to-transparent" />
          {isOwnProfile && (
            <button
              type="button"
              onClick={() => coverInputRef.current?.click()}
              className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-[#101D35]/75 hover:bg-[#101D35] text-white text-xs font-semibold backdrop-blur-sm border border-white/15 transition-colors"
            >
              <Camera className="w-4 h-4" />
              {t('কভার ছবি', 'Cover Photo')}
            </button>
          )}
        </div>

        <div className="px-4 sm:px-6 pb-5">
          <div className="relative flex flex-wrap items-end justify-between gap-3 -mt-12 sm:-mt-14 mb-3.5">
            <div className="relative">
              <div className="p-1.5 bg-white dark:bg-[#0F1A2E] rounded-full shadow-md ring-2 ring-[#397BDB]/25">
                <Avatar src={profileUser.photoURL} name={profileUser.displayName} size="xl" />
              </div>
              {isOwnProfile && (
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  aria-label={t('প্রোফাইল ছবি পরিবর্তন করুন', 'Change profile photo')}
                  className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-gradient-to-br from-[#101D35] to-[#397BDB] hover:brightness-110 text-white border-2 border-white dark:border-[#0F1A2E] flex items-center justify-center shadow-sm transition-all"
                >
                  <Camera className="w-4 h-4" />
                </button>
              )}
            </div>

            {isOwnProfile ? (
              <div className="flex items-center gap-2 pt-2 sm:pt-0">
                <button
                  type="button"
                  onClick={openEditor}
                  className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 min-h-[42px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 text-white text-xs sm:text-sm font-semibold transition-all shadow-xs whitespace-nowrap"
                >
                  <Edit3 className="w-4 h-4" />
                  {t('প্রোফাইল এডিট', 'Edit Profile')}
                </button>
                {onOpenSettings && (
                  <button
                    type="button"
                    onClick={onOpenSettings}
                    aria-label={t('সেটিংস খুলুন', 'Open settings')}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[42px] rounded-xl border border-[#397BDB]/20 dark:border-[#397BDB]/30 bg-[#EAF2FF]/60 dark:bg-[#16243F] hover:bg-[#EAF2FF] dark:hover:bg-[#1E3156] text-[#101D35] dark:text-[#EAF2FF] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <Settings className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF]" />
                    <span className="hidden sm:inline">{t('সেটিংস', 'Settings')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  aria-label={t('লগআউট করুন', 'Log out')}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[42px] rounded-xl border border-slate-200 dark:border-[#243758] hover:bg-slate-100 dark:hover:bg-[#16243F] text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden sm:inline">{t('লগআউট', 'Log Out')}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 pt-2 sm:pt-0">
                <button
                  type="button"
                  disabled={followBusy}
                  onClick={handleFollowToggle}
                  className={`inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                    isFollowing
                      ? 'bg-[#EAF2FF] dark:bg-[#16243F] text-[#101D35] dark:text-[#EAF2FF] hover:bg-blue-100 dark:hover:bg-[#1E3156]'
                      : 'bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 text-white shadow-xs'
                  }`}
                >
                  {isFollowing ? <UserCheck className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
                  <span>{isFollowing ? t('ফলোয়িং', 'Following') : t('ফলো', 'Follow')}</span>
                </button>

                {!relation && (
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={() => handleFriendAction('add')}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-[#397BDB] hover:bg-[#2E6BC7] text-white text-xs sm:text-sm font-semibold transition-colors"
                  >
                    <Users className="w-4 h-4" />
                    {t('বন্ধু যোগ করুন', 'Add Friend')}
                  </button>
                )}
                {relation?.status === 'pending' && relation.requesterId === currentUser.uid && (
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={() => handleFriendAction('remove')}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-slate-100 dark:bg-[#16243F] hover:bg-slate-200 dark:hover:bg-[#1E3156] text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-semibold transition-colors"
                  >
                    <X className="w-4 h-4" />
                    {t('অনুরোধ বাতিল', 'Cancel Request')}
                  </button>
                )}
                {relation?.status === 'pending' && relation.receiverId === currentUser.uid && (
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={() => handleFriendAction('accept')}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-[#397BDB] hover:bg-[#2E6BC7] text-white text-xs sm:text-sm font-semibold transition-colors"
                  >
                    <Check className="w-4 h-4" />
                    {t('গ্রহণ করুন', 'Accept')}
                  </button>
                )}
                {relation?.status === 'accepted' && (
                  <>
                    {onStartChat && (
                      <button
                        type="button"
                        onClick={() => onStartChat(profileUser.uid)}
                        className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-[#397BDB] hover:bg-[#2E6BC7] text-white text-xs sm:text-sm font-semibold transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                        {t('মেসেজ', 'Message')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={() => handleFriendAction('remove')}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[42px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-600 text-[#101D35] dark:text-[#8AB9FF] text-xs sm:text-sm font-semibold transition-colors"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>{t('বন্ধু', 'Friend')}</span>
                      <UserMinus className="w-3.5 h-3.5 ml-0.5 opacity-70" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  aria-label={t('প্রোফাইল রিপোর্ট করুন', 'Report profile')}
                  className="min-w-[42px] min-h-[42px] rounded-xl border border-slate-200 dark:border-[#243758] text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 flex items-center justify-center transition-colors"
                >
                  <Flag className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#101D35] dark:text-white tracking-tight">
              {profileUser.displayName}
            </h1>
            {profileUser.privacyMode === 'friends' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#EAF2FF] dark:bg-[#16243F] text-[11px] font-semibold text-[#101D35] dark:text-[#8AB9FF]">
                <Lock className="w-3 h-3" />
                {t('শুধু বন্ধু', 'Friends Only')}
              </span>
            )}
          </div>

          {!isOwnProfile && (
            <p
              className={`text-xs mt-0.5 ${
                isUserOnline(profileUser)
                  ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {presence(profileUser)}
            </p>
          )}
          {profileUser.bio && (
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
              {profileUser.bio}
            </p>
          )}

          {isOwnProfile && auth.currentUser?.email && (
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 break-all">
              {auth.currentUser.email}
            </p>
          )}

          {/* Clickable Stats Strip */}
          <div
            className={`mt-4 grid gap-2 ${
              isOwnProfile ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'
            }`}
          >
            <button
              type="button"
              onClick={() => !isLockedByPrivacy && setActiveTab('posts')}
              className="p-2.5 rounded-2xl bg-[#EAF2FF]/65 dark:bg-[#16243F]/80 border border-[#397BDB]/15 dark:border-[#397BDB]/20 text-left hover:border-[#397BDB]/40 transition-colors"
            >
              <p className="font-display text-base font-extrabold text-[#101D35] dark:text-white tabular-nums">
                {num(userPosts.length)}
              </p>
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {t('পোস্ট', 'Posts')}
              </p>
            </button>

            <div className="p-2.5 rounded-2xl bg-[#EAF2FF]/65 dark:bg-[#16243F]/80 border border-[#397BDB]/15 dark:border-[#397BDB]/20">
              <p className="font-display text-base font-extrabold text-[#101D35] dark:text-white tabular-nums">
                {num(followersCount)}
              </p>
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {t('ফলোয়ার', 'Followers')}
              </p>
            </div>

            <div className="p-2.5 rounded-2xl bg-[#EAF2FF]/65 dark:bg-[#16243F]/80 border border-[#397BDB]/15 dark:border-[#397BDB]/20">
              <p className="font-display text-base font-extrabold text-[#101D35] dark:text-white tabular-nums">
                {num(followingCount)}
              </p>
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                {t('ফলোয়িং', 'Following')}
              </p>
            </div>

            {isOwnProfile && (
              <button
                type="button"
                onClick={() => setActiveTab('friends')}
                className="p-2.5 rounded-2xl bg-[#EAF2FF]/65 dark:bg-[#16243F]/80 border border-[#397BDB]/15 dark:border-[#397BDB]/20 text-left hover:border-[#397BDB]/40 transition-colors"
              >
                <p className="font-display text-base font-extrabold text-[#397BDB] dark:text-[#8AB9FF] tabular-nums">
                  {num(ownFriendCount)}
                </p>
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  {t('বন্ধু', 'Friends')}
                </p>
              </button>
            )}
          </div>

          {/* Member Achievements & Badges */}
          <div className="mt-3.5 pt-3.5 border-t border-[#101D35]/8 dark:border-white/8">
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-[#397BDB]" />
                <span className="text-xs font-extrabold text-[#101D35] dark:text-white">
                  {t('সদস্য ব্যাজ ও অর্জন', 'Achievements & Badges')}
                </span>
              </div>
              <span className="text-[11px] font-semibold text-[#397BDB] dark:text-[#7BB2FF] tabular-nums">
                {num(achievements.filter((b) => b.earned).length)}/{num(achievements.length)}{' '}
                {t('অর্জিত', 'Earned')}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {achievements.map((badge) => {
                const Icon =
                  badge.id === 'active_member'
                    ? Flame
                    : badge.id === 'top_creator'
                    ? Award
                    : badge.id === 'popular_member'
                    ? Star
                    : Trophy;
                return (
                  <div
                    key={badge.id}
                    className={`rounded-2xl p-2.5 border transition-colors ${
                      badge.earned
                        ? 'bg-[#EAF2FF]/80 dark:bg-[#16243F] border-[#397BDB]/35'
                        : 'bg-slate-50/75 dark:bg-[#0B1426] border-slate-200/70 dark:border-white/8 opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 mb-1">
                      <span
                        className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                          badge.earned
                            ? 'bg-gradient-to-br from-[#101D35] to-[#397BDB] text-white shadow-xs'
                            : 'bg-slate-200/75 dark:bg-[#16243F] text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </span>
                      <span className="text-[10px] font-bold tabular-nums text-[#101D35]/65 dark:text-[#EAF2FF]/70">
                        {badge.earned
                          ? t('অর্জিত', 'Unlocked')
                          : `${num(badge.progress)}/${num(badge.target)}`}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-[#101D35] dark:text-white truncate">
                      {t(badge.titleBn, badge.titleEn)}
                    </p>
                    <p className="text-[10px] text-[#101D35]/60 dark:text-[#EAF2FF]/60 line-clamp-2 mt-0.5 leading-snug">
                      {t(badge.descriptionBn, badge.descriptionEn)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {errorMsg && !editing && (
            <div className="mt-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-center justify-between gap-2">
              <span>{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg('')}
                aria-label={t('বন্ধ করুন', 'Dismiss')}
                className="p-1 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/50 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {showEmailVerifyBanner && (
            <div className="mt-4 p-3 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] border border-[#397BDB]/25 dark:border-[#397BDB]/30 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-[#101D35] dark:text-[#EAF2FF]">
                <MailCheck className="w-4 h-4 shrink-0 text-[#397BDB] dark:text-[#8AB9FF]" />
                <span>
                  {verifySent
                    ? t('আপনার ইমেইলে ভেরিফিকেশন লিংক পাঠানো হয়েছে।', 'Verification link sent to your email.')
                    : t('আপনার ইমেইল ঠিকানা এখনও ভেরিফাই করা হয়নি।', 'Your email address is not verified yet.')}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {verifySent ? (
                  <button
                    type="button"
                    onClick={handleRefreshVerification}
                    className="px-3 min-h-[34px] rounded-lg bg-white dark:bg-[#0F1A2E] border border-[#397BDB]/30 text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold whitespace-nowrap"
                  >
                    {t('রিফ্রেশ করুন', 'Check Status')}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSendVerifyEmail}
                    className="px-3 min-h-[36px] rounded-lg bg-[#397BDB] hover:bg-[#2E6BC7] text-white text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    {t('ভেরিফাই করুন', 'Verify')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Profile Section Tabs */}
        {!isLockedByPrivacy && (
          <div className="border-t border-slate-100 dark:border-[#1E3156] px-3 py-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'posts', label: `${t('পোস্ট', 'Posts')} (${num(userPosts.length)})` },
                ...(isOwnProfile
                  ? [{ id: 'friends' as const, label: `${t('বন্ধু', 'Friends')} (${num(ownFriendCount)})` }]
                  : []),
                { id: 'photos', label: `${t('ছবি', 'Photos')} (${num(photoPosts.length)})` },
                { id: 'videos', label: `${t('ভিডিও', 'Videos')} (${num(videoPosts.length)})` },
                ...(isOwnProfile
                  ? [{ id: 'saved' as const, label: `${t('সংরক্ষিত', 'Saved')} (${num(savedPosts.length)})` }]
                  : []),
              ] as Array<{ id: ProfileSectionTab; label: string }>
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 min-h-[40px] rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-gradient-to-r from-[#101D35] to-[#397BDB] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Profile Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-[#081020]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg brothers-surface rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="w-10 h-1.5 bg-slate-200 dark:bg-[#243758] rounded-full mx-auto mb-3 sm:hidden" />
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-lg font-bold text-[#101D35] dark:text-white">
                {t('প্রোফাইল সম্পাদনা', 'Edit Profile')}
              </h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                aria-label={t('বন্ধ করুন', 'Close')}
                className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] flex items-center justify-center text-slate-500 dark:text-slate-300"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t('কভার ছবি', 'Cover Photo')}
                </label>
                <div className="relative h-32 rounded-xl overflow-hidden border border-slate-200 dark:border-[#243758] bg-slate-100 dark:bg-[#16243F]">
                  <ResilientImage
                    src={editCover || COVER_PRESETS[0].url}
                    alt={t('কভার প্রিভিউ', 'Cover preview')}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="absolute bottom-2 right-2 px-3 min-h-[36px] rounded-lg bg-[#101D35]/80 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {t('ছবি আপলোড', 'Upload Photo')}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 mt-2">
                  {COVER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setEditCover(preset.url)}
                      className={`p-1.5 rounded-xl border text-left transition-colors ${
                        editCover === preset.url
                          ? 'border-[#397BDB] bg-[#EAF2FF] dark:bg-[#16243F]'
                          : 'border-slate-200 dark:border-[#243758] hover:border-[#397BDB]/60'
                      }`}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-12 object-cover rounded-lg mb-1"
                      />
                      <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 px-1 truncate">
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-4">
                <Avatar src={editPhoto} name={editName || 'B'} size="lg" />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="px-3.5 min-h-[40px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] hover:bg-blue-100 dark:hover:bg-[#1E3156] text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold transition-colors"
                  >
                    {t('প্রোফাইল ছবি বদলান', 'Change Photo')}
                  </button>
                  {editPhoto && (
                    <button
                      type="button"
                      onClick={() => setEditPhoto('')}
                      className="px-3 min-h-[40px] rounded-xl bg-slate-100 dark:bg-[#16243F] hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-xs font-medium"
                    >
                      {t('মুছুন', 'Remove')}
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t('নাম', 'Display Name')}
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  maxLength={60}
                  className="w-full min-h-[44px] px-3.5 bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-slate-200 dark:border-[#243758] rounded-xl text-sm text-[#101D35] dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t('পরিচিতি (Bio)', 'Bio')}
                </label>
                <textarea
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  rows={3}
                  maxLength={200}
                  placeholder={t('আপনার সম্পর্কে কিছু লিখুন...', 'Tell people about yourself...')}
                  className="w-full px-3.5 py-2.5 bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-slate-200 dark:border-[#243758] rounded-xl text-sm text-[#101D35] dark:text-slate-100 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB] resize-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  {t('প্রোফাইল প্রাইভেসি', 'Profile Privacy')}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditPrivacy('public')}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      editPrivacy === 'public'
                        ? 'border-[#397BDB] bg-[#EAF2FF] dark:bg-[#16243F] text-[#101D35] dark:text-[#8AB9FF]'
                        : 'border-slate-200 dark:border-[#243758] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Globe className="w-4 h-4" />
                    {t('সবার জন্য', 'Public')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditPrivacy('friends')}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 ${
                      editPrivacy === 'friends'
                        ? 'border-[#397BDB] bg-[#EAF2FF] dark:bg-[#16243F] text-[#101D35] dark:text-[#8AB9FF]'
                        : 'border-slate-200 dark:border-[#243758] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Lock className="w-4 h-4" />
                    {t('শুধু বন্ধু', 'Friends Only')}
                  </button>
                </div>
              </div>

              {errorMsg && <p className="text-xs text-red-600 font-medium">{errorMsg}</p>}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 min-h-[44px] rounded-xl bg-slate-100 dark:bg-[#16243F] hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-sm font-semibold"
                >
                  {t('বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 disabled:opacity-60 text-white text-sm font-semibold"
                >
                  {saving ? t('সংরক্ষণ হচ্ছে...', 'Saving...') : t('সংরক্ষণ করুন', 'Save Changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Privacy Locked State */}
      {isLockedByPrivacy ? (
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-8 text-center space-y-2.5">
          <div className="w-12 h-12 rounded-2xl bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-[#101D35] dark:text-white">
            {t('এই প্রোফাইলটি লক করা আছে', 'This profile is private to friends')}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
            {t(
              'এই সদস্যের পোস্ট, ছবি ও ভিডিও দেখতে হলে আগে বন্ধু হিসেবে যুক্ত হোন।',
              'Add this member as a friend to view their posts, photos, and videos.'
            )}
          </p>
        </div>
      ) : (
        <div className="space-y-3 sm:space-y-4">
          {activeTab === 'posts' && (
            <>
              {userPosts.length === 0 ? (
                <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-8 text-center">
                  <p className="text-sm font-semibold text-[#101D35] dark:text-white">
                    {t('এখনও কোনো পোস্ট নেই', 'No posts yet')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {isOwnProfile
                      ? t('হোম পেজ থেকে আপনার প্রথম পোস্ট শেয়ার করুন!', 'Share your first post from Home!')
                      : t('এই সদস্য এখনও কোনো পোস্ট শেয়ার করেননি।', 'This member has not posted yet.')}
                  </p>
                </div>
              ) : (
                userPosts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={currentUser}
                    authorProfile={allUsersMap.get(post.authorId)}
                    isSaved={savedPostIds.has(post.id)}
                    onToggleSave={onToggleSave}
                    isAdmin={isAdmin}
                    onAuthorClick={onSelectUser}
                    onHashtagClick={onHashtagClick}
                    onPostDeleted={onPostDeleted}
                  />
                ))
              )}
            </>
          )}

          {activeTab === 'friends' && isOwnProfile && (
            <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-4 sm:p-5">
              {ownFriendsList.length === 0 ? (
                <div className="py-8 text-center">
                  <Users className="w-8 h-8 text-[#397BDB]/40 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-[#101D35] dark:text-white">
                    {t('এখনও কোনো বন্ধু যুক্ত নেই', 'No friends yet')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {t(
                      'ফ্রেন্ডস ট্যাব থেকে নতুন বন্ধুদের রিকোয়েস্ট পাঠান।',
                      'Connect with members from the Friends tab.'
                    )}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {ownFriendsList.map((friend) => {
                    const online = isUserOnline(friend);
                    return (
                      <div
                        key={friend.uid}
                        className="p-3 rounded-2xl border border-slate-100 dark:border-[#1E3156] bg-[#EAF2FF]/35 dark:bg-[#16243F]/65 flex items-center justify-between gap-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectUser(friend.uid)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          <div className="relative shrink-0">
                            <Avatar src={friend.photoURL} name={friend.displayName} size="md" />
                            {online && (
                              <span
                                aria-label={t('অনলাইন', 'Online')}
                                className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-white dark:border-[#16243F] absolute bottom-0 right-0"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-[#101D35] dark:text-white truncate">
                              {friend.displayName}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {presence(friend)}
                            </p>
                          </div>
                        </button>

                        {onStartChat && (
                          <button
                            type="button"
                            onClick={() => onStartChat(friend.uid)}
                            aria-label={`${t('মেসেজ', 'Message')} ${friend.displayName}`}
                            className="min-w-[40px] min-h-[40px] px-3 rounded-xl bg-[#397BDB] hover:bg-[#2E6BC7] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">{t('মেসেজ', 'Chat')}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'photos' && (
            <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4">
              {photoPosts.length === 0 ? (
                <div className="py-8 text-center">
                  <ImageIcon className="w-8 h-8 text-[#397BDB]/40 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-[#101D35] dark:text-white">
                    {t('কোনো ছবি পাওয়া যায়নি', 'No photos yet')}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {photoPosts.map((post) => (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => setLightboxImage(post.imageURL)}
                      className="aspect-square rounded-xl overflow-hidden bg-slate-100 dark:bg-[#16243F] border border-slate-200/60 dark:border-[#243758] hover:opacity-95 transition-opacity"
                    >
                      <ResilientImage
                        src={post.imageURL}
                        alt={post.text || profileUser.displayName}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'videos' && (
            <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4">
              {videoPosts.length === 0 ? (
                <div className="py-8 text-center">
                  <Film className="w-8 h-8 text-[#397BDB]/40 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-[#101D35] dark:text-white">
                    {t('কোনো ভিডিও পাওয়া যায়নি', 'No videos yet')}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {videoPosts.map((post) => (
                    <button
                      key={post.id}
                      type="button"
                      onClick={() => setVideoModalPost(post)}
                      className="relative aspect-[9/14] rounded-xl overflow-hidden bg-[#081020] border border-slate-200/60 dark:border-[#243758] group"
                    >
                      {post.videoThumbURL ? (
                        <img
                          src={post.videoThumbURL}
                          alt={post.text || profileUser.displayName}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400">
                          <Film className="w-8 h-8" />
                        </div>
                      )}
                      <div className="absolute inset-0 bg-[#101D35]/30 flex items-center justify-center">
                        <span className="w-10 h-10 rounded-full bg-white/90 text-[#101D35] flex items-center justify-center shadow">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'saved' && isOwnProfile && (
            <div className="space-y-3 sm:space-y-4">
              {savedPosts.length === 0 ? (
                <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-8 text-center">
                  <Bookmark className="w-8 h-8 text-[#397BDB]/40 mx-auto mb-2" />
                  <p className="text-sm font-semibold text-[#101D35] dark:text-white">
                    {t('কোনো সংরক্ষিত পোস্ট নেই', 'No saved posts yet')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {t(
                      'পছন্দের পোস্ট ও ভিডিও সংরক্ষণ করতে বুকমার্ক আইকনে চাপুন।',
                      'Tap the bookmark icon on any post or reel to save it here.'
                    )}
                  </p>
                </div>
              ) : (
                savedPosts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    currentUser={currentUser}
                    authorProfile={allUsersMap.get(post.authorId)}
                    isSaved={savedPostIds.has(post.id)}
                    onToggleSave={onToggleSave}
                    isAdmin={isAdmin}
                    onAuthorClick={onSelectUser}
                    onHashtagClick={onHashtagClick}
                    onPostDeleted={onPostDeleted}
                  />
                ))
              )}
            </div>
          )}
        </div>
      )}

      {lightboxImage && (
        <div
          onClick={() => setLightboxImage('')}
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setLightboxImage('')}
            aria-label={t('বন্ধ করুন', 'Close')}
            className="absolute top-[calc(16px+env(safe-area-inset-top,0px))] right-4 min-w-[44px] min-h-[44px] rounded-full bg-white/15 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage}
            alt={profileUser.displayName}
            referrerPolicy="no-referrer"
            className="max-w-full max-h-[88vh] rounded-2xl object-contain"
          />
        </div>
      )}

      {videoModalPost && videoModalPost.videoURL && (
        <div
          onClick={() => setVideoModalPost(null)}
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            onClick={() => setVideoModalPost(null)}
            aria-label={t('বন্ধ করুন', 'Close')}
            className="absolute top-[calc(16px+env(safe-area-inset-top,0px))] right-4 min-w-[44px] min-h-[44px] rounded-full bg-white/15 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl">
            <VideoPlayer
              src={videoModalPost.videoURL}
              poster={videoModalPost.videoThumbURL}
              variant="feed"
            />
          </div>
        </div>
      )}

      <ReportModal
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        currentUser={currentUser}
        targetType="user"
        targetId={profileUser.uid}
        targetAuthorId={profileUser.uid}
        targetLabel={profileUser.displayName}
      />
    </div>
  );
};
