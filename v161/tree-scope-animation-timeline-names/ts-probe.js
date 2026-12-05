// Shared exact-surface probe for the v161 tree-scoped timeline name pages (classic script, defines window.treeScope).
//
// The probe builds a hidden fixture and reads which scroller a CSS animation actually bound to:
//   page scroller  (light DOM, scroll-timeline: --tsp)
//     <div> host   (shadow root: inner scroller, scroll-timeline: --tsp declared by the SHADOW stylesheet)
//       <p> child  (slotted into the inner scroller; animation-timeline: --tsp from the PAGE stylesheet)
// Flat-tree lookup (old Chromium) finds the nearest flat-tree ancestor, the shadow scroller.
// Tree-scoped lookup (CSSTreeScopedScrollTimeline) cannot see a name declared by the shadow stylesheet
// from a page-stylesheet reference, so it walks on to the page scroller. Either outcome is possible, so
// the probe can report "flat-tree" (the flag is off), "tree-scoped" (on), "none" or "unsupported".
// A second fixture checks the companion flag CSSTimelineScopeGlobal: a sibling reference without
// timeline-scope only binds when timeline names are global.
(function () {
  const FIXTURE_CSS = `
    @keyframes tsp-k { from { opacity: 0.5; } to { opacity: 1; } }
    .tsp-root { position: absolute; inset-inline-start: -10000px; inset-block-start: 0; inline-size: 120px; visibility: hidden; }
    .tsp-outer { overflow: scroll; block-size: 80px; scroll-timeline: --tsp; }
    .tsp-child { animation: tsp-k linear both; animation-timeline: --tsp; margin: 0; }
    .tsp-gsc { overflow: scroll; block-size: 40px; scroll-timeline: --tspg; }
    .tsp-sib { animation: tsp-k linear both; animation-timeline: --tspg; }
    .tsp-tall { block-size: 400px; }`;

  function sourceOf(anim) {
    if (!anim) return { kind: "no-animation", el: null };
    const t = anim.timeline;
    if (t === null || t === undefined) return { kind: "none", el: null };
    if (t === document.timeline) return { kind: "document", el: null };
    const el = ("subject" in t && t.subject) ? t.subject : ("source" in t ? t.source : null);
    return { kind: t.constructor.name, el };
  }

  function probe() {
    const r = { scrollTimelines: typeof window.ScrollTimeline === "function" && CSS.supports("animation-timeline", "--x") };
    r.timelineScope = CSS.supports("timeline-scope", "--x");
    if (!r.scrollTimelines) { r.model = "unsupported"; r.global = false; return r; }

    const style = document.createElement("style");
    style.textContent = FIXTURE_CSS;
    const root = document.createElement("div");
    root.className = "tsp-root";
    root.setAttribute("aria-hidden", "true");
    root.innerHTML = '<div class="tsp-outer"><div class="tsp-host"><p class="tsp-child">x</p></div><div class="tsp-tall"></div></div>' +
      '<div class="tsp-sib">x</div><div class="tsp-gsc"><div class="tsp-tall"></div></div>';
    const host = root.querySelector(".tsp-host");
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = '<style>.in { overflow: scroll; block-size: 40px; scroll-timeline: --tsp; } .tall { block-size: 400px; }</style>' +
      '<div class="in"><slot></slot><div class="tall"></div></div>';
    document.head.append(style);
    document.body.append(root);

    const outer = root.querySelector(".tsp-outer");
    const inner = shadow.querySelector(".in");
    const child = root.querySelector(".tsp-child");
    const s = sourceOf(child.getAnimations()[0]);
    r.boundTo = s.el === outer ? "page scroller" : s.el === inner ? "shadow scroller" : s.kind;
    r.model = s.el === outer ? "tree-scoped" : s.el === inner ? "flat-tree" : "none";
    const g = sourceOf(root.querySelector(".tsp-sib").getAnimations()[0]);
    r.global = g.el === root.querySelector(".tsp-gsc");
    r.globalBoundTo = r.global ? "sibling scroller" : g.kind;

    root.remove();
    style.remove();
    return r;
  }

  const result = probe();

  function paintBanner() {
    const banner = document.getElementById("support-banner");
    const line = document.getElementById("support-line");
    if (banner && line) {
      banner.dataset.tier = result.model === "tree-scoped" ? "supported" : "missing";
      const glob = " Global timeline names (CSSTimelineScopeGlobal): " + (result.global ? "ON, a sibling bound without timeline-scope." : "off, a sibling without timeline-scope got " + result.globalBoundTo + ".");
      line.textContent = {
        "tree-scoped": "This browser: TREE-SCOPED. The probe's slotted paragraph, animated by the page stylesheet, skipped the shadow scroller's --tsp and bound to the page scroller." + glob,
        "flat-tree": "This browser: FLAT TREE (old behaviour). The probe's slotted paragraph bound to the --tsp timeline that the component's shadow stylesheet declared. Turn on the flag above to see tree-scoped lookup." + glob,
        "none": "This browser: the probe animation bound to no timeline (" + result.boundTo + "). Neither lookup model matched; please report this.",
        "unsupported": "This browser has no scroll-driven animations (ScrollTimeline or animation-timeline: --name is missing), so there are no named timelines to scope.",
      }[result.model];
    }
    window.showcaseTelemetry?.support("CSS tree-scoped timeline names", {
      "tree-scoped": "supported", "flat-tree": "flag", "unsupported": "unsupported", "none": "error",
    }[result.model], { model: result.model, boundTo: result.boundTo, global: result.global, timelineScope: result.timelineScope });
  }

  // Describe what drives an element's first CSS animation. `names` maps elements to readable labels.
  function binding(el, names) {
    const anim = el.getAnimations()[0];
    const s = sourceOf(anim);
    let label = s.el ? (names.get(s.el) || (s.el.id ? "#" + s.el.id : s.el.nodeName.toLowerCase())) : null;
    let progress = null;
    if (anim && anim.timeline && anim.timeline.currentTime !== null && anim.timeline.currentTime !== undefined) {
      const ct = anim.timeline.currentTime;
      progress = typeof ct === "object" && "value" in ct ? Math.round(ct.value) : Math.round(Number(ct));
    }
    return { anim, kind: s.kind, el: s.el, label, progress, text: s.el ? s.kind + " from " + label + (progress === null ? "" : ", " + progress + "%") : (s.kind === "none" ? "no timeline (name not found)" : s.kind) };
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

  // Re-run fn on every scroll inside `root` (capture phase reaches shadow scrollers' composed path only
  // for listeners on the scroller itself, so callers pass every scroller they own).
  function onScroll(scrollers, fn) {
    let queued = false;
    const tick = () => { queued = false; fn(); };
    for (const s of scrollers) s.addEventListener("scroll", () => { if (!queued) { queued = true; requestAnimationFrame(tick); } }, { passive: true });
  }

  window.treeScope = { result, paintBanner, binding, sourceOf, esc, renderChecks, onScroll };
  paintBanner();
})();
