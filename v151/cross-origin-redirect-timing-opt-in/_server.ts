// Co-located server handler for v151/cross-origin-redirect-timing-opt-in
// Mounted automatically by routes/release.ts for
// /v151/cross-origin-redirect-timing-opt-in/*
//
// Moved verbatim out of routes/release-endpoints.ts (bead
// chrome_platform_showcase-czw): the same handler, the same headers, the same
// status codes — only the module that serves them changed. The legacy dispatch
// entry was removed in the same commit, so nothing else can answer this path.
//
// The sidecar receives the path after the release prefix as `sub`, and only
// answers its own route; anything else returns null so the normal
// asset/HTML pipeline continues.

const PREFIX = "/cross-origin-redirect-timing-opt-in";
const REDIRECT_CHAIN_ROUTE = `${PREFIX}/redirect-chain`;

function jsonResponse(payload: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  if (!headers.has("cache-control")) headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(payload, null, 2), { ...init, headers });
}

export function handleFeatureRequest(
  req: Request,
  sub: string,
): Response | Promise<Response> | null {
  if (sub === REDIRECT_CHAIN_ROUTE) return renderV151RedirectChain(req);
  if (sub === `${PREFIX}/partner`) return renderPartner(req);
  if (sub === `${PREFIX}/hop`) return renderHop(req);
  if (sub === `${PREFIX}/landing`) return renderLanding(req);
  return null;
}

// ---------------------------------------------------------------------------
// A real cross-origin navigation chain.
//
// /partner  names the second origin that this deployment can redirect through
// /hop      answers 302 with (or without) Timing-Allow-Origin, then the next hop
// /landing  the destination document: posts its own navigation entry back
//
// The two origins are fixed by `partnerOrigin`, never taken from the query
// string as free text, so /hop cannot be used as an open redirect.

const PRODUCTION_HOST = "chrome-platform-showcase.kinlan-test.workers.dev";
// A Workers preview alias of this same Worker. It outlives the branch it was
// built from, so production has a second hostname without a custom domain.
const PREVIEW_HOST = `claude-project-thread-wzvzl9-${PRODUCTION_HOST}`;

function partnerOrigin(origin: string): string | null {
  const url = new URL(origin);
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
    url.hostname = url.hostname === "localhost" ? "127.0.0.1" : "localhost";
    return url.origin;
  }
  if (url.protocol !== "https:") return null;
  if (url.host === PRODUCTION_HOST) return `https://${PREVIEW_HOST}`;
  if (url.host.endsWith(`-${PRODUCTION_HOST}`)) return `https://${PRODUCTION_HOST}`;
  return null;
}

/** The two origins of a run, or null when `a` is not a pair this request belongs to. */
function originPair(req: Request): { a: string; b: string } | null {
  const url = new URL(req.url);
  try {
    const a = new URL(url.searchParams.get("a") ?? url.origin).origin;
    const b = partnerOrigin(a);
    if (!b || (url.origin !== a && url.origin !== b)) return null;
    return { a, b };
  } catch {
    return null;
  }
}

function renderPartner(req: Request): Response {
  const origin = new URL(req.url).origin;
  return jsonResponse(
    { origin, partner: partnerOrigin(origin) },
    { headers: { "access-control-allow-origin": "*" } },
  );
}

const HOP = /^[ab]:(none|star|dest|page|other)$/;

async function renderHop(req: Request): Promise<Response> {
  const pair = originPair(req);
  const url = new URL(req.url);
  const chain = (url.searchParams.get("chain") ?? "").split(",").filter(Boolean);
  if (!pair || !chain.length || chain.length > 5 || !chain.every((hop) => HOP.test(hop))) {
    return new Response("Unknown origin pair or malformed chain.", { status: 400 });
  }
  const [current, ...rest] = chain;
  const destination = url.searchParams.get("land") === "b" ? pair.b : pair.a;
  const tao = {
    none: null,
    star: "*",
    dest: destination,
    page: pair.a,
    other: "https://example.com",
  }[current.split(":")[1]];

  const delay = Math.min(Math.max(Number(url.searchParams.get("delay")) || 0, 0), 600);
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay));

  const nextOrigin = rest.length ? (rest[0].startsWith("a") ? pair.a : pair.b) : destination;
  const next = new URL(`/v151${PREFIX}/${rest.length ? "hop" : "landing"}`, nextOrigin);
  for (const name of ["land", "delay", "run", "hoprp"]) {
    const value = url.searchParams.get(name);
    if (value !== null) next.searchParams.set(name, value);
  }
  next.searchParams.set("a", pair.a);
  if (rest.length) next.searchParams.set("chain", rest.join(","));

  const headers = new Headers({ location: next.href, "cache-control": "no-store" });
  if (tao) headers.set("timing-allow-origin", tao);
  if (url.searchParams.get("hoprp") === "no-referrer") {
    headers.set("referrer-policy", "no-referrer");
  }
  return new Response(null, { status: 302, headers });
}

function renderLanding(req: Request): Response {
  const pair = originPair(req);
  if (!pair) return new Response("Unknown origin pair.", { status: 400 });
  // JSON inside a script element: escape "<" so a value can never close it.
  const config = JSON.stringify({
    target: pair.a,
    run: new URL(req.url).searchParams.get("run") ?? "",
  }).replaceAll("<", "\\u003c");
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><title>Redirect destination</title>
<p>Destination of the redirect chain. This page reports its navigation timing to the page that opened it.</p>
<script>
const { target, run } = ${config};
addEventListener("load", () => setTimeout(() => {
  const entry = performance.getEntriesByType("navigation")[0].toJSON();
  const message = { type: "redirect-timing", run, origin: location.origin, referrer: document.referrer, entry };
  (window.opener ?? parent).postMessage(message, target);
}));
</script></html>`,
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

// v151: cross-origin redirect timing opt-in.
// Issues a real redirect chain so PerformanceResourceTiming.redirectStart/
// redirectEnd/redirectCount are populated by an actual navigation, and lets the
// demo toggle the `Timing-Allow-Origin` opt-in header that gates that timing for
// cross-origin hops. Same-origin hops always expose redirect timing; the header
// (surfaced on the final response) is what unlocks it across origins.
function renderV151RedirectChain(req: Request): Response {
  const url = new URL(req.url);
  const tao = url.searchParams.get("tao") === "1";
  const hops = Math.min(Math.max(Number(url.searchParams.get("hops") ?? 2), 0), 5);
  const taoHeader: Record<string, string> = tao ? { "timing-allow-origin": "*" } : {};

  if (hops > 0) {
    const next = new URL(url.href);
    next.searchParams.set("hops", String(hops - 1));
    return new Response(null, {
      status: 302,
      headers: {
        location: next.pathname + next.search,
        "cache-control": "no-store",
        ...taoHeader,
      },
    });
  }

  return jsonResponse({
    finalHop: true,
    timingAllowOrigin: tao ? "*" : "(absent)",
    note: tao
      ? "Every hop in this chain sent Timing-Allow-Origin: *, so a cross-origin caller would see redirectStart/redirectEnd in its PerformanceResourceTiming entry."
      : "No Timing-Allow-Origin header was sent, so a cross-origin caller would see redirectStart/redirectEnd zeroed. Same-origin callers still see them.",
  }, {
    headers: { "cache-control": "no-store", ...taoHeader },
  });
}
