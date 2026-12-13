// Static-routing service worker for the live-static-router concept.
// Routes are registered with InstallEvent.addRoutes(); each rule matches the
// feature's delayed-echo endpoint by its `label=` search parameter, so every
// request lands on a real same-origin URL.
const ECHO = new URL('../delayed-echo', self.location).pathname;
const CACHE = 'rt-static-router-v1';

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (typeof event.addRoutes === 'function') {
      await event.addRoutes([
        { condition: { urlPattern: { pathname: ECHO, search: 'label=route-cache*' } }, source: 'cache' },
        { condition: { urlPattern: { pathname: ECHO, search: 'label=route-network*' } }, source: 'network' },
        { condition: { urlPattern: { pathname: ECHO, search: 'label=route-fetch*' } }, source: 'fetch-event' },
        { condition: { urlPattern: { pathname: ECHO, search: 'label=route-race*' } }, source: 'race-network-and-fetch-handler' },
      ]);
    }
    // Pre-populate only the cache-hit URL; route-cache-miss is left out on purpose.
    const cache = await caches.open(CACHE);
    await cache.put(`${ECHO}?label=route-cache-hit&delay=60`, new Response(
      JSON.stringify({ label: 'route-cache-hit', from: 'Cache Storage (put during install)' }),
      { headers: { 'content-type': 'application/json' } },
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.pathname !== ECHO) return; // everything else goes to the network untouched
  const label = url.searchParams.get('label') || '';
  if (label.startsWith('route-fetch') || label.startsWith('route-race')) {
    // handlerDelay lets the page decide who wins a race.
    const wait = Math.min(Number(url.searchParams.get('handlerDelay') || 0), 2000);
    event.respondWith(new Promise((resolve) => setTimeout(() => resolve(new Response(
      JSON.stringify({ label, from: 'service worker fetch handler', handlerDelay: wait }),
      { headers: { 'content-type': 'application/json' } },
    )), wait)));
  }
  // route-none: no rule matches and the handler does not respond -> network.
});
