import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { cert, getApp, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getMessaging, type Messaging } from 'firebase-admin/messaging';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function parseServiceAccountFromEnv(): ServiceAccount | null {
  const raw = (process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as ServiceAccount & {
      project_id?: string;
      client_email?: string;
      private_key?: string;
    };
    if (
      parsed &&
      (parsed.client_email || parsed.clientEmail) &&
      (parsed.private_key || parsed.privateKey)
    ) {
      return parsed;
    }
  } catch (err) {
    console.warn('Invalid FIREBASE_SERVICE_ACCOUNT_JSON env value:', err);
  }
  return null;
}

const parsedServiceAccount = parseServiceAccountFromEnv();
// Initialize Firebase Admin with optional service account credentials (falls back to projectId for verifyIdToken)
const adminApp = getApps().length
  ? getApp()
  : parsedServiceAccount
  ? initializeApp({
      credential: cert(parsedServiceAccount),
      projectId: firebaseConfig.projectId,
    })
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(adminApp);

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const DEDUPE_TTL_MS = 5 * 60 * 1000;
const recentMessageIds = new Map<string, number>();

function isDuplicateMessage(messageId: string): boolean {
  const now = Date.now();
  for (const [key, expiresAt] of recentMessageIds.entries()) {
    if (expiresAt <= now) {
      recentMessageIds.delete(key);
    }
  }
  const existing = recentMessageIds.get(messageId);
  if (existing && existing > now) {
    return true;
  }
  recentMessageIds.set(messageId, now + DEDUPE_TTL_MS);
  return false;
}

function messageIdToUuid(messageId: string): string {
  const bytes = crypto.createHash('sha256').update(`brothers-msg:${messageId}`).digest();
  // Set RFC 4122 UUID v4 version & variant bits
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function getAllowedCorsOrigin(req: Request): string | null {
  const origin = req.headers.origin;
  if (!origin) return null;

  const host = req.headers.host || '';
  if (origin === `https://${host}` || origin === `http://${host}`) {
    return origin;
  }

  const configuredAppUrl = (process.env.APP_URL || '').trim();
  if (configuredAppUrl) {
    try {
      if (new URL(configuredAppUrl).origin === origin) {
        return origin;
      }
    } catch {
      // Ignore malformed APP_URL
    }
  }

  // Standard WebView / Capacitor / local development origins
  if (
    origin === 'https://localhost' ||
    origin === 'http://localhost' ||
    origin === 'capacitor://localhost' ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  ) {
    return origin;
  }

  return null;
}

function apiCorsMiddleware(req: Request, res: Response, next: NextFunction) {
  const allowedOrigin = getAllowedCorsOrigin(req);
  if (allowedOrigin) {
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
}

function sanitizeHttpsPhotoUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 1024) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function cleanEnvValue(raw: string | undefined): string {
  if (!raw) return '';
  let val = raw.trim();
  if (
    val.length >= 2 &&
    ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function isPlaceholderCredential(val: string): boolean {
  const lower = val.trim().toLowerCase();
  return !lower || lower.includes('<your_') || lower.startsWith('your_') || lower.startsWith('my_');
}

const PUBLIC_CLOUDINARY_CLOUD_NAME = 'fedgqlek';
const PUBLIC_CLOUDINARY_UPLOAD_PRESET = 'brothers_video_upload';

function resolveCloudinaryCredentials(): {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
  uploadPreset: string;
  mode: 'signed' | 'unsigned';
  configured: boolean;
} {
  let cloudName = cleanEnvValue(process.env.CLOUDINARY_CLOUD_NAME);
  let apiKey = cleanEnvValue(process.env.CLOUDINARY_API_KEY);
  let apiSecret = cleanEnvValue(process.env.CLOUDINARY_API_SECRET);
  const uploadPreset =
    cleanEnvValue(process.env.CLOUDINARY_UPLOAD_PRESET) || PUBLIC_CLOUDINARY_UPLOAD_PRESET;

  let cloudinaryUrl = cleanEnvValue(process.env.CLOUDINARY_URL);
  if (cloudinaryUrl.startsWith('CLOUDINARY_URL=')) {
    cloudinaryUrl = cleanEnvValue(cloudinaryUrl.slice('CLOUDINARY_URL='.length));
  }

  if (cloudinaryUrl.startsWith('cloudinary://')) {
    try {
      const parsed = new URL(cloudinaryUrl);
      const parsedKey = decodeURIComponent(parsed.username || '').trim();
      const parsedSecret = decodeURIComponent(parsed.password || '').trim();
      const parsedCloud = (parsed.hostname || '').trim();
      if (isPlaceholderCredential(apiKey) && parsedKey) apiKey = parsedKey;
      if (isPlaceholderCredential(apiSecret) && parsedSecret) apiSecret = parsedSecret;
      if (isPlaceholderCredential(cloudName) && parsedCloud) cloudName = parsedCloud;
    } catch {
      // Ignore malformed CLOUDINARY_URL
    }
  }

  const effectiveCloudName = !isPlaceholderCredential(cloudName)
    ? cloudName
    : PUBLIC_CLOUDINARY_CLOUD_NAME;

  const signedValid =
    !isPlaceholderCredential(effectiveCloudName) &&
    !isPlaceholderCredential(apiKey) &&
    !isPlaceholderCredential(apiSecret);

  if (signedValid) {
    return {
      cloudName: effectiveCloudName,
      apiKey,
      apiSecret,
      uploadPreset,
      mode: 'signed',
      configured: true,
    };
  }

  const unsignedValid =
    !isPlaceholderCredential(effectiveCloudName) && !isPlaceholderCredential(uploadPreset);

  return {
    cloudName: unsignedValid ? effectiveCloudName : '',
    apiKey: '',
    apiSecret: '',
    uploadPreset: unsignedValid ? uploadPreset : '',
    mode: 'unsigned',
    configured: unsignedValid,
  };
}

function getAdminFirestore(): Firestore {
  const dbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
  if (dbId && dbId !== '(default)') {
    return getFirestore(adminApp, dbId);
  }
  return getFirestore(adminApp);
}

function isLikelyFcmToken(token: string): boolean {
  const trimmed = token.trim();
  if (trimmed.length < 60) return false;
  // Filter out 36-char OneSignal subscription UUIDs if stored in fcmTokens
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return false;
  }
  return true;
}

async function trySendFcmNotifications(params: {
  senderUid: string;
  senderName: string;
  senderPhoto?: string;
  preview: string;
  conversationId: string;
  chatTarget: string;
  groupName: string;
  isGroup: boolean;
  targetReceiverIds: string[];
  messageId: string;
  deepLinkUrl?: string;
}): Promise<{
  sentCount: number;
  failedCount: number;
  coveredUids: Set<string>;
  fallbackReason?: string;
}> {
  const coveredUids = new Set<string>();
  let adminDb: Firestore;
  let adminMessaging: Messaging;

  try {
    adminDb = getAdminFirestore();
    adminMessaging = getMessaging(adminApp);
  } catch (err) {
    console.warn('FCM Admin initialization skipped:', err);
    return { sentCount: 0, failedCount: 0, coveredUids, fallbackReason: 'fcm-admin-unavailable' };
  }

  try {
    const convSnap = await adminDb.collection('conversations').doc(params.conversationId).get();
    let eligibleUids = [...params.targetReceiverIds];

    if (convSnap.exists) {
      const convData = convSnap.data() as {
        participants?: unknown;
        mutedBy?: Record<string, unknown>;
        blockedBy?: Record<string, unknown>;
      };
      const participants = Array.isArray(convData?.participants)
        ? convData.participants.filter((id): id is string => typeof id === 'string')
        : [];

      if (participants.length > 0 && !participants.includes(params.senderUid)) {
        for (const uid of params.targetReceiverIds) coveredUids.add(uid);
        return { sentCount: 0, failedCount: 0, coveredUids, fallbackReason: 'sender-not-participant' };
      }

      if (!params.isGroup && convData?.blockedBy) {
        const senderBlocked = Boolean(convData.blockedBy[params.senderUid]);
        const receiverBlocked = eligibleUids.some((uid) => Boolean(convData.blockedBy?.[uid]));
        if (senderBlocked || receiverBlocked) {
          for (const uid of params.targetReceiverIds) coveredUids.add(uid);
          return { sentCount: 0, failedCount: 0, coveredUids, fallbackReason: 'conversation-blocked' };
        }
      }

      const nextEligible: string[] = [];
      for (const uid of eligibleUids) {
        if (participants.length > 0 && !participants.includes(uid)) {
          coveredUids.add(uid);
          continue;
        }
        if (convData?.mutedBy?.[uid] === true) {
          coveredUids.add(uid);
          continue;
        }
        nextEligible.push(uid);
      }
      eligibleUids = nextEligible;
    }

    if (eligibleUids.length === 0) {
      return { sentCount: 0, failedCount: 0, coveredUids };
    }

    const tokenEntries: Array<{ uid: string; docId: string; token: string }> = [];
    const seenTokens = new Set<string>();

    await Promise.all(
      eligibleUids.map(async (uid) => {
        const [privateInfoSnap, tokensSnap] = await Promise.all([
          adminDb.collection('users').doc(uid).collection('private').doc('info').get(),
          adminDb
            .collection('users')
            .doc(uid)
            .collection('fcmTokens')
            .where('enabled', '==', true)
            .get(),
        ]);

        if (privateInfoSnap.exists && privateInfoSnap.data()?.pushNotificationsEnabled === false) {
          coveredUids.add(uid);
          return;
        }

        for (const tokenDoc of tokensSnap.docs) {
          const rawToken = tokenDoc.data()?.token;
          if (typeof rawToken !== 'string') continue;
          const cleanToken = rawToken.trim();
          if (!isLikelyFcmToken(cleanToken) || seenTokens.has(cleanToken)) continue;
          seenTokens.add(cleanToken);
          tokenEntries.push({ uid, docId: tokenDoc.id, token: cleanToken });
        }
      })
    );

    if (tokenEntries.length === 0) {
      return { sentCount: 0, failedCount: 0, coveredUids, fallbackReason: 'no-fcm-tokens' };
    }

    const notificationTitle =
      params.isGroup && params.groupName ? params.groupName : 'BROTHERS';
    const notificationBody = `${params.senderName} sent you a message: ${params.preview}`;

    let sentCount = 0;
    let failedCount = 0;

    for (let i = 0; i < tokenEntries.length; i += 500) {
      const batch = tokenEntries.slice(i, i + 500);
      const multicastRes = await adminMessaging.sendEachForMulticast({
        tokens: batch.map((item) => item.token),
        notification: {
          title: notificationTitle,
          body: notificationBody,
        },
        data: {
          type: 'chat_message',
          senderId: params.senderUid,
          senderName: params.senderName,
          senderPhoto: params.senderPhoto || '',
          preview: params.preview,
          conversationId: params.conversationId,
          chatTarget: params.chatTarget,
          groupName: params.isGroup ? params.groupName : '',
          isGroup: params.isGroup ? 'true' : 'false',
          messageId: params.messageId,
        },
        android: {
          priority: 'high',
          ttl: 86400 * 1000,
          notification: {
            channelId: 'brothers_messages',
            tag: `chat-${params.conversationId}`.slice(0, 64),
            color: '#2563EB',
            defaultSound: true,
          },
        },
        webpush: {
          headers: {
            Urgency: 'high',
            TTL: '86400',
          },
          ...(params.deepLinkUrl
            ? {
                fcmOptions: {
                  link: params.deepLinkUrl,
                },
              }
            : {}),
        },
      });

      const cleanupPromises: Promise<unknown>[] = [];
      multicastRes.responses.forEach((resp, idx) => {
        const entry = batch[idx];
        if (!entry) return;
        if (resp.success) {
          sentCount += 1;
          coveredUids.add(entry.uid);
        } else {
          failedCount += 1;
          const code = resp.error?.code || '';
          if (
            code === 'messaging/registration-token-not-registered' ||
            code === 'messaging/invalid-registration-token'
          ) {
            cleanupPromises.push(
              adminDb
                .collection('users')
                .doc(entry.uid)
                .collection('fcmTokens')
                .doc(entry.docId)
                .update({ enabled: false })
                .catch(() => {})
            );
          }
        }
      });
      if (cleanupPromises.length > 0) {
        await Promise.allSettled(cleanupPromises);
      }
    }

    return { sentCount, failedCount, coveredUids };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('FCM Admin delivery skipped (falling back if available):', msg);
    return {
      sentCount: 0,
      failedCount: 0,
      coveredUids,
      fallbackReason: msg.includes('PERMISSION_DENIED')
        ? 'fcm-iam-not-configured'
        : 'fcm-delivery-error',
    };
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', apiCorsMiddleware);
  app.use('/api', express.json({ limit: '32kb' }));

  // Public push configuration status (never exposes REST API keys or service account secrets)
  app.get('/api/push/config', (_req, res) => {
    const appId = (process.env.ONESIGNAL_APP_ID || process.env.VITE_ONESIGNAL_APP_ID || '').trim();
    const restKeyPresent = Boolean((process.env.ONESIGNAL_REST_API_KEY || '').trim());
    res.json({
      oneSignalAppId: appId,
      oneSignalConfigured: Boolean(appId && restKeyPresent),
      fcmConfigured: Boolean(parsedServiceAccount),
      firebaseProjectId: firebaseConfig.projectId,
    });
  });

  // Public media hosting capability status (never exposes API keys or secrets)
  app.get('/api/media/config', (_req, res) => {
    const creds = resolveCloudinaryCredentials();
    res.json({
      provider: 'cloudinary',
      cloudinaryConfigured: creds.configured,
      cloudName: creds.cloudName,
      uploadMode: creds.mode,
      ...(creds.mode === 'unsigned' && creds.uploadPreset
        ? { uploadPreset: creds.uploadPreset }
        : {}),
      maxVideoBytes: 100 * 1024 * 1024,
      maxAudioBytes: 10 * 1024 * 1024,
      maxImageBytes: 10 * 1024 * 1024,
    });
  });

  // Authenticated Cloudinary upload parameter generator (secret stays strictly server-side)
  app.post('/api/media/sign-upload', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Authorization Bearer token' });
      return;
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) {
      res.status(401).json({ error: 'Empty ID token' });
      return;
    }

    let uid = '';
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      uid = decoded.uid;
    } catch {
      res.status(401).json({ error: 'Invalid Firebase ID token' });
      return;
    }

    const { cloudName, apiKey, apiSecret, uploadPreset, mode, configured } =
      resolveCloudinaryCredentials();

    if (!configured) {
      res.status(503).json({
        ok: false,
        reason: 'cloudinary-not-configured',
        message: 'Cloudinary video/audio hosting is not configured on the server.',
      });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const mediaKind = typeof body?.mediaKind === 'string' ? body.mediaKind.trim() : '';
    const purpose = typeof body?.purpose === 'string' ? body.purpose.trim() : 'post';
    const fileSize = typeof body?.fileSize === 'number' ? body.fileSize : 0;
    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

    if (mediaKind !== 'video' && mediaKind !== 'audio' && mediaKind !== 'image') {
      res.status(400).json({ error: 'Invalid mediaKind' });
      return;
    }

    if (mediaKind === 'video') {
      if (fileSize <= 0 || fileSize > 100 * 1024 * 1024) {
        res.status(400).json({ error: 'Video size must be between 1 byte and 100 MB.' });
        return;
      }
      if (mimeType && !mimeType.startsWith('video/') && mimeType !== 'application/octet-stream') {
        res.status(400).json({ error: 'Unsupported video MIME type.' });
        return;
      }
    } else if (mediaKind === 'audio') {
      if (fileSize <= 0 || fileSize > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'Audio size must be between 1 byte and 10 MB.' });
        return;
      }
      if (
        mimeType &&
        !mimeType.startsWith('audio/') &&
        mimeType !== 'video/webm' &&
        mimeType !== 'application/octet-stream'
      ) {
        res.status(400).json({ error: 'Unsupported audio MIME type.' });
        return;
      }
    } else {
      if (fileSize <= 0 || fileSize > 10 * 1024 * 1024) {
        res.status(400).json({ error: 'Image size must be between 1 byte and 10 MB.' });
        return;
      }
      if (mimeType && !mimeType.startsWith('image/') && mimeType !== 'application/octet-stream') {
        res.status(400).json({ error: 'Unsupported image MIME type.' });
        return;
      }
    }

    const safePurpose =
      purpose === 'reel' || purpose === 'chat-video' || purpose === 'chat-audio'
        ? purpose
        : 'post';
    // Cloudinary expects audio files on the /video/upload endpoint
    const cloudinaryResourceType = mediaKind === 'image' ? 'image' : 'video';
    const uploadUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${cloudinaryResourceType}/upload`;

    if (mode === 'unsigned') {
      res.json({
        ok: true,
        mode: 'unsigned',
        cloudName,
        uploadPreset,
        resourceType: cloudinaryResourceType,
        uploadUrl,
      });
      return;
    }

    const folder = `brothers/${safePurpose}/${uid}`;
    const timestamp = Math.floor(Date.now() / 1000);
    const paramsToSign = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
    const signature = crypto.createHash('sha1').update(paramsToSign).digest('hex');

    res.json({
      ok: true,
      mode: 'signed',
      cloudName,
      apiKey,
      timestamp,
      signature,
      folder,
      resourceType: cloudinaryResourceType,
      uploadUrl,
    });
  });

  // Trusted server-side message push delivery endpoint
  app.post('/api/push/notify-message', async (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Missing Authorization Bearer token' });
      return;
    }

    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken) {
      res.status(401).json({ error: 'Empty ID token' });
      return;
    }

    let senderUid = '';
    let tokenDisplayName = '';
    let tokenPicture = '';
    try {
      const decoded = await adminAuth.verifyIdToken(idToken);
      senderUid = decoded.uid;
      tokenDisplayName = typeof decoded.name === 'string' ? decoded.name : '';
      tokenPicture = typeof decoded.picture === 'string' ? decoded.picture : '';
    } catch {
      res.status(401).json({ error: 'Invalid Firebase ID token' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    const receiverId = typeof body?.receiverId === 'string' ? body.receiverId.trim() : '';
    const rawReceiverIds = Array.isArray(body?.receiverIds) ? body?.receiverIds : [];
    const messageId = typeof body?.messageId === 'string' ? body.messageId.trim() : '';
    const conversationId =
      typeof body?.conversationId === 'string' ? body.conversationId.trim() : '';
    const groupName =
      typeof body?.groupName === 'string' ? body.groupName.trim().slice(0, 60) : '';
    const rawSenderName = typeof body?.senderName === 'string' ? body.senderName.trim() : '';
    const rawPreview = typeof body?.preview === 'string' ? body.preview.trim() : '';

    if (!VALID_ID_RE.test(messageId)) {
      res.status(400).json({ error: 'Invalid messageId' });
      return;
    }

    const isGroup = conversationId.startsWith('grp_') && VALID_ID_RE.test(conversationId);
    let targetReceiverIds: string[] = [];

    if (isGroup) {
      targetReceiverIds = Array.from(
        new Set(
          rawReceiverIds
            .filter((id): id is string => typeof id === 'string')
            .map((id) => id.trim())
            .filter((id) => VALID_ID_RE.test(id) && id !== senderUid)
        )
      ).slice(0, 29);

      if (targetReceiverIds.length === 0 && VALID_ID_RE.test(receiverId) && receiverId !== senderUid) {
        targetReceiverIds = [receiverId];
      }
      if (targetReceiverIds.length === 0) {
        res.status(400).json({ error: 'Invalid group receiverIds' });
        return;
      }
    } else {
      if (!VALID_ID_RE.test(receiverId)) {
        res.status(400).json({ error: 'Invalid receiverId' });
        return;
      }
      if (receiverId === senderUid) {
        res.status(400).json({ error: 'Cannot notify sender about their own message' });
        return;
      }
      const expectedPairId = [senderUid, receiverId].sort().join('_');
      if (conversationId !== expectedPairId) {
        res.status(400).json({ error: 'Invalid conversationId' });
        return;
      }
      targetReceiverIds = [receiverId];
    }

    if (isDuplicateMessage(messageId)) {
      res.status(200).json({ ok: true, deduplicated: true });
      return;
    }

    const senderName = (rawSenderName || tokenDisplayName || 'BROTHERS Member')
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 60);
    const preview = (rawPreview || 'Sent you a message')
      .replace(/[\r\n]+/g, ' ')
      .trim()
      .slice(0, 180);
    const cleanGroupName = groupName.replace(/[\r\n]+/g, ' ').trim().slice(0, 60);
    const senderPhoto =
      sanitizeHttpsPhotoUrl(body?.senderPhoto) || sanitizeHttpsPhotoUrl(tokenPicture);

    const chatTarget = isGroup ? conversationId : senderUid;
    let deepLinkUrl: string | undefined;
    const rawBaseUrl = (process.env.APP_URL || '').trim();
    const candidateBase =
      rawBaseUrl && rawBaseUrl !== 'MY_APP_URL'
        ? rawBaseUrl
        : req.headers.host
        ? `https://${req.headers.host}`
        : '';
    if (candidateBase) {
      try {
        const parsedBase = new URL(candidateBase);
        if (parsedBase.protocol === 'https:' || parsedBase.protocol === 'http:') {
          deepLinkUrl = `${parsedBase.origin}/?chat=${encodeURIComponent(chatTarget)}`;
        }
      } catch {
        deepLinkUrl = undefined;
      }
    }

    // 1. Try Firebase Cloud Messaging first (respects conversation membership, mute, and user push preference)
    const fcmResult = await trySendFcmNotifications({
      senderUid,
      senderName,
      senderPhoto,
      preview,
      conversationId,
      chatTarget,
      groupName: cleanGroupName,
      isGroup,
      targetReceiverIds,
      messageId,
      deepLinkUrl,
    });

    const remainingReceiverIds = targetReceiverIds.filter(
      (uid) => !fcmResult.coveredUids.has(uid)
    );

    if (remainingReceiverIds.length === 0) {
      res.json({
        ok: true,
        provider: 'fcm',
        fcmSentCount: fcmResult.sentCount,
        fcmFailedCount: fcmResult.failedCount,
      });
      return;
    }

    // 2. Dispatch OneSignal only for recipients not already covered by FCM
    const oneSignalAppId = (
      process.env.ONESIGNAL_APP_ID ||
      process.env.VITE_ONESIGNAL_APP_ID ||
      ''
    ).trim();
    const oneSignalRestKey = (process.env.ONESIGNAL_REST_API_KEY || '').trim();

    if (!oneSignalAppId || !oneSignalRestKey) {
      if (fcmResult.sentCount > 0) {
        res.json({
          ok: true,
          provider: 'fcm',
          fcmSentCount: fcmResult.sentCount,
          fcmFailedCount: fcmResult.failedCount,
        });
        return;
      }
      res.status(202).json({
        ok: false,
        skipped: true,
        reason: fcmResult.fallbackReason || 'push-provider-not-configured',
      });
      return;
    }

    const headingTitle = isGroup && cleanGroupName ? cleanGroupName : 'BROTHERS';
    const bodyText = `${senderName} sent you a message: ${preview}`;
    const idempotencyUuid = messageIdToUuid(messageId);

    const payload: Record<string, unknown> = {
      app_id: oneSignalAppId,
      target_channel: 'push',
      include_aliases: {
        external_id: remainingReceiverIds,
      },
      headings: {
        en: headingTitle,
      },
      subtitle: {
        en: isGroup ? 'Group Message · BROTHERS' : 'New Message · BROTHERS',
      },
      contents: {
        en: bodyText,
      },
      data: {
        type: 'chat_message',
        senderId: senderUid,
        senderName,
        senderPhoto: senderPhoto || '',
        preview,
        conversationId,
        chatTarget,
        groupName: isGroup ? cleanGroupName : '',
        isGroup: isGroup ? 'true' : 'false',
        messageId,
      },
      priority: 10,
      ttl: 86400,
      android_accent_color: 'FF2563EB',
      android_group: `chat-${conversationId}`.slice(0, 64),
      collapse_id: `msg-${messageId}`.slice(0, 64),
      idempotency_key: idempotencyUuid,
    };

    if (deepLinkUrl) {
      // Use web_url (not url) so web/TWA opens the conversation URL while Android APK routes natively via BrothersApplication
      payload.web_url = deepLinkUrl;
    }

    if (senderPhoto) {
      payload.large_icon = senderPhoto;
      payload.chrome_web_icon = senderPhoto;
    }

    try {
      const osRes = await fetch('https://api.onesignal.com/notifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Authorization: `Key ${oneSignalRestKey}`,
        },
        body: JSON.stringify(payload),
      });

      const osJson = (await osRes.json().catch(() => ({}))) as {
        id?: string;
        errors?: unknown;
      };

      if (!osRes.ok) {
        console.warn('OneSignal delivery error:', osRes.status, JSON.stringify(osJson));
        if (fcmResult.sentCount > 0) {
          res.json({
            ok: true,
            provider: 'fcm',
            fcmSentCount: fcmResult.sentCount,
            oneSignalWarning: osJson.errors || osRes.status,
          });
          return;
        }
        res.status(502).json({
          ok: false,
          reason: 'onesignal-api-error',
          status: osRes.status,
          details: osJson.errors || null,
        });
        return;
      }

      if (osJson.errors) {
        console.info('OneSignal delivery notice:', JSON.stringify(osJson.errors));
      }

      res.json({
        ok: true,
        provider: fcmResult.sentCount > 0 ? 'fcm+onesignal' : 'onesignal',
        fcmSentCount: fcmResult.sentCount,
        notificationId: osJson.id || null,
        ...(osJson.errors ? { warnings: osJson.errors } : {}),
      });
    } catch (err) {
      console.warn('Failed to reach OneSignal API:', err);
      if (fcmResult.sentCount > 0) {
        res.json({
          ok: true,
          provider: 'fcm',
          fcmSentCount: fcmResult.sentCount,
        });
        return;
      }
      res.status(502).json({ ok: false, reason: 'network-error' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });

    const serveDevHtml = async (req: Request, res: Response, next: NextFunction) => {
      try {
        const rootIndex = path.resolve(__dirname, 'index.html');
        const legacySrcIndex = path.resolve(__dirname, 'index.src.html');
        const templateFile = fs.existsSync(rootIndex) ? rootIndex : legacySrcIndex;
        const rawHtml = fs.readFileSync(templateFile, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(transformed);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    };

    app.get(['/', '/index.html'], serveDevHtml);
    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      await serveDevHtml(req, res, next);
    });
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const publicDir = path.resolve(__dirname, 'public');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
    } else if (fs.existsSync(publicDir)) {
      app.use(express.static(publicDir));
    }
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      const distIndex = path.resolve(distDir, 'index.html');
      const rootIndex = path.resolve(__dirname, 'index.html');
      const target = fs.existsSync(distIndex) ? distIndex : rootIndex;
      res.sendFile(target);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`brothers server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
