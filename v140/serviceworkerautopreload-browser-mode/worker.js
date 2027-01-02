// The worker behind the auto preload pages. The address says how it behaves:
//   ?handler=  what the fetch handler does with a page load
//   &boot=     how long the script keeps itself busy while it starts, in ms
// Each test registers its own copy, with a scope of one address.
const options = new URL(location.href).searchParams;
const handler = options.get("handler");
const boot = Math.min(1000, Number(options.get("boot")) || 0);

// Work done while the script starts, such as parsing a large bundle.
const begin = performance.now();
while (performance.now() - begin < boot);
const readyAt = performance.timeOrigin + performance.now();

const CACHE = `auto-preload ${registration.scope}`;
let preloadSeen = null;

// --- demo ---
addEventListener("install", (event) => {
  if (handler === "opt-out") {
    // The opt-out: one rule that sends every request to the fetch handler.
    event.addRoutes?.([{ condition: { urlPattern: "/*" }, source: "fetch-event" }]);
  }
  skipWaiting();
});

const answers = {
  // No respondWith(): the browser loads the page itself.
  "fallback": null,
  "opt-out": null,
  "same-request": (event) => fetch(event.request),
  "new-request": (event) => fetch(new Request(event.request)),
  "clone": (event) => fetch(event.request.clone()),
  "own-headers": (event) => fetch(event.request.url, { headers: { "x-demo": "1" } }),
  "after-wait": async (event) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    return fetch(event.request);
  },
  "cache": (event) => caches.match(pageAddress, { cacheName: CACHE }).then((hit) => hit ?? fetch(event.request)),
  "navigation-preload": async (event) => {
    const response = await event.preloadResponse;
    preloadSeen = Boolean(response);
    return response ?? fetch(event.request);
  },
};

addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  const answer = answers[handler];
  if (answer) event.respondWith(answer(event));
});
// --- /demo ---

const pageAddress = new URL("./target.html", location.href).href;

addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    if (handler === "navigation-preload") await registration.navigationPreload?.enable();
    if (handler === "cache") await (await caches.open(CACHE)).add(pageAddress);
  })());
});

// The loaded page asks when this copy of the worker was ready.
addEventListener("message", (event) => {
  event.ports[0]?.postMessage({ startedAt: performance.timeOrigin, readyAt, preloadSeen });
});
