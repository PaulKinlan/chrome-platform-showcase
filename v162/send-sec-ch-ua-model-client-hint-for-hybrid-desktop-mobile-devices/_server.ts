// Co-located server handler for v162/send-sec-ch-ua-model-client-hint-for-hybrid-desktop-mobile-devices
// Mounted by routes/release.ts (dynamically under Node; on Workers after `npm run gen:feature-servers`).
//
// Routes (all under /v162/send-sec-ch-ua-model-client-hint-for-hybrid-desktop-mobile-devices/):
//   echo                 JSON echo of the UA client hint request headers this request carried. Never sets Accept-CH.
//   optin?mode=accept    HTML page for an iframe navigation that answers with Accept-CH (the hints apply from the next
//                        request on).
//   optin?mode=critical  The same plus Critical-CH: Sec-CH-UA-Model, so the browser retries the navigation with the hint.
//   optin?mode=none      No opt-in at all (the control).
//   any page             Served with Accept-CH (Sec-CH-UA-Model, Sec-CH-UA-Form-Factors, Sec-CH-UA-Platform-Version) and
//                        Critical-CH: Sec-CH-UA-Model, so the first navigation already carries the model and so does
//                        every fetch the page makes. Exception: frame-opt-in/ is served without them, so that concept
//                        can test whether an iframe can opt the origin in.
//   bucket               What an analytics endpoint would log for this request: a device-class bucket derived from the
//                        hints. Nothing is stored; the bucket is returned to the page.
//
// Privacy: the handler only reflects the request's own headers back to the same client and keeps no state.

import {
  type FeatureServerContext,
  jsonResponse,
  withHeaders,
} from "../../lib/feature-servers/http-helpers.ts";

const PREFIX = "/send-sec-ch-ua-model-client-hint-for-hybrid-desktop-mobile-devices";

const HINTS = [
  "Sec-CH-UA",
  "Sec-CH-UA-Mobile",
  "Sec-CH-UA-Platform",
  "Sec-CH-UA-Model",
  "Sec-CH-UA-Form-Factors",
  "Sec-CH-UA-Platform-Version",
] as const;

const OPT_IN = "Sec-CH-UA-Model, Sec-CH-UA-Form-Factors, Sec-CH-UA-Platform-Version";

function readHints(req: Request): Record<string, string | null> {
  return Object.fromEntries(HINTS.map((h) => [h, req.headers.get(h)]));
}

// Structured-field sf-string: `"Pixel Tablet"` -> Pixel Tablet. Returns null when the header was not sent.
function sfString(value: string | null): string | null {
  if (value === null) return null;
  const m = /^"((?:[^"\\]|\\.)*)"$/.exec(value.trim());
  return m ? m[1].replace(/\\(.)/g, "$1") : value;
}

function escapeHTML(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

// Device-class bucket an analytics pipeline might use. Follows the spec's intent: model is only meaningful when sent
// non-empty; desktop browsers send "".
export function bucketFor(h: Record<string, string | null>): { bucket: string; reason: string } {
  const model = sfString(h["Sec-CH-UA-Model"]);
  const mobile = h["Sec-CH-UA-Mobile"];
  const platform = sfString(h["Sec-CH-UA-Platform"]);
  if (model === null) {
    return {
      bucket: "unknown",
      reason: "Sec-CH-UA-Model was not sent (no opt-in, or a browser without UA-CH).",
    };
  }
  if (mobile === "?1") {
    return {
      bucket: model ? "mobile:" + model : "mobile:unknown-model",
      reason: "Sec-CH-UA-Mobile is ?1.",
    };
  }
  if (model) {
    return {
      bucket: "desktop-class:" + model,
      reason:
        "Sec-CH-UA-Mobile is ?0 but a model was sent: a hybrid device such as Desktop Android (" +
        (platform ?? "no platform") + ").",
    };
  }
  return {
    bucket: "desktop-class:no-model",
    reason:
      "Sec-CH-UA-Mobile is ?0 and the model is empty, as for desktop Chrome and Desktop Android without the change.",
  };
}

// Fixture header sets (labelled as fixtures in the page) run through the same bucketFor() the live request uses.
// Script cannot set Sec-CH-* request headers, so these are the only way to show other device classes side by side.
const SAMPLES: { label: string; headers: Record<string, string | null> }[] = [
  {
    label: "Android phone",
    headers: {
      "Sec-CH-UA-Mobile": "?1",
      "Sec-CH-UA-Platform": '"Android"',
      "Sec-CH-UA-Model": '"Pixel 9"',
    },
  },
  {
    label: "Desktop Android, before the change",
    headers: {
      "Sec-CH-UA-Mobile": "?0",
      "Sec-CH-UA-Platform": '"Android"',
      "Sec-CH-UA-Model": '""',
    },
  },
  {
    label: "Desktop Android, after the change",
    headers: {
      "Sec-CH-UA-Mobile": "?0",
      "Sec-CH-UA-Platform": '"Android"',
      "Sec-CH-UA-Model": '"Pixel Tablet"',
    },
  },
  {
    label: "Windows laptop",
    headers: {
      "Sec-CH-UA-Mobile": "?0",
      "Sec-CH-UA-Platform": '"Windows"',
      "Sec-CH-UA-Model": '""',
    },
  },
  {
    label: "No opt-in",
    headers: { "Sec-CH-UA-Mobile": "?0", "Sec-CH-UA-Platform": '"Linux"', "Sec-CH-UA-Model": null },
  },
];

function echo(req: Request): Response {
  const hints = readHints(req);
  return jsonResponse(
    { hints, model: sfString(hints["Sec-CH-UA-Model"]), bucket: bucketFor(hints) },
    { headers: { vary: HINTS.join(", ") } },
  );
}

function optin(req: Request): Response {
  const url = new URL(req.url);
  const mode = url.searchParams.get("mode") ?? "none";
  const hints = readHints(req);
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    vary: HINTS.join(", "),
  });
  if (mode === "accept" || mode === "critical") headers.set("accept-ch", OPT_IN);
  if (mode === "critical") headers.set("critical-ch", "Sec-CH-UA-Model");
  const payload = JSON.stringify({ mode, hints, model: sfString(hints["Sec-CH-UA-Model"]) });
  const rows = HINTS.map((h) =>
    "<tr><th scope=row>" + h + "</th><td>" + escapeHTML(hints[h] ?? "(not sent)") + "</td></tr>"
  ).join("");
  const body = "<!doctype html><meta charset=utf-8><title>UA-CH opt-in " + escapeHTML(mode) +
    "</title>" +
    "<style>body{font:13px/1.4 ui-monospace,monospace;margin:8px;background:#fafaf7;color:#111}table{border-collapse:collapse}th,td{border:1px solid #111;padding:2px 6px;text-align:left;overflow-wrap:anywhere}</style>" +
    "<p>mode: " + escapeHTML(mode) + "</p><table>" + rows + "</table>" +
    "<script>parent.postMessage({ type: 'ua-model-optin', data: " +
    payload.replace(/</g, "\\u003c") + " }, location.origin);</script>";
  return new Response(body, { status: 200, headers });
}

export async function handleFeatureRequest(
  req: Request,
  sub: string,
  ctx?: FeatureServerContext,
): Promise<Response | null> {
  if (sub !== PREFIX && !sub.startsWith(PREFIX + "/")) return null;
  const rest = sub.slice(PREFIX.length);
  if (rest === "/echo") return echo(req);
  if (rest === "/optin") return optin(req);
  if (rest === "/bucket") {
    const hints = readHints(req);
    return jsonResponse({ logged: bucketFor(hints), storedNothing: true });
  }
  if (rest === "/samples") {
    return jsonResponse({ samples: SAMPLES.map((s) => ({ ...s, logged: bucketFor(s.headers) })) });
  }
  if (!ctx) return null;
  const asset = await ctx.readReleaseAsset(ctx.release, sub);
  if (!asset) return null;
  const type = asset.headers.get("content-type") ?? "";
  if (!type.startsWith("text/html") || rest.startsWith("/frame-opt-in/")) return asset;
  return withHeaders(asset, {
    "accept-ch": OPT_IN,
    "critical-ch": "Sec-CH-UA-Model",
    vary: HINTS.join(", "),
  });
}
