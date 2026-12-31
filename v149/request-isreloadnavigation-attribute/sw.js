// The one service worker behind every page in this folder.
// Pages register it for stage.html, or for their own folder. It only answers
// requests that carry ?s=<strategy>; everything else goes to the network as usual.

const CACHE = "reload-navigation-lab";
const MAX_ENTRIES = 40;
// Each registration keeps its own log. Two of them share this origin's caches.
const LOG_KEY = `/reload-navigation-lab/log?scope=${encodeURIComponent(self.registration.scope)}`;
const OFFLINE_KEY = "/reload-navigation-lab/offline";
const channel = new BroadcastChannel("reload-navigation-lab");

// Documents that were loaded by a reload, so their subresources can follow them.
// Kept in memory: subresource requests arrive straight after the document's.
const reloadedClients = new Set();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(Promise.all([self.clients.claim(), trim()]));
});

// --- demo ---
function wasReloaded(request) {
  // Chrome 150 and later. The fallback covers GET navigations in other browsers.
  return request.isReloadNavigation ??
    (request.mode === "navigate" && request.method === "GET" && request.cache === "no-cache");
}

function choose(strategy, event) {
  const isDocument = event.request.mode === "navigate";
  const reload = isDocument && wasReloaded(event.request);
  if (reload) {
    reloadedClients.add(event.resultingClientId);
    event.waitUntil(forgetClosedClients(event.resultingClientId));
  }

  // A subresource never has isReloadNavigation set, so ask about its document.
  const partOfReload = reload || reloadedClients.has(event.clientId);

  switch (strategy) {
    case "network-first": return partOfReload ? "network" : "cache";
    case "document-only": return reload ? "network" : "cache";
    case "cache-bust": return partOfReload ? "bust" : "cache";
    case "stale-then-refresh": return partOfReload ? "stale" : "cache";
    default: return "cache";
  }
}
// --- /demo ---

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const strategy = url.searchParams.get("s");
  const details = describe(event);

  if (strategy) {
    event.respondWith(answer(event, url, choose(strategy, event), details));
    return;
  }
  // Other requests, form posts included, go to the network unchanged. The one
  // exception is the demo's own empty form, because its server only answers GET.
  if (request.method === "POST" && url.searchParams.has("demo-post")) event.respondWith(fetch(url.href));
  event.waitUntil(report({ ...details, answeredFrom: "network" }));
});

/** Any ?s= address in scope becomes a cache entry, so keep only the newest ones. */
async function trim() {
  const cache = await caches.open(CACHE);
  const pages = (await cache.keys()).filter(({ url }) => !new URL(url).pathname.startsWith("/reload-navigation-lab/"));
  await Promise.all(pages.slice(0, Math.max(0, pages.length - MAX_ENTRIES)).map((key) => cache.delete(key)));
}

/** Drops ids of pages that are gone. The newest page is not in the list yet. */
async function forgetClosedClients(newest) {
  const open = new Set((await self.clients.matchAll({ includeUncontrolled: true })).map(({ id }) => id));
  for (const id of reloadedClients) if (id !== newest && !open.has(id)) reloadedClients.delete(id);
}

async function answer(event, url, plan, details) {
  const cache = await caches.open(CACHE);
  const key = url.href;
  const fromNetwork = async (target) => {
    if (await cache.match(OFFLINE_KEY)) throw new TypeError("Network switched off by the demo");
    const response = await fetch(target, { cache: "no-cache" });
    if (!response.ok) return response;
    // Stamp the copy, so the page can show how old it is.
    const text = (await response.text()).replaceAll("__FETCHED_AT__", String(Date.now()));
    const stamped = new Response(text, { headers: { "content-type": response.headers.get("content-type") } });
    await cache.put(key, stamped.clone()); // under the plain address, never the busted one
    await trim();
    return stamped;
  };
  const done = (response, answeredFrom) => {
    event.waitUntil(report({ ...details, answeredFrom }));
    return response;
  };

  const stored = await cache.match(key);
  if (stored && plan === "cache") return done(stored, "cache");
  if (stored && plan === "stale") {
    event.waitUntil(fromNetwork(key).catch(() => {}));
    return done(stored, "cache, then refreshed");
  }
  try {
    if (plan === "bust") {
      const busted = new URL(url);
      busted.searchParams.set("t", Date.now());
      return done(await fromNetwork(busted.href), "network, new URL");
    }
    return done(await fromNetwork(key), "network");
  } catch {
    if (stored) return done(stored, "cache, network failed");
    return done(
      new Response("<!doctype html><title>Nothing stored</title><p>The network failed and there is no stored copy.", {
        status: 503,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
      "nothing",
    );
  }
}

/** Real values read from the real request. Nothing here is filled in. */
function describe({ request }) {
  const details = {
    time: Date.now(),
    url: request.url,
    method: request.method,
    mode: request.mode,
    destination: request.destination,
    cache: request.cache,
    credentials: request.credentials,
    redirect: request.redirect,
    referrer: request.referrer,
    isReloadNavigation: request.isReloadNavigation,
    isHistoryNavigation: request.isHistoryNavigation,
  };
  if (request.mode === "navigate") {
    const attempt = (make) => {
      try {
        const copy = make();
        return `isReloadNavigation ${copy.isReloadNavigation}, mode ${copy.mode}`;
      } catch (error) {
        return `${error.name}: ${error.message}`;
      }
    };
    details.copies = {
      "request.clone()": attempt(() => request.clone()),
      "new Request(request)": attempt(() => new Request(request)),
      'new Request(request, { cache: "no-store" })': attempt(() => new Request(request, { cache: "no-store" })),
    };
  }
  return details;
}

async function readLog() {
  const stored = await (await caches.open(CACHE)).match(LOG_KEY);
  return stored ? await stored.json() : [];
}

async function writeLog(log) {
  await (await caches.open(CACHE)).put(LOG_KEY, new Response(JSON.stringify(log)));
}

// One change at a time, so that two navigations cannot overwrite each other.
let logQueue = Promise.resolve();
const changeLog = (change) => (logQueue = logQueue.catch(() => {}).then(async () => writeLog(change(await readLog()))));

async function report(entry) {
  channel.postMessage(entry);
  if (entry.mode !== "navigate") return;
  await changeLog((log) => [...log, entry].slice(-20));
}

self.addEventListener("message", (event) => {
  const { type, value } = event.data;
  const port = event.ports[0];
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    if (type === "read-log") return port.postMessage(await readLog());
    if (type === "clear-log") {
      await changeLog(() => []);
    }
    if (type === "offline") {
      if (value) await cache.put(OFFLINE_KEY, new Response("1"));
      else await cache.delete(OFFLINE_KEY);
    }
    port.postMessage("ok");
  })());
});
