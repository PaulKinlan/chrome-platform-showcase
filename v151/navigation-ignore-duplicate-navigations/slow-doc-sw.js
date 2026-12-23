// Answers documents under ./slow/ after ?ms= milliseconds, and tells every open page each time a request really starts.
// It is a service worker so the demo can count requests exactly without a server that keeps state.
const counts = new Map();
const LIMIT_MS = 6000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.mode !== "navigate" || !url.href.startsWith(self.registration.scope)) return;
  event.respondWith(answer(url));
});

async function answer(url) {
  const run = url.searchParams.get("run");
  const wait = Math.min(Math.max(Number(url.searchParams.get("ms")) || 0, 0), LIMIT_MS);
  let line = "Waiting for a click.";
  if (run) {
    const request = (counts.get(run) ?? 0) + 1;
    counts.set(run, request);
    const pages = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
    for (const page of pages) page.postMessage({ type: "slow-doc-request", run, request });
    line = "Loaded. This is the answer to request " + request + ".";
  }
  await new Promise((resolve) => setTimeout(resolve, wait));
  const html = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Slow document</title>' +
    '<body style="font: 1rem/1.5 system-ui, sans-serif; margin: 1rem"><p>' + line + "</p></body></html>";
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
