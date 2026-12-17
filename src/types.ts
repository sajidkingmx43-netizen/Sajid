import type { Timestamp } from 'firebase/firestore';

export type NavTab =
  | 'home'
  | 'explore'
  | 'friends'
  | 'reels'
  | 'chat'
  | 'notifications'
  | 'profile'
  | 'settings'
  | 'admin';

export type MediaType = 'text' | 'image' | 'video' | 'audio' | 'document';

export type ReactionType = 'like' | 'love' | 'haha' | 'wow' | 'sad' | 'angry';

export type PostBackgroundStyle =
  | 'none'
  | 'navy-royal'
  | 'ocean-ice'
  | 'sunset-glow'
  | 'emerald-teal'
  | 'crimson-rose'
  | 'royal-gold';

export type AppLanguage = 'bn' | 'en';
export type AppTheme = 'light' | 'dark';
export type AppThemeMode = 'light' | 'dark' | 'auto';

export interface UserPublic {
  uid: string;
  displayName: string;
  bio: string;
  photoURL: string;
  coverURL: string;
  isPublic: boolean;
  privacyMode?: 'public' | 'friends';
  theme?: AppTheme;
  language?: AppLanguage;
  isOnline?: boolean;
  lastSeen?: Timestamp;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  text: string;
  hashtags?: string[];
  imageURL: string;
  videoURL?: string;
  videoThumbURL?: string;
  mediaType?: 'text' | 'image' | 'video';
  backgroundStyle?: PostBackgroundStyle;
  isReel?: boolean;
  visibility: 'public';
  likesCount: number;
  reactions?: Record<string, ReactionType>;
  commentsCount: number;
  sharesCount?: number;
  viewsCount?: number;
  lastCommentId?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PostComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  text: string;
  parentCommentId?: string;
  replyToName?: string;
  createdAt?: Timestamp;
}

export type StoryMediaType = 'image' | 'video' | 'text';

export interface StoryItem {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto: string;
  mediaType: StoryMediaType;
  mediaURL: string;
  videoThumbURL?: string;
  caption: string;
  backgroundStyle?: PostBackgroundStyle;
  visibility: 'public';
  reactions?: Record<string, string>;
  viewsCount: number;
  createdAt?: Timestamp;
  expiresAt?: Timestamp;
}

export interface StoryViewEntry {
  userId: string;
  storyId: string;
  displayName: string;
  photoURL: string;
  viewedAt?: Timestamp;
}

export interface AchievementBadge {
  id: 'active_member' | 'top_creator' | 'popular_member' | 'community_star';
  titleBn: string;
  titleEn: string;
  descriptionBn: string;
  descriptionEn: string;
  earned: boolean;
  progress: number;
  target: number;
  accent: string;
}

export interface Friendship {
  id: string;
  users: [string, string];
  requesterId: string;
  receiverId: string;
  status: 'pending' | 'accepted';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FollowEdge {
  id: string;
  followerId: string;
  followingId: string;
  isPublic?: boolean;
  createdAt?: Timestamp;
}

export interface SafetyReport {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: 'post' | 'video' | 'user';
  targetId: string;
  targetAuthorId?: string;
  reason: string;
  details?: string;
  status: 'open' | 'resolved' | 'dismissed';
  reviewedBy?: string;
  reviewedAt?: Timestamp;
  createdAt?: Timestamp;
}

export type NotificationType =
  | 'like'
  | 'comment'
  | 'friend_request'
  | 'friend_accept'
  | 'follow'
  | 'story_reaction'
  | 'story_view';

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  actorPhoto: string;
  type: NotificationType;
  postId: string;
  message: string;
  read: boolean;
  createdAt?: Timestamp;
}

export interface ReplyPreview {
  messageId: string;
  senderId: string;
  senderName: string;
  preview: string;
  mediaType?: MediaType;
}

export interface Conversation {
  conversationId: string;
  type?: 'direct' | 'group';
  participants: string[];
  groupName?: string;
  groupPhoto?: string;
  createdBy?: string;
  adminIds?: string[];
  lastMessage: string;
  lastMessageSenderId: string;
  lastMessageTime?: Timestamp;
  unreadCounts: Record<string, number>;
  pinnedMessageId?: string;
  pinnedMessagePreview?: string;
  pinnedBy?: string;
  mutedBy?: Record<string, boolean>;
  archivedBy?: Record<string, boolean>;
  blockedBy?: Record<string, boolean>;
  typingBy?: Record<string, number>;
  createdAt?: Timestamp;
}

export interface ChatMessage {
  messageId: string;
  conversationId: string;
  participants: string[];
  senderId: string;
  text: string;
  imageURL: string;
  videoURL?: string;
  videoThumbURL?: string;
  audioURL?: string;
  audioDuration?: number;
  fileURL?: string;
  fileName?: string;
  fileSize?: number;
  fileMime?: string;
  mediaType?: MediaType;
  replyTo?: ReplyPreview;
  forwardedFrom?: string;
  reactions?: Record<string, string>;
  deliveredTo?: Record<string, boolean>;
  readBy?: Record<string, boolean>;
  isEdited?: boolean;
  editedAt?: Timestamp;
  deletedFor?: Record<string, boolean>;
  deletedForEveryone?: boolean;
  createdAt?: Timestamp;
  isRead: boolean;
}
