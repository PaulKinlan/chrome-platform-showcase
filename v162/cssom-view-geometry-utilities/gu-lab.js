// Shared helpers for the v162 "CSSOM View geometry utilities" pages.
(() => {
  const SVG_NS = "http://www.w3.org/2000/svg";
  const METHODS = ["getBoxQuads", "convertQuadFromNode", "convertRectFromNode", "convertPointFromNode"];

  // Exact probe: call getBoxQuads() on a rotated fixture and check that the
  // first corner it returns is the rotated corner, not the axis-aligned
  // bounding box corner that getBoundingClientRect() reports.
  function probe() {
    const missing = METHODS.filter((m) => typeof Element.prototype[m] !== "function");
    if (missing.length === METHODS.length) return { state: "flag", detail: "Element.prototype.getBoxQuads is undefined" };
    if (missing.length) return { state: "error", detail: "partial surface, missing " + missing.join(", ") };
    const host = document.createElement("div");
    host.setAttribute("aria-hidden", "true");
    host.style.cssText = "position:absolute;inset-inline-start:-10000px;inset-block-start:0;inline-size:200px;block-size:200px";
    host.innerHTML = '<div style="position:absolute;left:50px;top:50px;width:100px;height:50px;transform:rotate(30deg)"></div>';
    document.body.append(host);
    const el = host.firstElementChild;
    try {
      const quads = el.getBoxQuads();
      const r = el.getBoundingClientRect();
      const q = quads[0];
      const ok = Array.isArray(quads) && quads.length === 1 && q instanceof DOMQuad &&
        Math.abs(q.p1.x - r.left) > 1 && Math.abs(q.getBounds().width - r.width) < 0.5;
      return ok
        ? { state: "supported", detail: "getBoxQuads() returned a rotated DOMQuad whose bounds match getBoundingClientRect()" }
        : { state: "error", detail: "getBoxQuads() returned " + (Array.isArray(quads) ? quads.length + " quad(s) that do not follow the transform" : typeof quads) };
    } catch (e) {
      return { state: "error", detail: "getBoxQuads() threw " + e.name + ": " + e.message };
    } finally {
      host.remove();
    }
  }

  function paintBanner(r) {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    line.textContent = {
      supported: "This browser runs the GeometryUtils methods: " + r.detail + ".",
      flag: "This browser does not expose the GeometryUtils methods (" + r.detail + "). Turn on the flag above to run the live parts of this page; the getBoundingClientRect() comparison still runs.",
      error: "The GeometryUtils surface is present but did not behave as specified: " + r.detail + ".",
    }[r.state];
    banner.dataset.tier = r.state === "supported" ? "supported" : r.state === "flag" ? "flag" : "missing";
  }

  const n = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const pts = (q) => [q.p1, q.p2, q.p3, q.p4];
  const fmtPoint = (p) => "(" + n(p.x) + ", " + n(p.y) + ")";
  const fmtQuad = (q) => pts(q).map(fmtPoint).join(" ");

  function clear(svg) {
    svg.replaceChildren();
  }
  function add(svg, tag, attrs, text) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    if (text != null) el.textContent = text;
    svg.append(el);
    return el;
  }
  function polygon(svg, q, cls) {
    return add(svg, "polygon", { class: cls, points: pts(q).map((p) => p.x + "," + p.y).join(" ") });
  }
  function rect(svg, r, cls) {
    return add(svg, "rect", { class: cls, x: r.x, y: r.y, width: r.width, height: r.height });
  }

  function renderChecks(id, rows) {
    const body = document.getElementById(id);
    body.replaceChildren();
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
      body.append(tr);
    }
  }

  const result = probe();
  paintBanner(result);
  window.showcaseTelemetry?.support(
    "GeometryUtils (getBoxQuads / convert*FromNode)",
    result.state === "supported" ? "supported" : result.state === "flag" ? "flag" : "error",
    result,
  );
  window.guLab = { probe, result, supported: result.state === "supported", n, pts, fmtPoint, fmtQuad, clear, add, polygon, rect, renderChecks };
})();
