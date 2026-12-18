// Shared helpers for the v163 "CSS calc-mix() function" pages (classic script, defines window.calcMix).
//
// Grammar (CSS Values 5, section 6.3): calc-mix( [ <calc-sum> <percentage [0,100]>? ]# ).
// Weights are normalized by "normalize mix percentages" (section 6.1):
//   1. specified sum = sum of the given percentages, clamped to 100% (0% if none are given);
//   2. every omitted percentage becomes (100% - specified sum) / (number omitted);
//   3. total = sum of all percentages; if total > 100%, scale every percentage by 100% / total;
//   4. if total < 100%, the leftover (100% - total) is mixed with a zero value, so it shrinks the result.
// WPT calc-mix-computed.tentative.html pins the same numbers, e.g. calc-mix(1 25%, 3 25%) = 1 and
// calc-mix(1 75%, 3 75%) = 2. A weight written as calc() is clamped to [0%, 100%] at computed-value time.
//
// Chromium state, read 2026-12-17: runtime flag CSSCalcMix is added by CL 8886046 ("Parse CSS calc-mix() behind a
// runtime flag"), still in review, so no Chrome build parses calc-mix() with any flag. Bug 540461949.
// The prediction on these pages lets the browser resolve every argument (so em, % and var() are real), then applies
// the algorithm above in script. It is labelled "spec prediction", never as the browser's own result.
(function () {
  const SAMPLE = "calc-mix(8px 25%, 24px)";

  // Normalize mix percentages. items: [{ weight: number|null }] with weights in percent (null = omitted).
  function normalize(items) {
    const given = items.filter((i) => i.weight !== null);
    const specifiedSum = given.length ? Math.min(100, given.reduce((s, i) => s + clampWeight(i.weight), 0)) : 0;
    const omitted = items.length - given.length;
    const fill = omitted ? (100 - specifiedSum) / omitted : 0;
    let weights = items.map((i) => (i.weight === null ? fill : clampWeight(i.weight)));
    const total = weights.reduce((s, w) => s + w, 0);
    if (total > 100) weights = weights.map((w) => (w * 100) / total);
    const leftover = total < 100 ? 100 - total : 0;
    return { weights, leftover, total };
  }
  function clampWeight(w) {
    return Math.min(100, Math.max(0, w));
  }

  // Resolve one argument to px with the browser's own calc() on a probe element inside `host`.
  function resolvePx(expr, host, prop) {
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = "position:absolute;visibility:hidden;inset-inline-start:0;inset-block-start:0;";
    el.style.setProperty(prop || "width", "calc(" + expr + ")");
    (host || document.body).append(el);
    const px = parseFloat(getComputedStyle(el).getPropertyValue(prop || "width"));
    el.remove();
    return px;
  }

  // items: [{ value: "<calc-sum>", weight: number|null }]
  function toMix(items) {
    return "calc-mix(" + items.map((i) => i.value + (i.weight === null ? "" : " " + i.weight + "%")).join(", ") + ")";
  }
  // The calc() you would write today for the same weighted average (leftover mixed with zero is simply dropped).
  function toCalc(items) {
    const { weights } = normalize(items);
    const terms = items.map((i, n) => "(" + i.value + ") * " + round(weights[n] / 100, 6)).filter((t, n) => weights[n] > 0);
    return terms.length ? "calc(" + terms.join(" + ") + ")" : "0px";
  }
  function predictPx(items, host, prop) {
    const { weights, leftover } = normalize(items);
    const resolved = items.map((i) => resolvePx(i.value, host, prop));
    const value = resolved.reduce((s, v, n) => s + (v * weights[n]) / 100, 0);
    return { value, resolved, weights, leftover };
  }
  function round(n, d) {
    const f = Math.pow(10, d === undefined ? 2 : d);
    return Math.round(n * f) / f;
  }

  // Probe the exact surface: the syntax must parse AND the computed value must be the weighted average (20px).
  function detect() {
    const syntax = CSS.supports("width", SAMPLE);
    let computed = "";
    if (syntax) {
      const el = document.createElement("div");
      el.setAttribute("aria-hidden", "true");
      el.style.cssText = "position:absolute;visibility:hidden;width:" + SAMPLE;
      document.body.append(el);
      computed = getComputedStyle(el).width;
      el.remove();
    }
    const model = !syntax ? "missing" : computed === "20px" ? "native" : "parse-only";
    return { syntax, computed, model };
  }

  const result = { model: "pending" };

  function paintBanner() {
    Object.assign(result, detect());
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (banner && line) {
      if (result.model === "native") {
        banner.dataset.tier = "supported";
        line.textContent = 'CSS.supports("width", "' + SAMPLE + '") is true and it computes to ' + result.computed + ". The live elements use calc-mix().";
      } else if (result.model === "parse-only") {
        banner.dataset.tier = "partial";
        line.textContent = "calc-mix() parses, but " + SAMPLE + " computed to " + result.computed + " instead of 20px.";
      } else {
        banner.dataset.tier = "missing";
        line.textContent = 'CSS.supports("width", "' + SAMPLE + '") is false here, so the declaration is dropped. The live elements use the equivalent calc() instead, and say so.';
      }
    }
    window.showcaseTelemetry?.support("CSS calc-mix()", result.model === "native" ? "supported" : result.model === "parse-only" ? "error" : "unsupported", { computed: result.computed });
    return result;
  }

  // Set `prop` on `el` to the calc-mix() when the browser computes it, else to the calc() rewrite. Returns the path used.
  function apply(el, prop, items) {
    const mix = toMix(items);
    if (result.model === "pending") paintBanner();
    if (result.model === "native") {
      el.style.setProperty(prop, mix);
      return { path: "calc-mix()", declaration: mix };
    }
    const calc = toCalc(items);
    el.style.setProperty(prop, calc);
    return { path: "calc() fallback", declaration: calc };
  }

  function renderChecks(tbodyId, rows) {
    const tbody = document.getElementById(tbodyId);
    tbody.replaceChildren();
    for (const r of rows) {
      const tr = document.createElement("tr");
      for (const text of [r.check, r.expected, r.measured]) {
        const td = document.createElement("td");
        td.textContent = text;
        tr.append(td);
      }
      const td = document.createElement("td");
      td.className = r.pass ? "pass" : "fail";
      td.textContent = r.pass ? "pass" : "fail";
      tr.append(td);
      tbody.append(tr);
    }
  }

  window.calcMix = { SAMPLE, normalize, toMix, toCalc, predictPx, resolvePx, detect, paintBanner, apply, renderChecks, round, result };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paintBanner);
  else paintBanner();
})();
