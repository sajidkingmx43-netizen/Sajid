/**
 * Security Rules Verification Spec — brothers Social Media & Messenger
 * Documents the Dirty Dozen attack payloads verified against firestore.rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  reason: string;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Feed Read',
    collection: 'posts/post1',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'isSignedIn() is false when request.auth == null',
  },
  {
    id: 2,
    name: 'PII Cross-Read',
    collection: 'users/victimUid/private/info',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'isOwner(victimUid) fails for attackerUid',
  },
  {
    id: 3,
    name: 'Shadow Ghost Field on Profile',
    collection: 'users/attackerUid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().keys().hasOnly(...) rejects extra isAdmin field',
  },
  {
    id: 4,
    name: 'Author Spoofing on Post',
    collection: 'posts/p1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().authorId == request.auth.uid rejects spoofed authorId',
  },
  {
    id: 5,
    name: 'Fake Initial Like Count',
    collection: 'posts/p1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().likesCount == 0 rejects initial likesCount: 999',
  },
  {
    id: 6,
    name: 'Empty Post Payload',
    collection: 'posts/p1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidPost requires text.size() > 0 || imageURL.size() > 0 || videoURL.size() > 0',
  },
  {
    id: 7,
    name: 'Orphaned Comment',
    collection: 'posts/missingPost/comments/c1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'exists(/posts/missingPost) fails',
  },
  {
    id: 8,
    name: 'Non-Atomic Like Inflation',
    collection: 'posts/p1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'existsAfter(/posts/p1/likes/uid) fails without synchronous like doc write',
  },
  {
    id: 9,
    name: 'Self-Accept Friend Request',
    collection: 'friendships/u1_u2',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'existing().receiverId == request.auth.uid fails for requesterId',
  },
  {
    id: 10,
    name: 'Friendship Status Downgrade',
    collection: 'friendships/u1_u2',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'existing().status == "pending" blocks changes after accepted',
  },
  {
    id: 11,
    name: 'Notification Scraping',
    collection: 'notifications',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'existing().recipientId == request.auth.uid rejects unfiltered list queries',
  },
  {
    id: 12,
    name: 'ID, Media Poisoning & Blocked Messenger Enforcement',
    collection: 'messages/m1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidId/https-only media URL checks, blockedBy enforcement, and per-user self-map diff rules block tampering',
  },
  {
    id: 13,
    name: 'Unauthorized Admin Report Listing',
    collection: 'reports',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'reports list is restricted strictly to isAdmin() verified accounts',
  },
  {
    id: 14,
    name: 'Cross-User Saved Post Tampering',
    collection: 'users/victimUid/savedPosts/p1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'savedPosts strictly requires isOwner(userId)',
  },
];
