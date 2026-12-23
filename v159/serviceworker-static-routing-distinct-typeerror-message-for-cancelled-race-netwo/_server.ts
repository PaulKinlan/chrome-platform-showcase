// Co-located server handler for
// v159/serviceworker-static-routing-distinct-typeerror-message-for-cancelled-race-netwo.
//
// Serves slow-nav: a small HTML document that waits `delay` ms (0-3000) BEFORE it
// sends response headers. It lives inside this feature folder on purpose: a
// service worker only intercepts NAVIGATIONS to URLs inside its own scope, and
// every static file here answers in about a millisecond, so without this route
// there is no pre-header window in which a raced navigation can be cancelled.
// The navigation-race concept points an iframe at it.
//
// After adding this file, run `npm run gen:feature-servers` so the Workers
// registry (routes/_feature-servers.generated.ts) picks it up. Node resolves it
// dynamically in local runs.

import { clampNumber, type FeatureServerContext } from "../../lib/feature-servers/http-helpers.ts";

const SLUG = "/serviceworker-static-routing-distinct-typeerror-message-for-cancelled-race-netwo";
const PATHS = new Set([`${SLUG}/slow-nav`, `${SLUG}/slow-nav/`]);

function page(delay: number, run: string): string {
  const safeRun = run.replace(/[^a-z0-9-]/gi, "").slice(0, 40);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Network answer (slow-nav)</title>
<link rel="stylesheet" href="/public/styles.css">
<style>
  body { margin: 0; padding: 12px; background: var(--bg-ivory); color: var(--text-black); font-size: 0.9rem; line-height: 1.45; }
  strong { display: block; font-size: 1.05rem; margin-bottom: 4px; }
  p { margin: 0; font-size: inherit; line-height: inherit; }
</style>
</head>
<body data-served-by="network" data-run="${safeRun}">
<strong>The network won.</strong>
<p>This document came from the server after it held its headers back for ${delay} ms. The service worker did not answer first, so nothing was cancelled.</p>
</body>
</html>`;
}

export async function handleFeatureRequest(
  req: Request,
  sub: string,
  _ctx?: FeatureServerContext,
): Promise<Response | null> {
  if (!PATHS.has(sub)) return null;
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const url = new URL(req.url);
  const delay = clampNumber(url.searchParams.get("delay"), 0, 3000, 800);
  const run = url.searchParams.get("run") ?? "";
  // Hold the headers back. A raced navigation the browser cancels in this
  // window is what gets the distinct TypeError (or not) in the worker.
  await new Promise((resolve) => setTimeout(resolve, delay));
  return new Response(req.method === "HEAD" ? null : page(delay, run), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-served-by": "network",
      "x-held-ms": String(delay),
    },
  });
}
