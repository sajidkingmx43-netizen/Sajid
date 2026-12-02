# Security Specification — brothers Social Media

## 1. Data Invariants
1. **PII Isolation**: Email addresses live exclusively in `/users/{userId}/private/info` and can only be read/written by `request.auth.uid == userId`. Public `/users/{userId}` documents contain zero PII.
2. **Identity Integrity**: Every created `Post`, `PostComment`, `PostLike`, and `Notification` must set `authorId` / `userId` / `actorId` equal to `request.auth.uid`.
3. **Orphan Prevention**: `Post` creation requires `exists(/users/$(uid))`. `PostLike` and `PostComment` creation require `exists(/posts/$(postId))`. `Notification` creation requires `exists(/users/$(recipientId))`.
4. **Atomic Counters**: Updating `posts/{postId}.likesCount` requires synchronous creation or deletion of `posts/{postId}/likes/{uid}` via `existsAfter()`. Updating `commentsCount` requires synchronous creation or deletion of `posts/{postId}/comments/{lastCommentId}` via `existsAfter()`.
5. **Terminal Friendship State**: Once `friendships/{pairId}.status == 'accepted'`, it cannot revert to `'pending'`, and only `receiverId` can transition `'pending'` -> `'accepted'`.
6. **Strict Query Enforcement**: `notifications` list queries require `resource.data.recipientId == request.auth.uid`. `friendships` list queries require `request.auth.uid in resource.data.users`.
7. **Temporal & Key Integrity**: All `createdAt` fields must equal `request.time` and remain immutable. All creates enforce `hasAll` + `hasOnly`, and all updates enforce `affectedKeys().hasOnly(...)` + full entity validation.
8. **Storage-Backed Video Media**: `Post` and `Message` `videoURL` fields are capped at 2048 bytes and must be empty or start with `https://`, blocking raw video blobs or base64 video payloads in Firestore. Firebase Storage enforces owner/participant scoping, image (`<= 5MB`), and video (`<= 25MB`) content types.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Feed Read**: `GET /posts/post1` with `auth = null`.
2. **PII Cross-Read**: `GET /users/victimUid/private/info` signed in as `attackerUid`.
3. **Shadow Ghost Field on Profile**: `CREATE /users/attackerUid` with extra field `isAdmin: true`.
4. **Author Spoofing on Post**: `CREATE /posts/p1` with `authorId: "victimUid"` while signed in as `attackerUid`.
5. **Fake Initial Like Count**: `CREATE /posts/p1` with `likesCount: 999`.
6. **Empty Post Payload**: `CREATE /posts/p1` with `text: ""`, `imageURL: ""`, and `videoURL: ""`.
7. **Orphaned Comment**: `CREATE /posts/nonexistentPost/comments/c1` where parent post does not exist.
8. **Non-Atomic Like Inflation**: `UPDATE /posts/p1` incrementing `likesCount` without creating `posts/p1/likes/{uid}` in the same batch.
9. **Self-Accept Friend Request**: `UPDATE /friendships/u1_u2` setting `status: "accepted"` while signed in as `requesterId`.
10. **Friendship Status Downgrade**: `UPDATE /friendships/u1_u2` setting `status: "pending"` when existing status is `"accepted"`.
11. **Notification Scraping**: `LIST /notifications` without `where('recipientId', '==', auth.uid)` (or querying another user's notifications).
12. **ID & Raw Video Poisoning**: `CREATE /posts/<200-char-invalid-id!@#>` violating `isValidId()`, or `CREATE /posts/p1` with raw `data:video/mp4;base64,...` in `videoURL`.
