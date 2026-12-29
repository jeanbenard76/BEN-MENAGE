const CACHE_NAME = 'benmenage-v2';
const API_CACHE = 'benmenage-api-v2';

const APP_SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg', '/icon-192.png'];

// Only cache safe, read-only household lists for offline consultation (never auth/settings/secrets)
const CACHEABLE_API_PATHS = new Set([
  '/api/rooms',
  '/api/tasks',
  '/api/tasks/summary',
  '/api/shopping/lists',
  '/api/stocks',
  '/api/recipes',
  '/api/furnishing',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== API_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_API_CACHE') {
    event.waitUntil(caches.delete(API_CACHE));
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept SSE stream, backup downloads, or public recipe share links
  if (
    url.pathname === '/api/events' ||
    url.pathname === '/api/settings/backup' ||
    url.pathname.startsWith('/r/')
  ) {
    return;
  }

  // API calls: network-first, cache only non-sensitive read-only endpoints, purge on 401
  if (url.pathname.startsWith('/api/')) {
    const canCache = !url.search && CACHEABLE_API_PATHS.has(url.pathname);
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.status === 401) {
            caches.delete(API_CACHE).catch(() => undefined);
          } else if (res.ok && canCache) {
            const copy = res.clone();
            caches.open(API_CACHE).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          if (canCache) {
            const cached = await caches.match(req);
            if (cached) return cached;
          }
          return new Response(
            JSON.stringify({ error: 'Hors-ligne : impossible de joindre le serveur.' }),
            {
              status: 503,
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            }
          );
        })
    );
    return;
  }

  // Hashed static assets: cache-first with safe offline error response
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
            }
            return res;
          })
          .catch(() => new Response('', { status: 504, statusText: 'Offline' }));
      })
    );
    return;
  }

  // Navigation requests: network-first with index.html shell fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const fallback = await caches.match('/index.html');
          return fallback || new Response('Hors-ligne', { status: 503 });
        })
    );
    return;
  }

  // Other static files (images, manifest, icons): network-first, exact cache fallback (never HTML!)
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        return cached || new Response('', { status: 504 });
      })
  );
});
