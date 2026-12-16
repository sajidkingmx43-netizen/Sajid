import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  Download,
  Edit3,
  FileText,
  Film,
  Forward,
  ImagePlus,
  LogOut,
  MessageCircle,
  Mic,
  MoreVertical,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Smile,
  Square,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  acceptFriendRequest,
  buildMessagePreview,
  createGroupConversation,
  deleteMessageForEveryone,
  deleteMessageForMe,
  editChatMessage,
  getPairId,
  leaveGroupConversation,
  markConversationRead,
  openOrCreateConversation,
  sendChatMessage,
  sendFriendRequest,
  setTypingStatus,
  subscribeConversationMessages,
  subscribeConversationTyping,
  toggleBlockUserInConversation,
  toggleConversationArchive,
  toggleConversationMute,
  toggleMessageReaction,
  togglePinMessage,
  updateGroupConversation,
} from '../services/brothersApi';
import type {
  ChatMessage,
  Conversation,
  Friendship,
  ReplyPreview,
  UserPublic,
} from '../types';
import {
  fetchMediaHostingStatus,
  uploadMediaToCloudinary,
} from '../utils/cloudinaryUpload';
import { useAppPreferences } from '../utils/i18n';
import { isUserOnline } from '../utils/image';
import {
  formatDuration,
  formatFileSize,
  validateAudioBlob,
  validateImageFile,
  validateVideoFile,
} from '../utils/media';
import {
  canOpenNativeAppSettings,
  classifyGetUserMediaError,
  ensureNativeMediaPermission,
  getMediaPermissionStatus,
  getMediaRuntimeEnvironment,
  openAppSettingsForMedia,
  type MediaPermissionState,
} from '../utils/mediaPermissions';
import { Avatar, ResilientImage } from './Avatar';
import { CameraCaptureModal } from './CameraCaptureModal';
import { VideoPlayer } from './VideoPlayer';

interface ChatViewProps {
  currentUser: UserPublic;
  allUsers: UserPublic[];
  allUsersMap: Map<string, UserPublic>;
  friendships: Friendship[];
  conversations: Conversation[];
  messages: ChatMessage[];
  activeFriendId: string | null;
  onSelectFriendChat: (targetId: string | null) => void;
  onSelectUserProfile: (userId: string) => void;
}

interface PendingUploadItem {
  tempId: string;
  conversationId: string;
  friendId?: string;
  text: string;
  imageFile: File | null;
  videoFile?: File | null;
  audioBlob?: Blob | null;
  audioDuration?: number;
  replyTo?: ReplyPreview;
  previewUrl: string;
  mediaType: 'image' | 'video' | 'audio';
  progress: number;
  status: 'uploading' | 'failed';
  errorMessage?: string;
  abortController?: AbortController;
}

const QUICK_EMOJIS = [
  '😊',
  '😂',
  '❤️',
  '👍',
  '🙏',
  '🔥',
  '🎉',
  '😍',
  '🤝',
  '✨',
  '💙',
  '😅',
  '😢',
  '😮',
  '👏',
  '💯',
];

const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '🙏', '👍'];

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
  const { t, lang, num, msgTime, relTime, presence } = useAppPreferences();

  // Inbox & modals state
  const [searchQuery, setSearchQuery] = useState('');
  const [showArchivedInbox, setShowArchivedInbox] = useState(false);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [groupSelectedMemberIds, setGroupSelectedMemberIds] = useState<string[]>([]);
  const [groupActionBusy, setGroupActionBusy] = useState(false);
  const [groupModalError, setGroupModalError] = useState('');
  const [showGroupInfoModal, setShowGroupInfoModal] = useState(false);
  const [editingGroupName, setEditingGroupName] = useState('');

  // Composer & attachments state
  const [messageText, setMessageText] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [uploadSuccessMsg, setUploadSuccessMsg] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [lightboxImage, setLightboxImage] = useState('');
  const [friendBusyId, setFriendBusyId] = useState<string | null>(null);
  const [pendingUploads, setPendingUploads] = useState<PendingUploadItem[]>([]);

  // Voice recording & camera state
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordedAudioBlob, setRecordedAudioBlob] = useState<Blob | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState('');
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [micPermissionIssue, setMicPermissionIssue] = useState<
    | 'denied'
    | 'permanently_denied'
    | 'webview_no_bridge'
    | 'no_device'
    | 'in_use'
    | 'unsupported'
    | null
  >(null);

  // Active chat actions state
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showInChatSearch, setShowInChatSearch] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState('');
  const [inChatMatchIndex, setInChatMatchIndex] = useState(0);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMessage, setEditingMessage] = useState<ChatMessage | null>(null);
  const [actionMenuMessageId, setActionMenuMessageId] = useState<string | null>(null);
  const [deleteDialogMessage, setDeleteDialogMessage] = useState<ChatMessage | null>(null);
  const [forwardingMessage, setForwardingMessage] = useState<ChatMessage | null>(null);
  const [forwardBusyId, setForwardBusyId] = useState<string | null>(null);
  const [rtdbTypingUids, setRtdbTypingUids] = useState<string[]>([]);
  const [convMessages, setConvMessages] = useState<ChatMessage[]>([]);
  const [convMessagesLoading, setConvMessagesLoading] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const photoInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messageRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const discardOnStopRef = useRef(false);
  const recordingStartAtRef = useRef(0);
  const typingStopTimerRef = useRef<number | null>(null);

  // Tick every 3s while in chat/inbox so typing indicator timeouts expire cleanly
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 3000);
    return () => window.clearInterval(id);
  }, []);

  // Re-check real OS microphone permission when user returns from Android App Settings
  useEffect(() => {
    if (micPermissionIssue !== 'denied' && micPermissionIssue !== 'permanently_denied') {
      return;
    }
    const recheckMicPermission = async () => {
      const status = await getMediaPermissionStatus('microphone');
      if (status === 'granted') {
        setMicPermissionIssue(null);
      } else if (status === 'permanently_denied') {
        setMicPermissionIssue('permanently_denied');
      }
    };
    const onResumePerm = () => {
      void recheckMicPermission();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void recheckMicPermission();
      }
    };
    window.addEventListener('brothers:app-resume-permissions', onResumePerm);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('brothers:app-resume-permissions', onResumePerm);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [micPermissionIssue]);

  useEffect(() => {
    if (!uploadSuccessMsg) return;
    const timer = window.setTimeout(() => setUploadSuccessMsg(''), 3500);
    return () => window.clearTimeout(timer);
  }, [uploadSuccessMsg]);

  useEffect(() => {
    return () => {
      if (videoPreview) URL.revokeObjectURL(videoPreview);
    };
  }, [videoPreview]);

  useEffect(() => {
    return () => {
      if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    };
  }, [recordedAudioUrl]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      }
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

  const isGroupTarget = Boolean(activeFriendId?.startsWith('grp_'));

  const activeConversationId = useMemo(() => {
    if (!activeFriendId) return null;
    if (activeFriendId.startsWith('grp_')) return activeFriendId;
    return getPairId(currentUser.uid, activeFriendId).pairId;
  }, [activeFriendId, currentUser.uid]);

  const activeConversation = activeConversationId
    ? conversationMap.get(activeConversationId)
    : undefined;

  const activeFriend =
    activeFriendId && !isGroupTarget ? allUsersMap.get(activeFriendId) : undefined;

  const activeRelation =
    activeConversationId && !isGroupTarget
      ? friendshipMap.get(activeConversationId)
      : undefined;

  const isAcceptedFriend = isGroupTarget
    ? Boolean(activeConversation?.participants.includes(currentUser.uid))
    : activeRelation?.status === 'accepted';

  const activeMessages = useMemo(() => {
    if (!activeConversationId) return [];
    const byId = new Map<string, ChatMessage>();
    for (const m of messages) {
      if (m.conversationId === activeConversationId) {
        byId.set(m.messageId, m);
      }
    }
    for (const m of convMessages) {
      if (m.conversationId === activeConversationId) {
        byId.set(m.messageId, m);
      }
    }
    return Array.from(byId.values())
      .filter((m) => !m.deletedFor?.[currentUser.uid])
      .sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;
        const tb = b.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;
        return ta - tb;
      });
  }, [messages, convMessages, activeConversationId, currentUser.uid]);

  const activePendingUploads = useMemo(() => {
    if (!activeConversationId) return [];
    const committedIds = new Set(activeMessages.map((m) => m.messageId));
    return pendingUploads.filter(
      (u) => u.conversationId === activeConversationId && !committedIds.has(u.tempId)
    );
  }, [pendingUploads, activeConversationId, activeMessages]);

  // Reset per-chat ephemeral UI state when switching conversations
  useEffect(() => {
    setErrorMsg('');
    setMicPermissionIssue(null);
    setShowChatMenu(false);
    setShowInChatSearch(false);
    setInChatSearchQuery('');
    setInChatMatchIndex(0);
    setReplyingTo(null);
    setEditingMessage(null);
    setActionMenuMessageId(null);
    setDeleteDialogMessage(null);
    setShowGroupInfoModal(false);
    setGroupModalError('');
    setRtdbTypingUids([]);
    setConvMessages([]);
  }, [activeConversationId]);

  // Dedicated per-conversation live message listener (prevents global 500-message truncation)
  useEffect(() => {
    if (!activeConversationId || !isAcceptedFriend) {
      setConvMessages([]);
      setConvMessagesLoading(false);
      return;
    }
    setConvMessagesLoading(true);
    const unsub = subscribeConversationMessages(
      activeConversationId,
      currentUser.uid,
      (list) => {
        setConvMessages(list);
        setConvMessagesLoading(false);
      },
      150,
      (err) => {
        setConvMessagesLoading(false);
        setErrorMsg((prev) => prev || err.message);
      }
    );
    return () => unsub();
  }, [activeConversationId, isAcceptedFriend, currentUser.uid]);

  const activeParticipantsList = useMemo(() => {
    if (activeConversation?.participants?.length) {
      return activeConversation.participants;
    }
    if (activeFriendId && !isGroupTarget) {
      return [currentUser.uid, activeFriendId];
    }
    return [];
  }, [activeConversation?.participants, activeFriendId, isGroupTarget, currentUser.uid]);

  // Real-time Firebase RTDB typing subscription + automatic cleanup on leave/unload
  useEffect(() => {
    if (!activeConversationId || !isAcceptedFriend) {
      setRtdbTypingUids([]);
      return;
    }
    const unsub = subscribeConversationTyping(
      activeConversationId,
      currentUser.uid,
      activeParticipantsList,
      setRtdbTypingUids
    );
    const clearTyping = () => {
      if (typingStopTimerRef.current) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
      void setTypingStatus(
        activeConversationId,
        currentUser.uid,
        false,
        activeParticipantsList
      );
    };
    window.addEventListener('pagehide', clearTyping);
    return () => {
      window.removeEventListener('pagehide', clearTyping);
      clearTyping();
      unsub();
    };
  }, [activeConversationId, isAcceptedFriend, currentUser.uid, activeParticipantsList]);

  // Auto-clear mic permission error banner if user enabled Microphone in App Settings and returned
  useEffect(() => {
    if (!micPermissionIssue) return;
    const refreshMic = async () => {
      const st = await getMediaPermissionStatus('microphone');
      if (st === 'granted') {
        setMicPermissionIssue(null);
      }
    };
    const prevResume = window.__brothersOnAppResumePermissions;
    window.__brothersOnAppResumePermissions = () => {
      prevResume?.();
      void refreshMic();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshMic();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.__brothersOnAppResumePermissions = prevResume;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [micPermissionIssue]);

  // Probe existing 1-on-1 conversation document without creating empty writes before first message
  useEffect(() => {
    if (!activeFriendId || isGroupTarget || !isAcceptedFriend || activeConversation) return;
    void openOrCreateConversation(currentUser.uid, activeFriendId, false).catch(() => {
      // Handled gracefully if offline; sendChatMessage creates on send
    });
  }, [activeFriendId, isGroupTarget, isAcceptedFriend, activeConversation, currentUser.uid]);

  // Mark incoming messages as read automatically while conversation is open
  useEffect(() => {
    if (!activeConversationId || !isAcceptedFriend) return;
    const unreadIncoming = activeMessages.filter(
      (m) => m.senderId !== currentUser.uid && (!m.isRead || !m.readBy?.[currentUser.uid])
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

  // In-chat search matches
  const inChatMatches = useMemo(() => {
    const q = inChatSearchQuery.trim().toLowerCase();
    if (!q) return [];
    return activeMessages
      .filter(
        (m) =>
          !m.deletedForEveryone &&
          ((m.text || '').toLowerCase().includes(q) ||
            (m.fileName || '').toLowerCase().includes(q))
      )
      .map((m) => m.messageId);
  }, [activeMessages, inChatSearchQuery]);

  const scrollToMessage = (messageId: string) => {
    const node = messageRefs.current.get(messageId);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(messageId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === messageId ? null : prev));
    }, 1800);
  };

  useEffect(() => {
    if (inChatMatches.length > 0) {
      const clampedIdx = Math.min(inChatMatchIndex, inChatMatches.length - 1);
      if (clampedIdx !== inChatMatchIndex) {
        setInChatMatchIndex(clampedIdx);
      } else {
        scrollToMessage(inChatMatches[clampedIdx]);
      }
    }
  }, [inChatMatchIndex, inChatMatches]);

  // Active typing indicator users for the open conversation (RTDB primary + Firestore fallback)
  const activeTypingUsers = useMemo(() => {
    const typingIds = new Set<string>(rtdbTypingUids);
    if (activeConversation?.typingBy) {
      for (const [uid, ts] of Object.entries(activeConversation.typingBy)) {
        if (uid !== currentUser.uid && typeof ts === 'number' && nowTick - ts < 6500) {
          typingIds.add(uid);
        }
      }
    }
    const result: Array<{ uid: string; name: string; photoURL: string }> = [];
    for (const uid of typingIds) {
      if (uid === currentUser.uid) continue;
      const profile = allUsersMap.get(uid);
      result.push({
        uid,
        name: profile?.displayName || 'সদস্য',
        photoURL: profile?.photoURL || '',
      });
    }
    return result;
  }, [rtdbTypingUids, activeConversation?.typingBy, currentUser.uid, nowTick, allUsersMap]);

  // Smooth scroll to latest message, typing bubble, or pending upload
  useEffect(() => {
    if (activeFriendId && !showInChatSearch) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [
    activeFriendId,
    activeMessages.length,
    activePendingUploads.length,
    activeTypingUsers.length,
    showInChatSearch,
  ]);

  const handleOpenChat = (targetId: string) => {
    setErrorMsg('');
    onSelectFriendChat(targetId);
  };

  const clearSelectedMedia = () => {
    setImageFile(null);
    setImagePreview('');
    if (videoPreview) URL.revokeObjectURL(videoPreview);
    setVideoFile(null);
    setVideoPreview('');
  };

  const stopStreamTracks = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
  };

  const discardRecordedVoice = () => {
    if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
    setRecordedAudioBlob(null);
    setRecordedAudioUrl('');
    setRecordedDuration(0);
  };

  const startVoiceRecording = async () => {
    if (isRecordingVoice) return;
    setErrorMsg('');
    setMicPermissionIssue(null);
    setShowEmojiPicker(false);
    clearSelectedMedia();
    discardRecordedVoice();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicPermissionIssue('unsupported');
      return;
    }

    let nativeMicState: MediaPermissionState = 'default';
    try {
      nativeMicState = await ensureNativeMediaPermission('microphone');
      if (nativeMicState === 'denied' || nativeMicState === 'permanently_denied') {
        setMicPermissionIssue(nativeMicState);
        return;
      }
      if (nativeMicState === 'unsupported') {
        setMicPermissionIssue('unsupported');
        return;
      }
    } catch {
      // Proceed to genuine getUserMedia call which triggers browser prompt
    }

    try {
      const status = await fetchMediaHostingStatus(true);
      if (!status.cloudinaryConfigured) {
        setErrorMsg(
          t(
            'ভয়েস মেসেজ হোস্টিং (Cloudinary) কনফিগার করা নেই। সার্ভার Secrets-এ CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY এবং CLOUDINARY_API_SECRET যুক্ত করুন।',
            'Voice hosting is not configured yet. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET in server Secrets.'
          )
        );
        return;
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
      const supportedMime = mimeCandidates.find(
        (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
      );
      const recorder = supportedMime
        ? new MediaRecorder(stream, { mimeType: supportedMime })
        : new MediaRecorder(stream);

      recordChunksRef.current = [];
      discardOnStopRef.current = false;
      recordingStartAtRef.current = Date.now();
      setRecordingSeconds(0);
      setIsRecordingVoice(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const elapsed = Math.max(1, Math.round((Date.now() - recordingStartAtRef.current) / 1000));
        stopStreamTracks();
        setIsRecordingVoice(false);

        if (discardOnStopRef.current) {
          recordChunksRef.current = [];
          return;
        }
        const blobType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recordChunksRef.current, { type: blobType });
        recordChunksRef.current = [];
        try {
          validateAudioBlob(blob, lang);
          setRecordedAudioBlob(blob);
          setRecordedAudioUrl(URL.createObjectURL(blob));
          setRecordedDuration(elapsed);
        } catch (err) {
          setErrorMsg(
            err instanceof Error
              ? err.message
              : t('ভয়েস রেকর্ড সংরক্ষণ করা যায়নি।', 'Failed to capture voice note.')
          );
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordingStartAtRef.current) / 1000);
        setRecordingSeconds(elapsed);
        if (elapsed >= 120) {
          mediaRecorderRef.current?.stop();
        }
      }, 400);
    } catch (err) {
      stopStreamTracks();
      setIsRecordingVoice(false);
      const latestMicState = await getMediaPermissionStatus('microphone');
      const kind = classifyGetUserMediaError(
        err,
        latestMicState === 'permanently_denied' || nativeMicState === 'permanently_denied'
          ? 'permanently_denied'
          : latestMicState
      );
      if (
        kind === 'no_device' ||
        kind === 'in_use' ||
        kind === 'permanently_denied' ||
        kind === 'webview_no_bridge'
      ) {
        setMicPermissionIssue(kind);
      } else if (kind === 'unsupported' || kind === 'insecure_context') {
        setMicPermissionIssue('unsupported');
      } else {
        setMicPermissionIssue('denied');
      }
    }
  };

  const stopVoiceRecording = () => {
    discardOnStopRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelVoiceRecording = () => {
    discardOnStopRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      stopStreamTracks();
      setIsRecordingVoice(false);
    }
  };

  const attachImageFile = (file: File) => {
    setErrorMsg('');
    try {
      validateImageFile(file);
      clearSelectedMedia();
      discardRecordedVoice();
      setImageFile(file);
      const reader = new FileReader();
      reader.onload = () => setImagePreview(String(reader.result || ''));
      reader.readAsDataURL(file);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t('দয়া করে একটি সঠিক ছবি নির্বাচন করুন।', 'Please select a valid image file.')
      );
    }
  };

  const handlePickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    attachImageFile(file);
    if (photoInputRef.current) photoInputRef.current.value = '';
  };

  const handlePickVideo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');
    try {
      validateVideoFile(file, lang);
      const status = await fetchMediaHostingStatus(true);
      if (!status.cloudinaryConfigured) {
        setErrorMsg(
          t(
            'ভিডিও মেসেজ পাঠাতে সার্ভার Secrets-এ CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY এবং CLOUDINARY_API_SECRET যুক্ত করুন।',
            'Video messaging requires Cloudinary Secrets (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET).'
          )
        );
        return;
      }
      clearSelectedMedia();
      discardRecordedVoice();
      setVideoFile(file);
      setVideoPreview(URL.createObjectURL(file));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : t('সঠিক ভিডিও ফাইল নির্বাচন করুন।', 'Please select a valid video file.')
      );
    } finally {
      if (videoInputRef.current) videoInputRef.current.value = '';
    }
  };

  const executeUploadAndSend = async (item: PendingUploadItem) => {
    const controller = new AbortController();
    setPendingUploads((prev) =>
      prev.map((u) => (u.tempId === item.tempId ? { ...u, abortController: controller } : u))
    );

    const updatePct = (pct: number) => {
      setPendingUploads((prev) =>
        prev.map((u) => (u.tempId === item.tempId ? { ...u, progress: pct } : u))
      );
    };

    try {
      if (item.mediaType === 'video' && item.videoFile) {
        const hosted = await uploadMediaToCloudinary({
          file: item.videoFile,
          mediaKind: 'video',
          purpose: 'chat-video',
          onProgress: updatePct,
          signal: controller.signal,
        });
        await sendChatMessage({
          currentUserId: currentUser.uid,
          friendId: item.friendId,
          conversationId: item.conversationId,
          senderName: currentUser.displayName,
          senderPhoto: currentUser.photoURL,
          existingConversation: conversationMap.get(item.conversationId),
          text: item.text,
          videoURL: hosted.url,
          videoThumbURL: hosted.thumbURL,
          mediaType: 'video',
          replyTo: item.replyTo,
          messageId: item.tempId,
        });
        setUploadSuccessMsg(t('ভিডিও মেসেজ সফলভাবে পাঠানো হয়েছে!', 'Video sent successfully!'));
      } else if (item.mediaType === 'audio' && item.audioBlob) {
        const hosted = await uploadMediaToCloudinary({
          file: item.audioBlob,
          fileName: `voice_${Date.now()}.webm`,
          mediaKind: 'audio',
          purpose: 'chat-audio',
          onProgress: updatePct,
          signal: controller.signal,
        });
        await sendChatMessage({
          currentUserId: currentUser.uid,
          friendId: item.friendId,
          conversationId: item.conversationId,
          senderName: currentUser.displayName,
          senderPhoto: currentUser.photoURL,
          existingConversation: conversationMap.get(item.conversationId),
          text: item.text,
          audioURL: hosted.url,
          audioDuration: item.audioDuration ?? hosted.duration,
          mediaType: 'audio',
          replyTo: item.replyTo,
          messageId: item.tempId,
        });
        setUploadSuccessMsg(t('ভয়েস মেসেজ পাঠানো হয়েছে!', 'Voice note sent!'));
      } else {
        await sendChatMessage({
          currentUserId: currentUser.uid,
          friendId: item.friendId,
          conversationId: item.conversationId,
          senderName: currentUser.displayName,
          senderPhoto: currentUser.photoURL,
          existingConversation: conversationMap.get(item.conversationId),
          text: item.text,
          imageFile: item.imageFile,
          replyTo: item.replyTo,
          messageId: item.tempId,
          onProgress: updatePct,
        });
        setUploadSuccessMsg(t('ছবি সফলভাবে পাঠানো হয়েছে!', 'Photo sent successfully!'));
      }

      if (item.previewUrl && item.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(item.previewUrl);
      }
      setPendingUploads((prev) => prev.filter((u) => u.tempId !== item.tempId));
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : t('মেসেজ পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Failed to send media. Retry.');
      setPendingUploads((prev) =>
        prev.map((u) =>
          u.tempId === item.tempId
            ? { ...u, status: 'failed', errorMessage: message, abortController: undefined }
            : u
        )
      );
    }
  };

  const buildReplyPayload = (target: ChatMessage | null): ReplyPreview | undefined => {
    if (!target) return undefined;
    const senderName =
      target.senderId === currentUser.uid
        ? currentUser.displayName
        : allUsersMap.get(target.senderId)?.displayName || 'সদস্য';
    return {
      messageId: target.messageId,
      senderId: target.senderId,
      senderName,
      preview: buildMessagePreview(target) || 'মেসেজ',
      mediaType: target.mediaType,
    };
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFriendId || !activeConversationId || !isAcceptedFriend) return;

    // Handle Edit Mode
    if (editingMessage) {
      const trimmed = messageText.trim();
      if (!trimmed) {
        setErrorMsg('মেসেজ খালি রাখা যাবে না।');
        return;
      }
      setSending(true);
      setErrorMsg('');
      try {
        const latestMsg = activeMessages[activeMessages.length - 1];
        await editChatMessage(
          editingMessage,
          trimmed,
          activeConversation,
          latestMsg?.messageId === editingMessage.messageId
        );
        setEditingMessage(null);
        setMessageText('');
      } catch (err) {
        setErrorMsg(
          err instanceof Error && err.message ? err.message : 'মেসেজ এডিট করা যায়নি।'
        );
      } finally {
        setSending(false);
      }
      return;
    }

    if (!messageText.trim() && !imageFile && !videoFile && !recordedAudioBlob) return;

    setErrorMsg('');
    setShowEmojiPicker(false);
    if (typingStopTimerRef.current) {
      window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    if (activeConversationId) {
      void setTypingStatus(
        activeConversationId,
        currentUser.uid,
        false,
        activeParticipantsList
      );
    }

    const textToSend = messageText;
    const imgToSend = imageFile;
    const imgPrev = imagePreview;
    const vidToSend = videoFile;
    const vidPrev = videoPreview;
    const audioToSend = recordedAudioBlob;
    const audioPrev = recordedAudioUrl;
    const audioDur = recordedDuration;
    const replyPayload = buildReplyPayload(replyingTo);

    // Text-only fast path
    if (!imgToSend && !vidToSend && !audioToSend) {
      setSending(true);
      setMessageText('');
      setReplyingTo(null);
      try {
        await sendChatMessage({
          currentUserId: currentUser.uid,
          friendId: isGroupTarget ? undefined : activeFriendId,
          conversationId: activeConversationId,
          senderName: currentUser.displayName,
          senderPhoto: currentUser.photoURL,
          existingConversation: activeConversation,
          text: textToSend,
          replyTo: replyPayload,
        });
      } catch (err) {
        setMessageText(textToSend);
        setErrorMsg(
          err instanceof Error && err.message
            ? err.message
            : t('মেসেজ পাঠানো যায়নি। আবার চেষ্টা করুন।', 'Could not send message. Try again.')
        );
      } finally {
        setSending(false);
      }
      return;
    }

    // Optimistic media upload bubble with progress, cancel & retry
    const tempId = makeClientMessageId();
    const item: PendingUploadItem = vidToSend
      ? {
          tempId,
          conversationId: activeConversationId,
          friendId: isGroupTarget ? undefined : activeFriendId,
          text: textToSend,
          imageFile: null,
          videoFile: vidToSend,
          replyTo: replyPayload,
          previewUrl: vidPrev,
          mediaType: 'video',
          progress: 0,
          status: 'uploading',
        }
      : audioToSend
      ? {
          tempId,
          conversationId: activeConversationId,
          friendId: isGroupTarget ? undefined : activeFriendId,
          text: textToSend,
          imageFile: null,
          audioBlob: audioToSend,
          audioDuration: audioDur,
          replyTo: replyPayload,
          previewUrl: audioPrev,
          mediaType: 'audio',
          progress: 0,
          status: 'uploading',
        }
      : {
          tempId,
          conversationId: activeConversationId,
          friendId: isGroupTarget ? undefined : activeFriendId,
          text: textToSend,
          imageFile: imgToSend,
          replyTo: replyPayload,
          previewUrl: imgPrev,
          mediaType: 'image',
          progress: 0,
          status: 'uploading',
        };

    setMessageText('');
    setReplyingTo(null);
    // Keep blob URLs alive inside pending item until upload finishes
    setImageFile(null);
    setImagePreview('');
    setVideoFile(null);
    setVideoPreview('');
    setRecordedAudioBlob(null);
    setRecordedAudioUrl('');
    setRecordedDuration(0);

    setPendingUploads((prev) => [...prev, item]);
    void executeUploadAndSend(item);
  };

  const handleRetryPending = (item: PendingUploadItem) => {
    const updated: PendingUploadItem = {
      ...item,
      status: 'uploading',
      progress: 0,
      errorMessage: undefined,
    };
    setPendingUploads((prev) => prev.map((u) => (u.tempId === item.tempId ? updated : u)));
    void executeUploadAndSend(updated);
  };

  const handleDismissPending = (item: PendingUploadItem) => {
    item.abortController?.abort();
    if (item.previewUrl && item.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setPendingUploads((prev) => prev.filter((u) => u.tempId !== item.tempId));
  };

  const handleForwardToTarget = async (targetConvOrFriendId: string) => {
    if (!forwardingMessage) return;
    setForwardBusyId(targetConvOrFriendId);
    try {
      const isGrp = targetConvOrFriendId.startsWith('grp_');
      const targetConv = isGrp
        ? conversationMap.get(targetConvOrFriendId)
        : conversationMap.get(getPairId(currentUser.uid, targetConvOrFriendId).pairId);

      const originalSender =
        forwardingMessage.senderId === currentUser.uid
          ? currentUser.displayName
          : allUsersMap.get(forwardingMessage.senderId)?.displayName || 'সদস্য';

      await sendChatMessage({
        currentUserId: currentUser.uid,
        friendId: isGrp ? undefined : targetConvOrFriendId,
        conversationId: isGrp ? targetConvOrFriendId : targetConv?.conversationId,
        senderName: currentUser.displayName,
        senderPhoto: currentUser.photoURL,
        existingConversation: targetConv,
        text: forwardingMessage.text || '',
        forwardedFrom: originalSender,
        forwardedMedia: {
          imageURL: forwardingMessage.imageURL,
          videoURL: forwardingMessage.videoURL,
          videoThumbURL: forwardingMessage.videoThumbURL,
          audioURL: forwardingMessage.audioURL,
          audioDuration: forwardingMessage.audioDuration,
          fileURL: forwardingMessage.fileURL,
          fileName: forwardingMessage.fileName,
          fileSize: forwardingMessage.fileSize,
          fileMime: forwardingMessage.fileMime,
          mediaType: forwardingMessage.mediaType,
        },
      });
      setForwardingMessage(null);
      handleOpenChat(targetConvOrFriendId);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message ? err.message : 'মেসেজ ফরওয়ার্ড করা যায়নি।'
      );
    } finally {
      setForwardBusyId(null);
    }
  };

  const handleCreateGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setGroupModalError('');
    setGroupActionBusy(true);
    try {
      const created = await createGroupConversation({
        creator: currentUser,
        groupName: groupNameDraft,
        memberIds: groupSelectedMemberIds,
      });
      setShowCreateGroupModal(false);
      setGroupNameDraft('');
      setGroupSelectedMemberIds([]);
      handleOpenChat(created.conversationId);
    } catch (err) {
      setGroupModalError(
        err instanceof Error && err.message ? err.message : 'গ্রুপ তৈরি করা যায়নি।'
      );
    } finally {
      setGroupActionBusy(false);
    }
  };

  const handleSendFriendReq = async (target: UserPublic) => {
    setFriendBusyId(target.uid);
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
      setFriendBusyId(null);
    }
  };

  const handleAcceptFriendReq = async (friendship: Friendship) => {
    setFriendBusyId(friendship.id);
    setErrorMsg('');
    try {
      await acceptFriendRequest(friendship, currentUser);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('অনুরোধ গ্রহণ করা যায়নি।', 'Could not accept friend request.')
      );
    } finally {
      setFriendBusyId(null);
    }
  };

  // Filtered inbox conversations & friends (includes message content + group name search!)
  const q = searchQuery.trim().toLowerCase();

  const messageMatchesByConv = useMemo(() => {
    const map = new Map<string, string>();
    if (!q) return map;
    for (const m of messages) {
      if (m.deletedFor?.[currentUser.uid] || m.deletedForEveryone) continue;
      if (
        (m.text || '').toLowerCase().includes(q) ||
        (m.fileName || '').toLowerCase().includes(q)
      ) {
        map.set(m.conversationId, m.text || m.fileName || '');
      }
    }
    return map;
  }, [messages, q, currentUser.uid]);

  const { activeInboxItems, archivedInboxItems } = useMemo(() => {
    const active: Array<{ conv: Conversation; friend?: UserPublic }> = [];
    const archived: Array<{ conv: Conversation; friend?: UserPublic }> = [];

    for (const conv of conversations) {
      if (conv.type === 'group') {
        if (!conv.participants.includes(currentUser.uid)) continue;
        const nameMatch = (conv.groupName || '').toLowerCase().includes(q);
        const msgMatch =
          (conv.lastMessage || '').toLowerCase().includes(q) ||
          messageMatchesByConv.has(conv.conversationId);
        if (q && !nameMatch && !msgMatch) continue;
        if (conv.archivedBy?.[currentUser.uid]) {
          archived.push({ conv });
        } else {
          active.push({ conv });
        }
      } else {
        const friendId = conv.participants.find((id) => id !== currentUser.uid) || '';
        const friend = allUsersMap.get(friendId);
        const rel = friendshipMap.get(conv.conversationId);
        if (!friend || rel?.status !== 'accepted') continue;
        const nameMatch = friend.displayName.toLowerCase().includes(q);
        const msgMatch =
          (conv.lastMessage || '').toLowerCase().includes(q) ||
          messageMatchesByConv.has(conv.conversationId);
        if (q && !nameMatch && !msgMatch) continue;
        if (conv.archivedBy?.[currentUser.uid]) {
          archived.push({ conv, friend });
        } else {
          active.push({ conv, friend });
        }
      }
    }
    return { activeInboxItems: active, archivedInboxItems: archived };
  }, [conversations, currentUser.uid, allUsersMap, friendshipMap, q, messageMatchesByConv]);

  const friendsWithoutConversation = useMemo(() => {
    const existingFriendIds = new Set<string>();
    for (const conv of conversations) {
      if (conv.type !== 'group') {
        const fid = conv.participants.find((id) => id !== currentUser.uid);
        if (fid) existingFriendIds.add(fid);
      }
    }
    return acceptedFriends.filter((f) => {
      if (existingFriendIds.has(f.uid)) return false;
      if (!q) return true;
      return f.displayName.toLowerCase().includes(q);
    });
  }, [acceptedFriends, conversations, currentUser.uid, q]);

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

  if (activeFriendId && ((isGroupTarget && !activeConversation) || (!isGroupTarget && !activeFriend))) {
    const stillLoading = isGroupTarget ? conversations.length === 0 : allUsers.length === 0;
    return (
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-5 text-center space-y-4">
        <div className="flex items-center justify-start">
          <button
            type="button"
            onClick={() => onSelectFriendChat(null)}
            className="inline-flex items-center gap-2 px-3 min-h-[38px] rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] text-[#101D35] dark:text-slate-200 text-xs font-semibold"
          >
            <ArrowLeft className="w-4 h-4" />
            {t('ইনবক্সে ফিরে যান', 'Back to Inbox')}
          </button>
        </div>
        {stillLoading ? (
          <div className="py-12 space-y-3">
            <div className="w-9 h-9 mx-auto rounded-full border-[3px] border-[#EAF2FF] dark:border-[#16243F] border-t-[#397BDB] animate-spin" />
            <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {t('চ্যাট লোড হচ্ছে...', 'Loading conversation...')}
            </p>
          </div>
        ) : (
          <div className="py-12 space-y-2">
            <MessageCircle className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto" />
            <p className="text-sm font-bold text-[#101D35] dark:text-white">
              {t('চ্যাটটি পাওয়া যায়নি', 'Conversation unavailable')}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {t('প্রাপক বা গ্রুপটি আর সক্রিয় নেই।', 'This user or group is no longer available.')}
            </p>
          </div>
        )}
      </div>
    );
  }

  // --- Active 1-on-1 or Group Chat Screen ---
  if (activeFriendId && ((isGroupTarget && activeConversation) || (!isGroupTarget && activeFriend))) {
    const friendOnline = activeFriend ? isUserOnline(activeFriend) : false;
    const isMuted = Boolean(activeConversation?.mutedBy?.[currentUser.uid]);
    const isArchived = Boolean(activeConversation?.archivedBy?.[currentUser.uid]);
    const blockedByMe = Boolean(activeConversation?.blockedBy?.[currentUser.uid]);
    const blockedByOther = Boolean(
      !isGroupTarget &&
        activeFriend &&
        activeConversation?.blockedBy?.[activeFriend.uid]
    );
    const isBlocked = blockedByMe || blockedByOther;

    const headerTitle = isGroupTarget
      ? activeConversation?.groupName || t('গ্রুপ চ্যাট', 'Group Chat')
      : activeFriend!.displayName;

    const headerSubtitle =
      activeTypingUsers.length > 0
        ? isGroupTarget
          ? `${activeTypingUsers[0].name} · ${t('লিখছেন...', 'Typing...')}`
          : t('লিখছেন...', 'Typing...')
        : isGroupTarget
        ? `${num(activeConversation?.participants.length ?? 0)} ${t('জন সদস্য', 'members')}`
        : presence(activeFriend!);

    const otherDirectUid = activeFriend?.uid || '';

    return (
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl flex flex-col h-[calc(100dvh-110px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] lg:h-[calc(100dvh-96px)] overflow-hidden relative">
        {/* Chat Header (Zero Audio/Video Call Buttons) */}
        <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200/80 dark:border-[#1E3156] bg-white/95 dark:bg-[#0F1A2E]/95 backdrop-blur-sm flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onSelectFriendChat(null)}
              aria-label={t('ইনবক্সে ফিরে যান', 'Back to inbox')}
              className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] text-[#101D35] dark:text-slate-200 flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => {
                if (isGroupTarget) {
                  setEditingGroupName(activeConversation?.groupName || '');
                  setShowGroupInfoModal(true);
                } else if (activeFriend) {
                  onSelectUserProfile(activeFriend.uid);
                }
              }}
              className="flex items-center gap-2.5 min-w-0 text-left group flex-1"
            >
              <div className="relative shrink-0">
                {isGroupTarget ? (
                  <div className="w-10 h-10 rounded-full bg-[#EAF2FF] dark:bg-[#16243F] text-[#101D35] dark:text-[#8AB9FF] flex items-center justify-center font-bold border border-[#397BDB]/25">
                    <Users className="w-5 h-5" />
                  </div>
                ) : (
                  <>
                    <Avatar src={activeFriend!.photoURL} name={activeFriend!.displayName} size="md" />
                    {friendOnline && !isBlocked && (
                      <span
                        aria-label="অনলাইন"
                        className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-white dark:border-[#0F1A2E] absolute bottom-0 right-0"
                      />
                    )}
                  </>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-bold text-[#101D35] dark:text-white group-hover:text-[#397BDB] dark:group-hover:text-[#8AB9FF] truncate">
                    {headerTitle}
                  </p>
                  {isMuted && <BellOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                </div>
                <p
                  className={`text-xs truncate ${
                    activeTypingUsers.length > 0
                      ? 'text-[#397BDB] dark:text-[#8AB9FF] font-semibold'
                      : friendOnline && !isBlocked
                      ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {isBlocked ? t('ব্লক করা আছে', 'Blocked') : headerSubtitle}
                </p>
              </div>
            </button>
          </div>

          {/* Right Header Tools (Search + Options Menu ONLY) */}
          {isAcceptedFriend && (
            <div className="flex items-center gap-1 shrink-0 relative">
              <button
                type="button"
                onClick={() => {
                  setShowInChatSearch((prev) => !prev);
                  setShowChatMenu(false);
                }}
                aria-label="চ্যাটে খুঁজুন"
                className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors ${
                  showInChatSearch
                    ? 'bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F]'
                }`}
              >
                <Search className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setShowChatMenu((prev) => !prev)}
                aria-label="চ্যাট অপশন"
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-600 dark:text-slate-300 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] flex items-center justify-center transition-colors"
              >
                <MoreVertical className="w-4 h-4" />
              </button>

              {showChatMenu && (
                <div className="absolute right-0 top-11 z-40 w-56 bg-white dark:bg-[#0F1A2E] border border-slate-200 dark:border-[#1E3156] rounded-2xl shadow-lg py-1.5 text-xs">
                  {isGroupTarget && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowChatMenu(false);
                        setGroupModalError('');
                        setEditingGroupName(activeConversation?.groupName || '');
                        setShowGroupInfoModal(true);
                      }}
                      className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 font-medium"
                    >
                      <Users className="w-4 h-4 text-blue-600" />
                      {t('গ্রুপ তথ্য ও সদস্য', 'Group Info & Members')} ({num(activeConversation?.participants.length ?? 0)})
                    </button>
                  )}

                  {activeConversation && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          setShowChatMenu(false);
                          try {
                            await toggleConversationMute(
                              activeConversation.conversationId,
                              currentUser.uid,
                              !isMuted
                            );
                          } catch (err) {
                            setErrorMsg(
                              err instanceof Error && err.message
                                ? err.message
                                : t('নোটিফিকেশন সেটিংস পরিবর্তন করা যায়নি।', 'Could not update mute setting.')
                            );
                          }
                        }}
                        className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 font-medium"
                      >
                        {isMuted ? (
                          <>
                            <Bell className="w-4 h-4 text-blue-600" />
                            নোটিফিকেশন চালু করুন
                          </>
                        ) : (
                          <>
                            <BellOff className="w-4 h-4 text-slate-500" />
                            নোটিফিকেশন মিউট করুন
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          setShowChatMenu(false);
                          try {
                            await toggleConversationArchive(
                              activeConversation.conversationId,
                              currentUser.uid,
                              !isArchived
                            );
                            if (!isArchived) {
                              onSelectFriendChat(null);
                            }
                          } catch (err) {
                            setErrorMsg(
                              err instanceof Error && err.message
                                ? err.message
                                : t('চ্যাট আর্কাইভ আপডেট করা যায়নি।', 'Could not update archive status.')
                            );
                          }
                        }}
                        className="w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-800 font-medium"
                      >
                        {isArchived ? (
                          <>
                            <ArchiveRestore className="w-4 h-4 text-blue-600" />
                            আর্কাইভ থেকে ফেরান
                          </>
                        ) : (
                          <>
                            <Archive className="w-4 h-4 text-slate-500" />
                            চ্যাট আর্কাইভ করুন
                          </>
                        )}
                      </button>
                    </>
                  )}

                  {!isGroupTarget && activeFriend && (
                    <button
                      type="button"
                      onClick={async () => {
                        setShowChatMenu(false);
                        try {
                          await toggleBlockUserInConversation(
                            currentUser.uid,
                            activeFriend.uid,
                            activeConversation,
                            !blockedByMe
                          );
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error && err.message
                              ? err.message
                              : t('ব্লক স্ট্যাটাস পরিবর্তন করা যায়নি।', 'Could not update block status.')
                          );
                        }
                      }}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center gap-2.5 font-medium ${
                        blockedByMe
                          ? 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                          : 'text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
                      }`}
                    >
                      <Ban className="w-4 h-4" />
                      {blockedByMe ? 'ব্লক সরান (আনব্লক)' : 'ব্যবহারকারীকে ব্লক করুন'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* In-Chat Search Bar */}
        {showInChatSearch && (
          <div className="px-3 py-2 bg-[#EAF2FF]/70 dark:bg-[#16243F] border-b border-slate-200 dark:border-[#243758] flex items-center gap-2 shrink-0">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={inChatSearchQuery}
              onChange={(e) => {
                setInChatSearchQuery(e.target.value);
                setInChatMatchIndex(0);
              }}
              placeholder="এই চ্যাটে মেসেজ খুঁজুন..."
              className="flex-1 bg-white dark:bg-[#0F1A2E] border border-slate-200 dark:border-[#243758] rounded-lg px-2.5 py-1.5 text-xs text-[#101D35] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#397BDB]"
            />
            {inChatSearchQuery.trim() && (
              <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                {inChatMatches.length > 0
                  ? `${num(inChatMatchIndex + 1)}/${num(inChatMatches.length)}`
                  : t('০টি', '0')}
              </span>
            )}
            <button
              type="button"
              disabled={inChatMatches.length === 0}
              onClick={() =>
                setInChatMatchIndex((prev) =>
                  prev > 0 ? prev - 1 : Math.max(0, inChatMatches.length - 1)
                )
              }
              aria-label="আগের ফলাফল"
              className="p-1.5 rounded-lg hover:bg-blue-100 dark:hover:bg-[#1E3156] disabled:opacity-40 text-slate-600 dark:text-slate-300"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={inChatMatches.length === 0}
              onClick={() =>
                setInChatMatchIndex((prev) =>
                  prev + 1 < inChatMatches.length ? prev + 1 : 0
                )
              }
              aria-label="পরের ফলাফল"
              className="p-1.5 rounded-lg hover:bg-blue-100 dark:hover:bg-[#1E3156] disabled:opacity-40 text-slate-600 dark:text-slate-300"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowInChatSearch(false);
                setInChatSearchQuery('');
              }}
              aria-label="সার্চ বন্ধ করুন"
              className="p-1.5 rounded-lg hover:bg-blue-100 dark:hover:bg-[#1E3156] text-slate-500 dark:text-slate-300"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Sticky Pinned Message Banner */}
        {activeConversation?.pinnedMessageId && activeConversation.pinnedMessagePreview && (
          <div className="px-3.5 py-2 bg-[#EAF2FF] dark:bg-[#16243F] border-b border-[#397BDB]/25 dark:border-[#243758] flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (activeConversation.pinnedMessageId) {
                  scrollToMessage(activeConversation.pinnedMessageId);
                }
              }}
              className="flex items-center gap-2 min-w-0 text-left flex-1"
            >
              <Pin className="w-3.5 h-3.5 text-[#397BDB] dark:text-[#8AB9FF] shrink-0" />
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-[#397BDB] dark:text-[#8AB9FF] uppercase">পিন করা মেসেজ</p>
                <p className="text-xs text-[#101D35] dark:text-slate-200 truncate">
                  {activeConversation.pinnedMessagePreview}
                </p>
              </div>
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  await togglePinMessage(activeConversation.conversationId, null, currentUser.uid);
                } catch (err) {
                  setErrorMsg(
                    err instanceof Error && err.message
                      ? err.message
                      : t('পিন সরানো যায়নি।', 'Could not unpin message.')
                  );
                }
              }}
              aria-label="পিন সরান"
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-blue-100 dark:hover:bg-[#1E3156] shrink-0"
            >
              <PinOff className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Messages Body */}
        {!isAcceptedFriend ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center bg-[#F4F7FC] dark:bg-[#081020]">
            {activeFriend && (
              <>
                <Avatar src={activeFriend.photoURL} name={activeFriend.displayName} size="lg" />
                <h2 className="text-base font-bold text-[#101D35] dark:text-white mt-3">
                  {activeFriend.displayName}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs leading-relaxed">
                  ব্যক্তিগত চ্যাট শুরু করার জন্য আগে আপনাদের বন্ধু হতে হবে।
                </p>
                <div className="mt-4">
                  {!activeRelation && (
                    <button
                      type="button"
                      disabled={friendBusyId === activeFriend.uid}
                      onClick={() => handleSendFriendReq(activeFriend)}
                      className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 text-white text-xs font-semibold"
                    >
                      <UserPlus className="w-4 h-4" />
                      বন্ধু যোগ করুন
                    </button>
                  )}
                  {activeRelation?.status === 'pending' &&
                    activeRelation.requesterId === currentUser.uid && (
                      <span className="text-xs font-semibold text-[#397BDB] dark:text-[#8AB9FF]">
                        বন্ধুত্বের অনুরোধ পাঠানো হয়েছে (অপেক্ষমাণ)
                      </span>
                    )}
                  {activeRelation?.status === 'pending' &&
                    activeRelation.receiverId === currentUser.uid && (
                      <button
                        type="button"
                        disabled={friendBusyId === activeRelation.id}
                        onClick={() => handleAcceptFriendReq(activeRelation)}
                        className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-[#397BDB] hover:bg-[#2E6BC7] text-white text-xs font-semibold"
                      >
                        <Check className="w-4 h-4" />
                        বন্ধুত্ব গ্রহণ করুন
                      </button>
                    )}
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <div
              onClick={() => {
                if (actionMenuMessageId) setActionMenuMessageId(null);
                if (showChatMenu) setShowChatMenu(false);
              }}
              className="flex-1 overflow-y-auto px-3 sm:px-4 py-4 space-y-3 bg-[#F4F7FC] dark:bg-[#081020]"
            >
              {convMessagesLoading && activeMessages.length === 0 && activePendingUploads.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4">
                  <div className="w-8 h-8 rounded-full border-[3px] border-[#EAF2FF] dark:border-[#16243F] border-t-[#397BDB] animate-spin" />
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-3">
                    {t('মেসেজ লোড হচ্ছে...', 'Loading messages...')}
                  </p>
                </div>
              ) : activeMessages.length === 0 && activePendingUploads.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4">
                  {isGroupTarget ? (
                    <div className="w-16 h-16 rounded-full bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF] flex items-center justify-center">
                      <Users className="w-8 h-8" />
                    </div>
                  ) : (
                    <Avatar src={activeFriend!.photoURL} name={activeFriend!.displayName} size="lg" />
                  )}
                  <p className="text-sm font-bold text-[#101D35] dark:text-white mt-3">{headerTitle}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-xs leading-relaxed">
                    আপনারা এখন BROTHERS মেসেঞ্জারে যুক্ত। লেখা বা ছবি পাঠিয়ে কথোপকথন শুরু করুন!
                  </p>
                </div>
              ) : (
                <>
                  {activeMessages.map((msg) => {
                    const isMine = msg.senderId === currentUser.uid;
                    const senderUser = allUsersMap.get(msg.senderId);
                    const senderDisplayName =
                      senderUser?.displayName || activeFriend?.displayName || 'সদস্য';
                    const senderPhoto = senderUser?.photoURL || activeFriend?.photoURL || '';
                    const isMenuOpen = actionMenuMessageId === msg.messageId;
                    const isSearchMatch =
                      inChatSearchQuery.trim().length > 0 &&
                      inChatMatches.includes(msg.messageId);
                    const isHighlighted = highlightedMsgId === msg.messageId;

                    // Compute Sent / Delivered / Seen status for own messages
                    const isSeen = isGroupTarget
                      ? Object.entries(msg.readBy || {}).some(
                          ([uid, val]) => uid !== currentUser.uid && val
                        ) || msg.isRead
                      : Boolean(msg.isRead || (otherDirectUid && msg.readBy?.[otherDirectUid]));

                    const isDelivered =
                      isSeen ||
                      (isGroupTarget
                        ? Object.entries(msg.deliveredTo || {}).some(
                            ([uid, val]) => uid !== currentUser.uid && val
                          )
                        : Boolean(otherDirectUid && msg.deliveredTo?.[otherDirectUid]));

                    // Group reactions by emoji
                    const reactionCounts = new Map<string, { count: number; byMe: boolean }>();
                    if (msg.reactions) {
                      for (const [uid, emoji] of Object.entries(msg.reactions)) {
                        if (!emoji) continue;
                        const entry = reactionCounts.get(emoji) || { count: 0, byMe: false };
                        entry.count += 1;
                        if (uid === currentUser.uid) entry.byMe = true;
                        reactionCounts.set(emoji, entry);
                      }
                    }

                    return (
                      <div
                        key={msg.messageId}
                        ref={(el) => {
                          if (el) {
                            messageRefs.current.set(msg.messageId, el);
                          } else {
                            messageRefs.current.delete(msg.messageId);
                          }
                        }}
                        className={`flex items-end gap-2 rounded-xl transition-colors ${
                          isMine ? 'justify-end' : 'justify-start'
                        } ${isHighlighted ? 'bg-[#EAF2FF] dark:bg-[#16243F] p-1 -m-1' : ''}`}
                      >
                        {!isMine && (
                          <Avatar src={senderPhoto} name={senderDisplayName} size="sm" />
                        )}

                        <div
                          className={`group max-w-[82%] sm:max-w-[72%] flex flex-col ${
                            isMine ? 'items-end' : 'items-start'
                          }`}
                        >
                          {!isMine && isGroupTarget && (
                            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 px-1 mb-0.5">
                              {senderDisplayName}
                            </span>
                          )}

                          {msg.deletedForEveryone ? (
                            <div className="flex items-center gap-1.5">
                              <div className="px-3.5 py-2 rounded-2xl border border-slate-200 dark:border-[#243758] bg-slate-100 dark:bg-[#16243F] text-slate-500 dark:text-slate-400 text-xs italic">
                                🚫 এই মেসেজটি মুছে ফেলা হয়েছে
                              </div>
                              <button
                                type="button"
                                onClick={() => void deleteMessageForMe(msg, currentUser.uid)}
                                aria-label="আমার তালিকা থেকে মুছুন"
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded-lg text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              {/* Floating Reaction & Action Toolbar */}
                              {isMenuOpen && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className={`mb-1.5 p-1.5 max-w-[calc(100vw-56px)] rounded-2xl bg-white dark:bg-[#0F1A2E] border border-slate-200 dark:border-[#243758] shadow-lg flex flex-col gap-1.5 z-20 ${
                                    isMine ? 'items-end' : 'items-start'
                                  }`}
                                >
                                  <div className="flex items-center gap-1 flex-wrap">
                                    {REACTION_EMOJIS.map((emoji) => (
                                      <button
                                        key={emoji}
                                        type="button"
                                        onClick={() => {
                                          setActionMenuMessageId(null);
                                          void toggleMessageReaction(msg, currentUser.uid, emoji);
                                        }}
                                        className={`w-8 h-8 rounded-xl text-base flex items-center justify-center hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] transition-transform hover:scale-110 ${
                                          msg.reactions?.[currentUser.uid] === emoji
                                            ? 'bg-[#EAF2FF] dark:bg-[#16243F]'
                                            : ''
                                        }`}
                                      >
                                        {emoji}
                                      </button>
                                    ))}
                                  </div>
                                  <div className="flex items-center gap-1 flex-wrap border-t border-slate-100 dark:border-[#1E3156] pt-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActionMenuMessageId(null);
                                        setEditingMessage(null);
                                        setReplyingTo(msg);
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F]"
                                    >
                                      <CornerUpLeft className="w-3 h-3" />
                                      উত্তর
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActionMenuMessageId(null);
                                        setForwardingMessage(msg);
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F]"
                                    >
                                      <Forward className="w-3 h-3" />
                                      ফরওয়ার্ড
                                    </button>
                                    {activeConversation && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActionMenuMessageId(null);
                                          const isCurrentlyPinned =
                                            activeConversation.pinnedMessageId === msg.messageId;
                                          void togglePinMessage(
                                            activeConversation.conversationId,
                                            isCurrentlyPinned ? null : msg,
                                            currentUser.uid
                                          );
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F]"
                                      >
                                        <Pin className="w-3 h-3" />
                                        {activeConversation.pinnedMessageId === msg.messageId
                                          ? 'আনপিন'
                                          : 'পিন'}
                                      </button>
                                    )}
                                    {isMine && msg.text && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setActionMenuMessageId(null);
                                          setReplyingTo(null);
                                          setEditingMessage(msg);
                                          setMessageText(msg.text);
                                        }}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#397BDB] dark:text-[#8AB9FF] hover:bg-[#EAF2FF] dark:hover:bg-[#16243F]"
                                      >
                                        <Edit3 className="w-3 h-3" />
                                        এডিট
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActionMenuMessageId(null);
                                        setDeleteDialogMessage(msg);
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      মুছুন
                                    </button>
                                  </div>
                                </div>
                              )}

                              <div
                                className={`flex items-center gap-1.5 ${
                                  isMine ? 'flex-row' : 'flex-row-reverse'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActionMenuMessageId((prev) =>
                                      prev === msg.messageId ? null : msg.messageId
                                    );
                                  }}
                                  aria-label="মেসেজ অপশন"
                                  className={`p-1.5 rounded-lg text-slate-400 hover:text-[#397BDB] dark:hover:text-[#8AB9FF] hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] transition-all ${
                                    isMenuOpen
                                      ? 'opacity-100 text-[#397BDB] dark:text-[#8AB9FF] bg-[#EAF2FF] dark:bg-[#16243F]'
                                      : 'opacity-40 sm:opacity-0 group-hover:opacity-100 focus:opacity-100'
                                  }`}
                                >
                                  <Smile className="w-3.5 h-3.5" />
                                </button>

                                <div
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setActionMenuMessageId((prev) =>
                                      prev === msg.messageId ? null : msg.messageId
                                    );
                                  }}
                                  className={`rounded-2xl overflow-hidden shadow-2xs cursor-pointer ${
                                    isMine
                                      ? 'bg-gradient-to-br from-[#101D35] to-[#397BDB] text-white rounded-br-sm shadow-xs'
                                      : 'bg-white dark:bg-[#16243F] border border-slate-200/80 dark:border-[#243758] text-[#101D35] dark:text-slate-100 rounded-bl-sm'
                                  } ${isSearchMatch ? 'ring-2 ring-amber-400' : ''}`}
                                >
                                  {/* Forwarded Tag */}
                                  {msg.forwardedFrom && (
                                    <div
                                      className={`px-3 pt-1.5 text-[10px] flex items-center gap-1 ${
                                        isMine ? 'text-[#EAF2FF]/85' : 'text-slate-500 dark:text-slate-400'
                                      }`}
                                    >
                                      <Forward className="w-3 h-3" />
                                      <span>ফরওয়ার্ডকৃত · {msg.forwardedFrom}</span>
                                    </div>
                                  )}

                                  {/* Quoted Reply Inset */}
                                  {msg.replyTo && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        scrollToMessage(msg.replyTo!.messageId);
                                      }}
                                      className={`w-[calc(100%-12px)] mx-1.5 mt-1.5 text-left px-2.5 py-1.5 rounded-xl text-[11px] block ${
                                        isMine
                                          ? 'bg-white/15 text-[#EAF2FF]'
                                          : 'bg-[#EAF2FF] dark:bg-[#0F1A2E] text-[#101D35] dark:text-slate-200'
                                      }`}
                                    >
                                      <p className="font-bold truncate">{msg.replyTo.senderName}</p>
                                      <p className="truncate opacity-90">{msg.replyTo.preview}</p>
                                    </button>
                                  )}

                                  {/* Video */}
                                  {msg.videoURL && (
                                    <div onClick={(e) => e.stopPropagation()}>
                                      <VideoPlayer
                                        src={msg.videoURL}
                                        poster={msg.videoThumbURL}
                                        variant="chat"
                                      />
                                    </div>
                                  )}

                                  {/* Image */}
                                  {msg.imageURL && !msg.videoURL && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setLightboxImage(msg.imageURL);
                                      }}
                                      className="block w-full text-left"
                                    >
                                      <ResilientImage
                                        src={msg.imageURL}
                                        alt="চ্যাটের ছবি"
                                        className="w-full max-w-[260px] max-h-64 object-cover"
                                      />
                                    </button>
                                  )}

                                  {/* Voice Message */}
                                  {msg.audioURL && (
                                    <div
                                      onClick={(e) => e.stopPropagation()}
                                      className="px-3 py-2 flex items-center gap-2 min-w-0 w-[min(235px,64vw)] max-w-full"
                                    >
                                      <Mic
                                        className={`w-4 h-4 shrink-0 ${
                                          isMine ? 'text-[#EAF2FF]' : 'text-[#397BDB] dark:text-[#8AB9FF]'
                                        }`}
                                      />
                                      <audio
                                        controls
                                        preload="metadata"
                                        src={msg.audioURL}
                                        className="h-8 flex-1 min-w-0 max-w-full"
                                      />
                                        {typeof msg.audioDuration === 'number' && (
                                          <span
                                            className={`text-[10px] font-semibold tabular-nums shrink-0 ${
                                              isMine ? 'text-[#EAF2FF]' : 'text-slate-600 dark:text-slate-300'
                                            }`}
                                          >
                                            {formatDuration(msg.audioDuration, lang)}
                                          </span>
                                        )}
                                      </div>
                                    )}

                                  {/* Document Attachment */}
                                  {msg.fileURL && (
                                    <a
                                      href={msg.fileURL}
                                      download={msg.fileName || 'document'}
                                      onClick={(e) => e.stopPropagation()}
                                      className={`px-3 py-2.5 flex items-center gap-2.5 transition-colors ${
                                        isMine
                                          ? 'hover:bg-white/10 text-white'
                                          : 'hover:bg-[#EAF2FF] dark:hover:bg-[#1E3156] text-[#101D35] dark:text-slate-100'
                                      }`}
                                    >
                                      <div
                                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                          isMine
                                            ? 'bg-white/20 text-white'
                                            : 'bg-[#EAF2FF] dark:bg-[#0F1A2E] text-[#397BDB] dark:text-[#8AB9FF]'
                                        }`}
                                      >
                                        <FileText className="w-4 h-4" />
                                      </div>
                                      <div className="min-w-0 flex-1 max-w-[170px]">
                                        <p className="text-xs font-bold truncate">
                                          {msg.fileName || t('ডকুমেন্ট ফাইল', 'Document')}
                                        </p>
                                        <p
                                          className={`text-[10px] ${
                                            isMine ? 'text-[#EAF2FF]/85' : 'text-slate-500 dark:text-slate-400'
                                          }`}
                                        >
                                          {msg.fileSize ? formatFileSize(msg.fileSize, lang) : t('ডাউনলোড', 'Download')}
                                        </p>
                                      </div>
                                      <Download className="w-4 h-4 shrink-0 opacity-85" />
                                    </a>
                                  )}

                                  {/* Text */}
                                  {msg.text && (
                                    <p className="px-3.5 py-2 text-sm leading-relaxed whitespace-pre-wrap break-words">
                                      {msg.text}
                                    </p>
                                  )}
                                </div>
                              </div>

                              {/* Reaction Chips */}
                              {reactionCounts.size > 0 && (
                                <div className="flex items-center gap-1 flex-wrap mt-1 px-1">
                                  {Array.from(reactionCounts.entries()).map(([emoji, info]) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() =>
                                        void toggleMessageReaction(msg, currentUser.uid, emoji)
                                      }
                                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[11px] border shadow-2xs ${
                                        info.byMe
                                          ? 'bg-[#EAF2FF] dark:bg-[#16243F] border-[#397BDB]/40 text-[#101D35] dark:text-[#8AB9FF] font-bold'
                                          : 'bg-white dark:bg-[#0F1A2E] border-slate-200 dark:border-[#243758] text-slate-700 dark:text-slate-200'
                                      }`}
                                    >
                                      <span>{emoji}</span>
                                      {info.count > 1 && (
                                        <span className="tabular-nums text-[10px]">
                                          {num(info.count)}
                                        </span>
                                      )}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </>
                          )}

                          {/* Timestamp, Edited badge & Sent/Delivered/Seen Ticks */}
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400 px-1">
                            <span>{msgTime(msg.createdAt)}</span>
                            {msg.isEdited && !msg.deletedForEveryone && (
                              <span className="text-[10px] text-slate-400">
                                · {t('সম্পাদিত', 'Edited')}
                              </span>
                            )}
                            {isMine && !msg.deletedForEveryone && (
                              <span
                                className="inline-flex items-center"
                                title={
                                  isSeen
                                    ? 'দেখা হয়েছে (Seen)'
                                    : isDelivered
                                    ? 'পৌঁছেছে (Delivered)'
                                    : 'পাঠানো হয়েছে (Sent)'
                                }
                              >
                                {isSeen ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-[#397BDB] dark:text-[#8AB9FF]" />
                                ) : isDelivered ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-slate-400" />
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
                        <div className="rounded-2xl rounded-br-sm overflow-hidden shadow-xs bg-gradient-to-br from-[#101D35] to-[#397BDB] text-white w-[min(250px,64vw)] sm:w-[270px] max-w-full">
                          <div className="relative bg-[#081020] min-h-[120px] flex items-center justify-center">
                            {item.mediaType === 'image' && item.previewUrl && (
                              <img
                                src={item.previewUrl}
                                alt={t('ছবি আপলোড প্রিভিউ', 'Image upload preview')}
                                className="w-full max-h-56 object-cover opacity-80"
                              />
                            )}
                            {item.mediaType === 'video' && item.previewUrl && (
                              <video
                                src={item.previewUrl}
                                muted
                                playsInline
                                className="w-full max-h-56 object-cover opacity-70"
                              />
                            )}
                            {item.mediaType === 'audio' && (
                              <div className="w-full py-9 px-4 flex items-center justify-center gap-2 text-[#EAF2FF]">
                                <Mic className="w-5 h-5" />
                                <span className="text-xs font-semibold">
                                  {t('ভয়েস মেসেজ', 'Voice note')}{' '}
                                  {item.audioDuration ? `(${formatDuration(item.audioDuration, lang)})` : ''}
                                </span>
                              </div>
                            )}
                            <div className="absolute inset-0 bg-[#081020]/60 flex flex-col items-center justify-center px-4 text-center">
                              {item.status === 'uploading' ? (
                                <>
                                  <span className="text-xs font-bold text-white tabular-nums">
                                    {t('আপলোড হচ্ছে...', 'Uploading...')} {num(item.progress)}%
                                  </span>
                                  <div className="w-full h-1.5 bg-white/25 rounded-full mt-2 overflow-hidden">
                                    <div
                                      className="h-full bg-white transition-all duration-150"
                                      style={{ width: `${Math.max(4, item.progress)}%` }}
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleDismissPending(item)}
                                    className="mt-2.5 px-3 py-1 rounded-lg bg-[#101D35]/85 hover:bg-[#101D35] text-white text-[11px] font-semibold"
                                  >
                                    {t('বাতিল করুন', 'Cancel')}
                                  </button>
                                </>
                              ) : (
                                <div className="space-y-2">
                                  <p className="text-xs font-semibold text-red-100">
                                    {t('আপলোড ব্যর্থ হয়েছে', 'Upload failed')}
                                  </p>
                                  <div className="flex items-center justify-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleRetryPending(item)}
                                      className="inline-flex items-center gap-1 px-3 min-h-[34px] rounded-lg bg-white text-[#101D35] text-xs font-bold hover:bg-[#EAF2FF]"
                                    >
                                      <RotateCcw className="w-3.5 h-3.5" />
                                      {t('আবার চেষ্টা', 'Retry')}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDismissPending(item)}
                                      aria-label={t('বাতিল করুন', 'Cancel')}
                                      className="min-w-[34px] min-h-[34px] rounded-lg bg-[#101D35]/85 text-white flex items-center justify-center"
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
                        <span className="mt-1 text-[11px] px-1 text-slate-500 dark:text-slate-400">
                          {item.status === 'failed'
                            ? item.errorMessage || t('পাঠানো যায়নি', 'Failed')
                            : t('পাঠানো হচ্ছে...', 'Sending...')}
                        </span>
                      </div>
                    </div>
                  ))}
                </>
              )}

              {/* Real-time Messenger 3-dot Typing Indicator Bubble */}
              {activeTypingUsers.length > 0 && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-end gap-2 justify-start rfc-card-enter"
                >
                  <Avatar
                    src={activeTypingUsers[0].photoURL}
                    name={activeTypingUsers[0].name}
                    size="sm"
                  />
                  <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-sm bg-white dark:bg-[#16243F] border border-[#397BDB]/20 dark:border-[#243758] shadow-xs flex items-center gap-2.5">
                    <span className="flex items-center gap-1" aria-hidden="true">
                      <span className="brothers-typing-dot bg-[#397BDB] dark:bg-[#8AB9FF]" />
                      <span className="brothers-typing-dot bg-[#397BDB] dark:bg-[#8AB9FF]" />
                      <span className="brothers-typing-dot bg-[#397BDB] dark:bg-[#8AB9FF]" />
                    </span>
                    <span className="text-[11px] font-semibold text-[#397BDB] dark:text-[#8AB9FF]">
                      {isGroupTarget
                        ? `${activeTypingUsers[0].name} · ${t('লিখছেন...', 'Typing...')}`
                        : t('লিখছেন...', 'Typing...')}
                    </span>
                  </div>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Reply / Edit Strip */}
            {(replyingTo || editingMessage) && (
              <div className="px-3 py-2 bg-[#EAF2FF] dark:bg-[#16243F] border-t border-[#397BDB]/25 dark:border-[#243758] flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0 flex items-center gap-2">
                  <span className="w-1.5 h-7 rounded-full bg-[#397BDB] shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold text-[#397BDB] dark:text-[#8AB9FF]">
                      {editingMessage
                        ? 'মেসেজ এডিট করছেন'
                        : `উত্তর দিচ্ছেন: ${
                            replyingTo!.senderId === currentUser.uid
                              ? 'নিজেকে'
                              : allUsersMap.get(replyingTo!.senderId)?.displayName || 'সদস্য'
                          }`}
                    </p>
                    <p className="text-xs text-[#101D35] dark:text-slate-200 truncate">
                      {editingMessage
                        ? editingMessage.text
                        : buildMessagePreview(replyingTo!)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setReplyingTo(null);
                    if (editingMessage) {
                      setEditingMessage(null);
                      setMessageText('');
                    }
                  }}
                  aria-label="বাতিল"
                  className="p-1.5 rounded-lg text-slate-500 dark:text-slate-300 hover:bg-blue-100 dark:hover:bg-[#1E3156] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Upload Success Confirmation Strip */}
            {uploadSuccessMsg && (
              <div className="px-3 py-2 border-t border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center justify-between gap-2 shrink-0">
                <span className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="truncate">{uploadSuccessMsg}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setUploadSuccessMsg('')}
                  aria-label="বন্ধ করুন"
                  className="p-1 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Selected Media (Photo / Video / Recorded Voice) Preview & Error Strip */}
            {(imagePreview || videoPreview || recordedAudioUrl || errorMsg) && (
              <div className="px-3 py-2.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 shrink-0">
                {imagePreview && (
                  <div className="relative inline-block">
                    <img
                      src={imagePreview}
                      alt={t('পাঠানোর ছবির প্রিভিউ', 'Image preview')}
                      className="h-20 w-20 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                    />
                    <button
                      type="button"
                      onClick={() => clearSelectedMedia()}
                      aria-label={t('ছবি বাদ দিন', 'Remove photo')}
                      className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-xs"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {videoPreview && videoFile && (
                  <div className="flex items-center gap-3 p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <video
                      src={videoPreview}
                      muted
                      playsInline
                      className="h-16 w-24 object-cover rounded-lg bg-black shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        {videoFile.name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatFileSize(videoFile.size, lang)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => clearSelectedMedia()}
                      aria-label={t('ভিডিও বাদ দিন', 'Remove video')}
                      className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {recordedAudioUrl && (
                  <div className="flex items-center gap-2.5 p-2 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800">
                    <Mic className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <audio controls src={recordedAudioUrl} className="h-8 flex-1 min-w-0" />
                    <span className="text-[11px] font-bold text-blue-700 dark:text-blue-300 tabular-nums shrink-0">
                      {formatDuration(recordedDuration, lang)}
                    </span>
                    <button
                      type="button"
                      onClick={discardRecordedVoice}
                      aria-label={t('ভয়েস মেসেজ বাদ দিন', 'Discard voice note')}
                      className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-red-100 dark:hover:bg-red-950 text-red-600 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {errorMsg && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{errorMsg}</p>}
              </div>
            )}

            {/* Emoji Quick Picker */}
            {showEmojiPicker && !isBlocked && (
              <div className="px-3 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setMessageText((prev) => prev + emoji)}
                    className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-white dark:hover:bg-slate-700 text-lg flex items-center justify-center transition-colors shrink-0"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            {/* Microphone Permission Recovery Strip (Real Android/Browser Permissions) */}
            {micPermissionIssue && (
              <div className="px-3 py-2.5 border-t border-amber-200 dark:border-amber-900/70 bg-amber-50/90 dark:bg-amber-950/35 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <Mic className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      {micPermissionIssue === 'no_device'
                        ? t('কোনো মাইক্রোফোন পাওয়া যায়নি', 'No microphone detected')
                        : micPermissionIssue === 'in_use'
                        ? t('মাইক্রোফোন অন্য অ্যাপে ব্যস্ত', 'Microphone is busy')
                        : micPermissionIssue === 'webview_no_bridge'
                        ? t('অ্যান্ড্রয়েড অ্যাপ মাইক্রোফোন অনুমতি সাপোর্ট নেই', 'Android APK microphone permission required')
                        : micPermissionIssue === 'unsupported'
                        ? t('ভয়েস রেকর্ডিং সমর্থিত নয়', 'Voice recording unavailable')
                        : t('মাইক্রোফোন অনুমতি প্রয়োজন', 'Microphone permission required')}
                    </p>
                    <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 leading-snug">
                      {micPermissionIssue === 'webview_no_bridge'
                        ? t(
                            'এই APK WebView-তে নেটিভ RECORD_AUDIO এবং WebChromeClient অনুমতি হ্যান্ডলার যুক্ত নেই। অফিসিয়াল BROTHERS Android Wrapper দিয়ে APK বিল্ড করুন অথবা Chrome ব্রাউজারে ব্যবহার করুন।',
                            'This APK WebView wrapper lacks native RECORD_AUDIO & WebChromeClient permission handling. Build with the official BROTHERS Android Wrapper or open in Chrome.'
                          )
                        : micPermissionIssue === 'permanently_denied'
                        ? getMediaRuntimeEnvironment() === 'android-native-bridge'
                          ? t(
                              'অ্যাপ সেটিংস থেকে Microphone অনুমতি চালু করে Retry চাপুন।',
                              'Enable Microphone in App Settings, then tap Retry.'
                            )
                          : t(
                              'ব্রাউজার সাইট সেটিংস থেকে Microphone Allow করে Retry চাপুন।',
                              'Allow Microphone in browser site settings, then tap Retry.'
                            )
                        : micPermissionIssue === 'no_device'
                        ? t('ডিভাইসে সক্রিয় মাইক্রোফোন যুক্ত করে Retry চাপুন।', 'Connect a microphone and tap Retry.')
                        : micPermissionIssue === 'in_use'
                        ? t('মাইক্রোফোন ব্যবহারকারী অন্য অ্যাপ বন্ধ করে Retry চাপুন।', 'Close other apps using the mic and tap Retry.')
                        : getMediaRuntimeEnvironment() === 'android-native-bridge'
                        ? t(
                            'ভয়েস মেসেজ রেকর্ড করতে অ্যান্ড্রয়েডের আসল Microphone অনুমতি Allow করুন।',
                            'Allow Android Microphone permission to record voice notes.'
                          )
                        : t(
                            'ভয়েস মেসেজ রেকর্ড করতে আসল মাইক্রোফোন অনুমতি Allow করুন।',
                            'Allow genuine microphone permission to record voice notes.'
                          )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {canOpenNativeAppSettings() &&
                    (micPermissionIssue === 'denied' ||
                      micPermissionIssue === 'permanently_denied') && (
                      <button
                        type="button"
                        onClick={() => openAppSettingsForMedia()}
                        className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 text-[11px] font-semibold"
                      >
                        <Settings className="w-3.5 h-3.5" />
                        {t('অ্যাপ সেটিংস', 'App Settings')}
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => void startVoiceRecording()}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[34px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {t('আবার চেষ্টা', 'Retry')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMicPermissionIssue(null)}
                    aria-label={t('বন্ধ করুন', 'Dismiss')}
                    className="min-w-[30px] min-h-[30px] rounded-lg text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Blocked State Banner OR Voice Recording Bar OR Bottom Input Bar */}
            {isBlocked ? (
              <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {blockedByMe
                    ? t(`আপনি ${headerTitle}-কে ব্লক করেছেন।`, `You blocked ${headerTitle}.`)
                    : t('এই চ্যাটে মেসেজ পাঠানো আপাতত বন্ধ রয়েছে।', 'Messaging is unavailable in this chat.')}
                </p>
                {blockedByMe && activeFriend && (
                  <button
                    type="button"
                    onClick={() =>
                      void toggleBlockUserInConversation(
                        currentUser.uid,
                        activeFriend.uid,
                        activeConversation,
                        false
                      )
                    }
                    className="px-3.5 min-h-[36px] rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shrink-0"
                  >
                    {t('আনব্লক করুন', 'Unblock')}
                  </button>
                )}
              </div>
            ) : isRecordingVoice ? (
              <div className="p-2.5 sm:p-3 border-t border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-3 h-3 rounded-full bg-red-600 animate-pulse shrink-0" />
                  <span className="text-xs sm:text-sm font-bold text-red-700 dark:text-red-300 tabular-nums">
                    {t('ভয়েস রেকর্ড হচ্ছে...', 'Recording...')} {formatDuration(recordingSeconds, lang)}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={cancelVoiceRecording}
                    className="px-3 min-h-[38px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    {t('বাতিল', 'Cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={stopVoiceRecording}
                    className="inline-flex items-center gap-1.5 px-3.5 min-h-[38px] rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold"
                  >
                    <Square className="w-3.5 h-3.5 fill-white" />
                    <span>{t('থামান ও দেখুন', 'Stop & Preview')}</span>
                  </button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSend}
                className="px-2 py-2 sm:p-3 border-t border-slate-200/80 dark:border-[#1E3156] bg-white dark:bg-[#0F1A2E] flex items-center gap-0.5 sm:gap-1.5 shrink-0"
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

                {!editingMessage && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setShowEmojiPicker(false);
                        photoInputRef.current?.click();
                      }}
                      aria-label={t('ছবি সংযুক্ত করুন', 'Attach photo')}
                      className="min-w-[34px] sm:min-w-[38px] min-h-[40px] rounded-xl text-[#397BDB] dark:text-[#8AB9FF] hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] flex items-center justify-center transition-colors shrink-0"
                    >
                      <ImagePlus className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowEmojiPicker(false);
                        setCameraModalOpen(true);
                      }}
                      aria-label={t('ক্যামেরা খুলুন', 'Open camera')}
                      className="min-w-[34px] sm:min-w-[38px] min-h-[40px] rounded-xl text-[#397BDB] dark:text-[#8AB9FF] hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] flex items-center justify-center transition-colors shrink-0"
                    >
                      <Camera className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowEmojiPicker(false);
                        videoInputRef.current?.click();
                      }}
                      aria-label={t('ভিডিও সংযুক্ত করুন', 'Attach video')}
                      className="min-w-[34px] sm:min-w-[38px] min-h-[40px] rounded-xl text-[#101D35] dark:text-[#8AB9FF] hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] flex items-center justify-center transition-colors shrink-0"
                    >
                      <Film className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void startVoiceRecording()}
                      aria-label={t('ভয়েস মেসেজ রেকর্ড করুন', 'Record voice message')}
                      className="min-w-[34px] sm:min-w-[38px] min-h-[40px] rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center transition-colors shrink-0"
                    >
                      <Mic className="w-5 h-5" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setShowEmojiPicker((prev) => !prev)}
                  aria-label={t('ইমোজি যোগ করুন', 'Add emoji')}
                  className={`min-w-[34px] sm:min-w-[38px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                    showEmojiPicker
                      ? 'bg-[#EAF2FF] dark:bg-[#16243F] text-[#397BDB] dark:text-[#8AB9FF]'
                      : 'text-slate-500 dark:text-slate-400 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F]'
                  }`}
                >
                  <Smile className="w-5 h-5" />
                </button>

                <input
                  type="text"
                  value={messageText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setMessageText(val);
                    if (!activeConversationId || editingMessage) return;
                    if (typingStopTimerRef.current) {
                      window.clearTimeout(typingStopTimerRef.current);
                      typingStopTimerRef.current = null;
                    }
                    const hasText = val.trim().length > 0;
                    void setTypingStatus(
                      activeConversationId,
                      currentUser.uid,
                      hasText,
                      activeParticipantsList
                    );
                    if (hasText) {
                      typingStopTimerRef.current = window.setTimeout(() => {
                        typingStopTimerRef.current = null;
                        void setTypingStatus(
                          activeConversationId,
                          currentUser.uid,
                          false,
                          activeParticipantsList
                        );
                      }, 2400);
                    }
                  }}
                  onBlur={() => {
                    if (typingStopTimerRef.current) {
                      window.clearTimeout(typingStopTimerRef.current);
                      typingStopTimerRef.current = null;
                    }
                    if (activeConversationId) {
                      void setTypingStatus(
                        activeConversationId,
                        currentUser.uid,
                        false,
                        activeParticipantsList
                      );
                    }
                  }}
                  maxLength={2000}
                  placeholder={
                    editingMessage
                      ? t('নতুন মেসেজ লিখুন...', 'Edit message...')
                      : t('মেসেজ লিখুন...', 'Type a message...')
                  }
                  className="flex-1 min-w-0 min-h-[44px] px-4 bg-[#EAF2FF]/55 dark:bg-[#16243F] border border-transparent rounded-full text-sm text-[#101D35] dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB] transition-colors"
                />

                <button
                  type="submit"
                  disabled={
                    sending ||
                    (!messageText.trim() && !imageFile && !videoFile && !recordedAudioBlob)
                  }
                  aria-label={
                    editingMessage ? t('পরিবর্তন সংরক্ষণ করুন', 'Save edit') : t('মেসেজ পাঠান', 'Send message')
                  }
                  className="min-w-[44px] min-h-[44px] rounded-full bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 disabled:opacity-50 text-white flex items-center justify-center transition-all shrink-0 shadow-xs active:scale-[0.97]"
                >
                  {editingMessage ? <Check className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                </button>
              </form>
            )}
          </>
        )}

        {/* Delete Message Choice Modal (Delete for me vs Delete for everyone) */}
        {deleteDialogMessage && (
          <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xs w-full p-5 shadow-xl space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">মেসেজ মুছুন</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                আপনি কি মেসেজটি শুধু নিজের চ্যাট থেকে মুছতে চান, নাকি সবার কাছ থেকে মুছে ফেলতে চান?
              </p>
              <div className="space-y-2 pt-1">
                {deleteDialogMessage.senderId === currentUser.uid &&
                  !deleteDialogMessage.deletedForEveryone && (
                    <button
                      type="button"
                      onClick={async () => {
                        const target = deleteDialogMessage;
                        setDeleteDialogMessage(null);
                        const remaining = activeMessages.filter(
                          (m) => m.messageId !== target.messageId
                        );
                        try {
                          await deleteMessageForEveryone(target, activeConversation, remaining);
                        } catch (err) {
                          setErrorMsg(
                            err instanceof Error && err.message
                              ? err.message
                              : t('সবার কাছ থেকে মেসেজ মুছে ফেলা যায়নি।', 'Could not delete message for everyone.')
                          );
                        }
                      }}
                      className="w-full min-h-[42px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                    >
                      সবার কাছ থেকে মুছুন (Delete for Everyone)
                    </button>
                  )}
                <button
                  type="button"
                  onClick={async () => {
                    const target = deleteDialogMessage;
                    setDeleteDialogMessage(null);
                    try {
                      await deleteMessageForMe(target, currentUser.uid);
                    } catch (err) {
                      setErrorMsg(
                        err instanceof Error && err.message
                          ? err.message
                          : t('মেসেজ মুছে ফেলা যায়নি।', 'Could not delete message.')
                      );
                    }
                  }}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold"
                >
                  শুধু আমার থেকে মুছুন (Delete for Me)
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteDialogMessage(null)}
                  className="w-full min-h-[38px] rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
                >
                  বাতিল
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Forward Message Modal */}
        {forwardingMessage && (
          <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 shadow-xl space-y-3 max-h-[80vh] flex flex-col">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">মেসেজ ফরওয়ার্ড করুন</h3>
                <button
                  type="button"
                  onClick={() => setForwardingMessage(null)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-300 truncate bg-slate-50 dark:bg-slate-800 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700">
                {buildMessagePreview(forwardingMessage)}
              </p>
              <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 flex-1">
                {conversations
                  .filter((c) => c.type === 'group')
                  .map((grp) => (
                    <div
                      key={grp.conversationId}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 flex items-center justify-center shrink-0">
                          <Users className="w-4 h-4" />
                        </div>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                          {grp.groupName || 'গ্রুপ চ্যাট'}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={forwardBusyId === grp.conversationId}
                        onClick={() => void handleForwardToTarget(grp.conversationId)}
                        className="px-3 min-h-[34px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0"
                      >
                        পাঠান
                      </button>
                    </div>
                  ))}
                {acceptedFriends.map((friend) => (
                  <div key={friend.uid} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Avatar src={friend.photoURL} name={friend.displayName} size="sm" />
                      <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {friend.displayName}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={forwardBusyId === friend.uid}
                      onClick={() => void handleForwardToTarget(friend.uid)}
                      className="px-3 min-h-[34px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold shrink-0"
                    >
                      পাঠান
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Group Info & Management Modal */}
        {showGroupInfoModal && isGroupTarget && activeConversation && (
          <div className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4 max-h-[85vh] flex flex-col">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">গ্রুপের তথ্য ও সদস্য</h3>
                <button
                  type="button"
                  onClick={() => setShowGroupInfoModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {groupModalError && (
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs">
                  {groupModalError}
                </div>
              )}

              {activeConversation.adminIds?.includes(currentUser.uid) && (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={editingGroupName}
                    onChange={(e) => setEditingGroupName(e.target.value)}
                    maxLength={60}
                    placeholder="গ্রুপের নাম"
                    className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    disabled={groupActionBusy || !editingGroupName.trim()}
                    onClick={async () => {
                      setGroupModalError('');
                      setGroupActionBusy(true);
                      try {
                        await updateGroupConversation({
                          conversation: activeConversation,
                          currentUserId: currentUser.uid,
                          groupName: editingGroupName,
                          systemNotice: `${currentUser.displayName} গ্রুপের নাম পরিবর্তন করেছেন`,
                        });
                      } catch (err) {
                        setGroupModalError(
                          err instanceof Error && err.message
                            ? err.message
                            : t('গ্রুপের নাম পরিবর্তন করা যায়নি।', 'Could not update group name.')
                        );
                      } finally {
                        setGroupActionBusy(false);
                      }
                    }}
                    className="px-3.5 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold"
                  >
                    নাম সেভ
                  </button>
                </div>
              )}

              <div className="overflow-y-auto flex-1 space-y-3">
                <div>
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">
                    {t('বর্তমান সদস্য', 'Current Members')} ({num(activeConversation.participants.length)})
                  </p>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-100 dark:border-slate-800 rounded-xl overflow-hidden">
                    {activeConversation.participants.map((uid) => {
                      const member = allUsersMap.get(uid);
                      const isAdmin = activeConversation.adminIds?.includes(uid);
                      const canRemove =
                        activeConversation.adminIds?.includes(currentUser.uid) &&
                        uid !== currentUser.uid &&
                        activeConversation.participants.length > 2;
                      return (
                        <div
                          key={uid}
                          className="p-2.5 flex items-center justify-between gap-2 bg-white dark:bg-slate-900"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setShowGroupInfoModal(false);
                              onSelectUserProfile(uid);
                            }}
                            className="flex items-center gap-2.5 min-w-0 text-left flex-1"
                          >
                            <Avatar
                              src={member?.photoURL || ''}
                              name={member?.displayName || 'সদস্য'}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                                {member?.displayName || 'সদস্য'}{' '}
                                {uid === currentUser.uid ? '(আপনি)' : ''}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                {isAdmin ? 'গ্রুপ অ্যাডমিন' : 'সদস্য'}
                              </p>
                            </div>
                          </button>
                          {canRemove && (
                            <button
                              type="button"
                              disabled={groupActionBusy}
                              onClick={async () => {
                                setGroupModalError('');
                                setGroupActionBusy(true);
                                try {
                                  await updateGroupConversation({
                                    conversation: activeConversation,
                                    currentUserId: currentUser.uid,
                                    memberIds: activeConversation.participants.filter(
                                      (id) => id !== uid
                                    ),
                                    systemNotice: `${member?.displayName || 'একজন সদস্য'}-কে গ্রুপ থেকে সরানো হয়েছে`,
                                  });
                                } catch (err) {
                                  setGroupModalError(
                                    err instanceof Error && err.message
                                      ? err.message
                                      : t('সদস্য সরানো যায়নি।', 'Could not remove member.')
                                  );
                                } finally {
                                  setGroupActionBusy(false);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-300 text-[11px] font-semibold"
                            >
                              সরান
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Add more friends (Admins only) */}
                {activeConversation.adminIds?.includes(currentUser.uid) && (
                  <div>
                    <p className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">বন্ধু যোগ করুন</p>
                    <div className="space-y-1.5">
                      {acceptedFriends
                        .filter((f) => !activeConversation.participants.includes(f.uid))
                        .map((friend) => (
                          <div
                            key={friend.uid}
                            className="p-2 rounded-xl border border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <Avatar src={friend.photoURL} name={friend.displayName} size="sm" />
                              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                                {friend.displayName}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={groupActionBusy}
                              onClick={async () => {
                                setGroupModalError('');
                                setGroupActionBusy(true);
                                try {
                                  await updateGroupConversation({
                                    conversation: activeConversation,
                                    currentUserId: currentUser.uid,
                                    memberIds: [...activeConversation.participants, friend.uid],
                                    systemNotice: `${friend.displayName}-কে গ্রুপে যুক্ত করা হয়েছে`,
                                  });
                                } catch (err) {
                                  setGroupModalError(
                                    err instanceof Error && err.message
                                      ? err.message
                                      : t('বন্ধু যোগ করা যায়নি।', 'Could not add friend.')
                                  );
                                } finally {
                                  setGroupActionBusy(false);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[11px] font-semibold"
                            >
                              + যোগ করুন
                            </button>
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              {activeConversation.participants.length >= 3 && (
                <button
                  type="button"
                  disabled={groupActionBusy}
                  onClick={async () => {
                    setGroupModalError('');
                    setGroupActionBusy(true);
                    try {
                      await leaveGroupConversation(activeConversation, currentUser);
                      setShowGroupInfoModal(false);
                      onSelectFriendChat(null);
                    } catch (err) {
                      setGroupModalError(
                        err instanceof Error && err.message
                          ? err.message
                          : t('গ্রুপ ছেড়ে যাওয়া যায়নি।', 'Could not leave group.')
                      );
                    } finally {
                      setGroupActionBusy(false);
                    }
                  }}
                  className="w-full min-h-[42px] rounded-xl bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-950 text-red-600 dark:text-red-300 text-xs font-bold flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  গ্রুপ ছেড়ে যান
                </button>
              )}
            </div>
          </div>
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
              className="absolute top-[calc(16px+env(safe-area-inset-top,0px))] right-4 min-w-[44px] min-h-[44px] rounded-full bg-white/15 text-white flex items-center justify-center"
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
        {/* Real Camera Capture Modal */}
        <CameraCaptureModal
          isOpen={cameraModalOpen}
          onClose={() => setCameraModalOpen(false)}
          onCaptureFile={attachImageFile}
        />
      </div>
    );
  }

  // --- Messenger Inbox View ---
  const totalUnread = activeInboxItems.reduce(
    (sum, item) => sum + (item.conv.unreadCounts?.[currentUser.uid] ?? 0),
    0
  );

  const renderConversationRow = ({
    conv,
    friend,
    archived,
  }: {
    conv: Conversation;
    friend?: UserPublic;
    archived?: boolean;
  }) => {
    const isGroup = conv.type === 'group';
    const targetId = isGroup ? conv.conversationId : friend?.uid || '';
    if (!targetId) return null;

    const unread = conv.unreadCounts?.[currentUser.uid] ?? 0;
    const online = friend ? isUserOnline(friend) : false;
    const isMuted = Boolean(conv.mutedBy?.[currentUser.uid]);
    const isLastMine = conv.lastMessageSenderId === currentUser.uid;
    const isTypingInRow = Boolean(
      conv.typingBy &&
        Object.entries(conv.typingBy).some(
          ([uid, ts]) => uid !== currentUser.uid && typeof ts === 'number' && nowTick - ts < 6500
        )
    );
    const title = isGroup ? conv.groupName || 'গ্রুপ চ্যাট' : friend!.displayName;
    const matchedSnippet = q ? messageMatchesByConv.get(conv.conversationId) : undefined;
    const previewText = isTypingInRow
      ? 'লিখছেন...'
      : matchedSnippet
      ? `পাওয়া গেছে: ${matchedSnippet}`
      : conv.lastMessage
      ? isLastMine
        ? `আপনি: ${conv.lastMessage}`
        : conv.lastMessage
      : 'কথোপকথন শুরু করুন';

    return (
      <div
        key={conv.conversationId}
        className={`flex items-center transition-colors hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F]/80 ${
          unread > 0 && !archived
            ? 'bg-[#EAF2FF]/75 dark:bg-[#16243F]/80'
            : 'bg-transparent'
        }`}
      >
        <button
          type="button"
          onClick={() => handleOpenChat(targetId)}
          className="flex-1 text-left p-4 flex items-center gap-3.5 min-w-0"
        >
          <div className="relative shrink-0">
            {isGroup ? (
              <div className="w-12 h-12 rounded-full bg-[#EAF2FF] dark:bg-[#16243F] text-[#101D35] dark:text-[#8AB9FF] flex items-center justify-center border border-[#397BDB]/25">
                <Users className="w-5 h-5" />
              </div>
            ) : (
              <>
                <Avatar src={friend!.photoURL} name={friend!.displayName} size="lg" />
                {online && (
                  <span
                    aria-label={t('অনলাইন', 'Online')}
                    className="w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white dark:border-[#0F1A2E] absolute bottom-0 right-0"
                  />
                )}
              </>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="text-sm font-bold text-[#101D35] dark:text-white truncate">
                  {title}
                </p>
                {isMuted && <BellOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              </div>
              <span className="text-[11px] text-slate-400 shrink-0">
                {relTime(conv.lastMessageTime || conv.createdAt)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 mt-0.5">
              <p
                className={`text-xs truncate ${
                  isTypingInRow
                    ? 'text-[#397BDB] dark:text-[#8AB9FF] font-semibold'
                    : unread > 0
                    ? 'font-semibold text-[#101D35] dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {previewText}
              </p>
              {unread > 0 && (
                <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#397BDB] text-white text-[11px] font-bold flex items-center justify-center tabular-nums shrink-0">
                  {num(unread)}
                </span>
              )}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            void toggleConversationArchive(conv.conversationId, currentUser.uid, !archived)
          }
          aria-label={archived ? t('আর্কাইভ থেকে ফেরান', 'Unarchive') : t('আর্কাইভ করুন', 'Archive')}
          className="mr-2 p-2 rounded-xl text-slate-400 hover:text-[#397BDB] dark:hover:text-[#8AB9FF] hover:bg-[#EAF2FF] dark:hover:bg-[#16243F] shrink-0"
        >
          {archived ? <ArchiveRestore className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-lg font-extrabold tracking-tight text-[#101D35] dark:text-white">
              {t('মেসেঞ্জার', 'Messages')}
            </h1>
            {totalUnread > 0 && (
              <p className="text-xs font-semibold text-[#397BDB] dark:text-[#8AB9FF] tabular-nums">
                {num(totalUnread)} {t('টি অপঠিত বার্তা', 'unread messages')}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setGroupModalError('');
              setShowCreateGroupModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 text-white text-xs font-semibold shadow-xs transition-all active:scale-[0.98]"
          >
            <Plus className="w-4 h-4" />
            {t('নতুন গ্রুপ', 'New Group')}
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('বন্ধু, গ্রুপ বা মেসেজ খুঁজুন...', 'Search friends, groups, or messages...')}
            className="w-full min-h-[44px] pl-10 pr-4 bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-slate-200/80 dark:border-[#243758] rounded-xl text-sm text-[#101D35] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-[#16243F] focus:border-[#397BDB] focus:ring-2 focus:ring-[#397BDB]/15"
          />
        </div>
      </div>

      {/* Active Conversations List */}
      <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl divide-y divide-slate-100 dark:divide-[#1E3156] overflow-hidden">
        {activeInboxItems.length === 0 && friendsWithoutConversation.length === 0 ? (
          <div className="p-8 text-center">
            <MessageCircle className="w-8 h-8 text-[#397BDB]/40 mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#101D35] dark:text-white">
              {t('এখনও কোনো চ্যাট শুরু হয়নি', 'No chats yet')}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {t(
                'বন্ধুদের তালিকা থেকে অথবা গ্রুপ তৈরি করে মেসেঞ্জারে কথোপকথন শুরু করুন।',
                'Start a conversation with a friend or create a group.'
              )}
            </p>
          </div>
        ) : (
          <>
            {activeInboxItems.map(({ conv, friend }) =>
              renderConversationRow({ conv, friend, archived: false })
            )}

            {/* Accepted friends without a conversation thread yet */}
            {friendsWithoutConversation.map((friend) => {
              const online = isUserOnline(friend);
              return (
                <button
                  key={friend.uid}
                  type="button"
                  onClick={() => handleOpenChat(friend.uid)}
                  className="w-full text-left p-3.5 sm:p-4 flex items-center justify-between gap-2.5 sm:gap-3 hover:bg-[#EAF2FF]/60 dark:hover:bg-[#16243F]/80 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative shrink-0">
                      <Avatar src={friend.photoURL} name={friend.displayName} size="lg" />
                      {online && (
                        <span
                          aria-label={t('অনলাইন', 'Online')}
                          className="w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white dark:border-[#0F1A2E] absolute bottom-0 right-0"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#101D35] dark:text-white truncate">
                        {friend.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {online ? t('এখন সক্রিয়', 'Active now') : t('মেসেজ পাঠাতে ট্যাপ করুন', 'Tap to message')}
                      </p>
                    </div>
                  </div>
                  <span className="px-3 py-1.5 rounded-xl bg-[#EAF2FF] dark:bg-[#16243F] text-[#101D35] dark:text-[#8AB9FF] text-xs font-semibold shrink-0 whitespace-nowrap">
                    {t('চ্যাট করুন', 'Message')}
                  </span>
                </button>
              );
            })}
          </>
        )}
      </div>

      {/* Archived Conversations Drawer */}
      {archivedInboxItems.length > 0 && (
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowArchivedInbox((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-[#101D35] dark:text-slate-200 hover:bg-[#EAF2FF]/50 dark:hover:bg-[#16243F]"
          >
            <span className="flex items-center gap-2">
              <Archive className="w-4 h-4 text-[#397BDB] dark:text-[#8AB9FF]" />
              {t('আর্কাইভ করা চ্যাট', 'Archived Chats')} ({num(archivedInboxItems.length)})
            </span>
            {showArchivedInbox ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>
          {showArchivedInbox && (
            <div className="divide-y divide-slate-100 dark:divide-[#1E3156] border-t border-slate-100 dark:border-[#1E3156]">
              {archivedInboxItems.map(({ conv, friend }) =>
                renderConversationRow({ conv, friend, archived: true })
              )}
            </div>
          )}
        </div>
      )}

      {/* Search matches outside accepted friends */}
      {nonFriendSearchMatches.length > 0 && (
        <div className="brothers-surface border-x-0 sm:border-x rounded-none sm:rounded-3xl p-3.5 sm:p-4 space-y-3">
          <h2 className="text-xs font-bold text-slate-600 dark:text-slate-300 uppercase tracking-wide">
            {t('কমিউনিটির অন্যান্য সদস্য', 'Other Members')}
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-[#1E3156]">
            {nonFriendSearchMatches.map((person) => {
              const { pairId } = getPairId(currentUser.uid, person.uid);
              const rel = friendshipMap.get(pairId);

              return (
                <div key={person.uid} className="py-3 flex items-center justify-between gap-2.5 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectUserProfile(person.uid)}
                    className="flex items-center gap-3 min-w-0 text-left flex-1"
                  >
                    <Avatar src={person.photoURL} name={person.displayName} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#101D35] dark:text-white truncate">
                        {person.displayName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {person.bio || t('BROTHERS সদস্য', 'BROTHERS member')}
                      </p>
                    </div>
                  </button>

                  {!rel && (
                    <button
                      type="button"
                      disabled={friendBusyId === person.uid}
                      onClick={() => handleSendFriendReq(person)}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-[#397BDB] hover:bg-[#2E6BC7] text-white text-xs font-semibold shrink-0"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      বন্ধু যোগ করুন
                    </button>
                  )}

                  {rel?.status === 'pending' && rel.requesterId === currentUser.uid && (
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                      অনুরোধ পাঠানো
                    </span>
                  )}

                  {rel?.status === 'pending' && rel.receiverId === currentUser.uid && (
                    <button
                      type="button"
                      disabled={friendBusyId === rel.id}
                      onClick={() => handleAcceptFriendReq(rel)}
                      className="inline-flex items-center gap-1.5 px-3 min-h-[38px] rounded-xl bg-[#397BDB] hover:bg-[#2E6BC7] text-white text-xs font-semibold shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" />
                      গ্রহণ করুন
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Create Group Chat Modal */}
      {showCreateGroupModal && (
        <div className="fixed inset-0 z-50 bg-[#081020]/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleCreateGroupSubmit}
            className="brothers-surface rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 pb-[calc(20px+env(safe-area-inset-bottom,0px))] shadow-xl space-y-4 max-h-[85dvh] flex flex-col"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#101D35] dark:text-white">
                {t('নতুন গ্রুপ চ্যাট তৈরি করুন', 'Create Group Chat')}
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateGroupModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-[#EAF2FF] dark:hover:bg-[#16243F]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={groupNameDraft}
              onChange={(e) => setGroupNameDraft(e.target.value)}
              maxLength={60}
              required
              placeholder="গ্রুপের নাম লিখুন (যেমন: বন্ধু মহল)"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#EAF2FF]/45 dark:bg-[#16243F] border border-slate-200 dark:border-[#243758] text-sm text-[#101D35] dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#397BDB]"
            />

            <div className="overflow-y-auto flex-1 space-y-1.5 border border-slate-100 dark:border-[#1E3156] rounded-xl p-2">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1 mb-1">
                {t('বন্ধু নির্বাচন করুন', 'Select Friends')} ({num(groupSelectedMemberIds.length)})
              </p>
              {acceptedFriends.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 p-3 text-center">
                  গ্রুপ তৈরি করতে আগে অন্তত ১ জন বন্ধু যুক্ত করুন।
                </p>
              ) : (
                acceptedFriends.map((friend) => {
                  const selected = groupSelectedMemberIds.includes(friend.uid);
                  return (
                    <button
                      key={friend.uid}
                      type="button"
                      onClick={() => {
                        setGroupSelectedMemberIds((prev) =>
                          selected
                            ? prev.filter((id) => id !== friend.uid)
                            : [...prev, friend.uid].slice(0, 29)
                        );
                      }}
                      className={`w-full p-2 rounded-xl flex items-center justify-between gap-2 transition-colors border ${
                        selected
                          ? 'bg-[#EAF2FF] dark:bg-[#16243F] border-[#397BDB]/40'
                          : 'border-transparent hover:bg-slate-50 dark:hover:bg-[#16243F]/60'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar src={friend.photoURL} name={friend.displayName} size="sm" />
                        <span className="text-xs font-bold text-[#101D35] dark:text-slate-100 truncate">
                          {friend.displayName}
                        </span>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-md flex items-center justify-center border ${
                          selected
                            ? 'bg-[#397BDB] border-[#397BDB] text-white'
                            : 'border-slate-300 dark:border-[#344B73] bg-white dark:bg-[#0F1A2E]'
                        }`}
                      >
                        {selected && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {groupModalError && (
              <p className="text-xs text-red-600 dark:text-red-400 font-medium">{groupModalError}</p>
            )}

            <button
              type="submit"
              disabled={groupActionBusy || acceptedFriends.length === 0}
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#101D35] to-[#397BDB] hover:brightness-110 disabled:opacity-50 text-white text-sm font-bold"
            >
              {groupActionBusy ? 'তৈরি হচ্ছে...' : 'গ্রুপ তৈরি করুন'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
