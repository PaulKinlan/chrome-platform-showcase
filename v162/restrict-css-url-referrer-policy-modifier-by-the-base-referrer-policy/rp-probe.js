// Shared exact-surface probe for the v162 "Restrict CSS url() referrer-policy() modifier by the base referrer policy"
// pages (classic script, defines window.cssReferrer).
//
// The change (csswg-drafts PR #14873, webappsec-referrer-policy PR #180, Chromium CL 8846853 behind the kill switch
// CSSURLRequestModifierReferrerPolicyRestriction): a CSS url() referrer-policy() modifier may only make a request's
// referrer policy stricter than the base policy (the style sheet's, or for inline styles the document's), never looser.
//
// How the probe measures: ./_server.ts serves ref.svg whose WIDTH encodes the Referer it received (10 none, 20 origin,
// 30 full URL). A probe document (./frame) loads it with `content: url("ref.svg" referrer-policy(<mod>))` under a base
// policy set by a real Referrer-Policy response header, measures the ::before box, and posts the width back. Nothing is
// inferred from the user agent. Outcomes of the default probe (base no-referrer, modifier unsafe-url):
//   "restricted" - no Referer was sent: the modifier could not loosen the base policy (the new rule)
//   "loosens"    - the full URL was sent: the modifier overrode the base policy (the rule before this change)
//   "no-modifier"- referrer-policy() is not supported here (the control without a modifier matches)
//   "unknown"    - anything else, including a probe that did not report
(function () {
  const POLICIES = ["no-referrer", "same-origin", "strict-origin", "origin", "strict-origin-when-cross-origin", "origin-when-cross-origin", "no-referrer-when-downgrade", "unsafe-url"];

  // webappsec-referrer-policy PR #180: "a is at least as strict as b" when b is listed for a.
  const AT_LEAST_AS_STRICT = {
    "unsafe-url": ["unsafe-url"],
    "no-referrer-when-downgrade": ["no-referrer-when-downgrade", "unsafe-url"],
    "origin-when-cross-origin": ["origin-when-cross-origin", "unsafe-url"],
    "strict-origin-when-cross-origin": ["strict-origin-when-cross-origin", "no-referrer-when-downgrade", "origin-when-cross-origin", "unsafe-url"],
    "origin": ["origin", "origin-when-cross-origin", "unsafe-url"],
    "same-origin": ["same-origin", "strict-origin-when-cross-origin", "no-referrer-when-downgrade", "origin-when-cross-origin", "unsafe-url"],
    "strict-origin": ["strict-origin", "strict-origin-when-cross-origin", "origin", "no-referrer-when-downgrade", "origin-when-cross-origin", "unsafe-url"],
    "no-referrer": POLICIES.slice(),
  };
  const INCOMPARABLE = [
    ["no-referrer-when-downgrade", "origin-when-cross-origin", "strict-origin-when-cross-origin"],
    ["no-referrer-when-downgrade", "origin", "strict-origin"],
    ["strict-origin-when-cross-origin", "origin", "strict-origin"],
    ["same-origin", "origin", "no-referrer"],
    ["same-origin", "strict-origin", "no-referrer"],
  ];

  function atLeastAsStrict(a, b) { return AT_LEAST_AS_STRICT[a].includes(b); }

  // "Restrict a referrer policy": the most permissive policy that never reveals more than either input.
  function restrict(policy, restriction) {
    if (atLeastAsStrict(policy, restriction)) return policy;
    if (atLeastAsStrict(restriction, policy)) return restriction;
    const row = INCOMPARABLE.find(([x, y]) => (x === policy && y === restriction) || (x === restriction && y === policy));
    return row ? row[2] : "no-referrer";
  }

  // What a same-origin, same-scheme subresource request reveals under a policy.
  function revealSameOrigin(policy) {
    if (policy === "no-referrer") return "none";
    if (policy === "origin" || policy === "strict-origin") return "origin";
    return "full";
  }

  const WIDTH_TO_CLASS = { 10: "none", 20: "origin", 30: "full" };
  const base = new URL("./", document.currentScript.src).pathname; // the feature folder
  let seq = 0;
  let host = null;
  function fixtures() {
    if (host) return host;
    host = document.createElement("div");
    host.className = "fixtures";
    host.setAttribute("aria-hidden", "true");
    document.body.append(host);
    return host;
  }

  // Load one probe document and resolve with the Referer class its CSS image request carried.
  function probe({ base: basePolicy, mod, via = "doc", timeout = 6000 }) {
    return new Promise((resolve) => {
      const id = "p" + (++seq);
      const frame = document.createElement("iframe");
      frame.tabIndex = -1;
      frame.title = "referrer probe";
      let done = false;
      function finish(result) {
        if (done) return;
        done = true;
        removeEventListener("message", onMessage);
        frame.remove();
        resolve(result);
      }
      function onMessage(e) {
        if (e.origin !== location.origin || !e.data || e.data.type !== "rp-probe" || e.data.id !== id) return;
        finish({ base: basePolicy, mod, via, width: e.data.width, sent: WIDTH_TO_CLASS[Math.round(e.data.width)] || "unknown" });
      }
      addEventListener("message", onMessage);
      setTimeout(() => finish({ base: basePolicy, mod, via, width: null, sent: "unknown" }), timeout);
      frame.src = base + "frame?base=" + encodeURIComponent(basePolicy) + "&mod=" + encodeURIComponent(mod) + "&via=" + via + "&id=" + id;
      fixtures().append(frame);
    });
  }

  function expected(basePolicy, mod) {
    const effective = mod === "none" ? basePolicy : restrict(basePolicy, mod);
    return { effective, sent: revealSameOrigin(effective) };
  }

  function legacy(basePolicy, mod) {
    const effective = mod === "none" ? basePolicy : mod;
    return { effective, sent: revealSameOrigin(effective) };
  }

  function renderChecks(tbodyId, checks) {
    const tb = document.getElementById(tbodyId);
    if (!tb) return;
    tb.replaceChildren();
    for (const c of checks) {
      const tr = document.createElement("tr");
      [c.check, c.expected, c.measured].forEach((v) => { const td = document.createElement("td"); td.textContent = v; tr.append(td); });
      const td = document.createElement("td");
      td.className = c.pass ? "pass" : "fail";
      td.textContent = c.pass ? "pass" : "fail";
      tr.append(td);
      tb.append(tr);
    }
  }

  const MODEL_TEXT = {
    restricted: "The modifier cannot loosen the base policy here: this browser has the restriction.",
    loosens: "referrer-policy(unsafe-url) overrode a no-referrer base policy and sent the full page URL: this browser does not have the restriction yet.",
    "no-modifier": "This browser ignores referrer-policy() entirely, so it cannot loosen or tighten anything (CSS URL request modifiers shipped in Chrome 150).",
    unknown: "The probe did not get a usable answer; see the values printed here.",
  };

  const ready = (async () => {
    const withMod = await probe({ base: "no-referrer", mod: "unsafe-url" });
    const tighten = await probe({ base: "unsafe-url", mod: "no-referrer" });
    let model = "unknown";
    if (withMod.sent === "none" && tighten.sent === "none") model = "restricted";
    else if (withMod.sent === "full") model = "loosens";
    else if (withMod.sent === "none" && tighten.sent === "full") model = "no-modifier";
    return { model, loosenCase: withMod.sent, tightenCase: tighten.sent };
  })();

  window.cssReferrer = { POLICIES, restrict, atLeastAsStrict, revealSameOrigin, probe, expected, legacy, renderChecks, ready, MODEL_TEXT };

  ready.then((r) => {
    window.cssReferrer.result = r;
    window.showcaseTelemetry?.support("CSS url() referrer-policy() restricted by base policy", r.model === "restricted" ? "supported" : r.model === "unknown" ? "error" : "unsupported", r);
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    banner.dataset.tier = r.model === "restricted" ? "supported" : r.model === "unknown" ? "partial" : "missing";
    line.textContent = "This browser: " + r.model + " (base no-referrer + referrer-policy(unsafe-url) sent: " + r.loosenCase + "; base unsafe-url + referrer-policy(no-referrer) sent: " + r.tightenCase + "). " + MODEL_TEXT[r.model];
  });
})();
