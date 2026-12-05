// Co-located server handler for v157/global-privacy-control-in-chrome
// Mounted by routes/release.ts for /v157/global-privacy-control-in-chrome/*
//
// Serves REAL request/response behaviour for the GPC demos:
//  - /echo-gpc            JSON-echoes whether THIS request carried the
//                         `Sec-GPC` request header and with what exact value.
//                         Nothing is simulated: the browser either attached
//                         the header to this fetch or it did not.
//  - /support-resource    a spec-shaped GPC support resource
//                         (/.well-known/gpc.json on a real origin), selected
//                         by ?variant=supports|refuses|invalid-last-update|
//                         wrong-type|missing so the client-side validator can
//                         exercise every "unknown" branch the spec defines.
//
// Spec: https://w3c.github.io/gpc/ (§ The Sec-GPC Header Field,
// § GPC Support Representation). The header ABNF is `Sec-GPC-field-value =
// "1"` and a UA MUST NOT generate the field when the preference is off, so
// the echo distinguishes "header absent" from "header present with value X".

const PREFIX = "/global-privacy-control-in-chrome";

function jsonResponse(value: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(value, null, 2), {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(init.headers ?? {}),
    },
  });
}

function echoGpc(req: Request): Response {
  // Header names are case-insensitive; Headers.get normalises.
  const raw = req.headers.get("sec-gpc");
  return jsonResponse({
    route: "echo-gpc",
    received: raw !== null,
    // The exact value as received. Spec ABNF allows only "1"; anything else
    // is reported verbatim so the page can call it out as non-conforming.
    value: raw,
    specConformant: raw === null || raw === "1",
    requestedAt: new Date().toISOString(),
  });
}

function supportResource(req: Request): Response {
  const variant = new URL(req.url).searchParams.get("variant") ?? "supports";
  switch (variant) {
    case "supports":
      return jsonResponse({ gpc: true, lastUpdate: "2026-10-01" });
    case "refuses":
      return jsonResponse({ gpc: false, lastUpdate: "2026-10-01" });
    case "invalid-last-update":
      // lastUpdate MUST be RFC3339 full-date or date-time; "yesterday" makes
      // the last-update time unknown while gpc stays interpretable.
      return jsonResponse({ gpc: true, lastUpdate: "yesterday" });
    case "wrong-type":
      // Any non-boolean gpc member means the origin's support is UNKNOWN.
      return jsonResponse({ gpc: "yes", lastUpdate: "2026-10-01" });
    case "missing":
      return new Response("Not Found", {
        status: 404,
        headers: { "cache-control": "no-store" },
      });
    default:
      return jsonResponse({ error: "unknown variant", variant }, { status: 400 });
  }
}

// --- where-the-signal-goes: per-request recorder -------------------------------------------
// /probe/<token>/<kind> records whether THIS request carried Sec-GPC, then answers with a body
// that fits the request type (image, script, stylesheet, document or empty). /probe-log?token=
// returns what was recorded. Tokens are random per page run; the store is per server instance,
// capped, and holds no request data beyond kind, header value and time.
interface ProbeHit {
  kind: string;
  secGpc: string | null;
  destination: string | null;
  at: string;
}
const probeLog = new Map<string, ProbeHit[]>();
const TOKEN_RE = /^[A-Za-z0-9_-]{8,40}$/;
const KIND_RE = /^[a-z0-9-]{1,32}$/;
const GIF = Uint8Array.from(
  atob("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"),
  (c) => c.charCodeAt(0),
);

// Browsers send short values ("1", "image"); cap what is kept so a non-browser client cannot make
// the bounded log (200 tokens x 50 hits) retain large strings.
function clip(v: string | null): string | null {
  return v === null ? null : v.slice(0, 32);
}

function recordProbe(req: Request, token: string, kind: string): Response {
  if (!probeLog.has(token)) {
    if (probeLog.size >= 200) probeLog.delete(probeLog.keys().next().value as string);
    probeLog.set(token, []);
  }
  const hits = probeLog.get(token)!;
  if (hits.length < 50) {
    hits.push({
      kind,
      secGpc: clip(req.headers.get("sec-gpc")),
      destination: clip(req.headers.get("sec-fetch-dest")),
      at: new Date().toISOString(),
    });
  }
  const base = `${PREFIX}/probe/${token}`;
  const noStore = { "cache-control": "no-store" };
  switch (kind) {
    case "img":
    case "css-image":
      return new Response(GIF, { headers: { ...noStore, "content-type": "image/gif" } });
    case "css":
      return new Response(`.gpc-css-probe { background-image: url("/v157${base}/css-image"); }`, {
        headers: { ...noStore, "content-type": "text/css; charset=utf-8" },
      });
    case "worker":
      return new Response(
        `fetch("/v157${base}/worker-fetch").then(() => postMessage({ ok: true, gpc: "globalPrivacyControl" in navigator ? navigator.globalPrivacyControl : "absent" }), (e) => postMessage({ ok: false, error: String(e) }));`,
        { headers: { ...noStore, "content-type": "text/javascript; charset=utf-8" } },
      );
    case "iframe":
      return new Response(
        `<!doctype html><meta charset="utf-8"><title>probe frame</title><p>probe frame</p><script>fetch("/v157${base}/iframe-fetch").then(() => parent.postMessage({ gpcFrame: true, gpc: "globalPrivacyControl" in navigator ? navigator.globalPrivacyControl : "absent" }, location.origin));</script>`,
        { headers: { ...noStore, "content-type": "text/html; charset=utf-8" } },
      );
    default:
      return new Response(null, { status: 204, headers: noStore });
  }
}

function readProbeLog(req: Request): Response {
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!TOKEN_RE.test(token)) return jsonResponse({ error: "bad token" }, { status: 400 });
  return jsonResponse({ token, hits: probeLog.get(token) ?? [] });
}

export function handleFeatureRequest(req: Request, sub: string): Response | null {
  if (!sub.startsWith(PREFIX + "/")) return null;
  const rest = sub.slice(PREFIX.length).split("?")[0];
  if (rest === "/echo-gpc") return echoGpc(req);
  if (rest === "/support-resource") return supportResource(req);
  if (rest === "/probe-log") return readProbeLog(req);
  const probe = rest.match(/^\/probe\/([^/]+)\/([^/]+)$/);
  if (probe && TOKEN_RE.test(probe[1]) && KIND_RE.test(probe[2])) {
    return recordProbe(req, probe[1], probe[2]);
  }
  return null;
}
