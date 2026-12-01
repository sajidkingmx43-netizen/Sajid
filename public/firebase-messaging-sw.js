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

messaging.onBackgroundMessage((payload) => {
  const data = payload?.data || {};
  const notification = payload?.notification || {};

  const senderName = data.senderName || '';
  const messagePreview = data.preview || notification.body || 'নতুন একটি বার্তা এসেছে';
  const title = notification.title || 'BROTHERS';
  const body =
    notification.body ||
    (senderName ? `${senderName}: ${messagePreview}` : messagePreview);

  const senderId = data.senderId || '';
  const conversationId = data.conversationId || '';
  const icon = data.senderPhoto || notification.icon || BROTHERS_ICON;

  return self.registration.showNotification(title, {
    body,
    icon,
    badge: BROTHERS_ICON,
    tag: conversationId ? `chat-${conversationId}` : 'brothers-message',
    renotify: true,
    data: {
      senderId,
      conversationId,
      url: senderId ? `/?chat=${encodeURIComponent(senderId)}` : '/',
    },
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const senderId = data.senderId || '';
  const conversationId = data.conversationId || '';
  const targetUrl = data.url || (senderId ? `/?chat=${encodeURIComponent(senderId)}` : '/');

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.postMessage({
            type: 'BROTHERS_OPEN_CHAT',
            senderId,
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
