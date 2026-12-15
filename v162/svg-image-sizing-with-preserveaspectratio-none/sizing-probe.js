// Shared exact-surface probe for the v162 "SVG image sizing with preserveAspectRatio="none"" pages (classic script,
// defines window.svgSizing).
//
// SVG 2 (coords.html#SizingSVGInCSS): the natural width and height of an SVG image come from the root <svg> element's
// absolute width and height, and its natural aspect ratio from width/height or else the viewBox. preserveAspectRatio
// plays no part. Chrome used to drop the natural size and aspect ratio when the root had preserveAspectRatio="none" and
// width or height was missing or a percentage (runtime flag SvgSizingWithPreserveAspectRatioNone turns the SVG 2 rule
// on; it is "experimental" in 158, 160 and on main, and CL 8977109 to ship it was in review on 2026-12-15).
//
// The probe loads a real data: URL SVG into an <img>, forces width:100px and reads the used height. A viewBox of
// 0 0 100 50 gives 50 px when the aspect ratio is kept and the 150 px default height when it is dropped. It never
// reads the user agent string. Outcomes:
//   "svg2"    - the preserveAspectRatio="none" image keeps its viewBox aspect ratio (height 50)
//   "legacy"  - the image loses its aspect ratio (height 150) while the same image without preserveAspectRatio keeps it
//   "unknown" - anything else, reported as-is
(function () {
  const SVGNS = "http://www.w3.org/2000/svg";

  // Build an SVG image document as a data: URL. Missing values are left off the root element.
  function makeSvg(opts) {
    const o = Object.assign({ viewBox: "0 0 100 50", par: "none", width: null, height: null }, opts || {});
    let attrs = 'xmlns="' + SVGNS + '"';
    if (o.width !== null && o.width !== "") attrs += ' width="' + o.width + '"';
    if (o.height !== null && o.height !== "") attrs += ' height="' + o.height + '"';
    if (o.viewBox) attrs += ' viewBox="' + o.viewBox + '"';
    if (o.par) attrs += ' preserveAspectRatio="' + o.par + '"';
    const vb = (o.viewBox || "0 0 100 50").split(/[\s,]+/).map(Number);
    const [x, y, w, h] = vb.length === 4 ? vb : [0, 0, 100, 50];
    // A frame plus a circle: a circle that turns into an ellipse shows stretching at a glance.
    const body = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="#1d4ed8"/>' +
      '<circle cx="' + (x + w / 2) + '" cy="' + (y + h / 2) + '" r="' + Math.min(w, h) * 0.35 + '" fill="#fafaf7"/>';
    const src = "<svg " + attrs + ">" + body + "</svg>";
    return { src, url: "data:image/svg+xml," + encodeURIComponent(src) };
  }

  let host = null;
  function fixtures() {
    if (host) return host;
    host = document.createElement("div");
    host.className = "fixtures";
    host.setAttribute("aria-hidden", "true");
    document.body.append(host);
    return host;
  }

  // Load url into <img> elements and read natural size, the height at width:100px, and createImageBitmap's verdict.
  async function measure(url) {
    const img = new Image();
    img.alt = "";
    img.src = url;
    await img.decode();
    const w100 = new Image();
    w100.alt = "";
    w100.style.width = "100px";
    w100.src = url;
    await w100.decode();
    fixtures().append(img, w100);
    let bitmap;
    try { const bm = await createImageBitmap(img); bitmap = bm.width + "x" + bm.height; bm.close(); } catch (e) { bitmap = e.name; }
    const r = { naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight, heightAt100: w100.getBoundingClientRect().height, bitmap };
    img.remove(); w100.remove();
    return r;
  }

  const ready = (async () => {
    try {
      const none = await measure(makeSvg({ par: "none" }).url);
      const meet = await measure(makeSvg({ par: "" }).url);
      let model = "unknown";
      if (none.heightAt100 === 50) model = "svg2";
      else if (none.heightAt100 === 150 && meet.heightAt100 === 50) model = "legacy";
      return { model, noneHeight: none.heightAt100, meetHeight: meet.heightAt100 };
    } catch (e) {
      return { model: "unknown", error: e.name + ": " + e.message };
    }
  })();

  const MODEL_TEXT = {
    svg2: "This browser keeps the natural aspect ratio of preserveAspectRatio=\"none\" images (the SVG 2 rule, as in Firefox and Safari).",
    legacy: "This browser drops the natural aspect ratio when preserveAspectRatio=\"none\" and width or height is missing: the old Chrome rule. Turn on the flag to see the new one.",
    unknown: "The probe got a result it does not recognise; the raw values are printed here.",
  };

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

  window.svgSizing = { makeSvg, measure, ready, MODEL_TEXT, renderChecks };

  ready.then((result) => {
    window.svgSizing.result = result;
    window.showcaseTelemetry?.support("SVG image natural sizing with preserveAspectRatio=none", result.model === "svg2" ? "supported" : result.model === "legacy" ? "flag" : "error", result);
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (!banner || !line) return;
    banner.dataset.tier = result.model === "svg2" ? "supported" : result.model === "legacy" ? "missing" : "partial";
    line.textContent = "This browser: " + result.model + " (img width:100px, viewBox 0 0 100 50: height " + result.noneHeight + " px with preserveAspectRatio=\"none\", " + result.meetHeight + " px without). " + MODEL_TEXT[result.model];
  });
})();
