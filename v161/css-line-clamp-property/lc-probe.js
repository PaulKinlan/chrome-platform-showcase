// Shared exact-surface probe for the v161 line-clamp pages (classic script, defines window.lineClamp).
// The probe can return false: it needs the unprefixed declaration to parse AND to change layout
// (a 3-line clamp on 8 lines of text must make the box 3 lines tall without display:-webkit-box).
(function () {
  const TEXT = "Clamp probe text that wraps onto many lines in a narrow box. ".repeat(8);

  function measure(css) {
    const el = document.createElement("div");
    el.style.cssText = "position:absolute;visibility:hidden;inset-inline-start:-10000px;inline-size:200px;font:16px/20px sans-serif;" + css;
    el.textContent = TEXT;
    document.body.append(el);
    const out = { h: el.getBoundingClientRect().height, lineClamp: getComputedStyle(el).lineClamp, sh: el.scrollHeight, ch: el.clientHeight };
    el.remove();
    return out;
  }

  function probe() {
    const r = {};
    r.supportsNumber = CSS.supports("line-clamp", "3");
    r.supportsAuto = CSS.supports("line-clamp", "3 auto");
    r.supportsNoEllipsis = CSS.supports("line-clamp", "3 no-ellipsis");
    r.supportsString = CSS.supports("line-clamp", "3 \"…more\"");
    r.longhands = CSS.supports("max-lines", "3") && CSS.supports("block-ellipsis", "no-ellipsis") && CSS.supports("continue", "collapse");
    const none = measure("");
    const clamped = measure("line-clamp:3");
    r.heightNone = none.h;
    r.heightClamped = clamped.h;
    r.computed = clamped.lineClamp ?? null;
    r.clamps = r.supportsNumber && clamped.h === 60 && none.h > 60;
    r.legacyComputed = measure("-webkit-line-clamp:3").lineClamp ?? null;
    r.supported = r.clamps;
    return r;
  }

  const result = probe();

  function paintBanner() {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    banner.dataset.tier = result.supported ? "supported" : "missing";
    if (result.supported) {
      line.textContent = "This browser: line-clamp is ON. line-clamp: 3 computes to \"" + result.computed + "\" and a 3-line clamp made the probe box " + result.heightClamped + "px tall (unclamped " + result.heightNone + "px). " +
        "Height form (3 auto): " + (result.supportsAuto ? "parses" : "rejected") + ". no-ellipsis: " + (result.supportsNoEllipsis ? "parses" : "rejected") + ". Custom string ellipsis: " + (result.supportsString ? "parses" : "rejected") + ". Longhands max-lines / block-ellipsis / continue: " + (result.longhands ? "exposed" : "not exposed") + ".";
    } else {
      line.textContent = "This browser: line-clamp is OFF. CSS.supports('line-clamp', '3') returned " + result.supportsNumber + " and the probe box stayed " + result.heightClamped + "px tall. The demos below still render, but the unprefixed boxes do not clamp; enable the flag above to see the native behaviour.";
    }
    window.showcaseTelemetry?.support("CSS line-clamp", result.supported ? "supported" : (result.supportsNumber ? "error" : "flag"), {
      number: result.supportsNumber, auto: result.supportsAuto, clamps: result.clamps, computed: result.computed,
    });
  }

  // Whole lines that fit the box's content height (a clamped box paints at most this many).
  function visibleLines(el) {
    const cs = getComputedStyle(el);
    const lh = parseFloat(cs.lineHeight);
    const content = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    return lh > 0 ? Math.floor(content / lh + 0.05) : null;
  }

  // Truncation test that works for line-clamp. scrollHeight === clientHeight on a clamped box
  // (hidden lines do not count), so compare against an unclamped clone of the same width instead.
  function isClamped(el) {
    // Keep the id and classes so the clone gets exactly the same font, padding, border and
    // descendant rules; it lives for one synchronous measurement and is removed before any other lookup.
    const clone = el.cloneNode(true);
    clone.style.lineClamp = "none";
    // Also undo the prefixed recipe, which still clamps when the unprefixed property is unsupported.
    clone.style.webkitLineClamp = "none";
    clone.style.maxBlockSize = "none";
    clone.style.blockSize = "auto";
    clone.style.position = "absolute";
    clone.style.visibility = "hidden";
    clone.style.inlineSize = el.getBoundingClientRect().width + "px";
    clone.setAttribute("aria-hidden", "true");
    el.parentElement.append(clone);
    const full = clone.getBoundingClientRect().height;
    clone.remove();
    return { clamped: full > el.getBoundingClientRect().height + 1, full: Math.round(full), shown: Math.round(el.getBoundingClientRect().height) };
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function renderChecks(bodyId, rows) {
    const body = document.getElementById(bodyId);
    if (!body) return;
    body.innerHTML = rows.map((r) =>
      "<tr><td>" + esc(r.test) + "</td><td>" + esc(r.expect) + "</td><td><code>" + esc(r.got) + "</code></td><td class=\"" + (r.ok ? "pass" : "fail") + "\">" + (r.ok ? "PASS" : "FAIL") + "</td></tr>"
    ).join("");
  }

  window.lineClamp = { result, paintBanner, visibleLines, isClamped, measure, renderChecks, esc };
  paintBanner();
})();
