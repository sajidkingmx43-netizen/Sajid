import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  onDisconnect,
  onValue,
  ref as rtdbRef,
  remove as rtdbRemove,
  set as rtdbSet,
} from 'firebase/database';
import {
  auth,
  db,
  handleFirestoreError,
  isFirestoreBackgroundWritesPaused,
  noteFirestoreWriteResult,
  OperationType,
  reportFirestoreSubscriptionError,
  rtdb,
} from '../firebase';
import { notifyNewChatMessage } from './fcm';
import type {
  AppLanguage,
  AppTheme,
  ChatMessage,
  Conversation,
  FollowEdge,
  Friendship,
  MediaType,
  NotificationItem,
  Post,
  PostBackgroundStyle,
  PostComment,
  ReactionType,
  ReplyPreview,
  SafetyReport,
  StoryItem,
  StoryMediaType,
  StoryViewEntry,
  UserPublic,
} from '../types';
import { compressImageToAssets, COVER_PRESETS } from '../utils/image';
import { validateImageFile } from '../utils/media';

const clampStr = (value: string, max: number) => value.trim().slice(0, max);

export const PRIMARY_ADMIN_EMAIL = 'sajidkingmx43@gmail.com';

export function isVerifiedPrimaryAdmin(user: User | null | undefined): boolean {
  if (!user || !user.email) return false;
  return (
    user.emailVerified &&
    user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase()
  );
}

export function extractHashtags(text: string): string[] {
  const matches = text.match(/#([\p{L}\p{N}_]{1,36})/gu) || [];
  const normalized = Array.from(
    new Set(matches.map((tag) => tag.slice(1).toLowerCase()))
  );
  return normalized.slice(0, 15);
}

export function getPairId(uidA: string, uidB: string): { pairId: string; users: [string, string] } {
  const sorted = [uidA, uidB].sort() as [string, string];
  return { pairId: `${sorted[0]}_${sorted[1]}`, users: sorted };
}

export function getFollowId(followerId: string, followingId: string): string {
  return `${followerId}_${followingId}`;
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  timeoutMessage: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

let pendingSignupName = '';

export function setPendingSignupName(name: string): void {
  pendingSignupName = clampStr(name, 60);
}

export function getPendingSignupName(): string {
  return pendingSignupName;
}

export function buildFallbackUserProfile(user: User, preferredName?: string): UserPublic {
  const fallbackName =
    preferredName?.trim() ||
    pendingSignupName ||
    user.displayName?.trim() ||
    user.email?.split('@')[0] ||
    'নতুন বন্ধু';
  const safeName = clampStr(fallbackName, 60) || 'নতুন বন্ধু';
  const safePhoto =
    user.photoURL && user.photoURL.length <= 450000 ? user.photoURL : '';

  return {
    uid: user.uid,
    displayName: safeName,
    bio: 'brothers কমিউনিটিতে স্বাগতম!',
    photoURL: safePhoto,
    coverURL: COVER_PRESETS[0].url,
    isPublic: true,
    privacyMode: 'public',
  };
}

export async function ensureUserProfile(
  user: User,
  preferredName?: string,
  createIfMissing = true,
  strict = false
): Promise<UserPublic> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const resolvedPreferred = preferredName?.trim() || pendingSignupName || undefined;
  const fallbackProfile = buildFallbackUserProfile(user, resolvedPreferred);

  try {
    const snap = await withTimeout(
      getDoc(userRef),
      8000,
      'Firestore profile lookup timed out'
    );
    if (snap.exists()) {
      pendingSignupName = '';
      const raw = snap.data() as Partial<UserPublic>;
      return {
        uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : user.uid,
        displayName:
          typeof raw.displayName === 'string' && raw.displayName.trim()
            ? raw.displayName
            : fallbackProfile.displayName,
        bio: typeof raw.bio === 'string' ? raw.bio : '',
        photoURL: typeof raw.photoURL === 'string' ? raw.photoURL : '',
        coverURL:
          typeof raw.coverURL === 'string' && raw.coverURL
            ? raw.coverURL
            : COVER_PRESETS[0].url,
        isPublic: raw.isPublic ?? true,
        privacyMode: raw.privacyMode === 'friends' ? 'friends' : 'public',
        theme: raw.theme === 'dark' ? 'dark' : 'light',
        language: raw.language === 'en' ? 'en' : 'bn',
        isOnline: Boolean(raw.isOnline),
        lastSeen: raw.lastSeen,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
      };
    }

    if (!createIfMissing || isFirestoreBackgroundWritesPaused()) {
      return fallbackProfile;
    }

    const profilePayload = {
      uid: user.uid,
      displayName: fallbackProfile.displayName,
      bio: fallbackProfile.bio,
      photoURL: fallbackProfile.photoURL,
      coverURL: fallbackProfile.coverURL,
      isPublic: true,
      privacyMode: 'public',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await withTimeout(
        setDoc(userRef, profilePayload),
        8000,
        'Firestore profile write timed out'
      );
    } catch (firstWriteErr) {
      // Retry once in case Auth token propagation lagged slightly on signup
      await withTimeout(
        setDoc(userRef, profilePayload),
        8000,
        firstWriteErr instanceof Error ? firstWriteErr.message : 'Firestore profile write timed out'
      );
    }
    pendingSignupName = '';

    const safeEmail = clampStr(user.email || `${user.uid}@brothers.app`, 120);
    const privateRef = doc(db, 'users', user.uid, 'private', 'info');
    try {
      const privateSnap = await withTimeout(
        getDoc(privateRef),
        3500,
        'Private info check timed out'
      );
      if (!privateSnap.exists()) {
        await withTimeout(
          setDoc(privateRef, {
            email: safeEmail,
            createdAt: serverTimestamp(),
          }),
          3500,
          'Private info write timed out'
        );
      }
    } catch (privateErr) {
      console.warn('Non-fatal private profile sync warning:', privateErr);
    }

    return fallbackProfile;
  } catch (error) {
    if (strict) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
    console.warn(`ensureUserProfile fallback at ${userPath}:`, error);
    return fallbackProfile;
  }
}

export async function updateUserProfile(
  uid: string,
  updates: {
    displayName: string;
    bio: string;
    photoURL: string;
    coverURL: string;
    privacyMode?: 'public' | 'friends';
    theme?: AppTheme;
    language?: AppLanguage;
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

    const payload: Record<string, unknown> = {
      displayName,
      bio,
      photoURL,
      coverURL,
      updatedAt: serverTimestamp(),
    };
    if (updates.privacyMode) {
      payload.privacyMode = updates.privacyMode;
    }
    if (updates.theme) {
      payload.theme = updates.theme;
    }
    if (updates.language) {
      payload.language = updates.language;
    }

    try {
      await updateDoc(doc(db, 'users', uid), payload);
    } catch (innerErr) {
      const code = (innerErr as { code?: string })?.code || '';
      if (code === 'not-found' && auth.currentUser && auth.currentUser.uid === uid) {
        await ensureUserProfile(auth.currentUser, displayName, true, true);
        await updateDoc(doc(db, 'users', uid), payload);
      } else {
        throw innerErr;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateUserPrivacyMode(
  uid: string,
  privacyMode: 'public' | 'friends'
): Promise<void> {
  const path = `users/${uid}`;
  try {
    try {
      await updateDoc(doc(db, 'users', uid), {
        privacyMode,
        updatedAt: serverTimestamp(),
      });
    } catch (innerErr) {
      const code = (innerErr as { code?: string })?.code || '';
      if (code === 'not-found' && auth.currentUser && auth.currentUser.uid === uid) {
        await ensureUserProfile(auth.currentUser, undefined, true, true);
        await updateDoc(doc(db, 'users', uid), {
          privacyMode,
          updatedAt: serverTimestamp(),
        });
      } else {
        throw innerErr;
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function isPermissionDeniedError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof (error as { code?: unknown }).code === 'string' ? (error as { code: string }).code : '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'permission-denied' ||
    msg.includes('permission-denied') ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('Missing or insufficient permissions')
  );
}

export async function createPost(
  author: UserPublic,
  text: string,
  imageURL: string,
  options?: {
    imageFile?: File | null;
    videoURL?: string;
    videoThumbURL?: string;
    isReel?: boolean;
    backgroundStyle?: PostBackgroundStyle;
  }
): Promise<void> {
  const path = 'posts';
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.uid !== author.uid) {
    throw new Error('Access Denied: পোস্ট প্রকাশ করতে অনুগ্রহ করে আপনার অ্যাকাউন্টে লগইন করুন।');
  }

  const safeText = text.trim().slice(0, 2000);
  const imageFile = options?.imageFile ?? null;
  let finalImageURL = imageURL.slice(0, 500000);
  const finalVideoURL = (options?.videoURL || '').trim().slice(0, 2048);
  const finalThumbURL = (options?.videoThumbURL || '').trim().slice(0, 150000);

  if (finalVideoURL && !finalVideoURL.startsWith('https://')) {
    throw new Error('ভিডিও লিংক অবশ্যই নিরাপদ https:// হতে হবে।');
  }

  if (imageFile) {
    validateImageFile(imageFile);
    const { dataUrl } = await compressImageToAssets(imageFile, 1080, 320000);
    finalImageURL = dataUrl.slice(0, 500000);
  }

  if (!safeText && !finalImageURL && !finalVideoURL) {
    throw new Error('পোস্ট করার জন্য কিছু লিখুন অথবা ছবি/ভিডিও যুক্ত করুন।');
  }

  const postRef = doc(collection(db, 'posts'));
  const mediaType: 'text' | 'image' | 'video' = finalVideoURL
    ? 'video'
    : finalImageURL
    ? 'image'
    : 'text';
  const hashtags = extractHashtags(safeText);
  const backgroundStyle: PostBackgroundStyle =
    mediaType === 'text' && options?.backgroundStyle && options.backgroundStyle !== 'none'
      ? options.backgroundStyle
      : 'none';

  try {
    await setDoc(postRef, {
      authorId: activeUser.uid,
      authorName: clampStr(author.displayName, 60) || 'সদস্য',
      authorPhoto: author.photoURL.slice(0, 450000),
      text: safeText,
      hashtags,
      imageURL: finalVideoURL ? '' : finalImageURL,
      ...(finalVideoURL
        ? {
            videoURL: finalVideoURL,
            ...(finalThumbURL ? { videoThumbURL: finalThumbURL } : {}),
            isReel: options?.isReel ?? true,
          }
        : {}),
      mediaType,
      ...(backgroundStyle !== 'none' ? { backgroundStyle } : {}),
      visibility: 'public',
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      viewsCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error('Access Denied: পোস্ট তৈরি করার অনুমতি পাওয়া যায়নি।');
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePostText(
  postId: string,
  text: string,
  backgroundStyle?: PostBackgroundStyle
): Promise<void> {
  const safeText = text.trim().slice(0, 2000);
  const path = `posts/${postId}`;
  const activeUser = auth.currentUser;
  if (!activeUser) {
    throw new Error('Access Denied: পোস্ট এডিট করতে লগইন করুন।');
  }

  const postRef = doc(db, 'posts', postId);
  try {
    const snap = await getDoc(postRef);
    if (!snap.exists()) {
      throw new Error('পোস্টটি খুঁজে পাওয়া যায়নি।');
    }
    const creatorUid = snap.data()?.authorId;
    if (typeof creatorUid !== 'string' || creatorUid !== activeUser.uid) {
      throw new Error('Access Denied: আপনি অন্য ব্যবহারকারীর পোস্ট Edit করতে পারবেন না।');
    }

    const payload: Record<string, unknown> = {
      text: safeText,
      hashtags: extractHashtags(safeText),
      updatedAt: serverTimestamp(),
    };
    if (backgroundStyle !== undefined) {
      payload.backgroundStyle = backgroundStyle;
    }

    await updateDoc(postRef, payload);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Access Denied:')) {
      throw error;
    }
    if (isPermissionDeniedError(error)) {
      throw new Error('Access Denied: এই পোস্টটি এডিট করার অনুমতি আপনার নেই।');
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePost(postOrId: string | Post): Promise<void> {
  const postId = typeof postOrId === 'string' ? postOrId : postOrId.id;
  const path = `posts/${postId}`;
  const activeUser = auth.currentUser;
  if (!activeUser) {
    throw new Error('Access Denied: পোস্ট Delete করতে লগইন করুন।');
  }

  const postRef = doc(db, 'posts', postId);
  try {
    const snap = await getDoc(postRef);
    if (!snap.exists()) {
      return;
    }
    const creatorUid = snap.data()?.authorId;
    if (typeof creatorUid !== 'string' || creatorUid !== activeUser.uid) {
      const adminAllowed = await checkIsUserAdmin(activeUser);
      if (!adminAllowed) {
        throw new Error('Access Denied: অন্য ব্যবহারকারীর পোস্ট Delete করার অনুমতি আপনার নেই।');
      }
    }

    await deleteDoc(postRef);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Access Denied:')) {
      throw error;
    }
    if (isPermissionDeniedError(error)) {
      throw new Error('Access Denied: অন্য ব্যবহারকারীর পোস্ট Delete করার অনুমতি আপনার নেই।');
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function incrementPostShareCount(postId: string): Promise<void> {
  if (isFirestoreBackgroundWritesPaused()) return;
  try {
    await updateDoc(doc(db, 'posts', postId), {
      sharesCount: increment(1),
    });
  } catch {
    // Non-blocking analytics counter
  }
}

const viewedPostSessionIds = new Set<string>();

export async function incrementPostViewCount(postId: string): Promise<void> {
  if (!postId || viewedPostSessionIds.has(postId) || isFirestoreBackgroundWritesPaused()) {
    return;
  }
  viewedPostSessionIds.add(postId);
  try {
    await updateDoc(doc(db, 'posts', postId), {
      viewsCount: increment(1),
    });
  } catch (error) {
    viewedPostSessionIds.delete(postId);
    noteFirestoreWriteResult(error);
  }
}

export async function setPostReaction(
  post: Post,
  currentUser: UserPublic,
  _currentlyLikedHint: boolean,
  reaction: ReactionType | null
): Promise<void> {
  const path = `posts/${post.id}/likes/${currentUser.uid}`;
  try {
    const likeRef = doc(db, 'posts', post.id, 'likes', currentUser.uid);
    const postRef = doc(db, 'posts', post.id);
    const likeSnap = await getDoc(likeRef);
    const actuallyLiked = likeSnap.exists();
    const batch = writeBatch(db);

    if (reaction === null) {
      if (actuallyLiked) {
        batch.delete(likeRef);
        const updatePayload: Record<string, unknown> = {
          likesCount: increment(-1),
        };
        if (post.reactions && currentUser.uid in post.reactions) {
          updatePayload[`reactions.${currentUser.uid}`] = deleteField();
        }
        batch.update(postRef, updatePayload);
      } else if (post.reactions && currentUser.uid in post.reactions) {
        batch.update(postRef, {
          [`reactions.${currentUser.uid}`]: deleteField(),
        });
      } else {
        return;
      }
    } else if (actuallyLiked) {
      batch.update(postRef, {
        [`reactions.${currentUser.uid}`]: reaction,
      });
    } else {
      batch.set(likeRef, {
        userId: currentUser.uid,
        postId: post.id,
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, {
        likesCount: increment(1),
        [`reactions.${currentUser.uid}`]: reaction,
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
          message: clampStr(`${currentUser.displayName} আপনার পোস্টে রিঅ্যাকশন দিয়েছেন`, 200),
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

export async function togglePostLike(
  post: Post,
  currentUser: UserPublic,
  currentlyLiked: boolean
): Promise<void> {
  return setPostReaction(post, currentUser, currentlyLiked, currentlyLiked ? null : 'like');
}

export async function addPostComment(
  post: Post,
  currentUser: UserPublic,
  text: string,
  replyTo?: { parentCommentId: string; replyToName: string }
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
      ...(replyTo?.parentCommentId
        ? {
            parentCommentId: clampStr(replyTo.parentCommentId, 128),
            replyToName: clampStr(replyTo.replyToName, 60),
          }
        : {}),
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
    if (isPermissionDeniedError(error)) {
      throw new Error('Access Denied: অন্য ব্যবহারকারীর মন্তব্য Delete করার অনুমতি আপনার নেই।');
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Saved / Bookmarked Posts ---

export function subscribeSavedPostIds(
  userId: string,
  onData: (postIds: Set<string>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'users', userId, 'savedPosts'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(new Set(snap.docs.map((d) => d.id)));
    },
    (error) => {
      reportFirestoreSubscriptionError(
        error,
        OperationType.LIST,
        `users/${userId}/savedPosts`,
        onError
      );
    }
  );
}

export async function toggleSavePost(
  userId: string,
  postId: string,
  currentlySaved: boolean
): Promise<void> {
  const path = `users/${userId}/savedPosts/${postId}`;
  const ref = doc(db, 'users', userId, 'savedPosts', postId);
  try {
    if (currentlySaved) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        postId,
        savedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Creator Follow System ---

export function subscribeFollows(
  onData: (follows: FollowEdge[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'follows'), where('isPublic', '==', true), limit(500));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<FollowEdge, 'id'>),
      }));
      onData(list);
    },
    (error) => {
      reportFirestoreSubscriptionError(error, OperationType.LIST, 'follows', onError);
    }
  );
}

export async function toggleFollowCreator(
  currentUser: UserPublic,
  targetUser: UserPublic,
  currentlyFollowing: boolean
): Promise<void> {
  if (!currentUser.uid || !targetUser.uid || currentUser.uid === targetUser.uid) return;
  const followId = getFollowId(currentUser.uid, targetUser.uid);
  const path = `follows/${followId}`;
  try {
    if (currentlyFollowing) {
      await deleteDoc(doc(db, 'follows', followId));
      return;
    }
    const batch = writeBatch(db);
    batch.set(doc(db, 'follows', followId), {
      followerId: currentUser.uid,
      followingId: targetUser.uid,
      isPublic: true,
      createdAt: serverTimestamp(),
    });
    const notifRef = doc(collection(db, 'notifications'));
    batch.set(notifRef, {
      recipientId: targetUser.uid,
      actorId: currentUser.uid,
      actorName: clampStr(currentUser.displayName, 60),
      actorPhoto: currentUser.photoURL.slice(0, 450000),
      type: 'follow',
      postId: '',
      message: clampStr(`${currentUser.displayName} আপনাকে ফলো করা শুরু করেছেন`, 200),
      read: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Community Safety Reporting & Admin Moderation ---

export async function submitSafetyReport(params: {
  reporter: UserPublic;
  targetType: 'post' | 'video' | 'user';
  targetId: string;
  targetAuthorId?: string;
  reason: string;
  details?: string;
}): Promise<void> {
  const reportRef = doc(collection(db, 'reports'));
  const path = `reports/${reportRef.id}`;
  const safeReason = clampStr(params.reason, 160);
  if (!safeReason) {
    throw new Error('রিপোর্টের কারণ নির্বাচন করুন।');
  }
  try {
    await setDoc(reportRef, {
      reporterId: params.reporter.uid,
      reporterName: clampStr(params.reporter.displayName, 60) || 'সদস্য',
      targetType: params.targetType,
      targetId: clampStr(params.targetId, 128),
      ...(params.targetAuthorId ? { targetAuthorId: clampStr(params.targetAuthorId, 128) } : {}),
      reason: safeReason,
      ...(params.details?.trim() ? { details: clampStr(params.details, 500) } : {}),
      status: 'open',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function checkIsUserAdmin(user: User | null | undefined): Promise<boolean> {
  if (!user) return false;
  if (isVerifiedPrimaryAdmin(user)) return true;
  try {
    const snap = await withTimeout(
      getDoc(doc(db, 'admins', user.uid)),
      3000,
      'Admin status check timed out'
    );
    return snap.exists() && snap.data()?.role === 'admin';
  } catch {
    return false;
  }
}

export function subscribeAdminReports(
  onData: (reports: SafetyReport[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(150));
  const fallbackQ = query(collection(db, 'reports'), limit(150));
  return subscribeWithOrderedFallback<SafetyReport>(
    q,
    fallbackQ,
    'reports',
    (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SafetyReport, 'id'>),
      }));
      list.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? Date.now();
        const tb = b.createdAt?.toMillis?.() ?? Date.now();
        return tb - ta;
      });
      onData(list);
    },
    onError
  );
}

export async function updateSafetyReportStatus(
  reportId: string,
  status: 'resolved' | 'dismissed' | 'open',
  adminUid: string
): Promise<void> {
  const path = `reports/${reportId}`;
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status,
      reviewedBy: adminUid,
      reviewedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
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

// --- Real-time Subscriptions (Index-safe ordered queries + non-throwing error reporting) ---

function isMissingIndexError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : '';
  const msg = error instanceof Error ? error.message : String(error);
  return code === 'failed-precondition' || msg.includes('requires an index');
}

function subscribeWithOrderedFallback<T>(
  orderedQuery: Query,
  fallbackQuery: Query,
  path: string,
  handleSnapshot: (snap: { docs: Array<{ id: string; data: () => unknown }> }) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let active = true;
  let currentUnsub: Unsubscribe | null = null;
  let usingFallback = false;

  const attach = (targetQuery: Query) => {
    currentUnsub = onSnapshot(
      targetQuery,
      (snap) => {
        if (!active) return;
        handleSnapshot(snap as unknown as { docs: Array<{ id: string; data: () => unknown }> });
      },
      (error) => {
        if (!active) return;
        if (!usingFallback && isMissingIndexError(error)) {
          usingFallback = true;
          if (currentUnsub) {
            currentUnsub();
            currentUnsub = null;
          }
          attach(fallbackQuery);
          return;
        }
        reportFirestoreSubscriptionError(error, OperationType.LIST, path, onError);
      }
    );
  };

  attach(orderedQuery);

  return () => {
    active = false;
    if (currentUnsub) {
      currentUnsub();
      currentUnsub = null;
    }
  };
}

export function subscribePublicUsers(
  onData: (users: UserPublic[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'users'), where('isPublic', '==', true), limit(250));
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
            privacyMode: raw.privacyMode === 'friends' ? 'friends' : 'public',
            theme: raw.theme === 'dark' ? 'dark' : 'light',
            language: raw.language === 'en' ? 'en' : 'bn',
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
      reportFirestoreSubscriptionError(error, OperationType.LIST, 'users', onError);
    }
  );
}

export function subscribePosts(
  onData: (posts: Post[]) => void,
  maxItems = 40,
  onError?: (err: Error) => void
): Unsubscribe {
  const orderedQ = query(
    collection(db, 'posts'),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const fallbackQ = query(
    collection(db, 'posts'),
    where('visibility', '==', 'public'),
    limit(Math.max(maxItems, 120))
  );
  return subscribeWithOrderedFallback<Post>(
    orderedQ,
    fallbackQ,
    'posts',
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
      onData(list.slice(0, maxItems));
    },
    onError
  );
}

export function subscribeVideoPosts(
  onData: (posts: Post[]) => void,
  maxItems = 40,
  onError?: (err: Error) => void
): Unsubscribe {
  const orderedQ = query(
    collection(db, 'posts'),
    where('visibility', '==', 'public'),
    where('mediaType', '==', 'video'),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const fallbackQ = query(
    collection(db, 'posts'),
    where('visibility', '==', 'public'),
    where('mediaType', '==', 'video'),
    limit(Math.max(maxItems, 80))
  );
  return subscribeWithOrderedFallback<Post>(
    orderedQ,
    fallbackQ,
    'posts(videos)',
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
      onData(list.slice(0, maxItems));
    },
    onError
  );
}

export function subscribePostLikeStatus(
  postId: string,
  userId: string,
  onData: (liked: boolean) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const likeRef = doc(db, 'posts', postId, 'likes', userId);
  return onSnapshot(
    likeRef,
    (snap) => {
      onData(snap.exists());
    },
    (error) => {
      reportFirestoreSubscriptionError(
        error,
        OperationType.GET,
        `posts/${postId}/likes/${userId}`,
        onError
      );
    }
  );
}

export function subscribePostComments(
  postId: string,
  onData: (comments: PostComment[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const orderedQ = query(
    collection(db, 'posts', postId, 'comments'),
    orderBy('createdAt', 'asc'),
    limit(120)
  );
  const fallbackQ = query(
    collection(db, 'posts', postId, 'comments'),
    where('postId', '==', postId),
    limit(120)
  );
  return subscribeWithOrderedFallback<PostComment>(
    orderedQ,
    fallbackQ,
    `posts/${postId}/comments`,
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
    onError
  );
}

export function subscribeFriendships(
  userId: string,
  onData: (friendships: Friendship[]) => void,
  onError?: (err: Error) => void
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
      reportFirestoreSubscriptionError(error, OperationType.LIST, 'friendships', onError);
    }
  );
}

export function subscribeNotifications(
  userId: string,
  onData: (items: NotificationItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const orderedQ = query(
    collection(db, 'notifications'),
    where('recipientId', '==', userId),
    orderBy('createdAt', 'desc'),
    limit(60)
  );
  const fallbackQ = query(
    collection(db, 'notifications'),
    where('recipientId', '==', userId),
    limit(100)
  );
  return subscribeWithOrderedFallback<NotificationItem>(
    orderedQ,
    fallbackQ,
    'notifications',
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
      onData(list.slice(0, 60));
    },
    onError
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
    console.warn('Presence update skipped:', error);
  }
}

export function subscribeConversations(
  userId: string,
  onData: (conversations: Conversation[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const orderedQ = query(
    collection(db, 'conversations'),
    where('participants', 'array-contains', userId),
    orderBy('lastMessageTime', 'desc'),
    limit(80)
  );
  const fallbackQ = query(
    collection(db, 'conversations'),
    where('participants', 'array-contains', userId),
    limit(80)
  );
  return subscribeWithOrderedFallback<Conversation>(
    orderedQ,
    fallbackQ,
    'conversations',
    (snap) => {
      const list = snap.docs.map((d) => d.data() as Conversation);
      list.sort((a, b) => {
        const ta = a.lastMessageTime?.toMillis?.() ?? a.createdAt?.toMillis?.() ?? Date.now();
        const tb = b.lastMessageTime?.toMillis?.() ?? b.createdAt?.toMillis?.() ?? Date.now();
        return tb - ta;
      });
      onData(list);
    },
    onError
  );
}

export function subscribeUserMessages(
  userId: string,
  onData: (messages: ChatMessage[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const orderedQ = query(
    collection(db, 'messages'),
    where('participants', 'array-contains', userId),
    orderBy('createdAt', 'desc'),
    limit(250)
  );
  const fallbackQ = query(
    collection(db, 'messages'),
    where('participants', 'array-contains', userId),
    limit(400)
  );
  return subscribeWithOrderedFallback<ChatMessage>(
    orderedQ,
    fallbackQ,
    'messages',
    (snap) => {
      const list = snap.docs.map((d) => d.data() as ChatMessage);
      list.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? Date.now();
        const tb = b.createdAt?.toMillis?.() ?? Date.now();
        return ta - tb;
      });
      onData(list);
    },
    onError
  );
}

export function subscribeConversationMessages(
  conversationId: string,
  currentUserId: string,
  onData: (messages: ChatMessage[]) => void,
  maxItems = 150,
  onError?: (err: Error) => void
): Unsubscribe {
  const orderedQ = query(
    collection(db, 'messages'),
    where('participants', 'array-contains', currentUserId),
    where('conversationId', '==', conversationId),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const fallbackQ = query(
    collection(db, 'messages'),
    where('participants', 'array-contains', currentUserId),
    where('conversationId', '==', conversationId),
    limit(maxItems)
  );
  return subscribeWithOrderedFallback<ChatMessage>(
    orderedQ,
    fallbackQ,
    `messages/${conversationId}`,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as ChatMessage);
      list.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? Date.now();
        const tb = b.createdAt?.toMillis?.() ?? Date.now();
        return ta - tb;
      });
      onData(list);
    },
    onError
  );
}

const inFlightConversations = new Map<string, Promise<Conversation>>();
const inFlightReadKeys = new Set<string>();
const inFlightDeliveredIds = new Set<string>();
const lastTypingSentAt = new Map<string, number>();

export function buildMessagePreview(msg: Partial<ChatMessage>): string {
  if (msg.deletedForEveryone) {
    return '🚫 একটি মেসেজ মুছে ফেলা হয়েছে';
  }
  const text = (msg.text || '').trim();
  if (text) return clampStr(text, 200);
  if (msg.videoURL) return '🎬 ভিডিও পাঠিয়েছেন';
  if (msg.imageURL) return '📷 ছবি পাঠিয়েছেন';
  if (msg.audioURL) return '🎤 ভয়েস মেসেজ পাঠিয়েছেন';
  if (msg.fileURL) return clampStr(`📎 ${msg.fileName || 'ডকুমেন্ট'}`, 200);
  return '';
}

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
      type: 'direct',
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
      type: 'direct' as const,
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
        // Ignore fallback probe error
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

export async function createGroupConversation(params: {
  creator: UserPublic;
  groupName: string;
  memberIds: string[];
  groupPhoto?: string;
}): Promise<Conversation> {
  const { creator, groupName, memberIds, groupPhoto } = params;
  const safeName = clampStr(groupName, 60);
  if (!safeName) {
    throw new Error('গ্রুপের একটি নাম লিখুন।');
  }
  const uniqueMembers = Array.from(
    new Set([creator.uid, ...memberIds.filter((id) => Boolean(id))])
  ).slice(0, 30);
  if (uniqueMembers.length < 2) {
    throw new Error('গ্রুপ তৈরি করতে অন্তত ১ জন বন্ধু নির্বাচন করুন।');
  }

  const rawId = doc(collection(db, 'conversations')).id;
  const groupId = `grp_${rawId}`;
  const unreadCounts: Record<string, number> = {};
  for (const uid of uniqueMembers) {
    unreadCounts[uid] = 0;
  }
  const introMessage = clampStr(`${creator.displayName} গ্রুপ তৈরি করেছেন`, 200);
  const safePhoto = (groupPhoto || '').slice(0, 450000);

  const payload = {
    conversationId: groupId,
    type: 'group' as const,
    participants: uniqueMembers,
    groupName: safeName,
    ...(safePhoto ? { groupPhoto: safePhoto } : {}),
    createdBy: creator.uid,
    adminIds: [creator.uid],
    lastMessage: introMessage,
    lastMessageSenderId: creator.uid,
    lastMessageTime: serverTimestamp(),
    unreadCounts,
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'conversations', groupId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `conversations/${groupId}`);
  }

  return {
    conversationId: groupId,
    type: 'group',
    participants: uniqueMembers,
    groupName: safeName,
    ...(safePhoto ? { groupPhoto: safePhoto } : {}),
    createdBy: creator.uid,
    adminIds: [creator.uid],
    lastMessage: introMessage,
    lastMessageSenderId: creator.uid,
    unreadCounts,
  };
}

export async function updateGroupConversation(params: {
  conversation: Conversation;
  currentUserId: string;
  groupName?: string;
  groupPhoto?: string;
  memberIds?: string[];
  adminIds?: string[];
  systemNotice?: string;
}): Promise<void> {
  const { conversation, currentUserId } = params;
  if (conversation.type !== 'group') {
    throw new Error('এটি গ্রুপ চ্যাট নয়।');
  }
  const existingAdmins = conversation.adminIds || [];
  if (!existingAdmins.includes(currentUserId)) {
    throw new Error('শুধুমাত্র গ্রুপ অ্যাডমিন গ্রুপের তথ্য পরিবর্তন করতে পারবেন।');
  }

  const nextName = clampStr(params.groupName ?? conversation.groupName ?? 'গ্রুপ চ্যাট', 60);
  if (!nextName) {
    throw new Error('গ্রুপের নাম খালি রাখা যাবে না।');
  }
  const nextMembers = params.memberIds
    ? Array.from(new Set(params.memberIds.filter(Boolean))).slice(0, 30)
    : conversation.participants;
  if (nextMembers.length < 2) {
    throw new Error('গ্রুপে অন্তত ২ জন সদস্য থাকতে হবে।');
  }
  const requestedAdmins = (params.adminIds ?? existingAdmins).filter((id) =>
    nextMembers.includes(id)
  );
  const nextAdmins = requestedAdmins.length > 0 ? requestedAdmins : [nextMembers[0]];
  const nextUnread: Record<string, number> = {};
  for (const uid of nextMembers) {
    nextUnread[uid] = conversation.unreadCounts?.[uid] ?? 0;
  }

  const updates: Record<string, unknown> = {
    groupName: nextName,
    participants: nextMembers,
    adminIds: nextAdmins,
    unreadCounts: nextUnread,
  };
  if (params.groupPhoto !== undefined) {
    updates.groupPhoto = params.groupPhoto.slice(0, 450000);
  }
  if (params.systemNotice) {
    updates.lastMessage = clampStr(params.systemNotice, 200);
    updates.lastMessageSenderId = currentUserId;
    updates.lastMessageTime = serverTimestamp();
  }

  try {
    await updateDoc(doc(db, 'conversations', conversation.conversationId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${conversation.conversationId}`);
  }
}

export async function leaveGroupConversation(
  conversation: Conversation,
  currentUser: UserPublic
): Promise<void> {
  if (conversation.type !== 'group') return;
  const remaining = conversation.participants.filter((id) => id !== currentUser.uid);
  if (remaining.length < 2) {
    throw new Error('গ্রুপে অন্তত ২ জন সদস্য থাকা আবশ্যক।');
  }
  const currentAdmins = conversation.adminIds || [];
  let nextAdmins = currentAdmins.filter((id) => id !== currentUser.uid);
  if (nextAdmins.length === 0) {
    if (!currentAdmins.includes(currentUser.uid)) {
      throw new Error('গ্রুপ ছেড়ে যেতে অন্তত একজন অ্যাডমিন থাকা প্রয়োজন।');
    }
    nextAdmins = [remaining[0]];
  }
  const nextUnread: Record<string, number> = {};
  for (const uid of remaining) {
    nextUnread[uid] = conversation.unreadCounts?.[uid] ?? 0;
  }

  try {
    await updateDoc(doc(db, 'conversations', conversation.conversationId), {
      participants: remaining,
      adminIds: nextAdmins,
      unreadCounts: nextUnread,
      lastMessage: clampStr(`${currentUser.displayName} গ্রুপ ছেড়েছেন`, 200),
      lastMessageSenderId: currentUser.uid,
      lastMessageTime: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `conversations/${conversation.conversationId}`);
  }
}

export async function sendChatMessage(params: {
  currentUserId: string;
  friendId?: string;
  conversationId?: string;
  senderName?: string;
  senderPhoto?: string;
  existingConversation?: Conversation;
  text: string;
  imageFile?: File | null;
  imageDataURL?: string;
  videoURL?: string;
  videoThumbURL?: string;
  audioURL?: string;
  audioDuration?: number;
  mediaType?: MediaType;
  replyTo?: ReplyPreview;
  forwardedFrom?: string;
  forwardedMedia?: {
    imageURL?: string;
    videoURL?: string;
    videoThumbURL?: string;
    audioURL?: string;
    audioDuration?: number;
    fileURL?: string;
    fileName?: string;
    fileSize?: number;
    fileMime?: string;
    mediaType?: MediaType;
  };
  messageId?: string;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  const {
    currentUserId,
    friendId,
    conversationId: explicitConvId,
    senderName,
    senderPhoto,
    existingConversation,
    text,
    imageFile,
    imageDataURL,
    videoURL,
    videoThumbURL,
    audioURL,
    audioDuration,
    mediaType: explicitMediaType,
    replyTo,
    forwardedFrom,
    forwardedMedia,
    messageId,
    onProgress,
  } = params;

  const isGroup =
    existingConversation?.type === 'group' ||
    Boolean(explicitConvId && explicitConvId.startsWith('grp_'));

  let targetConvId = explicitConvId || existingConversation?.conversationId || '';
  let participants: string[] = existingConversation?.participants || [];

  if (!isGroup) {
    const resolvedFriendId =
      friendId || participants.find((id) => id !== currentUserId) || '';
    if (!resolvedFriendId) {
      throw new Error('অবৈধ চ্যাট প্রাপক।');
    }
    const pair = getPairId(currentUserId, resolvedFriendId);
    targetConvId = pair.pairId;
    participants = pair.users;
  }

  if (!targetConvId || participants.length < 2) {
    throw new Error('কথোপকথন খুঁজে পাওয়া যায়নি।');
  }

  if (!isGroup && existingConversation?.blockedBy) {
    const blocked = Object.values(existingConversation.blockedBy).some(Boolean);
    if (blocked) {
      throw new Error('ব্লক করা অবস্থায় মেসেজ পাঠানো যাবে না।');
    }
  }

  const path = `messages`;
  const safeText = text.trim().slice(0, 2000);
  if (imageFile) {
    validateImageFile(imageFile);
  }

  const finalVideoURL = (videoURL || forwardedMedia?.videoURL || '').trim().slice(0, 2048);
  const finalVideoThumbURL = (videoThumbURL || forwardedMedia?.videoThumbURL || '').slice(0, 140000);
  const finalAudioURL = (audioURL || forwardedMedia?.audioURL || '').trim().slice(0, 2048);
  const finalAudioDuration = audioDuration ?? forwardedMedia?.audioDuration;
  const finalFileURL = forwardedMedia?.fileURL || '';
  const finalFileName = forwardedMedia?.fileName || '';
  const finalFileSize = forwardedMedia?.fileSize;
  const finalFileMime = forwardedMedia?.fileMime || '';

  const hasHostedOrForwardedMedia = Boolean(
    finalVideoURL || finalAudioURL || finalFileURL || forwardedMedia?.imageURL
  );

  if (!safeText && !imageFile && !imageDataURL && !hasHostedOrForwardedMedia) {
    throw new Error('মেসেজ বা মিডিয়া দিন।');
  }

  const msgRef = messageId ? doc(db, 'messages', messageId) : doc(collection(db, 'messages'));
  let finalImageURL = imageDataURL ? imageDataURL.slice(0, 500000) : forwardedMedia?.imageURL || '';
  let mediaType: MediaType =
    explicitMediaType ||
    forwardedMedia?.mediaType ||
    (finalVideoURL
      ? 'video'
      : finalAudioURL
      ? 'audio'
      : finalImageURL
      ? 'image'
      : 'text');

  if (imageFile) {
    mediaType = 'image';
    onProgress?.(35);
    const { dataUrl } = await compressImageToAssets(imageFile, 1080, 300000);
    finalImageURL = dataUrl.slice(0, 500000);
    onProgress?.(100);
  }

  try {
    const preview = clampStr(
      safeText ||
        (finalVideoURL
          ? '🎬 ভিডিও পাঠিয়েছেন'
          : finalImageURL
          ? '📷 ছবি পাঠিয়েছেন'
          : finalAudioURL
          ? '🎤 ভয়েস মেসেজ পাঠিয়েছেন'
          : finalFileURL
          ? `📎 ${finalFileName || 'ডকুমেন্ট'}`
          : ''),
      200
    );

    const convRef = doc(db, 'conversations', targetConvId);
    if (!existingConversation && !isGroup) {
      const otherUid = participants.find((id) => id !== currentUserId) || '';
      if (otherUid) {
        await openOrCreateConversation(currentUserId, otherUid);
      }
    }

    const convUpdates: Record<string, unknown> = {
      lastMessage: preview,
      lastMessageSenderId: currentUserId,
      lastMessageTime: serverTimestamp(),
      [`unreadCounts.${currentUserId}`]: 0,
    };
    const receiverIds: string[] = [];
    for (const uid of participants) {
      if (uid !== currentUserId) {
        convUpdates[`unreadCounts.${uid}`] = increment(1);
        if (!existingConversation?.mutedBy?.[uid]) {
          receiverIds.push(uid);
        }
      }
    }

    const batch = writeBatch(db);
    batch.update(convRef, convUpdates);

    const cleanReply: ReplyPreview | undefined = replyTo
      ? {
          messageId: replyTo.messageId,
          senderId: replyTo.senderId,
          senderName: clampStr(replyTo.senderName, 60) || 'সদস্য',
          preview: clampStr(replyTo.preview, 200) || 'মেসেজ',
          ...(replyTo.mediaType ? { mediaType: replyTo.mediaType } : {}),
        }
      : undefined;

    batch.set(msgRef, {
      messageId: msgRef.id,
      conversationId: targetConvId,
      participants,
      senderId: currentUserId,
      text: safeText,
      imageURL: finalVideoURL || finalAudioURL ? '' : finalImageURL,
      ...(finalVideoURL
        ? {
            videoURL: finalVideoURL,
            videoThumbURL: finalVideoThumbURL,
          }
        : {}),
      ...(finalAudioURL
        ? {
            audioURL: finalAudioURL,
            ...(finalAudioDuration !== undefined ? { audioDuration: finalAudioDuration } : {}),
          }
        : {}),
      ...(finalFileURL
        ? {
            fileURL: finalFileURL,
            fileName: finalFileName,
            ...(finalFileSize !== undefined ? { fileSize: finalFileSize } : {}),
            ...(finalFileMime ? { fileMime: finalFileMime } : {}),
          }
        : {}),
      mediaType,
      ...(cleanReply ? { replyTo: cleanReply } : {}),
      ...(forwardedFrom ? { forwardedFrom: clampStr(forwardedFrom, 60) } : {}),
      deliveredTo: { [currentUserId]: true },
      readBy: { [currentUserId]: true },
      createdAt: serverTimestamp(),
      isRead: false,
    });

    await batch.commit();

    if (receiverIds.length > 0) {
      void notifyNewChatMessage({
        messageId: msgRef.id,
        conversationId: targetConvId,
        senderId: currentUserId,
        receiverId: receiverIds[0],
        receiverIds: isGroup ? receiverIds : undefined,
        groupName: isGroup ? existingConversation?.groupName : undefined,
        senderName,
        senderPhoto,
        preview,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markMessagesDelivered(
  currentUserId: string,
  incomingMessages: ChatMessage[]
): Promise<void> {
  if (!currentUserId || isFirestoreBackgroundWritesPaused()) return;
  const pending = incomingMessages
    .filter(
      (m) =>
        m.senderId !== currentUserId &&
        !m.isRead &&
        !m.deliveredTo?.[currentUserId] &&
        !inFlightDeliveredIds.has(`${currentUserId}:${m.messageId}`)
    )
    .slice(0, 30);

  if (pending.length === 0) return;
  for (const m of pending) {
    inFlightDeliveredIds.add(`${currentUserId}:${m.messageId}`);
  }

  try {
    const batch = writeBatch(db);
    for (const m of pending) {
      batch.update(doc(db, 'messages', m.messageId), {
        [`deliveredTo.${currentUserId}`]: true,
      });
    }
    await batch.commit();
  } catch (error) {
    noteFirestoreWriteResult(error);
  } finally {
    for (const m of pending) {
      inFlightDeliveredIds.delete(`${currentUserId}:${m.messageId}`);
    }
  }
}

export async function markConversationRead(
  conversation: Conversation | undefined,
  currentUserId: string,
  unreadIncomingMessages: ChatMessage[]
): Promise<void> {
  const unreadMsgs = unreadIncomingMessages
    .filter(
      (m) =>
        m.senderId !== currentUserId &&
        (!m.isRead || !m.readBy?.[currentUserId])
    )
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
      batch.update(doc(db, 'messages', msg.messageId), {
        isRead: true,
        [`readBy.${currentUserId}`]: true,
        [`deliveredTo.${currentUserId}`]: true,
      });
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

export async function editChatMessage(
  message: ChatMessage,
  newText: string,
  conversation: Conversation | undefined,
  isLatestMessage: boolean
): Promise<void> {
  const safeText = newText.trim().slice(0, 2000);
  if (!safeText) {
    throw new Error('মেসেজ খালি রাখা যাবে না।');
  }
  const path = `messages/${message.messageId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messages', message.messageId), {
      text: safeText,
      isEdited: true,
      editedAt: serverTimestamp(),
    });
    if (
      isLatestMessage &&
      conversation &&
      conversation.lastMessageSenderId === message.senderId
    ) {
      batch.update(doc(db, 'conversations', conversation.conversationId), {
        lastMessage: clampStr(safeText, 200),
        lastMessageSenderId: message.senderId,
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleMessageReaction(
  message: ChatMessage,
  currentUserId: string,
  emoji: string
): Promise<void> {
  const path = `messages/${message.messageId}`;
  const current = message.reactions || {};
  const nextReactions: Record<string, string> = { ...current };
  if (nextReactions[currentUserId] === emoji) {
    delete nextReactions[currentUserId];
  } else {
    nextReactions[currentUserId] = emoji.slice(0, 16);
  }
  try {
    await updateDoc(doc(db, 'messages', message.messageId), {
      reactions: nextReactions,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMessageForMe(
  message: ChatMessage,
  currentUserId: string
): Promise<void> {
  const path = `messages/${message.messageId}`;
  try {
    await updateDoc(doc(db, 'messages', message.messageId), {
      [`deletedFor.${currentUserId}`]: true,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMessageForEveryone(
  message: ChatMessage,
  conversation: Conversation | undefined,
  remainingConversationMessages: ChatMessage[]
): Promise<void> {
  const path = `messages/${message.messageId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messages', message.messageId), {
      deletedForEveryone: true,
      text: '',
      imageURL: '',
      videoURL: '',
      videoThumbURL: '',
      audioURL: '',
      fileURL: '',
      fileName: '',
      mediaType: 'text',
      reactions: {},
    });

    if (conversation && conversation.lastMessageSenderId === message.senderId) {
      const latestRemaining =
        remainingConversationMessages[remainingConversationMessages.length - 1];
      const isLatestTarget =
        !latestRemaining ||
        (latestRemaining.createdAt?.toMillis?.() ?? 0) <=
          (message.createdAt?.toMillis?.() ?? Date.now());
      if (isLatestTarget) {
        batch.update(doc(db, 'conversations', conversation.conversationId), {
          lastMessage: '🚫 একটি মেসেজ মুছে ফেলা হয়েছে',
          lastMessageSenderId: message.senderId,
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteChatMessage(
  message: ChatMessage,
  conversation: Conversation | undefined,
  remainingConversationMessages: ChatMessage[]
): Promise<void> {
  return deleteMessageForEveryone(message, conversation, remainingConversationMessages);
}

export async function togglePinMessage(
  conversationId: string,
  message: ChatMessage | null,
  currentUserId: string
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    if (message) {
      await updateDoc(doc(db, 'conversations', conversationId), {
        pinnedMessageId: message.messageId,
        pinnedMessagePreview: clampStr(buildMessagePreview(message) || 'পিন করা মেসেজ', 200),
        pinnedBy: currentUserId,
      });
    } else {
      await updateDoc(doc(db, 'conversations', conversationId), {
        pinnedMessageId: '',
        pinnedMessagePreview: '',
        pinnedBy: '',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleConversationMute(
  conversationId: string,
  currentUserId: string,
  muted: boolean
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      [`mutedBy.${currentUserId}`]: muted,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleConversationArchive(
  conversationId: string,
  currentUserId: string,
  archived: boolean
): Promise<void> {
  const path = `conversations/${conversationId}`;
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      [`archivedBy.${currentUserId}`]: archived,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleBlockUserInConversation(
  currentUserId: string,
  friendId: string,
  existingConversation: Conversation | undefined,
  block: boolean
): Promise<void> {
  const { pairId, users } = getPairId(currentUserId, friendId);
  const convId = existingConversation?.conversationId || pairId;
  const path = `conversations/${convId}`;
  try {
    if (existingConversation) {
      await updateDoc(doc(db, 'conversations', convId), {
        [`blockedBy.${currentUserId}`]: block,
      });
    } else if (block) {
      await setDoc(doc(db, 'conversations', convId), {
        conversationId: convId,
        type: 'direct',
        participants: users,
        lastMessage: '',
        lastMessageSenderId: '',
        lastMessageTime: serverTimestamp(),
        unreadCounts: {
          [users[0]]: 0,
          [users[1]]: 0,
        },
        blockedBy: { [currentUserId]: true },
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

let rtdbTypingUnavailable = false;
const activeDisconnectRefs = new Set<string>();

export async function setTypingStatus(
  conversationId: string,
  currentUserId: string,
  isTyping: boolean,
  participantIds?: string[]
): Promise<void> {
  if (!conversationId || !currentUserId) return;
  if (participantIds && participantIds.length > 0 && !participantIds.includes(currentUserId)) {
    return;
  }

  const key = `${conversationId}:${currentUserId}`;
  const now = Date.now();
  const prevAt = lastTypingSentAt.get(key) ?? 0;
  if (isTyping && now - prevAt < 1800) return;
  lastTypingSentAt.set(key, isTyping ? now : 0);

  if (rtdb && !rtdbTypingUnavailable) {
    try {
      const nodeRef = rtdbRef(rtdb, `typing/${conversationId}/${currentUserId}`);
      if (isTyping) {
        if (!activeDisconnectRefs.has(key)) {
          activeDisconnectRefs.add(key);
          void onDisconnect(nodeRef).remove().catch(() => {});
          if (conversationId.startsWith('grp_')) {
            void rtdbSet(
              rtdbRef(rtdb, `conversationMembers/${conversationId}/${currentUserId}`),
              true
            ).catch(() => {});
          }
        }
        await rtdbSet(nodeRef, { isTyping: true, updatedAt: now });
      } else {
        activeDisconnectRefs.delete(key);
        await rtdbRemove(nodeRef);
      }
      return;
    } catch {
      rtdbTypingUnavailable = true;
    }
  }

  if (isFirestoreBackgroundWritesPaused()) return;
  try {
    await updateDoc(doc(db, 'conversations', conversationId), {
      [`typingBy.${currentUserId}`]: isTyping ? now : 0,
    });
  } catch (error) {
    noteFirestoreWriteResult(error);
  }
}

export function subscribeConversationTyping(
  conversationId: string,
  currentUserId: string,
  participantIds: string[],
  onTypingUids: (uids: string[]) => void
): Unsubscribe {
  if (!rtdb || rtdbTypingUnavailable || !conversationId || !currentUserId) {
    onTypingUids([]);
    return () => {};
  }

  const allowedSet = new Set(participantIds);
  if (conversationId.startsWith('grp_') && allowedSet.has(currentUserId)) {
    void rtdbSet(
      rtdbRef(rtdb, `conversationMembers/${conversationId}/${currentUserId}`),
      true
    ).catch(() => {});
  }

  let latestSnapshot: Record<string, { isTyping?: boolean; updatedAt?: number }> | null = null;
  let active = true;

  const emit = () => {
    if (!active) return;
    if (!latestSnapshot || typeof latestSnapshot !== 'object') {
      onTypingUids([]);
      return;
    }
    const now = Date.now();
    const uids: string[] = [];
    for (const [uid, entry] of Object.entries(latestSnapshot)) {
      if (uid === currentUserId) continue;
      if (allowedSet.size > 0 && !allowedSet.has(uid)) continue;
      if (
        entry &&
        entry.isTyping === true &&
        typeof entry.updatedAt === 'number' &&
        now - entry.updatedAt < 7500
      ) {
        uids.push(uid);
      }
    }
    onTypingUids(uids);
  };

  const typingNode = rtdbRef(rtdb, `typing/${conversationId}`);
  const unsub = onValue(
    typingNode,
    (snap) => {
      latestSnapshot = snap.val() as Record<string, { isTyping?: boolean; updatedAt?: number }> | null;
      emit();
    },
    () => {
      rtdbTypingUnavailable = true;
      onTypingUids([]);
    }
  );

  const sweepTimer = window.setInterval(emit, 2000);

  return () => {
    active = false;
    window.clearInterval(sweepTimer);
    unsub();
  };
}

// --- Persistent 24-Hour Stories APIs ---

const STORY_TTL_MS = 24 * 60 * 60 * 1000;
const viewedStorySessionKeys = new Set<string>();

export function subscribeStories(
  onData: (stories: StoryItem[]) => void,
  maxItems = 80,
  onError?: (err: Error) => void
): Unsubscribe {
  const orderedQ = query(
    collection(db, 'stories'),
    where('visibility', '==', 'public'),
    orderBy('createdAt', 'desc'),
    limit(maxItems)
  );
  const fallbackQ = query(
    collection(db, 'stories'),
    where('visibility', '==', 'public'),
    limit(Math.max(maxItems, 100))
  );
  return subscribeWithOrderedFallback<StoryItem>(
    orderedQ,
    fallbackQ,
    'stories',
    (snap) => {
      const now = Date.now();
      const activeList = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StoryItem, 'id'>),
        }))
        .filter((story) => {
          const expiresAtMs =
            story.expiresAt?.toMillis?.() ??
            ((story.createdAt?.toMillis?.() ?? now) + STORY_TTL_MS);
          return expiresAtMs > now;
        })
        .sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? Date.now();
          const tb = b.createdAt?.toMillis?.() ?? Date.now();
          return tb - ta;
        });
      onData(activeList.slice(0, maxItems));
    },
    onError
  );
}

export async function createStory(
  author: UserPublic,
  payload: {
    mediaType: StoryMediaType;
    imageFile?: File | null;
    mediaURL?: string;
    videoThumbURL?: string;
    caption?: string;
    backgroundStyle?: PostBackgroundStyle;
  }
): Promise<string> {
  const path = 'stories';
  const activeUser = auth.currentUser;
  if (!activeUser || activeUser.uid !== author.uid) {
    throw new Error('Access Denied: স্টোরি শেয়ার করতে লগইন করুন।');
  }

  const safeCaption = (payload.caption || '').trim().slice(0, 300);
  let finalMediaURL = (payload.mediaURL || '').trim().slice(0, 500000);
  const finalThumbURL = (payload.videoThumbURL || '').trim().slice(0, 150000);

  if (payload.mediaType === 'image' && payload.imageFile) {
    validateImageFile(payload.imageFile);
    const { dataUrl } = await compressImageToAssets(payload.imageFile, 1080, 340000);
    finalMediaURL = dataUrl.slice(0, 500000);
  }

  if (payload.mediaType === 'video' && (!finalMediaURL || !finalMediaURL.startsWith('https://'))) {
    throw new Error('ভিডিও স্টোরির জন্য নিরাপদ https:// ভিডিও লিংক প্রয়োজন।');
  }

  if (payload.mediaType === 'image' && !finalMediaURL) {
    throw new Error('স্টোরির জন্য একটি ছবি নির্বাচন করুন।');
  }

  if (payload.mediaType === 'text' && !safeCaption) {
    throw new Error('টেক্সট স্টোরির জন্য কিছু লিখুন।');
  }

  const storyRef = doc(collection(db, 'stories'));
  const expiresAt = Timestamp.fromMillis(Date.now() + STORY_TTL_MS);
  const backgroundStyle: PostBackgroundStyle =
    payload.backgroundStyle && payload.backgroundStyle !== 'none'
      ? payload.backgroundStyle
      : payload.mediaType === 'text'
      ? 'navy-royal'
      : 'none';

  try {
    await setDoc(storyRef, {
      authorId: activeUser.uid,
      authorName: clampStr(author.displayName, 60) || 'সদস্য',
      authorPhoto: author.photoURL.slice(0, 450000),
      mediaType: payload.mediaType,
      mediaURL: payload.mediaType === 'text' ? '' : finalMediaURL,
      ...(finalThumbURL ? { videoThumbURL: finalThumbURL } : {}),
      caption: safeCaption,
      ...(backgroundStyle !== 'none' ? { backgroundStyle } : {}),
      visibility: 'public',
      reactions: {},
      viewsCount: 0,
      createdAt: serverTimestamp(),
      expiresAt,
    });
    return storyRef.id;
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      throw new Error('Access Denied: স্টোরি প্রকাশ করার অনুমতি পাওয়া যায়নি।');
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteStory(storyOrId: string | StoryItem): Promise<void> {
  const storyId = typeof storyOrId === 'string' ? storyOrId : storyOrId.id;
  const path = `stories/${storyId}`;
  const activeUser = auth.currentUser;
  if (!activeUser) {
    throw new Error('Access Denied: স্টোরি ডিলিট করতে লগইন করুন।');
  }

  const storyRef = doc(db, 'stories', storyId);
  try {
    const snap = await getDoc(storyRef);
    if (!snap.exists()) return;
    const creatorUid = snap.data()?.authorId;
    if (typeof creatorUid !== 'string' || creatorUid !== activeUser.uid) {
      const adminAllowed = await checkIsUserAdmin(activeUser);
      if (!adminAllowed) {
        throw new Error('Access Denied: অন্য ব্যবহারকারীর স্টোরি ডিলিট করার অনুমতি আপনার নেই।');
      }
    }
    await deleteDoc(storyRef);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Access Denied:')) {
      throw error;
    }
    if (isPermissionDeniedError(error)) {
      throw new Error('Access Denied: স্টোরি ডিলিট করার অনুমতি পাওয়া যায়নি।');
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function markStoryViewed(story: StoryItem, currentUser: UserPublic): Promise<void> {
  if (!story?.id || !currentUser?.uid) return;
  if (story.authorId === currentUser.uid) return;
  if (isFirestoreBackgroundWritesPaused()) return;

  const sessionKey = `${story.id}:${currentUser.uid}`;
  if (viewedStorySessionKeys.has(sessionKey)) return;
  viewedStorySessionKeys.add(sessionKey);

  try {
    const viewRef = doc(db, 'stories', story.id, 'views', currentUser.uid);
    const existingView = await getDoc(viewRef);
    if (existingView.exists()) {
      return;
    }

    const batch = writeBatch(db);
    batch.set(viewRef, {
      userId: currentUser.uid,
      storyId: story.id,
      displayName: clampStr(currentUser.displayName, 60) || 'সদস্য',
      photoURL: currentUser.photoURL.slice(0, 450000),
      viewedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'stories', story.id), {
      viewsCount: increment(1),
    });
    await batch.commit();
  } catch (error) {
    viewedStorySessionKeys.delete(sessionKey);
    noteFirestoreWriteResult(error);
  }
}

export function subscribeStoryViews(
  storyId: string,
  onData: (views: StoryViewEntry[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const orderedQ = query(
    collection(db, 'stories', storyId, 'views'),
    orderBy('viewedAt', 'desc'),
    limit(100)
  );
  const fallbackQ = query(
    collection(db, 'stories', storyId, 'views'),
    where('storyId', '==', storyId),
    limit(100)
  );
  return subscribeWithOrderedFallback<StoryViewEntry>(
    orderedQ,
    fallbackQ,
    `stories/${storyId}/views`,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as StoryViewEntry);
      list.sort((a, b) => {
        const ta = a.viewedAt?.toMillis?.() ?? Date.now();
        const tb = b.viewedAt?.toMillis?.() ?? Date.now();
        return tb - ta;
      });
      onData(list);
    },
    onError
  );
}

export async function reactToStory(
  story: StoryItem,
  currentUser: UserPublic,
  emoji: string | null
): Promise<void> {
  const path = `stories/${story.id}`;
  try {
    const storyRef = doc(db, 'stories', story.id);
    const batch = writeBatch(db);
    if (emoji === null) {
      batch.update(storyRef, {
        [`reactions.${currentUser.uid}`]: deleteField(),
      });
    } else {
      const cleanEmoji = emoji.trim().slice(0, 16);
      batch.update(storyRef, {
        [`reactions.${currentUser.uid}`]: cleanEmoji,
      });

      if (story.authorId !== currentUser.uid) {
        const notifRef = doc(collection(db, 'notifications'));
        batch.set(notifRef, {
          recipientId: story.authorId,
          actorId: currentUser.uid,
          actorName: clampStr(currentUser.displayName, 60),
          actorPhoto: currentUser.photoURL.slice(0, 450000),
          type: 'story_reaction',
          postId: story.id,
          message: clampStr(`${currentUser.displayName} আপনার স্টোরিতে ${cleanEmoji} রিঅ্যাক্ট করেছেন`, 200),
          read: false,
          createdAt: serverTimestamp(),
        });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
