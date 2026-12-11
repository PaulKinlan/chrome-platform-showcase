// Shared helpers for the v162 CSP Embedded Enforcement + Trusted Types pages.
// Every result comes from a real <iframe csp> navigation against ./frame (see _server.ts):
// the browser decides whether the frame loads, and the frame reports its own headers.
(function () {
  "use strict";
  var BASE = "/v162/trusted-types-support-in-csp-embedded-enforcement";
  var seq = 0;

  function frameURL(opts) {
    var q = new URLSearchParams();
    (opts.returned || []).forEach(function (p) { if (p !== null && p !== undefined) q.append("p", p); });
    (opts.reportOnly || []).forEach(function (p) { q.append("ro", p); });
    if (opts.allow) q.set("allow", opts.allow);
    if (opts.echo) q.set("echo", "1");
    if (opts.mode) q.set("mode", opts.mode);
    if (opts.names && opts.names.length) q.set("names", opts.names.join(","));
    q.set("id", opts.id);
    return BASE + "/frame?" + q.toString();
  }

  // Load one framed navigation with a required CSP. Resolves with
  // { loaded, report, src, required, ms }. "loaded" is true only when the framed document ran and
  // posted its report; a blocked frame shows Chrome's error page, which cannot post and is
  // cross-origin to us (contentDocument is null).
  function embed(host, opts) {
    var id = "f" + (++seq) + "-" + Date.now().toString(36);
    var iframe = document.createElement("iframe");
    if (opts.required !== null && opts.required !== undefined) iframe.setAttribute("csp", opts.required);
    iframe.title = opts.title || "Embedded widget for a CSP Embedded Enforcement check";
    iframe.className = "cspee-frame";
    var src = frameURL(Object.assign({}, opts, { id: id }));
    var t0 = performance.now();
    return new Promise(function (resolve) {
      var report = null, settled = false, loadTimer = null, hardTimer = null;
      function finish() {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onMessage);
        clearTimeout(loadTimer); clearTimeout(hardTimer);
        var docVisible = false;
        try { docVisible = !!iframe.contentDocument; } catch (e) { docVisible = false; }
        resolve({ loaded: !!report, report: report, src: src, required: opts.required, ms: Math.round(performance.now() - t0), iframe: iframe, docVisible: docVisible });
        if (opts.remove) iframe.remove();
      }
      function onMessage(e) {
        if (e.origin !== location.origin || !e.data || e.data.type !== "cspee-tt-frame" || e.data.id !== id) return;
        report = e.data;
        finish();
      }
      window.addEventListener("message", onMessage);
      iframe.addEventListener("load", function () { loadTimer = setTimeout(finish, 400); });
      hardTimer = setTimeout(finish, 5000);
      iframe.src = src;
      host.append(iframe);
    });
  }

  // Exact surface: does HTMLIFrameElement expose the csp attribute (CSPEE itself)?
  function cspAttributeSupported() {
    return "csp" in HTMLIFrameElement.prototype;
  }

  // Exact contract for THIS feature: a required `require-trusted-types-for 'script'` must block a
  // response that sends no Trusted Types policy. Returns "enforced" (blocked), "ignored" (loaded:
  // Trusted Types directives skipped by subsumption) or "no-cspee".
  function probe(host) {
    if (!cspAttributeSupported()) return Promise.resolve({ state: "no-cspee" });
    return embed(host, { required: "require-trusted-types-for 'script'", returned: ["img-src 'none'"], remove: true, title: "Hidden probe frame" })
      .then(function (r) { return { state: r.loaded ? "ignored" : "enforced", result: r }; });
  }

  function describeTier(state) {
    if (state === "enforced") return "This browser checks Trusted Types directives in CSP Embedded Enforcement: a frame that does not enforce the required require-trusted-types-for was blocked.";
    if (state === "ignored") return "This browser ignores Trusted Types directives in CSP Embedded Enforcement: the probe frame sent no Trusted Types policy and still loaded. Launch Chrome with --enable-features=CSPEmbeddedEnforcementTrustedTypes to see the enforcing path.";
    if (state === "error") return "The matching widget did not load either, so this run cannot tell whether Trusted Types directives are checked. Reload and try again.";
    return "HTMLIFrameElement has no csp attribute here, so this browser does not implement CSP Embedded Enforcement at all.";
  }

  function reportSupport(state) {
    var map = { enforced: "supported", ignored: "flag", "no-cspee": "unsupported" };
    window.showcaseTelemetry?.support("CSP Embedded Enforcement: require-trusted-types-for subsumption", map[state] || "error", { state: state });
  }

  window.cspeeLab = { embed: embed, probe: probe, describeTier: describeTier, reportSupport: reportSupport, cspAttributeSupported: cspAttributeSupported, frameURL: frameURL };
})();
