// Co-located feature server for v151/prefetch-activation-beacon
// (ChromeStatus 5118934710878208). Mounted by routes/release.ts for
// /v151/prefetch-activation-beacon/*.
//
// It plays the origin server of the explainer's three-phase commit, so the
// beacon-round-trip concept can observe each phase over real HTTP:
//
//   GET prefetched?token=T  -> HTML + `on-prefetch-activation: beacon?token=T&id=N`
//                              (logged as "prefetch" when Sec-Purpose says so,
//                              otherwise as a plain "navigation" fetch)
//   *   beacon?token=T&id=N -> 204; logs method, Sec-Purpose, Sec-Fetch-*, and
//                              whether the demo cookie came along
//   GET log?token=T         -> JSON list of what this server saw for T
//
// The method is not assumed: the explainer and the WPT
// (speculation-rules/activation-header/resources/activation_beacon.py) expect
// GET, and earlier drafts said HEAD, so the log records whatever arrives.
//
// Storage: the platform KV store when one is configured (so the beacon and the
// later log read can land on different Workers isolates), otherwise a
// process-local Map (local `npm start`). Logs are scoped to a random
// per-visitor token, capped, and expire after an hour.

import { platform } from "../../lib/platform.ts";
import type { MinimalKv } from "../../lib/platform.ts";
import { jsonResponse } from "../../lib/feature-servers/http-helpers.ts";

const PREFIX = "/prefetch-activation-beacon";
const TOKEN = /^[A-Za-z0-9-]{8,64}$/;
const DEMO_COOKIE = "pab_demo";
const MAX_TOKENS = 200;
const MAX_EVENTS = 20;
const TTL_MS = 60 * 60 * 1000;

interface BeaconEvent {
  kind: "prefetch" | "navigation" | "beacon";
  at: string;
  method: string;
  id: string | null;
  secPurpose: string | null;
  secFetchMode: string | null;
  secFetchDest: string | null;
  speculationTags: string | null;
  demoCookie: boolean;
  cookieCount: number;
}

const memory = new Map<string, { expires: number; events: BeaconEvent[] }>();
let seq = 0;

async function kv(): Promise<MinimalKv | null> {
  try {
    return await platform().openKv();
  } catch {
    return null;
  }
}

function describe(req: Request, kind: BeaconEvent["kind"], id: string | null): BeaconEvent {
  const cookie = req.headers.get("cookie") ?? "";
  const names = cookie.split(";").map((part) => part.trim().split("=")[0]).filter(Boolean);
  return {
    kind,
    at: new Date().toISOString(),
    method: req.method,
    id,
    secPurpose: req.headers.get("sec-purpose"),
    secFetchMode: req.headers.get("sec-fetch-mode"),
    secFetchDest: req.headers.get("sec-fetch-dest"),
    speculationTags: req.headers.get("sec-speculation-tags"),
    // Only the presence of the demo's own cookie and a count are kept; no
    // cookie values or other names are stored or echoed.
    demoCookie: names.includes(DEMO_COOKIE),
    cookieCount: names.length,
  };
}

async function record(token: string, event: BeaconEvent): Promise<void> {
  const store = await kv();
  if (store) {
    seq += 1;
    const key = ["pab", token, `${Date.now()}-${seq}`];
    await store.set(key, event, { expireIn: TTL_MS });
    return;
  }
  const now = Date.now();
  for (const [t, entry] of memory) if (entry.expires < now) memory.delete(t);
  let entry = memory.get(token);
  if (!entry) {
    if (memory.size >= MAX_TOKENS) {
      const oldest = memory.keys().next().value;
      if (oldest !== undefined) memory.delete(oldest);
    }
    entry = { expires: now + TTL_MS, events: [] };
    memory.set(token, entry);
  }
  if (entry.events.length < MAX_EVENTS) entry.events.push(event);
}

async function readLog(token: string): Promise<BeaconEvent[]> {
  const store = await kv();
  if (store) {
    const events: BeaconEvent[] = [];
    for await (
      const item of store.list<BeaconEvent>({ prefix: ["pab", token] }, { limit: MAX_EVENTS })
    ) {
      events.push(item.value);
    }
    return events;
  }
  const entry = memory.get(token);
  return entry && entry.expires >= Date.now() ? entry.events : [];
}

function prefetchedPage(token: string, id: string): string {
  // Token and id are validated as [A-Za-z0-9-] before reaching here, so they
  // are safe in both the HTML body and the URL.
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Prefetched target — Prefetch activation beacon — Chrome 151 — chrome platform showcase</title>
  <link rel="stylesheet" href="/public/styles.css">
  <style>
    .status { border: 2px solid var(--border-black); background: var(--bg-paper); color: var(--text-black); padding: var(--space-3) var(--space-4); margin: var(--space-4) 0; font-family: var(--font-mono); font-size: 0.85rem; line-height: 1.5; }
    .status code { background: transparent; border: none; padding: 0; color: inherit; font-weight: 600; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; }
    .actions a { display: inline-flex; align-items: center; min-block-size: 44px; }
  </style>
</head>
<body>
<main>
  <p class="crumbs"><a href="./beacon-round-trip/?token=${token}">&larr; Beacon round trip</a></p>
  <header class="lede-block">
    <p class="eyebrow">v151 · loading · prefetched target</p>
    <h1>You arrived on the prefetched page</h1>
    <p class="lede">This response carried <code>on-prefetch-activation: beacon?token=${token}&amp;id=${id}</code>. If this navigation consumed the prefetch and the feature is on, the browser sends its own request to that endpoint after commit. The log below is what the server received.</p>
  </header>
  <div id="delivery" class="status" role="status">Reading the navigation entry…</div>
  <h2>server log for this token</h2>
  <pre id="log" aria-live="polite">Waiting for the server log…</pre>
  <p class="actions"><a href="./beacon-round-trip/?token=${token}">Back to the round-trip controls</a></p>
  <section><h2>references</h2><ul>
    <li><a href="https://chromestatus.com/feature/5118934710878208" target="_blank" rel="noopener">ChromeStatus entry</a></li>
    <li><a href="https://github.com/explainers-by-googlers/prefetch-activation-beacon" target="_blank" rel="noopener">Explainer</a></li>
  </ul></section>
  <footer class="byline">made by <a href="https://paul.kinlan.me/" target="_blank" rel="noopener">Paul Kinlan</a></footer>
</main>
<script>
(function () {
  "use strict";
  var token = ${JSON.stringify(token)};
  var nav = performance.getEntriesByType("navigation")[0];
  var delivery = nav && "deliveryType" in nav ? nav.deliveryType : "(deliveryType not exposed)";
  document.getElementById("delivery").innerHTML = "deliveryType = <code>" + JSON.stringify(delivery) + "</code> — " +
    (delivery === "navigational-prefetch"
      ? "this navigation used the prefetched response."
      : "this navigation did not use a prefetch, so no beacon is expected.");
  var tries = 0;
  function poll() {
    tries += 1;
    fetch("./log?token=" + encodeURIComponent(token), { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(function (data) {
        var events = Array.isArray(data.events) ? data.events : [];
        var beacon = events.filter(function (e) { return e.kind === "beacon"; })[0];
        document.getElementById("log").textContent = JSON.stringify(events, null, 2) +
          (beacon ? "\\n\\nBeacon received: " + beacon.method + " request." : tries < 10 ? "\\n\\nNo beacon yet (check " + tries + " of 10)." : "\\n\\nNo beacon after 10 checks.");
        if (!beacon && tries < 10) setTimeout(poll, 500);
      })
      .catch(function (err) { document.getElementById("log").textContent = "Log request failed: " + err.message; });
  }
  poll();
})();
</script>
</body>
</html>`;
}

export async function handleFeatureRequest(req: Request, sub: string): Promise<Response | null> {
  if (!sub.startsWith(PREFIX + "/")) return null;
  const route = sub.slice(PREFIX.length + 1);
  if (route !== "prefetched" && route !== "beacon" && route !== "log") return null;

  const url = new URL(req.url);
  const token = url.searchParams.get("token") ?? "";
  if (!TOKEN.test(token)) {
    return jsonResponse({ error: "token must match [A-Za-z0-9-]{8,64}" }, { status: 400 });
  }

  if (route === "log") {
    if (req.method !== "GET") return jsonResponse({ error: "GET only" }, { status: 405 });
    try {
      return jsonResponse({ token, events: await readLog(token) });
    } catch (err) {
      return jsonResponse({ error: `log read failed: ${(err as Error).message}` }, { status: 503 });
    }
  }

  if (route === "beacon") {
    const rawId = url.searchParams.get("id");
    const id = rawId && /^[0-9]{1,12}$/.test(rawId) ? rawId : null;
    try {
      await record(token, describe(req, "beacon", id));
    } catch {
      // A failed write must not turn the beacon into an error response.
    }
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  }

  // route === "prefetched"
  if (req.method !== "GET" && req.method !== "HEAD") {
    return jsonResponse({ error: "GET only" }, { status: 405 });
  }
  const purpose = req.headers.get("sec-purpose") ?? "";
  const kind: BeaconEvent["kind"] = /prefetch/i.test(purpose) ? "prefetch" : "navigation";
  const id = String(Date.now() % 1_000_000_000_000);
  try {
    await record(token, describe(req, kind, id));
  } catch {
    // Serving the page matters more than logging the fetch.
  }
  return new Response(req.method === "HEAD" ? null : prefetchedPage(token, id), {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "on-prefetch-activation": `beacon?token=${token}&id=${id}`,
    },
  });
}
