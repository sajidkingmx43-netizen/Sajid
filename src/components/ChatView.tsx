import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ImagePlus,
  MessageCircle,
  Paperclip,
  RotateCcw,
  Search,
  Send,
  Smile,
  Trash2,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import {
  acceptFriendRequest,
  deleteChatMessage,
  getPairId,
  markConversationRead,
  openOrCreateConversation,
  sendChatMessage,
  sendFriendRequest,
} from '../services/brothersApi';
import type { ChatMessage, Conversation, Friendship, UserPublic } from '../types';
import {
  formatMessageTimeBn,
  formatPresenceBn,
  formatRelativeTimeBn,
  isUserOnline,
  toBanglaNumber,
} from '../utils/image';
import {
  formatFileSizeBn,
  generateVideoThumbnail,
  validateImageFile,
  validateVideoFile,
} from '../utils/media';
import { Avatar, ResilientImage } from './Avatar';
import { VideoPlayer } from './VideoPlayer';

interface ChatViewProps {
  currentUser: UserPublic;
  allUsers: UserPublic[];
  allUsersMap: Map<string, UserPublic>;
  friendships: Friendship[];
  conversations: Conversation[];
  messages: ChatMessage[];
  activeFriendId: string | null;
  onSelectFriendChat: (friendId: string | null) => void;
  onSelectUserProfile: (userId: string) => void;
}

interface PendingUploadItem {
  tempId: string;
  conversationId: string;
  friendId: string;
  text: string;
  imageFile: File | null;
  videoFile: File | null;
  previewUrl: string;
  thumbUrl: string;
  mediaType: 'text' | 'image' | 'video';
  progress: number;
  status: 'uploading' | 'failed';
  errorMessage?: string;
}

const QUICK_EMOJIS = ['😊', '😂', '❤️', '👍', '🙏', '🔥', '🎉', '😍', '🤝', '✨', '💙', '😅'];

function makeClientMessageId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `msg_${Date.now()}_${rand}`;
}

export const ChatView: React.FC<ChatViewProps> = ({
  currentUser,
  allUsers,
  allUsersMap,
  friendships,
  conversations,
  messages,
  activeFriendId,
  onSelectFriendChat,
  onSelectUserProfile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [messageText, setMessageText] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState('');
  const [videoThumb, setVideoThumb] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [lightboxImage, setLightboxImage] = useState('');
  const [friendBusyId, setFriendBusyId] = useState<string | null>(null);
  const [pendingUploads, setPendingUploads] = useState<PendingUploadItem[]>([]);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const pendingUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      if (videoPreview) {
        try {
          URL.revokeObjectURL(videoPreview);
        } catch {
          // Ignore revoke errors
        }
      }
    };
  }, [videoPreview]);

  useEffect(() => {
    return () => {
      for (const url of pendingUrlsRef.current) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revoke errors
        }
      }
      pendingUrlsRef.current.clear();
    };
  }, []);

  const friendshipMap = useMemo(() => {
    const map = new Map<string, Friendship>();
    for (const f of friendships) {
      map.set(f.id, f);
    }
    return map;
  }, [friendships]);

  const acceptedFriends = useMemo(() => {
    return friendships
      .filter((f) => f.status === 'accepted')
      .map((f) => {
        const otherId = f.users.find((id) => id !== currentUser.uid) || '';
        return allUsersMap.get(otherId);
      })
      .filter((u): u is UserPublic => Boolean(u));
  }, [friendships, currentUser.uid, allUsersMap]);

  const conversationMap = useMemo(() => {
    const map = new Map<string, Conversation>();
    for (const c of conversations) {
      map.set(c.conversationId, c);
    }
    return map;
  }, [conversations]);

  const activeConversationId = useMemo(() => {
    if (!activeFriendId) return null;
    return getPairId(currentUser.uid, activeFriendId).pairId;
  }, [activeFriendId, currentUser.uid]);

  const activeConversation = activeConversationId
    ? conversationMap.get(activeConversationId)
    : undefined;

  const activeFriend = activeFriendId ? allUsersMap.get(activeFriendId) : undefined;

  const activeRelation = activeConversationId
    ? friendshipMap.get(activeConversationId)
    : undefined;

  const isAcceptedFriend = activeRelation?.status === 'accepted';

  const activeMessages = useMemo(() => {
    if (!activeConversationId) return [];
    return messages.filter((m) => m.conversationId === activeConversationId);
  }, [messages, activeConversationId]);

  const activePendingUploads = useMemo(() => {
    if (!activeConversationId) return [];
    const committedIds = new Set(activeMessages.map((m) => m.messageId));
    return pendingUploads.filter(
      (u) => u.conversationId === activeConversationId && !committedIds.has(u.tempId)
    );
  }, [pendingUploads, activeConversationId, activeMessages]);

  // Probe existing conversation document without creating empty writes before first message
  useEffect(() => {
    if (!activeFriendId || !isAcceptedFriend || activeConversation) return;
    void openOrCreateConversation(currentUser.uid, activeFriendId, false).catch(() => {
      // Handled gracefully if offline; sendChatMessage creates on send
    });
  }, [activeFriendId, isAcceptedFriend, activeConversation, currentUser.uid]);

  // Mark incoming messages as read automatically while conversation is open
  useEffect(() => {
    if (!activeConversationId || !isAcceptedFriend) return;
    const unreadIncoming = activeMessages.filter(
      (m) => m.senderId !== currentUser.uid && !m.isRead
    );
    const hasConvUnread = (activeConversation?.unreadCounts?.[currentUser.uid] ?? 0) > 0;
    if (unreadIncoming.length > 0 || hasConvUnread) {
      void markConversationRead(activeConversation, currentUser.uid, unreadIncoming).catch(
        () => {
          // Will resync automatically on next snapshot
        }
      );
    }
  }, [
    activeConversationId,
    isAcceptedFriend,
    activeMessages,
    activeConversation,
    currentUser.uid,
  ]);

  // Smooth scroll to latest message or pending upload
  useEffect(() => {
    if (activeFriendId) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [activeFriendId, activeMessages.length, activePendingUploads.length]);

  const handleOpenChat = (friendId: string) => {
    setErrorMsg('');
    setShowAttachMenu(false);
    onSelectFriendChat(friendId);
  };

  const clearSelectedMedia = (revokeVideoUrl = true) => {
    setImageFile(null);
    setImagePreview('');
    if (revokeVideoUrl && videoPreview) {
      try {
        URL.revokeObjectURL(videoPreview);
      } catch {
        // Ignore revoke errors
      }
    }
    setVideoFile(null);
    setVideoPreview('');
    setVideoThumb('');
  };

  const handlePickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      validateImageFile(file);
      clearSelectedMedia();
      setImageFile(file);
      setShowAttachMenu(false);
      const reader = new FileReader();
      reader.onload = () => setImagePreview(String(reader.result || ''));
      reader.readAsDataURL(file);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'দয়া করে একটি সঠিক ছবি নির্বাচন করুন।');
    } finally {
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handlePickVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      validateVideoFile(file);
      clearSelectedMedia();
      const previewUrl = URL.createObjectURL(file);
      setVideoFile(file);
      setVideoPreview(previewUrl);
      setShowAttachMenu(false);
      const thumb = await generateVideoThumbnail(file);
      if (thumb) {
        setVideoThumb(thumb);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'দয়া করে একটি সঠিক ভিডিও নির্বাচন করুন।');
    } finally {
      if (videoInputRef.current) videoInputRef.current.value = '';
    }
  };

  const executeUploadAndSend = async (item: PendingUploadItem) => {
    try {
      await sendChatMessage({
        currentUserId: currentUser.uid,
        friendId: item.friendId,
        senderName: currentUser.displayName,
        senderPhoto: currentUser.photoURL,
        existingConversation: conversationMap.get(item.conversationId),
        text: item.text,
        imageFile: item.imageFile,
        videoFile: item.videoFile,
        videoThumbURL: item.thumbUrl,
        messageId: item.tempId,
        onProgress: (pct) => {
          setPendingUploads((prev) =>
            prev.map((u) => (u.tempId === item.tempId ? { ...u, progress: pct } : u))
          );
        },
      });

      if (item.videoFile && item.previewUrl && item.previewUrl.startsWith('blob:')) {
        pendingUrlsRef.current.delete(item.previewUrl);
        try {
          URL.revokeObjectURL(item.previewUrl);
        } catch {
          // Ignore revoke errors
        }
      }
      setPendingUploads((prev) => prev.filter((u) => u.tempId !== item.tempId));
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'মেসেজ পাঠানো যায়নি। আবার চেষ্টা করুন।';
      setPendingUploads((prev) =>
        prev.map((u) =>
          u.tempId === item.tempId
            ? { ...u, status: 'failed', errorMessage: message }
            : u
        )
      );
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFriendId || !activeConversationId || !isAcceptedFriend) return;
    if (!messageText.trim() && !imageFile && !videoFile) return;

    setErrorMsg('');
    setShowEmojiPicker(false);
    setShowAttachMenu(false);

    const textToSend = messageText;
    const imgToSend = imageFile;
    const vidToSend = videoFile;
    const imgPrev = imagePreview;
    const vidPrev = videoPreview;
    const vidThumb = videoThumb;

    // Text-only fast path (keeps instant responsiveness)
    if (!imgToSend && !vidToSend) {
      setSending(true);
      setMessageText('');
      try {
        await sendChatMessage({
          currentUserId: currentUser.uid,
          friendId: activeFriendId,
          senderName: currentUser.displayName,
          senderPhoto: currentUser.photoURL,
          existingConversation: activeConversation,
          text: textToSend,
        });
      } catch (err) {
        setMessageText(textToSend);
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : 'মেসেজ পাঠানো যায়নি। আবার চেষ্টা করুন।'
        );
      } finally {
        setSending(false);
      }
      return;
    }

    // Photo/video optimistic bubble with progress bar & retry
    const tempId = makeClientMessageId();
    const previewUrl = vidToSend ? vidPrev : imgPrev;
    if (vidToSend && previewUrl.startsWith('blob:')) {
      pendingUrlsRef.current.add(previewUrl);
    }

    const item: PendingUploadItem = {
      tempId,
      conversationId: activeConversationId,
      friendId: activeFriendId,
      text: textToSend,
      imageFile: imgToSend,
      videoFile: vidToSend,
      previewUrl,
      thumbUrl: vidThumb,
      mediaType: vidToSend ? 'video' : 'image',
      progress: 1,
      status: 'uploading',
    };

    setMessageText('');
    // Keep blob URL alive in pendingUploads until upload finishes/dismisses
    clearSelectedMedia(false);
    setPendingUploads((prev) => [...prev, item]);
    void executeUploadAndSend(item);
  };

  const handleRetryPending = (item: PendingUploadItem) => {
    const updated: PendingUploadItem = {
      ...item,
      status: 'uploading',
      progress: 1,
      errorMessage: undefined,
    };
    setPendingUploads((prev) => prev.map((u) => (u.tempId === item.tempId ? updated : u)));
    void executeUploadAndSend(updated);
  };

  const handleDismissPending = (item: PendingUploadItem) => {
    if (item.videoFile && item.previewUrl.startsWith('blob:')) {
      pendingUrlsRef.current.delete(item.previewUrl);
      try {
        URL.revokeObjectURL(item.previewUrl);
      } catch {
        // Ignore revoke errors
      }
    }
    setPendingUploads((prev) => prev.filter((u) => u.tempId !== item.tempId));
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    const remaining = activeMessages.filter((m) => m.messageId !== msg.messageId);
    await deleteChatMessage(msg, activeConversation, remaining);
  };

  const handleSendFriendReq = async (target: UserPublic) => {
    setFriendBusyId(target.uid);
    try {
      await sendFriendRequest(currentUser, target);
    } finally {
      setFriendBusyId(null);
    }
  };

  const handleAcceptFriendReq = async (friendship: Friendship) => {
    setFriendBusyId(friendship.id);
    try {
      await acceptFriendRequest(friendship, currentUser);
    } finally {
      setFriendBusyId(null);
    }
  };

  // Filtered inbox conversations & friends
  const q = searchQuery.trim().toLowerCase();

  const sortedConversationItems = useMemo(() => {
    return conversations
      .map((conv) => {
        const friendId = conv.participants.find((id) => id !== currentUser.uid) || '';
        const friend = allUsersMap.get(friendId);
        const rel = friendshipMap.get(conv.conversationId);
        if (!friend || rel?.status !== 'accepted') return null;
        return { conv, friend };
      })
      .filter((item): item is { conv: Conversation; friend: UserPublic } => Boolean(item))
      .filter(({ friend }) =>
        !q ? true : friend.displayName.toLowerCase().includes(q)
      );
  }, [conversations, currentUser.uid, allUsersMap, friendshipMap, q]);

  const friendsWithoutConversation = useMemo(() => {
    const convIds = new Set(sortedConversationItems.map((i) => i.friend.uid));
    return acceptedFriends.filter((f) => {
      if (convIds.has(f.uid)) return false;
      if (!q) return true;
      return f.displayName.toLowerCase().includes(q);
    });
  }, [acceptedFriends, sortedConversationItems, q]);

  const nonFriendSearchMatches = useMemo(() => {
    if (!q) return [];
    return allUsers.filter((u) => {
      if (u.uid === currentUser.uid) return false;
      const { pairId } = getPairId(currentUser.uid, u.uid);
      const rel = friendshipMap.get(pairId);
      if (rel?.status === 'accepted') return false;
      return u.displayName.toLowerCase().includes(q);
    });
  }, [allUsers, currentUser.uid, friendshipMap, q]);

  // --- Active 1-on-1 Chat Screen ---
  if (activeFriendId && activeFriend) {
    const friendOnline = isUserOnline(activeFriend);

    return (
      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs flex flex-col h-[calc(100dvh-132px)] lg:h-[calc(100dvh-96px)] overflow-hidden">
        {/* Chat Header */}
        <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200/80 bg-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => onSelectFriendChat(null)}
              aria-label="ইনবক্সে ফিরে যান"
              className="min-w-[42px] min-h-[42px] rounded-xl hover:bg-slate-100 text-slate-700 flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => onSelectUserProfile(activeFriend.uid)}
              className="flex items-center gap-3 min-w-0 text-left group"
            >
              <div className="relative shrink-0">
                <Avatar src={activeFriend.photoURL} name={activeFriend.displayName} size="md" />
                {friendOnline && (
                  <span
                    aria-label="অনলাইন"
                    className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-white absolute bottom-0 right-0"
                  />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 group-hover:text-blue-600 truncate">
                  {activeFriend.displayName}
                </p>
                <p
                  className={`text-xs truncate ${
                    friendOnline ? 'text-emerald-600 font-medium' : 'text-slate-500'
                  }`}
                >
                  {formatPresenceBn(activeFriend)}
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Messages Body */}
        {!isAcceptedFriend ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-[#F8FAFC]">
            <Avatar src={activeFriend.photoURL} name={activeFriend.displayName} size="lg" />
            <h2 className="text-base font-bold text-slate-900 mt-3">
              {activeFriend.displayName}
            </h2>
            <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
              ব্যক্তিগত চ্যাট শুরু করার জন্য আগে আপনাদের বন্ধু হতে হবে।
            </p>
            <div className="mt-4">
              {!activeRelation && (
                <button
                  type="button"
                  disabled={friendBusyId === activeFriend.uid}
                  onClick={() => handleSendFriendReq(activeFriend)}
                  className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                >
                  <UserPlus className="w-4 h-4" />
                  বন্ধু যোগ করুন
                </button>
              )}
              {activeRelation?.status === 'pending' &&
                activeRelation.requesterId === currentUser.uid && (
                  <span className="text-xs font-semibold text-blue-600">
                    বন্ধুত্বের অনুরোধ পাঠানো হয়েছে (অপেক্ষমাণ)
                  </span>
                )}
              {activeRelation?.status === 'pending' &&
                activeRelation.receiverId === currentUser.uid && (
                  <button
                    type="button"
                    disabled={friendBusyId === activeRelation.id}
                    onClick={() => handleAcceptFriendReq(activeRelation)}
                    className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                  >
                    <Check className="w-4 h-4" />
                    বন্ধুত্ব গ্রহণ করুন
                  </button>
                )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-3 sm:px-4 py-4 space-y-3 bg-[#F8FAFC]">
              {activeMessages.length === 0 && activePendingUploads.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4">
                  <Avatar src={activeFriend.photoURL} name={activeFriend.displayName} size="lg" />
                  <p className="text-sm font-bold text-slate-900 mt-3">
                    {activeFriend.displayName}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs leading-relaxed">
                    আপনারা এখন brothers মেসেঞ্জারে যুক্ত। লেখা, ছবি অথবা ভিডিও পাঠিয়ে কথোপকথন শুরু করুন!
                  </p>
                </div>
              ) : (
                <>
                  {activeMessages.map((msg) => {
                    const isMine = msg.senderId === currentUser.uid;
                    return (
                      <div
                        key={msg.messageId}
                        className={`flex items-end gap-2 ${
                          isMine ? 'justify-end' : 'justify-start'
                        }`}
                      >
                        {!isMine && (
                          <Avatar
                            src={activeFriend.photoURL}
                            name={activeFriend.displayName}
                            size="sm"
                          />
                        )}

                        <div
                          className={`group max-w-[80%] sm:max-w-[70%] flex flex-col ${
                            isMine ? 'items-end' : 'items-start'
                          }`}
                        >
                          <div className="flex items-center gap-1.5">
                            {isMine && (
                              <button
                                type="button"
                                onClick={() => handleDeleteMessage(msg)}
                                aria-label="মেসেজ মুছুন"
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-all"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}

                            <div
                              className={`rounded-2xl overflow-hidden shadow-2xs ${
                                isMine
                                  ? 'bg-blue-600 text-white rounded-br-sm'
                                  : 'bg-slate-200/85 text-slate-900 rounded-bl-sm'
                              }`}
                            >
                              {msg.videoURL && (
                                <VideoPlayer
                                  src={msg.videoURL}
                                  poster={msg.videoThumbURL}
                                  variant="chat"
                                />
                              )}
                              {msg.imageURL && !msg.videoURL && (
                                <button
                                  type="button"
                                  onClick={() => setLightboxImage(msg.imageURL)}
                                  className="block w-full text-left"
                                >
                                  <ResilientImage
                                    src={msg.imageURL}
                                    alt="চ্যাটের ছবি"
                                    className="w-full max-w-[260px] max-h-64 object-cover"
                                  />
                                </button>
                              )}
                              {msg.text && (
                                <p className="px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words">
                                  {msg.text}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="mt-1 flex items-center gap-1 text-[11px] text-slate-400 px-1">
                            <span>{formatMessageTimeBn(msg.createdAt)}</span>
                            {isMine && (
                              <span
                                className="inline-flex items-center"
                                title={msg.isRead ? 'পড়া হয়েছে' : 'পাঠানো হয়েছে'}
                              >
                                {msg.isRead ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-blue-600" />
                                ) : (
                                  <Check className="w-3.5 h-3.5 text-slate-400" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Optimistic Pending / Failed Media Uploads */}
                  {activePendingUploads.map((item) => (
                    <div key={item.tempId} className="flex items-end gap-2 justify-end">
                      <div className="max-w-[80%] sm:max-w-[70%] flex flex-col items-end">
                        <div className="rounded-2xl rounded-br-sm overflow-hidden shadow-xs bg-blue-600 text-white w-[250px] sm:w-[270px]">
                          <div className="relative bg-slate-900">
                            {item.mediaType === 'video' ? (
                              item.thumbUrl ? (
                                <img
                                  src={item.thumbUrl}
                                  alt="ভিডিও আপলোড প্রিভিউ"
                                  className="w-full h-40 object-cover opacity-75"
                                />
                              ) : (
                                <div className="w-full h-36 flex items-center justify-center text-white/80 text-xs">
                                  ভিডিও আপলোড হচ্ছে...
                                </div>
                              )
                            ) : (
                              <img
                                src={item.previewUrl}
                                alt="ছবি আপলোড প্রিভিউ"
                                className="w-full max-h-56 object-cover opacity-80"
                              />
                            )}
                            <div className="absolute inset-0 bg-slate-950/35 flex flex-col items-center justify-center px-4 text-center">
                              {item.status === 'uploading' ? (
                                <>
                                  <span className="text-xs font-bold text-white tabular-nums">
                                    আপলোড হচ্ছে... {toBanglaNumber(item.progress)}%
                                  </span>
                                  <div className="w-full h-1.5 bg-white/25 rounded-full mt-2 overflow-hidden">
                                    <div
                                      className="h-full bg-white transition-all duration-150"
                                      style={{ width: `${Math.max(5, item.progress)}%` }}
                                    />
                                  </div>
                                </>
                              ) : (
                                <div className="space-y-2">
                                  <p className="text-xs font-semibold text-red-100">
                                    আপলোড ব্যর্থ হয়েছে
                                  </p>
                                  <div className="flex items-center justify-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleRetryPending(item)}
                                      className="inline-flex items-center gap-1 px-3 min-h-[34px] rounded-lg bg-white text-blue-700 text-xs font-bold hover:bg-blue-50"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      আবার চেষ্টা
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDismissPending(item)}
                                      aria-label="বাতিল করুন"
                                      className="min-w-[34px] min-h-[34px] rounded-lg bg-slate-900/75 text-white flex items-center justify-center"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                          {item.text && (
                            <p className="px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words">
                              {item.text}
                            </p>
                          )}
                        </div>
                        <span className="mt-1 text-[11px] px-1 text-slate-500">
                          {item.status === 'failed'
                            ? item.errorMessage || 'পাঠানো যায়নি'
                            : 'পাঠানো হচ্ছে...'}
                        </span>
                      </div>
                    </div>
                  ))}
                </>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Selected Photo / Video Preview & Error Strip */}
            {(imagePreview || videoPreview || errorMsg) && (
              <div className="px-3 py-2.5 border-t border-slate-100 bg-white space-y-2">
                {imagePreview && !videoFile && (
                  <div className="relative inline-block">
                    <img
                      src={imagePreview}
                      alt="পাঠানোর ছবির প্রিভিউ"
                      className="h-20 w-20 object-cover rounded-xl border border-slate-200"
                    />
                    <button
                      type="button"
                      onClick={() => clearSelectedMedia()}
                      aria-label="ছবি বাদ দিন"
                      className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-xs"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {videoFile && videoPreview && (
                  <div className="relative inline-flex items-center gap-2.5 p-2 pr-8 rounded-xl border border-blue-200 bg-blue-50/60 max-w-full">
                    {videoThumb ? (
                      <img
                        src={videoThumb}
                        alt="ভিডিও প্রিভিউ"
                        className="w-16 h-12 rounded-lg object-cover bg-slate-900 shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-12 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                        <Video className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0 text-xs">
                      <p className="font-semibold text-slate-900 truncate max-w-[180px]">
                        {videoFile.name || 'নির্বাচিত ভিডিও'}
                      </p>
                      <p className="text-slate-500 tabular-nums">
                        {formatFileSizeBn(videoFile.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => clearSelectedMedia()}
                      aria-label="ভিডিও বাদ দিন"
                      className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-xs"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {errorMsg && <p className="text-xs text-red-600 font-medium">{errorMsg}</p>}
              </div>
            )}

            {/* Attachment Drawer Strip (Photo & Video Gallery) */}
            {showAttachMenu && (
              <div className="px-3 py-2.5 border-t border-slate-100 bg-blue-50/50 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-white border border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap"
                  >
                    <ImagePlus className="w-4 h-4" />
                    ছবি পাঠান
                  </button>
                  <button
                    type="button"
                    onClick={() => videoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[42px] rounded-xl bg-white border border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-semibold shadow-2xs transition-colors whitespace-nowrap"
                  >
                    <Video className="w-4 h-4" />
                    ভিডিও পাঠান
                  </button>
                </div>
                <span className="text-[11px] text-slate-500 whitespace-nowrap">
                  সর্বোচ্চ: ছবি ৫ MB · ভিডিও ২৫ MB
                </span>
              </div>
            )}

            {/* Emoji Quick Picker */}
            {showEmojiPicker && (
              <div className="px-3 py-2 border-t border-slate-100 bg-slate-50 flex items-center gap-1.5 overflow-x-auto">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setMessageText((prev) => prev + emoji)}
                    className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-white text-lg flex items-center justify-center transition-colors shrink-0"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {/* Bottom Input Bar */}
            <form
              onSubmit={handleSend}
              className="p-2.5 sm:p-3 border-t border-slate-200/80 bg-white flex items-center gap-1.5 shrink-0"
            >
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                onChange={handlePickImage}
                className="hidden"
              />
              <input
                ref={videoInputRef}
                type="file"
                accept="video/*"
                onChange={handlePickVideo}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => {
                  setShowAttachMenu((prev) => !prev);
                  setShowEmojiPicker(false);
                }}
                aria-label="ছবি বা ভিডিও সংযুক্ত করুন"
                className={`min-w-[42px] min-h-[42px] rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                  showAttachMenu
                    ? 'bg-blue-100 text-blue-700'
                    : 'text-blue-600 hover:bg-blue-50'
                }`}
              >
                <Paperclip className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowEmojiPicker((prev) => !prev);
                  setShowAttachMenu(false);
                }}
                aria-label="ইমোজি যোগ করুন"
                className={`min-w-[42px] min-h-[42px] rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                  showEmojiPicker
                    ? 'bg-blue-100 text-blue-700'
                    : 'text-slate-500 hover:bg-slate-100'
                }`}
              >
                <Smile className="w-5 h-5" />
              </button>

              <input
                type="text"
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                maxLength={2000}
                placeholder="মেসেজ লিখুন..."
                className="flex-1 min-h-[44px] px-4 bg-slate-100 border border-transparent rounded-full text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:bg-white focus:border-blue-600 transition-colors"
              />

              <button
                type="submit"
                disabled={sending || (!messageText.trim() && !imageFile && !videoFile)}
                aria-label="মেসেজ পাঠান"
                className="min-w-[44px] min-h-[44px] rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white flex items-center justify-center transition-colors shrink-0 shadow-2xs"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </>
        )}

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
      </div>
    );
  }

  // --- Messenger Inbox View ---
  const totalUnread = sortedConversationItems.reduce(
    (sum, item) => sum + (item.conv.unreadCounts?.[currentUser.uid] ?? 0),
    0
  );

  return (
    <div className="space-y-4">
      {/* Header & Search */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-bold text-slate-900">মেসেঞ্জার</h1>
          {totalUnread > 0 && (
            <span className="text-xs font-semibold text-blue-600 tabular-nums">
              {toBanglaNumber(totalUnread)}টি অপঠিত বার্তা
            </span>
          )}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="বন্ধু বা নাম দিয়ে খুঁজুন (যেমন: Shatha)..."
            className="w-full min-h-[44px] pl-10 pr-4 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
          />
        </div>
      </div>

      {/* Active Conversations List */}
      <div className="bg-white border border-slate-200/80 rounded-2xl divide-y divide-slate-100 shadow-xs overflow-hidden">
        {sortedConversationItems.length === 0 && friendsWithoutConversation.length === 0 ? (
          <div className="p-8 text-center">
            <MessageCircle className="w-8 h-8 text-blue-200 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-700">এখনও কোনো চ্যাট শুরু হয়নি</p>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              বন্ধুদের তালিকা থেকে অথবা সার্চ করে আপনার বন্ধুর সাথে ব্যক্তিগত চ্যাট শুরু করুন।
            </p>
          </div>
        ) : (
          <>
            {sortedConversationItems.map(({ conv, friend }) => {
              const unread = conv.unreadCounts?.[currentUser.uid] ?? 0;
              const online = isUserOnline(friend);
              const isLastMine = conv.lastMessageSenderId === currentUser.uid;
              const previewText = conv.lastMessage
                ? isLastMine
                  ? `আপনি: ${conv.lastMessage}`
                  : conv.lastMessage
                : 'কথোপকথন শুরু করুন';

              return (
                <button
                  key={conv.conversationId}
                  type="button"
                  onClick={() => handleOpenChat(friend.uid)}
                  className={`w-full text-left p-4 flex items-center gap-3.5 transition-colors hover:bg-blue-50/40 ${
                    unread > 0 ? 'bg-blue-50/50' : 'bg-white'
                  }`}
                >
                  <div className="relative shrink-0">
                    <Avatar src={friend.photoURL} name={friend.displayName} size="lg" />
                    {online && (
                      <span
                        aria-label="অনলাইন"
                        className="w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white absolute bottom-0 right-0"
                      />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {friend.displayName}
                      </p>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {formatRelativeTimeBn(conv.lastMessageTime || conv.createdAt)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      <p
                        className={`text-xs truncate ${
                          unread > 0
                            ? 'font-semibold text-slate-900'
                            : 'text-slate-500'
                        }`}
                      >
                        {previewText}
                      </p>
                      {unread > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-blue-600 text-white text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0">
                          {toBanglaNumber(unread)}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}

            {/* Accepted friends without a conversation thread yet */}
            {friendsWithoutConversation.map((friend) => {
              const online = isUserOnline(friend);
              return (
                <button
                  key={friend.uid}
                  type="button"
                  onClick={() => handleOpenChat(friend.uid)}
                  className="w-full text-left p-4 flex items-center justify-between gap-3 hover:bg-blue-50/40 transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="relative shrink-0">
                      <Avatar src={friend.photoURL} name={friend.displayName} size="lg" />
                      {online && (
                        <span
                          aria-label="অনলাইন"
                          className="w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white absolute bottom-0 right-0"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {friend.displayName}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
                        {online ? 'এখন সক্রিয়' : 'মেসেজ পাঠাতে ট্যাপ করুন'}
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 text-xs font-semibold shrink-0">
                    চ্যাট শুরু করুন
                  </span>
                </button>
              );
            })}
          </>
        )}
      </div>

      {/* Search Matches Outside Friends */}
      {nonFriendSearchMatches.length > 0 && (
        <div className="bg-white border border-slate-200/80 rounded-2xl divide-y divide-slate-100 shadow-xs overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100">
            <p className="text-xs font-semibold text-slate-600">
              brothers কমিউনিটিতে পাওয়া গেছে (চ্যাট করতে আগে বন্ধু যোগ করুন)
            </p>
          </div>
          {nonFriendSearchMatches.map((person) => {
            const { pairId } = getPairId(currentUser.uid, person.uid);
            const rel = friendshipMap.get(pairId);

            return (
              <div
                key={person.uid}
                className="p-4 flex items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onSelectUserProfile(person.uid)}
                  className="flex items-center gap-3 min-w-0 text-left flex-1"
                >
                  <Avatar src={person.photoURL} name={person.displayName} size="md" />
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
                  {!rel && (
                    <button
                      type="button"
                      disabled={friendBusyId === person.uid}
                      onClick={() => handleSendFriendReq(person)}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      <UserPlus className="w-4 h-4" />
                      বন্ধু যোগ করুন
                    </button>
                  )}
                  {rel?.status === 'pending' && rel.requesterId === currentUser.uid && (
                    <span className="text-xs font-semibold text-slate-500">
                      অনুরোধ পাঠানো হয়েছে
                    </span>
                  )}
                  {rel?.status === 'pending' && rel.receiverId === currentUser.uid && (
                    <button
                      type="button"
                      disabled={friendBusyId === rel.id}
                      onClick={() => handleAcceptFriendReq(rel)}
                      className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      <Check className="w-4 h-4" />
                      গ্রহণ করুন
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
