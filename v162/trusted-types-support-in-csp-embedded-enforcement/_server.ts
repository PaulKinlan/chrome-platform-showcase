// Co-located server handler for v162/trusted-types-support-in-csp-embedded-enforcement
// Mounted by routes/release.ts for /v162/trusted-types-support-in-csp-embedded-enforcement/*
// (after merge, run `npm run gen:feature-servers` so the Workers bundle includes it).
//
// CSP Embedded Enforcement (https://w3c.github.io/webappsec-cspee/): an embedder sets
// <iframe csp="...">, the browser sends that policy on the frame's navigation request as
// `Sec-Required-CSP`, and the response must either send `Allow-CSP-From` or enforce a
// `Content-Security-Policy` that subsumes the required one. Otherwise the browser blocks the
// frame. Chrome's CSPEmbeddedEnforcementTrustedTypes feature adds `require-trusted-types-for`
// and `trusted-types` to that subsumption check.
//
// Routes:
//  - /frame      a framable document. Its REAL response headers are chosen by query params:
//                  p=<policy>      an enforced Content-Security-Policy header (repeatable, max 3;
//                                  each is sent as its own header line)
//                  ro=<policy>     a Content-Security-Policy-Report-Only header (repeatable, max 2)
//                  allow=self|*    Allow-CSP-From: <this origin> or *
//                  echo=1          negotiate: copy the request's Sec-Required-CSP into an enforced
//                                  CSP header, only if every directive in it is on ECHO_ALLOWED
//                  names=a,b       policy names the frame tries with trustedTypes.createPolicy()
//                  mode=comments   also render a fixed comment with an inline-handler payload three
//                                  ways (string innerHTML, a "comments" policy that sanitizes with
//                                  Element.setHTML(), an unlisted policy name). The payload is fixed
//                                  here, never taken from the query, and only posts a message.
//                  id=<token>      echoed back so the embedder can match the report to its frame
//                The document reports what arrived (Sec-Required-CSP), what was sent, and what its
//                own Trusted Types enforcement does, via postMessage to the parent.
//  - /required   JSON echo of the request's Sec-Required-CSP (for fetch-based probes; a fetch never
//                carries the header, which the page shows as a contrast to the framed navigation).
//
// Nothing here decides whether a frame loads: the visiting browser does that.

const PREFIX = "/trusted-types-support-in-csp-embedded-enforcement";
const MAX_POLICY = 1024;
const ECHO_ALLOWED = new Set([
  "require-trusted-types-for",
  "trusted-types",
  "img-src",
  "object-src",
  "base-uri",
  "style-src",
]);

function escapeHTML(s: string): string {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

// JSON for an inline <script>: escape characters that can end the script element.
function scriptJSON(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(">", "\\u003e")
    .replaceAll(" ", "\\u2028")
    .replaceAll(" ", "\\u2029");
}

// A header value must be printable ASCII without CR/LF; refuse anything else (null = drop).
function cleanPolicy(raw: string | null): string | null {
  if (raw === null) return null;
  const value = raw.trim();
  if (value.length > MAX_POLICY) return null;
  if (!/^[\x20-\x7e]*$/.test(value)) return null;
  return value;
}

function cleanNames(raw: string | null): string[] {
  if (!raw) return [];
  return raw.split(",").map((n) => n.trim()).filter((n) => /^[A-Za-z0-9_\-#=@%.*]{1,40}$/.test(n))
    .slice(0, 6);
}

function directiveNames(policy: string): string[] {
  return policy.split(";").map((d) => d.trim().split(/\s+/)[0]?.toLowerCase() ?? "").filter(
    Boolean,
  );
}

function renderFrame(req: Request): Response {
  const url = new URL(req.url);
  const id = (url.searchParams.get("id") ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  const required = req.headers.get("sec-required-csp");
  const names = cleanNames(url.searchParams.get("names"));
  const enforced = url.searchParams.getAll("p").map(cleanPolicy).filter((p): p is string =>
    p !== null && p !== ""
  ).slice(0, 3);
  const reportOnly = url.searchParams.getAll("ro").map(cleanPolicy).filter((p): p is string =>
    p !== null && p !== ""
  ).slice(0, 2);

  let echoNote = "";
  if (url.searchParams.get("echo") === "1") {
    const req1 = cleanPolicy(required);
    if (req1 === null) {
      echoNote = "echo requested, but no Sec-Required-CSP arrived, so nothing was echoed";
    } else {
      const bad = directiveNames(req1).filter((n) => !ECHO_ALLOWED.has(n));
      if (bad.length) {
        echoNote = `refused to echo: directive(s) ${bad.join(", ")} are not on this widget's list`;
      } else {
        enforced.unshift(req1);
        echoNote = "echoed the Sec-Required-CSP value back as an enforced policy";
      }
    }
  }

  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  const sent: Array<[string, string]> = [];
  for (const p of enforced) {
    headers.append("content-security-policy", p);
    sent.push(["Content-Security-Policy", p]);
  }
  for (const p of reportOnly) {
    headers.append("content-security-policy-report-only", p);
    sent.push(["Content-Security-Policy-Report-Only", p]);
  }
  const allow = url.searchParams.get("allow");
  if (allow === "*" || allow === "self") {
    const value = allow === "*" ? "*" : url.origin;
    headers.set("allow-csp-from", value);
    sent.push(["Allow-CSP-From", value]);
  }

  // The frame's script carries a nonce, so a returned policy may also add
  // `script-src 'nonce-cspee'` without blocking the report.
  const body = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>embedded widget</title>
<link rel="stylesheet" href="/public/styles.css">
<style nonce="cspee">
  body { font-family: ui-monospace, monospace; font-size: 0.74rem; margin: 0.4rem; color: var(--text-black); background: var(--bg-ivory); }
  p, b, div { margin: 0.2rem 0; overflow-wrap: anywhere; font: 0.74rem/1.35 ui-monospace, monospace; }
  .yes { color: var(--accent-emerald-dark); font-weight: 700; } .no { color: var(--accent-rose); font-weight: 700; }
</style></head><body>
<p><strong>widget loaded</strong> · Sec-Required-CSP on my request: <span class="${
  required !== null ? "yes" : "no"
}">${required !== null ? escapeHTML(required) : "none"}</span></p>
<p>my response headers: ${
  sent.length
    ? sent.map(([k, v]) => `${escapeHTML(k)}: ${escapeHTML(v)}`).join(" | ")
    : "no CSP, no Allow-CSP-From"
}${echoNote ? " · " + escapeHTML(echoNote) : ""}</p>
<p id="tt">checking my own Trusted Types enforcement…</p>
<div id="comment-raw" hidden></div><div id="comment-safe" hidden></div>
<script nonce="cspee">
// A comment as a careless widget would receive it. The handler only reports that it ran.
var COMMENT = '<b>Nice post!</b> <img alt="" src="data:image/gif;base64,AAAA" data-t="cspee-xss" data-id="${id}" onerror="parent.postMessage({type: this.dataset.t, id: this.dataset.id}, location.origin)">';
function commentsDemo() {
  var res = { raw: null, sanitized: null, sanitizer: null, rogue: null };
  var raw = document.getElementById("comment-raw");
  raw.hidden = false;
  try { raw.innerHTML = COMMENT; res.raw = "inserted (the onerror handler can run)"; }
  catch (e) { res.raw = "threw " + e.name; }
  var safe = document.getElementById("comment-safe");
  safe.hidden = false;
  try {
    var hasSetHTML = typeof Element.prototype.setHTML === "function";
    res.sanitizer = hasSetHTML ? "Element.setHTML()" : "escape fallback (no Element.setHTML)";
    var policy = window.trustedTypes ? trustedTypes.createPolicy("comments", { createHTML: function (s) {
      if (hasSetHTML) { var t = document.createElement("div"); t.setHTML(s); return t.innerHTML; }
      return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    } }) : null;
    var html = policy ? policy.createHTML(COMMENT) : COMMENT;
    safe.innerHTML = html;
    res.sanitized = "rendered: " + safe.innerHTML.slice(0, 120);
  } catch (e) { res.sanitized = "threw " + e.name; }
  try { trustedTypes.createPolicy("rogue-lib", { createHTML: function (s) { return s; } }); res.rogue = "created"; }
  catch (e) { res.rogue = "threw " + e.name; }
  return res;
}
</script>
<script nonce="cspee">
(function () {
  var out = { type: "cspee-tt-frame", id: ${scriptJSON(id)}, required: ${scriptJSON(required)},
    sent: ${scriptJSON(sent)}, echoNote: ${
      scriptJSON(echoNote)
    }, stringSinkThrew: null, stringSinkError: null, policies: {} };
  var probe = document.createElement("div");
  try { probe.innerHTML = "<b>plain string</b>"; out.stringSinkThrew = false; }
  catch (e) { out.stringSinkThrew = true; out.stringSinkError = e.name; }
  var names = ${scriptJSON(names)};
  for (var i = 0; i < names.length; i++) {
    try {
      if (!window.trustedTypes) { out.policies[names[i]] = "no trustedTypes"; continue; }
      trustedTypes.createPolicy(names[i], { createHTML: function (s) { return s; } });
      out.policies[names[i]] = "created";
    } catch (e) { out.policies[names[i]] = e.name; }
  }
  if (${scriptJSON(url.searchParams.get("mode") === "comments")}) {
    out.comments = commentsDemo();
  }
  var parts = ["innerHTML = string: " + (out.stringSinkThrew ? "threw " + out.stringSinkError + " (Trusted Types enforced)" : "allowed (no Trusted Types enforcement)")];
  for (var n in out.policies) parts.push("createPolicy('" + n + "'): " + out.policies[n]);
  document.getElementById("tt").textContent = parts.join(" · ");
  if (parent !== window) parent.postMessage(out, location.origin);
})();
</script>
</body></html>`;
  return new Response(body, { headers });
}

export function handleFeatureRequest(req: Request, sub: string): Response | null {
  if (!sub.startsWith(PREFIX + "/")) return null;
  const rest = sub.slice(PREFIX.length);
  if (rest === "/frame") return renderFrame(req);
  if (rest === "/required") {
    return new Response(
      JSON.stringify({ secRequiredCSP: req.headers.get("sec-required-csp") }, null, 2),
      {
        headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
      },
    );
  }
  return null;
}
