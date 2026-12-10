const CACHE_NAME = 'dhibayyuu-v4';

const PRECACHE_URLS = [
  '/',
  '/manifest.json',
  '/icon.png',
  '/icon-192.png',
  '/icon-512.png',
];

// How long a network fetch may hang before we give up and serve the cached
// copy. Mobile networks (and some HarmonyOS webviews) hang instead of failing
// fast — without this race the installed app can sit on its splash forever.
const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Drop every cache from older app versions.
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
      // Navigation preload: start the network request for the launched page
      // while the service worker is still booting — cuts first-open latency
      // on slow devices and avoids SW-startup delays blocking the shell.
      if ('navigationPreload' in self.registration) {
        try {
          await self.registration.navigationPreload.enable();
        } catch (e) {
          /* unsupported — harmless */
        }
      }
      await self.clients.claim();
    })()
  );
});

// Resolve with the network response, or null once `ms` elapses. Aborts the
// pending fetch on timeout so a hung socket does not keep the radio busy.
function fetchWithTimeout(request, ms) {
  return new Promise((resolve) => {
    let settled = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          controller.abort();
        } catch (e) {
          /* ignore */
        }
        resolve(null);
      }
    }, ms);
    fetch(request, { signal: controller.signal })
      .then((response) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(response);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      });
  });
}

async function cachePut(request, response) {
  if (!response || !response.ok || response.status !== 200) return;
  // Never cache partial/opaque or error responses.
  if (response.type && response.type !== 'basic' && response.type !== 'cors') return;
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response.clone());
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;
  if (request.url.includes('/api/')) return;

  // Immutable, content-hashed build assets and icons — cache-first (a new
  // deployment always produces new hashed URLs). A hung asset fetch falls
  // back to the cache too, and kicks off a background retry.
  if (request.url.includes('/_next/static/') || request.url.includes('/icon')) {
    event.respondWith(
      (async () => {
        const cached = await caches.match(request);
        if (cached) {
          // Refresh the copy opportunistically in the background.
          fetch(request)
            .then((response) => cachePut(request, response))
            .catch(() => {});
          return cached;
        }
        const fresh =
          (event.preloadResponse && (await event.preloadResponse.catch(() => null))) ||
          (await fetchWithTimeout(request, NETWORK_TIMEOUT_MS));
        if (fresh) {
          await cachePut(request, fresh);
          return fresh;
        }
        return (
          cached ||
          new Response('', { status: 504, statusText: 'Offline', headers: { 'Content-Type': 'text/plain' } })
        );
      })()
    );
    return;
  }

  // Everything else (pages, RSC payloads, sw.js, manifest) — network-first
  // with a hard timeout so a new deployment takes effect immediately but a
  // hung network can never block the app shell. Falls back to the cached
  // page (stale-while-revalidate: refresh happens in the background).
  event.respondWith(
    (async () => {
      const preloaded = event.preloadResponse ? await event.preloadResponse.catch(() => null) : null;
      if (preloaded && preloaded.ok) {
        await cachePut(request, preloaded);
        return preloaded;
      }
      if (preloaded) return preloaded; // non-200 (e.g. 401/404/redirect) — pass through
      const fresh = await fetchWithTimeout(request, NETWORK_TIMEOUT_MS);
      if (fresh && fresh.ok && fresh.type === 'basic') {
        await cachePut(request, fresh);
        return fresh;
      }
      if (fresh && fresh.status !== 200) return fresh; // real server answer — never mask it
      // Network timed out or failed: serve the cached copy, else the shell.
      const cached = (await caches.match(request)) || (await caches.match('/'));
      if (cached) {
        // Revalidate in the background so the next launch is fresh.
        fetch(request)
          .then((response) => cachePut(request, response))
          .catch(() => {});
      }
      return cached || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    })()
  );
});
