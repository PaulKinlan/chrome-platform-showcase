// Shared probe for the v162 "CSS border-shape rendering adjustments" pages (classic script, defines window.shapeAdjust).
//
// The feature is a bundle of CSSWG resolutions on border-shape (explainer: noamr/explainers
// border-shape-geometry-and-styling-explainer.md) behind runtime flag BorderShapeRenderingAdjustments (experimental on
// main, read 2026-12-16; absent from branch 8127 = 158 and 8195 = 160). Four Chromium CLs:
//   8974708 dashed/dotted/double strokes on single-path border-shape  - merged 2026-12-15 (main@1773045)
//   8975930 backdrop-filter bounds follow the shape                    - merged 2026-12-15 (main@1773044)
//   8975968 scrollable overflow, hit-testing, getBoundingClientRect   - in review on 2026-12-16
//   8976749 background-clip border/padding/content-box                - in review on 2026-12-16
//
// Only the geometry part is observable from script. The probe gives an element a tail that sticks 40px out of its
// border-box and reads getBoundingClientRect().height (resolution: the shaped edge's bounding box, so 140) and
// elementFromPoint() inside the tail (resolution: the element). Paint changes (stroke style, backdrop-filter, clip) have
// no script-visible result, so pages show them as side-by-side visual comparisons, labelled "manual observation".
// It never reads the user agent string. Outcomes:
//   "no-border-shape"  - CSS.supports("border-shape", ...) is false: border-shape itself is missing (needed by every page)
//   "shaped-geometry"  - the box and hit-test include the protrusion
//   "box-geometry"     - both still use the rectangular border-box (all builds tested on 2026-12-16)
//   "mixed"            - one does, the other does not
(function () {
  const TAIL = "shape(from 0% 0%, hline to 100%, vline to 100%, hline to 60%, line to 50% calc(100% + 40px), line to 40% 100%, hline to 0%, close)";
  const hasBorderShape = CSS.supports("border-shape", "polygon(0 0, 100% 0, 0 100%)");

  function measureTail() {
    const el = document.createElement("div");
    el.setAttribute("aria-hidden", "true");
    el.style.cssText = "position:fixed;left:0;top:0;width:100px;height:100px;box-sizing:border-box;border:2px solid;opacity:0.01;z-index:2147483647;border-shape:" + TAIL;
    document.body.append(el);
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(50, 125) === el; // 25px into the 40px tail, below the border-box
    el.remove();
    return { rectHeight: rect.height, hitInTail: hit };
  }

  function detect() {
    if (!hasBorderShape) return { model: "no-border-shape" };
    const m = measureTail();
    const rectShaped = m.rectHeight > 100.5;
    const model = rectShaped && m.hitInTail ? "shaped-geometry" : !rectShaped && !m.hitInTail ? "box-geometry" : "mixed";
    return { model, ...m };
  }

  let result = { model: "pending" };

  function paintBanner() {
    result = detect();
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (banner && line) {
      if (result.model === "no-border-shape") {
        banner.dataset.tier = "missing";
        line.textContent = "border-shape itself is not supported here, so nothing on this page can render a shape.";
      } else if (result.model === "shaped-geometry") {
        banner.dataset.tier = "supported";
        line.textContent = "Geometry probe: getBoundingClientRect() and hit-testing include the 40px tail (height " + result.rectHeight + ").";
      } else {
        banner.dataset.tier = result.model === "mixed" ? "partial" : "missing";
        line.textContent = "Geometry probe: getBoundingClientRect() height " + result.rectHeight + " (shaped edge would be 140), tail hit-test " + (result.hitInTail ? "hits" : "misses") +
          ". Paint changes cannot be probed from script; compare the figures below.";
      }
    }
    window.showcaseTelemetry?.support(
      "border-shape geometry (getBoundingClientRect/elementFromPoint follow the shaped edge)",
      result.model === "shaped-geometry" ? "supported" : result.model === "no-border-shape" ? "unsupported" : "flag",
      result,
    );
    document.dispatchEvent(new CustomEvent("shape-probe-ready", { detail: result }));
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

  window.shapeAdjust = { TAIL, hasBorderShape, measureTail, renderChecks, get result() { return result; } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", paintBanner);
  else paintBanner();
})();
