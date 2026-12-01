import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Initialize Firebase Admin ONLY with projectId for verifyIdToken() (requires zero IAM).
const adminApp = getApps().length
  ? getApp()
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

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', apiCorsMiddleware);
  app.use('/api', express.json({ limit: '32kb' }));

  // Public push configuration status (never exposes REST API keys)
  app.get('/api/push/config', (_req, res) => {
    const appId = (process.env.ONESIGNAL_APP_ID || process.env.VITE_ONESIGNAL_APP_ID || '').trim();
    const restKeyPresent = Boolean((process.env.ONESIGNAL_REST_API_KEY || '').trim());
    res.json({
      oneSignalAppId: appId,
      oneSignalConfigured: Boolean(appId && restKeyPresent),
      firebaseProjectId: firebaseConfig.projectId,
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
    const messageId = typeof body?.messageId === 'string' ? body.messageId.trim() : '';
    const conversationId =
      typeof body?.conversationId === 'string' ? body.conversationId.trim() : '';
    const rawSenderName = typeof body?.senderName === 'string' ? body.senderName.trim() : '';
    const rawPreview = typeof body?.preview === 'string' ? body.preview.trim() : '';

    if (!VALID_ID_RE.test(receiverId) || !VALID_ID_RE.test(messageId)) {
      res.status(400).json({ error: 'Invalid receiverId or messageId' });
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

    if (isDuplicateMessage(messageId)) {
      res.status(200).json({ ok: true, deduplicated: true });
      return;
    }

    const senderName = (rawSenderName || tokenDisplayName || 'BROTHERS সদস্য').slice(0, 60);
    const preview = (rawPreview || 'একটি নতুন মেসেজ পাঠিয়েছেন').slice(0, 180);
    const senderPhoto =
      sanitizeHttpsPhotoUrl(body?.senderPhoto) || sanitizeHttpsPhotoUrl(tokenPicture);

    const oneSignalAppId = (
      process.env.ONESIGNAL_APP_ID ||
      process.env.VITE_ONESIGNAL_APP_ID ||
      ''
    ).trim();
    const oneSignalRestKey = (process.env.ONESIGNAL_REST_API_KEY || '').trim();

    if (!oneSignalAppId || !oneSignalRestKey) {
      res.status(202).json({
        ok: false,
        skipped: true,
        reason: 'onesignal-not-configured',
      });
      return;
    }

    const configuredAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const deepLinkUrl = configuredAppUrl
      ? `${configuredAppUrl}/?chat=${encodeURIComponent(senderUid)}`
      : `/?chat=${encodeURIComponent(senderUid)}`;

    const payload: Record<string, unknown> = {
      app_id: oneSignalAppId,
      target_channel: 'push',
      include_aliases: {
        external_id: [receiverId],
      },
      headings: {
        en: 'BROTHERS',
        bn: 'BROTHERS',
      },
      subtitle: {
        en: 'New Message',
        bn: 'নতুন মেসেজ',
      },
      contents: {
        en: `${senderName} sent you a message.\n${preview}`,
        bn: `${senderName} আপনাকে মেসেজ পাঠিয়েছেন:\n${preview}`,
      },
      url: deepLinkUrl,
      data: {
        type: 'chat_message',
        senderId: senderUid,
        senderName,
        senderPhoto: senderPhoto || '',
        preview,
        conversationId,
        messageId,
      },
      priority: 10,
      ttl: 86400,
      android_accent_color: 'FF2563EB',
      android_group: `chat-${conversationId}`,
      thread_id: `chat-${conversationId}`,
      collapse_id: `msg-${messageId}`,
      idempotency_key: messageId,
    };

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
        console.warn('OneSignal delivery error:', osRes.status, osJson.errors || osJson);
        res.status(502).json({
          ok: false,
          reason: 'onesignal-api-error',
          status: osRes.status,
        });
        return;
      }

      res.json({
        ok: true,
        provider: 'onesignal',
        notificationId: osJson.id || null,
      });
    } catch (err) {
      console.warn('Failed to reach OneSignal API:', err);
      res.status(502).json({ ok: false, reason: 'network-error' });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });

    app.use(vite.middlewares);

    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const templateFile = fs.existsSync(path.resolve(__dirname, 'index.src.html'))
          ? path.resolve(__dirname, 'index.src.html')
          : path.resolve(__dirname, 'index.html');
        const rawHtml = fs.readFileSync(templateFile, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(transformed);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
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
