import type { Timestamp } from 'firebase/firestore';

export type NavTab = 'home' | 'friends' | 'chat' | 'notifications' | 'profile';

export type MediaType = 'text' | 'image' | 'video';

export interface UserPublic {
  uid: string;
  displayName: string;
  bio: string;
  photoURL: string;
  coverURL: string;
  isPublic: boolean;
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
  imageURL: string;
  videoURL?: string;
  videoThumbURL?: string;
  mediaType?: MediaType;
  visibility: 'public';
  likesCount: number;
  commentsCount: number;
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
  createdAt?: Timestamp;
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

export type NotificationType = 'like' | 'comment' | 'friend_request' | 'friend_accept';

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

export interface Conversation {
  conversationId: string;
  participants: [string, string];
  lastMessage: string;
  lastMessageSenderId: string;
  lastMessageTime?: Timestamp;
  unreadCounts: Record<string, number>;
  createdAt?: Timestamp;
}

export interface ChatMessage {
  messageId: string;
  conversationId: string;
  participants: [string, string];
  senderId: string;
  text: string;
  imageURL: string;
  videoURL?: string;
  videoThumbURL?: string;
  mediaType?: MediaType;
  createdAt?: Timestamp;
  isRead: boolean;
}
