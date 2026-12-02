// Parkapp Service Worker: Push-Benachrichtigungen anzeigen und beim Antippen öffnen
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: 'Parkapp', body: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(d.title || 'Parkapp', {
    body: d.body || '',
    icon: '/icon-192.png',
    badge: '/favicon-48.png',
    tag: d.tag,
    renotify: true,
    requireInteraction: true,
    vibrate: [300, 100, 300, 100, 300],
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    if (url.startsWith(self.location.origin)) {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const w of wins) { if ('focus' in w) { await w.navigate(url).catch(() => {}); return w.focus(); } }
    }
    return self.clients.openWindow(url);
  })());
});
