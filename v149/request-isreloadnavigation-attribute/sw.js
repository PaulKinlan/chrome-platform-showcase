// The one service worker behind every page in this folder.
// Pages register it for stage.html, or for their own folder. It only answers
// requests that carry ?s=<strategy>; everything else goes to the network as usual.

const CACHE = "reload-navigation-lab";
const LOG_KEY = "/reload-navigation-lab/log";
const OFFLINE_KEY = "/reload-navigation-lab/offline";
const channel = new BroadcastChannel("reload-navigation-lab");

// Documents that were loaded by a reload, so their subresources can follow them.
// Kept in memory: subresource requests arrive straight after the document's.
const reloadedClients = new Set();
let log = null;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// --- demo ---
function wasReloaded(request) {
  // Chrome 150 and later. The fallback covers GET navigations in other browsers.
  return request.isReloadNavigation ??
    (request.mode === "navigate" && request.method === "GET" && request.cache === "no-cache");
}

function choose(strategy, event) {
  const isDocument = event.request.mode === "navigate";
  const reload = isDocument && wasReloaded(event.request);
  if (reload) reloadedClients.add(event.resultingClientId);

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
  if (request.method === "POST") {
    // The demo server has no POST handler. Answer with the same page.
    event.respondWith(fetch(url.href));
  }
  event.waitUntil(report({ ...details, answeredFrom: "network" }));
});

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
    await cache.put(key, stamped.clone());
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
  if (log) return log;
  const stored = await (await caches.open(CACHE)).match(LOG_KEY);
  const entries = stored ? await stored.json() : [];
  log ??= entries;
  return log;
}

async function writeLog() {
  await (await caches.open(CACHE)).put(LOG_KEY, new Response(JSON.stringify(log)));
}

async function report(entry) {
  channel.postMessage(entry);
  if (entry.mode !== "navigate") return;
  await readLog();
  log.push(entry);
  log.splice(0, log.length - 20);
  await writeLog();
}

self.addEventListener("message", (event) => {
  const { type, value } = event.data;
  const port = event.ports[0];
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    if (type === "read-log") return port.postMessage(await readLog());
    if (type === "clear-log") {
      log = [];
      await writeLog();
    }
    if (type === "offline") {
      if (value) await cache.put(OFFLINE_KEY, new Response("1"));
      else await cache.delete(OFFLINE_KEY);
    }
    port.postMessage("ok");
  })());
});
