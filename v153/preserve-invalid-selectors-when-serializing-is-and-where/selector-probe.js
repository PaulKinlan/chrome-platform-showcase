// Shared exact-surface probe for the v153 "Preserve invalid selectors when serializing :is() and :where()" pages
// (classic script, defines window.forgivingSerial).
//
// CSSWG resolution (w3c/csswg-drafts#8356): the forgiving selector lists of :is() and :where() keep arguments that fail
// to parse, so CSSStyleRule.selectorText and cssText give them back, even though they never match. Chromium implements
// this behind the runtime flag SerializeInvalidSelectorsInForgivingSelectorList (CL 8068106, merged 2026-07-28; status
// "experimental" on branch 8127 = Chrome 158, branch 8195 = Chrome 160 and on main, read 2026-12-16).
//
// The probe sets CSSStyleRule.selectorText to ":is(:total-nonsense, .probe-target)" on a real rule and reads it back.
// It never reads the user agent string. Outcomes:
//   "preserved" - the invalid argument comes back (the new behaviour)
//   "dropped"   - selectorText is ":is(.probe-target)" (the old behaviour: the invalid argument is thrown away)
//   "unknown"   - anything else, reported as-is
(function () {
  const PROBE = ":is(:total-nonsense, .probe-target)";

  // A private stylesheet that is never applied to the page: we only read the CSSOM.
  function scratchRule(initial) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync((initial || "x-probe") + " { color: inherit }");
    return sheet.cssRules[0];
  }

  // Set selectorText and report what the CSSOM gives back. A selector the parser rejects leaves the rule unchanged.
  function roundTrip(selector) {
    const rule = scratchRule("x-sentinel");
    rule.selectorText = selector;
    const text = rule.selectorText;
    const rejected = text === "x-sentinel";
    let matches;
    try { matches = document.querySelectorAll(selector).length; } catch (e) { matches = e.name; }
    let supports;
    try { supports = CSS.supports("selector(" + selector + ")"); } catch (e) { supports = e.name; }
    return { input: selector, selectorText: rejected ? null : text, rejected, identical: text === selector, matches, supports };
  }

  function detect() {
    const r = roundTrip(PROBE);
    const model = r.selectorText === PROBE ? "preserved" : r.selectorText === ":is(.probe-target)" ? "dropped" : "unknown";
    return { model, observed: r.selectorText };
  }

  const result = detect();

  function paintBanner() {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    if (result.model === "preserved") {
      banner.dataset.tier = "supported";
      line.textContent = "This browser keeps invalid :is()/:where() arguments: " + PROBE + " came back unchanged.";
    } else if (result.model === "dropped") {
      banner.dataset.tier = "missing";
      line.textContent = "This browser drops them: " + PROBE + " came back as " + result.observed + ". Turn the flag on to see the new behaviour.";
    } else {
      banner.dataset.tier = "partial";
      line.textContent = "Unexpected result: " + PROBE + " came back as " + JSON.stringify(result.observed) + ".";
    }
  }

  // Mark up a serialized selector against its input: arguments that vanished are listed separately.
  function lostArguments(input, output) {
    const args = (s) => {
      const m = /:(?:is|where)\((.*)\)/.exec(s || "");
      return m ? m[1].split(",").map((a) => a.trim()).filter(Boolean) : [];
    };
    const kept = new Set(args(output));
    return args(input).filter((a) => !kept.has(a));
  }

  function renderChecks(tbodyId, rows) {
    const tbody = document.getElementById(tbodyId);
    tbody.replaceChildren();
    for (const r of rows) {
      const tr = document.createElement("tr");
      for (const v of [r.check, r.expected, r.measured]) {
        const td = document.createElement("td");
        td.textContent = v;
        tr.append(td);
      }
      const td = document.createElement("td");
      td.className = r.pass ? "pass" : "fail";
      td.textContent = r.pass ? "pass" : "fail";
      tr.append(td);
      tbody.append(tr);
    }
  }

  window.forgivingSerial = { PROBE, roundTrip, scratchRule, lostArguments, renderChecks, ...result };

  window.showcaseTelemetry?.support(
    "CSSStyleRule.selectorText keeps invalid :is()/:where() arguments",
    result.model === "preserved" ? "supported" : result.model === "dropped" ? "flag" : "error",
    { observed: result.observed },
  );

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paintBanner);
  else paintBanner();
})();
