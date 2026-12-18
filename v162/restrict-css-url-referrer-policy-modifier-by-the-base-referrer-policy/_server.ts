// Co-located feature server for v162/restrict-css-url-referrer-policy-modifier-by-the-base-referrer-policy.
//
// Routes (all GET, all no-store; every other path returns null so static files are never shadowed):
//   ref.svg?n=<nonce>             An SVG image whose WIDTH encodes the Referer header the browser sent for it:
//                                 10 = no Referer, 20 = origin only ("https://host/"), 30 = a full URL. CSS can
//                                 load it through url() and a page measures the box it produces, so the result is
//                                 read from layout without any cross-request server state (Workers-safe).
//   frame?base=<p>&mod=<m>&via=<doc|sheet>&id=<id>
//                                 A probe document. via=doc: the document is served with `Referrer-Policy: <base>`
//                                 and an inline <style> loads ref.svg with `referrer-policy(<mod>)`. via=sheet: the
//                                 document has no Referrer-Policy header and links sheet.css, which carries the base
//                                 policy as its own response header. The frame posts the measured width to its parent.
//   sheet.css?base=<p>&mod=<m>    The external style sheet for via=sheet, served with `Referrer-Policy: <base>`.
// mod "none" means no referrer-policy() modifier at all (the control).

const PREFIX = "/restrict-css-url-referrer-policy-modifier-by-the-base-referrer-policy";

const POLICIES = new Set([
  "no-referrer",
  "no-referrer-when-downgrade",
  "same-origin",
  "origin",
  "strict-origin",
  "origin-when-cross-origin",
  "strict-origin-when-cross-origin",
  "unsafe-url",
]);

function policyParam(url: URL, name: string, fallback: string, allowNone = false): string {
  const v = url.searchParams.get(name) ?? fallback;
  if (allowNone && v === "none") return v;
  return POLICIES.has(v) ? v : fallback;
}

function idParam(url: URL): string {
  return (url.searchParams.get("id") ?? "probe").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) ||
    "probe";
}

function urlValue(mod: string, nonce: string): string {
  const target = `ref.svg?n=${nonce}`;
  return mod === "none" ? `url("${target}")` : `url("${target}" referrer-policy(${mod}))`;
}

function classify(req: Request): { width: number; label: string } {
  const referer = req.headers.get("referer") ?? "";
  if (!referer) return { width: 10, label: "none" };
  let origin = "";
  try {
    origin = new URL(referer).origin;
  } catch {
    return { width: 30, label: "full" };
  }
  return referer === origin + "/" ? { width: 20, label: "origin" } : { width: 30, label: "full" };
}

const NO_STORE = { "cache-control": "no-store" };

export function handleFeatureRequest(req: Request, sub: string): Response | null {
  if (!sub.startsWith(PREFIX + "/")) return null;
  const route = sub.slice(PREFIX.length);
  const url = new URL(req.url);

  if (route === "/ref.svg") {
    const { width, label } = classify(req);
    const body =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="10" viewBox="0 0 ${width} 10">` +
      `<rect width="${width}" height="10" fill="black"/></svg>`;
    return new Response(body, {
      headers: { ...NO_STORE, "content-type": "image/svg+xml", "x-referer-class": label },
    });
  }

  if (route === "/sheet.css") {
    const base = policyParam(url, "base", "no-referrer");
    const mod = policyParam(url, "mod", "unsafe-url", true);
    const nonce = Math.random().toString(36).slice(2);
    const css = `#p::before { content: ${urlValue(mod, nonce)}; }\n`;
    return new Response(css, {
      headers: { ...NO_STORE, "content-type": "text/css; charset=utf-8", "referrer-policy": base },
    });
  }

  if (route === "/frame") {
    const base = policyParam(url, "base", "no-referrer");
    const mod = policyParam(url, "mod", "unsafe-url", true);
    const via = url.searchParams.get("via") === "sheet" ? "sheet" : "doc";
    const id = idParam(url);
    const nonce = Math.random().toString(36).slice(2);
    const style = via === "sheet"
      ? `<link rel="stylesheet" href="sheet.css?base=${base}&amp;mod=${mod}&amp;n=${nonce}">`
      : `<style>#p::before { content: ${urlValue(mod, nonce)}; }</style>`;
    const html =
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>referrer probe</title>${style}</head>` +
      `<body><span id="p"></span><script>addEventListener("load", function () {` +
      `var w = document.getElementById("p").getBoundingClientRect().width;` +
      `parent.postMessage({ type: "rp-probe", id: ${
        JSON.stringify(id)
      }, width: w }, location.origin);` +
      `});</script></body></html>`;
    const headers: Record<string, string> = {
      ...NO_STORE,
      "content-type": "text/html; charset=utf-8",
    };
    if (via === "doc") headers["referrer-policy"] = base;
    return new Response(html, { headers });
  }

  return null;
}
