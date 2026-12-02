const root = self.registration.scope;
const files = __SHELL_FILES__.map((file) => new URL(file, root).href);
const prefix = 'monexus-mobile:' + root + ':';
const cacheName = prefix + '__BUILD__';
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(files))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.hash = '';
  if (event.request.mode === 'navigate') url.search = '';
  if (url.href === root || url.href === new URL('index.html', root).href) {
    event.respondWith(
      caches.open(cacheName).then((cache) => cache.match(new URL('index.html', root).href)),
    );
  } else if (files.includes(url.href)) {
    event.respondWith(
      caches
        .open(cacheName)
        .then(
          async (cache) =>
            (await cache.match(url.href, { ignoreVary: true })) || fetch(event.request),
        ),
    );
  }
});
self.addEventListener('push', (event) => {
  const data = event.data?.json()?.data;
  if (!data || !['call', 'meeting', 'messages', 'github', 'test'].includes(data.kind)) return;
  const title = {
    call: 'Incoming Monexus call',
    meeting: 'Scheduled meeting invitation',
    messages: 'New Monexus message',
    github: 'GitHub activity',
    test: 'Monexus phone alerts are working',
  }[data.kind];
  event.waitUntil(
    (async () => {
      if (!data.recipient || (await pushOwner()) !== data.recipient) return;
      await self.registration.showNotification(data.title || title, {
        body: data.body || 'Open Monexus to view the details.',
        icon: new URL('icon-192.png', root).href,
        tag: data.tag,
        data: { kind: data.kind, target: data.target },
      });
    })(),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const { kind, target } = event.notification.data || {};
  const id = typeof target === 'string' && /^[a-zA-Z0-9_-]{1,250}$/.test(target) ? target : '';
  const page = id
    ? ({ call: 'meetings', meeting: 'meetings', messages: 'chats', github: 'inbox' }[kind] || 'inbox') + '/' + id
    : 'inbox';
  const url = new URL('#/' + page, root).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const client = windows.find(
        (item) =>
          item.url.split('#')[0] === root ||
          item.url.split('#')[0] === new URL('index.html', root).href,
      );
      if (!client) return self.clients.openWindow(url);
      await client.focus();
      client.postMessage({ type: 'open-mobile-route', page });
    })(),
  );
});
