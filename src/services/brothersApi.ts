import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  increment,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isFirestoreBackgroundWritesPaused,
  noteFirestoreWriteResult,
  OperationType,
} from '../firebase';
import { notifyNewChatMessage } from './fcm';
import type {
  ChatMessage,
  Conversation,
  Friendship,
  NotificationItem,
  Post,
  PostComment,
  UserPublic,
} from '../types';
import { compressImageToAssets, COVER_PRESETS } from '../utils/image';
import {
  deleteStorageUrlQuietly,
  generateVideoThumbnail,
  inferVideoContentType,
  inferVideoExtension,
  uploadMediaToStorage,
  validateImageFile,
  validateVideoFile,
} from '../utils/media';

const clampStr = (value: string, max: number) => value.trim().slice(0, max);

export function getPairId(uidA: string, uidB: string): { pairId: string; users: [string, string] } {
  const sorted = [uidA, uidB].sort() as [string, string];
  return { pairId: `${sorted[0]}_${sorted[1]}`, users: sorted };
}

export async function ensureUserProfile(
  user: User,
  preferredName?: string,
  createIfMissing = true
): Promise<UserPublic> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const raw = snap.data() as Partial<UserPublic>;
      return {
        uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : user.uid,
        displayName:
          typeof raw.displayName === 'string' && raw.displayName.trim()
            ? raw.displayName
            : preferredName?.trim() ||
              user.displayName?.trim() ||
              user.email?.split('@')[0] ||
              'নতুন বন্ধু',
        bio: typeof raw.bio === 'string' ? raw.bio : '',
        photoURL: typeof raw.photoURL === 'string' ? raw.photoURL : '',
        coverURL:
          typeof raw.coverURL === 'string' && raw.coverURL
            ? raw.coverURL
            : COVER_PRESETS[0].url,
        isPublic: raw.isPublic ?? true,
        isOnline: Boolean(raw.isOnline),
        lastSeen: raw.lastSeen,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
      };
    }

    const fallbackName =
      preferredName?.trim() ||
      user.displayName?.trim() ||
      user.email?.split('@')[0] ||
      'নতুন বন্ধু';
    const safeName = clampStr(fallbackName, 60) || 'নতুন বন্ধু';
    const safePhoto =
      user.photoURL && user.photoURL.length <= 450000 ? user.photoURL : '';
    const defaultCover = COVER_PRESETS[0].url;

    const fallbackProfile: UserPublic = {
      uid: user.uid,
      displayName: safeName,
      bio: 'brothers কমিউনিটিতে স্বাগতম!',
      photoURL: safePhoto,
      coverURL: defaultCover,
      isPublic: true,
    };

    if (!createIfMissing || isFirestoreBackgroundWritesPaused()) {
      return fallbackProfile;
    }

    const batch = writeBatch(db);
    const profilePayload = {
      uid: user.uid,
      displayName: safeName,
      bio: 'brothers কমিউনিটিতে স্বাগতম!',
      photoURL: safePhoto,
      coverURL: defaultCover,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(userRef, profilePayload);

    const safeEmail = clampStr(user.email || `${user.uid}@brothers.app`, 120);
    batch.set(doc(db, 'users', user.uid, 'private', 'info'), {
      email: safeEmail,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return fallbackProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: {
    displayName: string;
    bio: string;
    photoURL: string;
    coverURL: string;
  }
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const displayName = clampStr(updates.displayName, 60);
    if (!displayName) {
      throw new Error('নাম খালি রাখা যাবে না।');
    }
    const bio = updates.bio.trim().slice(0, 200);
    const photoURL = updates.photoURL.slice(0, 450000);
    const coverURL = updates.coverURL.slice(0, 450000);

    await updateDoc(doc(db, 'users', uid), {
      displayName,
      bio,
      photoURL,
      coverURL,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createPost(
  author: UserPublic,
  text: string,
  imageURL: string,
  options?: {
    imageFile?: File | null;
    videoFile?: File | null;
    videoThumbURL?: string;
    onProgress?: (percent: number) => void;
  }
): Promise<void> {
  const path = 'posts';
  const safeText = text.trim().slice(0, 2000);
  const imageFile = options?.imageFile ?? null;
  const videoFile = options?.videoFile ?? null;
  const initialImage = imageURL.slice(0, 500000);

  if (videoFile) {
    validateVideoFile(videoFile);
  } else if (imageFile) {
    validateImageFile(imageFile);
  }

  if (!safeText && !initialImage && !imageFile && !videoFile) {
    throw new Error('পোস্ট করার জন্য কিছু লিখুন অথবা ছবি বা ভিডিও যুক্ত করুন।');
  }

  const postRef = doc(collection(db, 'posts'));
  let finalImageURL = initialImage;
  let finalVideoURL = '';
  let finalVideoThumbURL = (options?.videoThumbURL || '').slice(0, 140000);
  let mediaType: 'text' | 'image' | 'video' = 'text';

  if (videoFile) {
    mediaType = 'video';
    finalImageURL = '';
    if (!finalVideoThumbURL) {
      finalVideoThumbURL = (await generateVideoThumbnail(videoFile)).slice(0, 140000);
    }
    const ext = inferVideoExtension(videoFile);
    finalVideoURL = await uploadMediaToStorage({
      storagePath: `post_media/${author.uid}/${postRef.id}_video.${ext}`,
      fileOrBlob: videoFile,
      contentType: inferVideoContentType(videoFile),
      onProgress: options?.onProgress,
    });
  } else if (imageFile) {
    mediaType = 'image';
    const { blob, dataUrl } = await compressImageToAssets(imageFile, 1280, 420000);
    try {
      finalImageURL = await uploadMediaToStorage({
        storagePath: `post_media/${author.uid}/${postRef.id}_photo.jpg`,
        fileOrBlob: blob,
        contentType: 'image/jpeg',
        onProgress: options?.onProgress,
      });
    } catch (storageErr) {
      console.warn('Firebase Storage unavailable for post photo, using compressed fallback:', storageErr);
      finalImageURL = dataUrl.slice(0, 500000);
      options?.onProgress?.(100);
    }
  } else if (finalImageURL) {
    mediaType = 'image';
  }

  try {
    await setDoc(postRef, {
      authorId: author.uid,
      authorName: clampStr(author.displayName, 60) || 'সদস্য',
      authorPhoto: author.photoURL.slice(0, 450000),
      text: safeText,
      imageURL: finalImageURL,
      ...(finalVideoURL
        ? {
            videoURL: finalVideoURL,
            videoThumbURL: finalVideoThumbURL,
          }
        : {}),
      mediaType,
      visibility: 'public',
      likesCount: 0,
      commentsCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (finalVideoURL) {
      void deleteStorageUrlQuietly(finalVideoURL);
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deletePost(postOrId: string | Post): Promise<void> {
  const postId = typeof postOrId === 'string' ? postOrId : postOrId.id;
  const path = `posts/${postId}`;
  try {
    await deleteDoc(doc(db, 'posts', postId));
    if (typeof postOrId !== 'string') {
      void deleteStorageUrlQuietly(postOrId.videoURL);
      void deleteStorageUrlQuietly(postOrId.imageURL);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function togglePostLike(
  post: Post,
  currentUser: UserPublic,
  currentlyLiked: boolean
): Promise<void> {
  const path = `posts/${post.id}/likes/${currentUser.uid}`;
  try {
    const batch = writeBatch(db);
    const likeRef = doc(db, 'posts', post.id, 'likes', currentUser.uid);
    const postRef = doc(db, 'posts', post.id);

    if (currentlyLiked) {
      batch.delete(likeRef);
      batch.update(postRef, {
        likesCount: increment(-1),
      });
    } else {
      batch.set(likeRef, {
        userId: currentUser.uid,
        postId: post.id,
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, {
        likesCount: increment(1),
      });

      if (post.authorId !== currentUser.uid) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          recipientId: post.authorId,
          actorId: currentUser.uid,
          actorName: clampStr(currentUser.displayName, 60),
          actorPhoto: currentUser.photoURL.slice(0, 450000),
          type: 'like',
          postId: post.id,
          message: clampStr(`${currentUser.displayName} আপনার পোস্টে লাইক দিয়েছেন`, 200),
          read: false,
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addPostComment(
  post: Post,
  currentUser: UserPublic,
  text: string
): Promise<void> {
  const path = `posts/${post.id}/comments`;
  try {
    const safeText = text.trim().slice(0, 1000);
    if (!safeText) {
      throw new Error('মন্তব্য খালি রাখা যাবে না।');
    }

    const batch = writeBatch(db);
    const commentRef = doc(collection(db, 'posts', post.id, 'comments'));
    const postRef = doc(db, 'posts', post.id);

    batch.set(commentRef, {
      postId: post.id,
      authorId: currentUser.uid,
      authorName: clampStr(currentUser.displayName, 60),
      authorPhoto: currentUser.photoURL.slice(0, 450000),
      text: safeText,
      createdAt: serverTimestamp(),
    });

    batch.update(postRef, {
      commentsCount: increment(1),
      lastCommentId: commentRef.id,
    });

    if (post.authorId !== currentUser.uid) {
      const notifRef = doc(collection(db, 'notifications'));
      batch.set(notifRef, {
        recipientId: post.authorId,
        actorId: currentUser.uid,
        actorName: clampStr(currentUser.displayName, 60),
        actorPhoto: currentUser.photoURL.slice(0, 450000),
        type: 'comment',
        postId: post.id,
        message: clampStr(`${currentUser.displayName} আপনার পোস্টে মন্তব্য করেছেন`, 200),
        read: false,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deletePostComment(postId: string, commentId: string): Promise<void> {
  const path = `posts/${postId}/comments/${commentId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'posts', postId, 'comments', commentId));
    batch.update(doc(db, 'posts', postId), {
      commentsCount: increment(-1),
      lastCommentId: commentId,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendFriendRequest(
  currentUser: UserPublic,
  targetUser: UserPublic
): Promise<void> {
  const { pairId, users } = getPairId(currentUser.uid, targetUser.uid);
  const path = `friendships/${pairId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'friendships', pairId), {
      users,
      requesterId: currentUser.uid,
      receiverId: targetUser.uid,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const notifRef = doc(collection(db, 'notifications'));
    batch.set(notifRef, {
      recipientId: targetUser.uid,
      actorId: currentUser.uid,
      actorName: clampStr(currentUser.displayName, 60),
      actorPhoto: currentUser.photoURL.slice(0, 450000),
      type: 'friend_request',
      postId: '',
      message: clampStr(`${currentUser.displayName} আপনাকে বন্ধুত্বের অনুরোধ পাঠিয়েছেন`, 200),
      read: false,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function acceptFriendRequest(
  friendship: Friendship,
  currentUser: UserPublic
): Promise<void> {
  const path = `friendships/${friendship.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'friendships', friendship.id), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });

    const notifRef = doc(collection(db, 'notifications'));
    batch.set(notifRef, {
      recipientId: friendship.requesterId,
      actorId: currentUser.uid,
      actorName: clampStr(currentUser.displayName, 60),
      actorPhoto: currentUser.photoURL.slice(0, 450000),
      type: 'friend_accept',
      postId: '',
      message: clampStr(`${currentUser.displayName} আপনার বন্ধুত্বের অনুরোধ গ্রহণ করেছেন`, 200),
      read: false,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeFriendship(pairId: string): Promise<void> {
  const path = `friendships/${pairId}`;
  try {
    await deleteDoc(doc(db, 'friendships', pairId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const path = `notifications/${notificationId}`;
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markAllNotificationsRead(items: NotificationItem[]): Promise<void> {
  const unread = items.filter((n) => !n.read);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const item of unread) {
      batch.update(doc(db, 'notifications', item.id), { read: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'notifications');
  }
}

// --- Real-time Subscriptions ---

export function subscribePublicUsers(onData: (users: UserPublic[]) => void): Unsubscribe {
  const q = query(collection(db, 'users'), where('isPublic', '==', true), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => {
          const raw = d.data() as Partial<UserPublic>;
          const displayName =
            typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
          if (!displayName) return null;
          return {
            uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : d.id,
            displayName,
            bio: typeof raw.bio === 'string' ? raw.bio : '',
            photoURL: typeof raw.photoURL === 'string' ? raw.photoURL : '',
            coverURL: typeof raw.coverURL === 'string' ? raw.coverURL : '',
            isPublic: Boolean(raw.isPublic),
            isOnline: Boolean(raw.isOnline),
            lastSeen: raw.lastSeen,
            createdAt: raw.createdAt,
            updatedAt: raw.updatedAt,
          } as UserPublic;
        })
        .filter((u): u is UserPublic => Boolean(u));
      list.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || ''));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'users');
    }
  );
}

export function subscribePosts(onData: (posts: Post[]) => void): Unsubscribe {
  const q = query(collection(db, 'posts'), where('visibility', '==', 'public'), limit(80));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Post, 'id'>),
      }));
      list.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? Date.now();
        const tb = b.createdAt?.toMillis?.() ?? Date.now();
        return tb - ta;
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'posts');
    }
  );
}

export function subscribePostLikeStatus(
  postId: string,
  userId: string,
  onData: (liked: boolean) => void
): Unsubscribe {
  const likeRef = doc(db, 'posts', postId, 'likes', userId);
  return onSnapshot(
    likeRef,
    (snap) => {
      onData(snap.exists());
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `posts/${postId}/likes/${userId}`);
    }
  );
}

export function subscribePostComments(
  postId: string,
  onData: (comments: PostComment[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'posts', postId, 'comments'),
    where('postId', '==', postId),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PostComment, 'id'>),
      }));
      list.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? Date.now();
        const tb = b.createdAt?.toMillis?.() ?? Date.now();
        return ta - tb;
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `posts/${postId}/comments`);
    }
  );
}

export function subscribeFriendships(
  userId: string,
  onData: (friendships: Friendship[]) => void
): Unsubscribe {
  const q = query(collection(db, 'friendships'), where('users', 'array-contains', userId));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Friendship, 'id'>),
      }));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'friendships');
    }
  );
}

export function subscribeNotifications(
  userId: string,
  onData: (items: NotificationItem[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'notifications'),
    where('recipientId', '==', userId),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<NotificationItem, 'id'>),
      }));
      list.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? Date.now();
        const tb = b.createdAt?.toMillis?.() ?? Date.now();
        return tb - ta;
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'notifications');
    }
  );
}

// --- Presence & Private Messenger APIs ---

const PRESENCE_REFRESH_MS = 5 * 60 * 1000;
const PRESENCE_STORAGE_KEY = 'brothers_last_presence_state';

function readSavedPresence(): { uid: string; isOnline: boolean; at: number } | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(PRESENCE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { uid?: string; isOnline?: boolean; at?: number };
    if (typeof parsed.uid === 'string' && typeof parsed.isOnline === 'boolean' && typeof parsed.at === 'number') {
      return { uid: parsed.uid, isOnline: parsed.isOnline, at: parsed.at };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export async function updateUserPresence(uid: string, isOnline: boolean): Promise<void> {
  if (!uid || isFirestoreBackgroundWritesPaused()) return;
  const now = Date.now();
  const prev = readSavedPresence();
  if (
    prev &&
    prev.uid === uid &&
    prev.isOnline === isOnline &&
    now - prev.at < PRESENCE_REFRESH_MS
  ) {
    return;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PRESENCE_STORAGE_KEY, JSON.stringify({ uid, isOnline, at: now }));
    }
  } catch {
    // Ignore storage write errors
  }

  try {
    await updateDoc(doc(db, 'users', uid), {
      isOnline,
      lastSeen: serverTimestamp(),
    });
  } catch (error) {
    noteFirestoreWriteResult(error);
    // Non-blocking presence update; log quietly if offline or quota exhausted
    console.warn('Presence update skipped:', error);
  }
}

export function subscribeConversations(
  userId: string,
  onData: (conversations: Conversation[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'conversations'),
    where('participants', 'array-contains', userId),
    limit(80)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as Conversation);
      list.sort((a, b) => {
        const ta = a.lastMessageTime?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? Date.now();
        const tb = b.lastMessageTime?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? Date.now();
        return tb - ta;
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'conversations');
    }
  );
}

export function subscribeUserMessages(
  userId: string,
  onData: (messages: ChatMessage[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'messages'),
    where('participants', 'array-contains', userId),
    limit(500)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as ChatMessage);
      list.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? Date.now();
        const tb = b.createdAt?.toMillis?.() ?? Date.now();
        return ta - tb;
      });
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'messages');
    }
  );
}

const inFlightConversations = new Map<string, Promise<Conversation>>();
const inFlightReadKeys = new Set<string>();

export async function openOrCreateConversation(
  currentUserId: string,
  friendId: string,
  createIfMissing = true
): Promise<Conversation> {
  if (!currentUserId || !friendId || currentUserId === friendId) {
    throw new Error('অবৈধ চ্যাট অংশগ্রহণকারী।');
  }
  const { pairId, users } = getPairId(currentUserId, friendId);
  const existingPromise = inFlightConversations.get(pairId);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async (): Promise<Conversation> => {
    const path = `conversations/${pairId}`;
    const convRef = doc(db, 'conversations', pairId);

    let snap;
    try {
      snap = await getDoc(convRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }

    if (snap.exists()) {
      return snap.data() as Conversation;
    }

    const emptyConversation: Conversation = {
      conversationId: pairId,
      participants: users,
      lastMessage: '',
      lastMessageSenderId: '',
      unreadCounts: {
        [users[0]]: 0,
        [users[1]]: 0,
      },
    };

    if (!createIfMissing || isFirestoreBackgroundWritesPaused()) {
      return emptyConversation;
    }

    const payload = {
      conversationId: pairId,
      participants: users,
      lastMessage: '',
      lastMessageSenderId: '',
      lastMessageTime: serverTimestamp(),
      unreadCounts: {
        [users[0]]: 0,
        [users[1]]: 0,
      },
      createdAt: serverTimestamp(),
    };

    try {
      await setDoc(convRef, payload);
    } catch (error) {
      try {
        const retrySnap = await getDocFromServer(convRef);
        if (retrySnap.exists()) {
          return retrySnap.data() as Conversation;
        }
      } catch {
        // Ignore fallback probe error and report the original CREATE failure
      }
      handleFirestoreError(error, OperationType.CREATE, path);
    }

    return emptyConversation;
  })();

  inFlightConversations.set(pairId, task);
  try {
    return await task;
  } finally {
    inFlightConversations.delete(pairId);
  }
}

export async function sendChatMessage(params: {
  currentUserId: string;
  friendId: string;
  senderName?: string;
  senderPhoto?: string;
  existingConversation?: Conversation;
  text: string;
  imageFile?: File | null;
  videoFile?: File | null;
  videoThumbURL?: string;
  messageId?: string;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const {
    currentUserId,
    friendId,
    senderName,
    senderPhoto,
    existingConversation,
    text,
    imageFile,
    videoFile,
    videoThumbURL,
    messageId,
    onProgress,
  } = params;
  const { pairId, users } = getPairId(currentUserId, friendId);
  const path = `messages`;

  const safeText = text.trim().slice(0, 2000);
  if (videoFile) {
    validateVideoFile(videoFile);
  } else if (imageFile) {
    validateImageFile(imageFile);
  }
  if (!safeText && !imageFile && !videoFile) {
    throw new Error('মেসেজ, ছবি অথবা ভিডিও দিন।');
  }

  const msgRef = messageId ? doc(db, 'messages', messageId) : doc(collection(db, 'messages'));
  let finalImageURL = '';
  let finalVideoURL = '';
  let finalVideoThumbURL = (videoThumbURL || '').slice(0, 140000);
  let mediaType: 'text' | 'image' | 'video' = 'text';

  if (videoFile) {
    mediaType = 'video';
    if (!finalVideoThumbURL) {
      finalVideoThumbURL = (await generateVideoThumbnail(videoFile)).slice(0, 140000);
    }
    const ext = inferVideoExtension(videoFile);
    finalVideoURL = await uploadMediaToStorage({
      storagePath: `chat_media/${pairId}/${currentUserId}/${msgRef.id}.${ext}`,
      fileOrBlob: videoFile,
      contentType: inferVideoContentType(videoFile),
      onProgress,
    });
  } else if (imageFile) {
    mediaType = 'image';
    const { blob, dataUrl } = await compressImageToAssets(imageFile, 1080, 320000);
    try {
      finalImageURL = await uploadMediaToStorage({
        storagePath: `chat_media/${pairId}/${currentUserId}/${msgRef.id}.jpg`,
        fileOrBlob: blob,
        contentType: 'image/jpeg',
        onProgress,
      });
    } catch (storageErr) {
      console.warn('Firebase Storage unavailable for chat photo, using compressed image fallback:', storageErr);
      finalImageURL = dataUrl.slice(0, 500000);
      onProgress?.(100);
    }
  }

  try {
    const preview = clampStr(
      safeText ||
        (finalVideoURL
          ? '🎬 ভিডিও পাঠিয়েছেন'
          : finalImageURL
          ? '📷 ছবি পাঠিয়েছেন'
          : ''),
      200
    );

    const convRef = doc(db, 'conversations', pairId);
    if (!existingConversation) {
      await openOrCreateConversation(currentUserId, friendId);
    }

    const batch = writeBatch(db);
    batch.update(convRef, {
      lastMessage: preview,
      lastMessageSenderId: currentUserId,
      lastMessageTime: serverTimestamp(),
      [`unreadCounts.${currentUserId}`]: 0,
      [`unreadCounts.${friendId}`]: increment(1),
    });

    batch.set(msgRef, {
      messageId: msgRef.id,
      conversationId: pairId,
      participants: users,
      senderId: currentUserId,
      text: safeText,
      imageURL: finalImageURL,
      ...(finalVideoURL
        ? {
            videoURL: finalVideoURL,
            videoThumbURL: finalVideoThumbURL,
          }
        : {}),
      mediaType,
      createdAt: serverTimestamp(),
      isRead: false,
    });

    await batch.commit();

    void notifyNewChatMessage({
      messageId: msgRef.id,
      conversationId: pairId,
      senderId: currentUserId,
      receiverId: friendId,
      senderName,
      senderPhoto,
      preview,
    });
  } catch (error) {
    if (finalVideoURL) {
      void deleteStorageUrlQuietly(finalVideoURL);
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markConversationRead(
  conversation: Conversation | undefined,
  currentUserId: string,
  unreadIncomingMessages: ChatMessage[]
): Promise<void> {
  const unreadMsgs = unreadIncomingMessages
    .filter((m) => !m.isRead && m.senderId !== currentUserId)
    .slice(0, 100);
  const hasUnreadCount = (conversation?.unreadCounts?.[currentUserId] ?? 0) > 0;

  if ((!hasUnreadCount && unreadMsgs.length === 0) || isFirestoreBackgroundWritesPaused()) return;

  const lockKey = `${conversation?.conversationId ?? 'none'}:${currentUserId}:${unreadMsgs
    .map((m) => m.messageId)
    .join(',')}`;
  if (inFlightReadKeys.has(lockKey)) return;
  inFlightReadKeys.add(lockKey);

  try {
    const batch = writeBatch(db);
    for (const msg of unreadMsgs) {
      batch.update(doc(db, 'messages', msg.messageId), { isRead: true });
    }
    if (conversation && hasUnreadCount) {
      batch.update(doc(db, 'conversations', conversation.conversationId), {
        [`unreadCounts.${currentUserId}`]: 0,
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'messages');
  } finally {
    inFlightReadKeys.delete(lockKey);
  }
}

export async function deleteChatMessage(
  message: ChatMessage,
  conversation: Conversation | undefined,
  remainingConversationMessages: ChatMessage[]
): Promise<void> {
  const path = `messages/${message.messageId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'messages', message.messageId));

    if (conversation) {
      const latestRemaining = remainingConversationMessages[remainingConversationMessages.length - 1];
      if (!latestRemaining) {
        if (conversation.lastMessageSenderId === message.senderId) {
          batch.update(doc(db, 'conversations', conversation.conversationId), {
            lastMessage: '',
            lastMessageSenderId: '',
          });
        }
      } else if (conversation.lastMessageSenderId === message.senderId) {
        const nextPreview = clampStr(
          latestRemaining.text ||
            (latestRemaining.videoURL
              ? '🎬 ভিডিও পাঠিয়েছেন'
              : latestRemaining.imageURL
              ? '📷 ছবি পাঠিয়েছেন'
              : ''),
          200
        );
        batch.update(doc(db, 'conversations', conversation.conversationId), {
          lastMessage: nextPreview,
          lastMessageSenderId: latestRemaining.senderId,
        });
      }
    }

    await batch.commit();
    void deleteStorageUrlQuietly(message.videoURL);
    void deleteStorageUrlQuietly(message.imageURL);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
