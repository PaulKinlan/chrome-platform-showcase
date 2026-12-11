// Shared exact-surface probe for the v162 "SVG Arc Path: flag interpolation threshold" pages (classic script,
// defines window.arcFlags).
//
// SVG 2 (paths.html#TheDProperty): when two path data lists have the same structure, "Flags and booleans must be
// interpolated as fractions between zero and one, with any non-zero value considered to be a value of one/true."
// Chrome's old rule rounded the interpolated flag, so it flipped halfway. The probe animates the CSS `d` property of a
// real <path> with the Web Animations API, pauses it, seeks it, and reads the interpolated value back from
// getComputedStyle(path).d. It never guesses from the user agent string. Outcomes:
//   "zero-threshold" - sweep-flag 0 -> 1 is already 1 at progress 0.001, and 1 -> 0 is still 1 at 0.999 (SVG 2 rule;
//                      Chrome with SvgPathArcFlagZeroThreshold, Firefox and Safari per ChromeStatus)
//   "half-threshold" - the flag is 0 at 0.001 and 0.499 and 1 at 0.5 (Chrome's old rule)
//   "no-css-d"       - CSS.supports('d', 'path("M0 0")') is false, so the WAAPI probe cannot run; the SMIL fallback
//                      measures the same thing through getBBox() instead
//   "unknown"        - anything else, reported as-is
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const FROM = "M 10 50 A 40 40 0 0 0 90 50"; // sweep 0: arc bulges down (bbox y = 50)
  const TO = "M 10 50 A 40 40 0 0 1 90 50"; // sweep 1: arc bulges up (bbox y = 10)
  const cssD = !!(window.CSS && CSS.supports && CSS.supports("d", 'path("M 0 0")'));

  let host = null;
  function fixture() {
    if (host) return host;
    host = document.createElementNS(NS, "svg");
    host.setAttribute("viewBox", "0 0 100 100");
    host.setAttribute("width", "100");
    host.setAttribute("height", "100");
    host.setAttribute("aria-hidden", "true");
    host.setAttribute("class", "fixtures");
    document.body.append(host);
    return host;
  }

  // Parse every arc command in a serialised path ("path(\"M 10 50 A 40 40 0 0 1 90 50\")" or raw data).
  // Returns [{ large, sweep }] in order. Only absolute/relative A commands with seven numbers are read.
  function parseArcs(d) {
    const raw = String(d || "").replace(/^path\(\s*["']?/, "").replace(/["']?\s*\)$/, "");
    const out = [];
    const re = /[Aa]\s*([-\d.eE+]+)[\s,]+([-\d.eE+]+)[\s,]+([-\d.eE+]+)[\s,]+([01])[\s,]*([01])[\s,]*([-\d.eE+]+)[\s,]+([-\d.eE+]+)/g;
    let m;
    while ((m = re.exec(raw))) out.push({ large: Number(m[4]), sweep: Number(m[5]) });
    return out;
  }

  // Sample the interpolated `d` of a WAAPI animation between two path strings at a given progress (0..1),
  // with an optional easing. Returns the serialised computed value and the parsed arc flags.
  function sampleWaapi(fromD, toD, progress, easing) {
    if (!cssD) return { computed: "", arcs: [], error: "CSS d property not supported" };
    const path = document.createElementNS(NS, "path");
    fixture().append(path);
    try {
      const anim = path.animate([{ d: 'path("' + fromD + '")' }, { d: 'path("' + toD + '")' }], { duration: 1000, fill: "both", easing: easing || "linear" });
      anim.pause();
      anim.currentTime = progress * 1000;
      const computed = getComputedStyle(path).d;
      anim.cancel();
      return { computed, arcs: parseArcs(computed), error: null };
    } catch (e) {
      return { computed: "", arcs: [], error: e.name + ": " + e.message };
    } finally {
      path.remove();
    }
  }

  // Sample a SMIL <animate attributeName="d"> at time t (seconds of a 1 s animation). Works without CSS d support:
  // the bbox's top edge tells which way the arc bulges.
  function sampleSmil(fromD, toD, progress) {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("width", "100");
    svg.setAttribute("height", "100");
    svg.setAttribute("class", "fixtures");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", fromD);
    const an = document.createElementNS(NS, "animate");
    an.setAttribute("attributeName", "d");
    an.setAttribute("from", fromD);
    an.setAttribute("to", toD);
    an.setAttribute("dur", "1s");
    an.setAttribute("begin", "0s");
    an.setAttribute("fill", "freeze");
    path.append(an);
    svg.append(path);
    document.body.append(svg);
    try {
      svg.pauseAnimations();
      svg.setCurrentTime(progress);
      const computed = cssD ? getComputedStyle(path).d : "";
      const box = path.getBBox();
      let arcs = parseArcs(computed);
      if (!arcs.length) {
        // No CSS d to read: match the animated geometry against the two keyframes drawn statically.
        const ref = (d) => { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); svg.append(p); const b = p.getBBox(); p.remove(); return b; };
        const same = (a, b) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;
        if (same(box, ref(toD))) arcs = parseArcs(toD);
        else if (same(box, ref(fromD))) arcs = parseArcs(fromD);
      }
      return { computed, arcs, bboxY: Math.round(box.y * 10) / 10 };
    } finally {
      svg.remove();
    }
  }

  function sweepAt(fromD, toD, p, easing) {
    const s = sampleWaapi(fromD, toD, p, easing);
    return s.arcs.length ? s.arcs[0].sweep : null;
  }

  function detect() {
    if (!cssD) {
      // SMIL fallback: bbox y 10 means the sweep-1 arc is drawn.
      const early = sampleSmil(FROM, TO, 0.01).bboxY;
      const mid = sampleSmil(FROM, TO, 0.4).bboxY;
      const model = early === 10 ? "zero-threshold" : mid === 50 ? "half-threshold" : "unknown";
      return { model, engine: "SMIL + getBBox (no CSS d)", forward: { p001: early === 10 ? 1 : 0, p0499: mid === 10 ? 1 : 0, p05: null }, reverse: { p0999: null } };
    }
    const forward = { p001: sweepAt(FROM, TO, 0.001), p0499: sweepAt(FROM, TO, 0.499), p05: sweepAt(FROM, TO, 0.5) };
    const reverse = { p0001: sweepAt(TO, FROM, 0.001), p0501: sweepAt(TO, FROM, 0.501), p0999: sweepAt(TO, FROM, 0.999), p1: sweepAt(TO, FROM, 1) };
    let model = "unknown";
    if (forward.p001 === 1 && reverse.p0999 === 1 && reverse.p1 === 0) model = "zero-threshold";
    else if (forward.p001 === 0 && forward.p0499 === 0 && forward.p05 === 1 && reverse.p0501 === 0) model = "half-threshold";
    return { model, engine: "Web Animations on CSS d", forward, reverse };
  }

  const result = detect();

  function paintBanner() {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    banner.dataset.tier = result.model === "zero-threshold" ? "supported" : "missing";
    const f = result.forward, r = result.reverse;
    line.textContent = {
      "zero-threshold": "This browser: SVG 2 rule (any non-zero value is true). sweep-flag 0→1 reads " + f.p001 + " at progress 0.001; 1→0 still reads " + r.p0999 + " at 0.999. Measured with " + result.engine + ".",
      "half-threshold": "This browser: OLD rule (the flag flips halfway). sweep-flag 0→1 reads " + f.p001 + " at 0.001, " + f.p0499 + " at 0.499 and " + f.p05 + " at 0.5. Turn on the flag above to see the SVG 2 rule.",
      unknown: "This browser: UNEXPECTED result (" + JSON.stringify({ f, r }) + "). Neither the SVG 2 rule nor the old halfway rule matches; please report it.",
    }[result.model] || "This browser: " + result.model;
  }

  function reportSupport() {
    const state = result.model === "zero-threshold" ? "supported" : result.model === "half-threshold" ? "flag" : "error";
    window.showcaseTelemetry?.support("SVG path arc flag interpolation (SvgPathArcFlagZeroThreshold)", state, { model: result.model, engine: result.engine, cssD });
  }

  function cell(tr, text, cls) {
    const td = document.createElement("td");
    td.textContent = text;
    if (cls) td.className = cls;
    tr.append(td);
    return td;
  }

  // rows: [{ check, expected, measured, pass }] ; pass null means "information only".
  function renderChecks(tbodyId, rows) {
    const body = document.getElementById(tbodyId);
    if (!body) return;
    body.replaceChildren();
    for (const r of rows) {
      const tr = document.createElement("tr");
      const th = document.createElement("th");
      th.scope = "row";
      th.textContent = r.check;
      tr.append(th);
      cell(tr, r.expected);
      cell(tr, r.measured);
      cell(tr, r.pass === null ? "info" : r.pass ? "pass" : "fail", r.pass === null ? "" : r.pass ? "pass" : "fail");
      body.append(tr);
    }
  }

  window.arcFlags = { result, cssD, FROM, TO, parseArcs, sampleWaapi, sampleSmil, sweepAt, renderChecks };
  paintBanner();
  reportSupport();
})();
