/* eslint-disable no-undef */
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyBpgYjVnFMGuHCd5TrLI-8ZGLsoCgHUkXA',
  authDomain: 'gen-lang-client-0577896902.firebaseapp.com',
  projectId: 'gen-lang-client-0577896902',
  storageBucket: 'gen-lang-client-0577896902.firebasestorage.app',
  messagingSenderId: '671408322697',
  appId: '1:671408322697:web:f143bbb49feaa60d79ee58',
});

const messaging = firebase.messaging();
const BROTHERS_ICON = '/assets/aistudio/file_0000000008a0820ba7762e09927b1bd1_05d57450.png';
const recentSwMessageIds = new Set();

messaging.onBackgroundMessage((payload) => {
  const data = payload?.data || {};
  const notification = payload?.notification || {};
  const messageId = typeof data.messageId === 'string' ? data.messageId.trim() : '';

  if (messageId) {
    if (recentSwMessageIds.has(messageId)) {
      return Promise.resolve();
    }
    recentSwMessageIds.add(messageId);
    if (recentSwMessageIds.size > 100) {
      const oldest = recentSwMessageIds.values().next().value;
      if (oldest) recentSwMessageIds.delete(oldest);
    }
  }

  const senderName = (data.senderName || '').trim();
  const messagePreview = (data.preview || notification.body || 'Sent you a message').trim();
  const senderId = data.senderId || '';
  const conversationId = data.conversationId || '';
  const groupName = (data.groupName || '').trim();
  const chatTarget =
    data.chatTarget ||
    (conversationId.startsWith('grp_') ? conversationId : senderId);
  const effectiveTitle = groupName ? groupName : notification.title || 'BROTHERS';
  const body = senderName
    ? `${senderName} sent you a message: ${messagePreview}`
    : notification.body || messagePreview;
  const icon = data.senderPhoto || notification.icon || BROTHERS_ICON;

  return self.registration.showNotification(effectiveTitle, {
    body,
    icon,
    badge: BROTHERS_ICON,
    tag: messageId
      ? `msg-${messageId}`
      : conversationId
      ? `chat-${conversationId}`
      : 'brothers-message',
    renotify: true,
    data: {
      messageId,
      senderId,
      conversationId,
      chatTarget,
      url: chatTarget ? `/?chat=${encodeURIComponent(chatTarget)}` : '/',
    },
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const senderId = data.senderId || '';
  const conversationId = data.conversationId || '';
  const chatTarget =
    data.chatTarget ||
    (conversationId.startsWith('grp_') ? conversationId : senderId);
  const targetUrl = data.url || (chatTarget ? `/?chat=${encodeURIComponent(chatTarget)}` : '/');

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.postMessage({
            type: 'BROTHERS_OPEN_CHAT',
            senderId: chatTarget,
            conversationId,
          });
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
