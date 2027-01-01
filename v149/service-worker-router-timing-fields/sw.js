// The one service worker behind every page in this folder.
// The page puts its routing rules in this file's address, as ?rules=<JSON>.
// New rules make a new address, so the browser installs a new worker for them.

const rules = JSON.parse(new URL(self.location).searchParams.get("rules") ?? "[]");
// The browser can stop this worker and start it again without a new install event.
// A failed install is therefore kept in a cache, under this file's own address.
const OUTCOMES = "router-install-outcomes";

async function saveOutcome(error) {
  const cache = await caches.open(OUTCOMES);
  await cache.delete(self.location.href);
  if (!error) return;
  await cache.put(self.location.href, new Response(`${error.name}: ${error.message}`));
  const saved = await cache.keys();
  for (const old of saved.slice(0, -20)) await cache.delete(old);
}

async function readOutcome() {
  const saved = await (await caches.open(OUTCOMES)).match(self.location.href);
  return saved ? saved.text() : null;
}

// --- demo ---
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    if (!event.addRoutes) throw new Error("no addRoutes");
    // Rules can only be added during install, and the first match wins.
    if (rules.length) await event.addRoutes(rules);
  })().then(() => saveOutcome(null), saveOutcome));
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const wait = url.searchParams.get("handler");
  if (wait === null) return; // no respondWith(), so the browser uses the network
  event.respondWith((async () => {
    await new Promise((resolve) => setTimeout(resolve, Math.min(Number(wait) || 0, 2000)));
    return new Response(`<!doctype html><title>From the worker</title><p>From the fetch handler</p>`, {
      headers: { "content-type": "text/html", "x-answered-by": "fetch handler" },
    });
  })());
});
// --- /demo ---

self.addEventListener("message", (event) => {
  if (event.data !== "install-error") return;
  event.waitUntil(readOutcome().then((outcome) => event.ports[0].postMessage(outcome)));
});
