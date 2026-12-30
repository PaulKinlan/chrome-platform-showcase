// The one service worker behind every page in this folder.
// The page puts its routing rules in this file's address, as ?rules=<JSON>.
// New rules make a new address, so the browser installs a new worker for them.

const CACHE = "router-timing-lab";
const rules = JSON.parse(new URL(self.location).searchParams.get("rules") ?? "[]");
let installError = null;

// --- demo ---
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil((async () => {
    if (!event.addRoutes) throw new Error("no addRoutes");
    // Rules can only be added during install, and the first match wins.
    if (rules.length) await event.addRoutes(rules);
  })().catch((error) => { installError = `${error.name}: ${error.message}`; }));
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
  if (event.data === "install-error") event.ports[0].postMessage(installError);
});
