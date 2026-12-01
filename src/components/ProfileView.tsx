import React, { useMemo, useRef, useState } from 'react';
import { sendEmailVerification, signOut, updateProfile } from 'firebase/auth';
import {
  ArrowLeft,
  Camera,
  Check,
  Edit3,
  LogOut,
  MailCheck,
  MessageCircle,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  acceptFriendRequest,
  getPairId,
  removeFriendship,
  sendFriendRequest,
  updateUserProfile,
} from '../services/brothersApi';
import type { Friendship, Post, UserPublic } from '../types';
import {
  compressImageFile,
  COVER_PRESETS,
  formatPresenceBn,
  isUserOnline,
  toBanglaNumber,
} from '../utils/image';
import { Avatar, ResilientImage } from './Avatar';
import { PostCard } from './PostCard';

interface ProfileViewProps {
  profileUser: UserPublic;
  currentUser: UserPublic;
  allUsersMap: Map<string, UserPublic>;
  posts: Post[];
  friendships: Friendship[];
  isOwnProfile: boolean;
  onBack?: () => void;
  onSelectUser: (userId: string) => void;
  onStartChat?: (friendId: string) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  profileUser,
  currentUser,
  allUsersMap,
  posts,
  friendships,
  isOwnProfile,
  onBack,
  onSelectUser,
  onStartChat,
}) => {
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(profileUser.displayName);
  const [editBio, setEditBio] = useState(profileUser.bio);
  const [editPhoto, setEditPhoto] = useState(profileUser.photoURL);
  const [editCover, setEditCover] = useState(profileUser.coverURL);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [verifySent, setVerifySent] = useState(false);
  const [friendBusy, setFriendBusy] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const userPosts = useMemo(
    () => posts.filter((p) => p.authorId === profileUser.uid),
    [posts, profileUser.uid]
  );

  const ownFriendCount = useMemo(
    () => friendships.filter((f) => f.status === 'accepted').length,
    [friendships]
  );

  const { pairId } = getPairId(currentUser.uid, profileUser.uid);
  const relation = useMemo(
    () => friendships.find((f) => f.id === pairId),
    [friendships, pairId]
  );

  const openEditor = () => {
    setEditName(profileUser.displayName);
    setEditBio(profileUser.bio);
    setEditPhoto(profileUser.photoURL);
    setEditCover(profileUser.coverURL);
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
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ছবি আপডেট করা যায়নি।');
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
        });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'কভার ছবি আপডেট করা যায়নি।');
    } finally {
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      setErrorMsg('আপনার নাম লিখুন।');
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
      });
      if (auth.currentUser && auth.currentUser.uid === profileUser.uid) {
        await updateProfile(auth.currentUser, { displayName: editName.trim().slice(0, 60) });
      }
      setEditing(false);
    } catch {
      setErrorMsg('প্রোফাইল সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setSaving(false);
    }
  };

  const handleSendVerifyEmail = async () => {
    if (!auth.currentUser) return;
    try {
      await sendEmailVerification(auth.currentUser);
      setVerifySent(true);
    } catch {
      setVerifySent(false);
    }
  };

  const handleFriendAction = async (action: 'add' | 'accept' | 'remove') => {
    setFriendBusy(true);
    try {
      if (action === 'add') {
        await sendFriendRequest(currentUser, profileUser);
      } else if (action === 'accept' && relation) {
        await acceptFriendRequest(relation, currentUser);
      } else if (action === 'remove' && relation) {
        await removeFriendship(relation.id);
      }
    } finally {
      setFriendBusy(false);
    }
  };

  const showEmailVerifyBanner =
    isOwnProfile &&
    auth.currentUser &&
    auth.currentUser.email &&
    !auth.currentUser.emailVerified;

  return (
    <div className="space-y-4">
      {!isOwnProfile && onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 min-h-[42px] bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-700 hover:text-blue-600 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          ফিরে যান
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
      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-xs">
        {/* Cover Photo */}
        <div className="relative h-44 sm:h-56 bg-gradient-to-br from-blue-600 to-blue-800">
          <ResilientImage
            src={profileUser.coverURL || COVER_PRESETS[0].url}
            alt={`${profileUser.displayName}-এর কভার ছবি`}
            className="w-full h-full object-cover"
          />
          {isOwnProfile && (
            <button
              type="button"
              onClick={() => coverInputRef.current?.click()}
              className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-slate-900/70 hover:bg-slate-900 text-white text-xs font-semibold backdrop-blur-xs transition-colors"
            >
              <Camera className="w-4 h-4" />
              কভার ছবি
            </button>
          )}
        </div>

        {/* Avatar & Info */}
        <div className="px-4 sm:px-6 pb-5">
          <div className="relative flex items-end justify-between gap-3 -mt-12 mb-3">
            <div className="relative">
              <div className="p-1 bg-white rounded-full shadow-sm">
                <Avatar
                  src={profileUser.photoURL}
                  name={profileUser.displayName}
                  size="xl"
                />
              </div>
              {isOwnProfile && (
                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  aria-label="প্রোফাইল ছবি পরিবর্তন করুন"
                  className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-blue-600 hover:bg-blue-700 text-white border-2 border-white flex items-center justify-center shadow-xs transition-colors"
                >
                  <Camera className="w-4 h-4" />
                </button>
              )}
            </div>

            {isOwnProfile ? (
              <div className="flex items-center gap-2 pt-14 sm:pt-0">
                <button
                  type="button"
                  onClick={openEditor}
                  className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Edit3 className="w-4 h-4" />
                  প্রোফাইল এডিট
                </button>
                <button
                  type="button"
                  onClick={() => signOut(auth)}
                  aria-label="লগআউট করুন"
                  className="inline-flex items-center gap-1.5 px-3 min-h-[42px] rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden sm:inline">লগআউট</span>
                </button>
              </div>
            ) : (
              <div className="pt-14 sm:pt-0">
                {!relation && (
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={() => handleFriendAction('add')}
                    className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition-colors"
                  >
                    <UserPlus className="w-4 h-4" />
                    বন্ধু যোগ করুন
                  </button>
                )}
                {relation?.status === 'pending' && relation.requesterId === currentUser.uid && (
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={() => handleFriendAction('remove')}
                    className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-semibold transition-colors"
                  >
                    <X className="w-4 h-4" />
                    অনুরোধ বাতিল
                  </button>
                )}
                {relation?.status === 'pending' && relation.receiverId === currentUser.uid && (
                  <button
                    type="button"
                    disabled={friendBusy}
                    onClick={() => handleFriendAction('accept')}
                    className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition-colors"
                  >
                    <Check className="w-4 h-4" />
                    অনুরোধ গ্রহণ করুন
                  </button>
                )}
                {relation?.status === 'accepted' && (
                  <div className="flex items-center gap-2">
                    {onStartChat && (
                      <button
                        type="button"
                        onClick={() => onStartChat(profileUser.uid)}
                        className="inline-flex items-center gap-1.5 px-4 min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                        মেসেজ
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={friendBusy}
                      onClick={() => handleFriendAction('remove')}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-blue-50 hover:bg-red-50 hover:text-red-600 text-blue-700 text-xs sm:text-sm font-semibold transition-colors"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>বন্ধু</span>
                      <UserMinus className="w-3.5 h-3.5 ml-0.5 opacity-70" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <h1 className="text-xl font-bold text-slate-900">{profileUser.displayName}</h1>
          {!isOwnProfile && (
            <p
              className={`text-xs mt-0.5 ${
                isUserOnline(profileUser) ? 'text-emerald-600 font-medium' : 'text-slate-500'
              }`}
            >
              {formatPresenceBn(profileUser)}
            </p>
          )}
          {profileUser.bio && (
            <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{profileUser.bio}</p>
          )}

          <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
            <span className="tabular-nums font-medium text-slate-700">
              {toBanglaNumber(userPosts.length)}টি পোস্ট
            </span>
            {isOwnProfile && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-medium text-slate-700">
                  {toBanglaNumber(ownFriendCount)} জন বন্ধু
                </span>
              </>
            )}
            {isOwnProfile && auth.currentUser?.email && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">{auth.currentUser.email}</span>
              </>
            )}
          </div>

          {showEmailVerifyBanner && (
            <div className="mt-4 p-3 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-blue-900">
                <MailCheck className="w-4 h-4 shrink-0 text-blue-600" />
                <span>
                  {verifySent
                    ? 'আপনার ইমেইলে ভেরিফিকেশন লিংক পাঠানো হয়েছে।'
                    : 'আপনার ইমেইল ঠিকানা এখনও ভেরিফাই করা হয়নি।'}
                </span>
              </div>
              {!verifySent && (
                <button
                  type="button"
                  onClick={handleSendVerifyEmail}
                  className="px-3 min-h-[36px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  ভেরিফাই করুন
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Edit Profile Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="w-10 h-1.5 bg-slate-200 rounded-full mx-auto mb-3 sm:hidden" />
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">প্রোফাইল সম্পাদনা</h2>
              <button
                type="button"
                onClick={() => setEditing(false)}
                aria-label="বন্ধ করুন"
                className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-4">
              {/* Cover Preview & Presets */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  কভার ছবি
                </label>
                <div className="relative h-32 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                  <ResilientImage
                    src={editCover || COVER_PRESETS[0].url}
                    alt="কভার প্রিভিউ"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => coverInputRef.current?.click()}
                    className="absolute bottom-2 right-2 px-3 min-h-[36px] rounded-lg bg-slate-900/75 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    ছবি আপলোড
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
                          ? 'border-blue-600 bg-blue-50'
                          : 'border-slate-200 hover:border-blue-300'
                      }`}
                    >
                      <img
                        src={preset.url}
                        alt={preset.label}
                        referrerPolicy="no-referrer"
                        className="w-full h-12 object-cover rounded-lg mb-1"
                      />
                      <span className="block text-[11px] font-semibold text-slate-700 px-1 truncate">
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Avatar Picker */}
              <div className="flex items-center gap-4">
                <Avatar src={editPhoto} name={editName || 'B'} size="lg" />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="px-3.5 min-h-[40px] rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold transition-colors"
                  >
                    প্রোফাইল ছবি বদলান
                  </button>
                  {editPhoto && (
                    <button
                      type="button"
                      onClick={() => setEditPhoto('')}
                      className="px-3 min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium"
                    >
                      মুছুন
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  নাম
                </label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  maxLength={60}
                  className="w-full min-h-[44px] px-3.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  পরিচিতি (Bio)
                </label>
                <textarea
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  rows={3}
                  maxLength={200}
                  placeholder="আপনার সম্পর্কে কিছু লিখুন..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 focus:outline-none focus:bg-white focus:border-blue-600 resize-none"
                />
              </div>

              {errorMsg && <p className="text-xs text-red-600 font-medium">{errorMsg}</p>}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
                >
                  {saving ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* User Posts Section */}
      <div className="space-y-4">
        <h2 className="text-base font-bold text-slate-900 px-1">পোস্টসমূহ</h2>
        {userPosts.length === 0 ? (
          <div className="bg-white border border-slate-200/80 rounded-2xl p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">এখনও কোনো পোস্ট নেই</p>
            <p className="text-xs text-slate-500 mt-1">
              {isOwnProfile
                ? 'হোম পেজ থেকে আপনার প্রথম পোস্ট শেয়ার করুন!'
                : 'এই সদস্য এখনও কোনো পোস্ট শেয়ার করেননি।'}
            </p>
          </div>
        ) : (
          userPosts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              currentUser={currentUser}
              authorProfile={allUsersMap.get(post.authorId)}
              onAuthorClick={onSelectUser}
            />
          ))
        )}
      </div>
    </div>
  );
};
